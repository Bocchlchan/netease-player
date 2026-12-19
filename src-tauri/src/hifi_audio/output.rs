use crate::hifi_dsp::PackFormat;
use wasapi::*;
use windows::Win32::Media::Audio::{
    AUDCLNT_E_BUFFER_SIZE_NOT_ALIGNED, AUDCLNT_E_DEVICE_IN_USE,
    AUDCLNT_E_EXCLUSIVE_MODE_NOT_ALLOWED, AUDCLNT_E_UNSUPPORTED_FORMAT,
};

pub(super) struct WasapiOutput {
    pub client: AudioClient,
    pub render: AudioRenderClient,
    pub event: Handle,
    pub device_name: String,
    pub format: StreamFormat,
    pub reported: WaveFormat,
    pub warning: Option<String>,
}

pub(super) struct StreamFormat {
    pub exclusive: bool,
    pub sample_rate: u32,
    pub channels: usize,
    pub valid_bits: u16,
    pub pack_fmt: PackFormat,
    pub block_align: usize,
}

impl WasapiOutput {
    pub fn drain(&self) {
        // Exclusive event streams alternate between two endpoint buffers.
        // Shared streams expose their remaining frames as padding.
        if self.format.exclusive {
            for _ in 0..2 {
                if self.event.wait_for_event(100).is_err() {
                    break;
                }
            }
        } else {
            let start = std::time::Instant::now();
            while self.client.get_current_padding().unwrap_or(0) > 0
                && start.elapsed().as_millis() < 200
            {
                if self.event.wait_for_event(50).is_err() {
                    break;
                }
            }
        }
    }

    fn new(
        client: AudioClient,
        name: String,
        stream: WaveFormat,
        mix: Option<WaveFormat>,
        warning: Option<String>,
    ) -> Result<Self, String> {
        let event = client.set_get_eventhandle().map_err(|e| e.to_string())?;
        let render = client.get_audiorenderclient().map_err(|e| e.to_string())?;
        let pack_fmt = match (
            stream.get_subformat(),
            stream.get_validbitspersample(),
            stream.get_bitspersample(),
        ) {
            (Ok(SampleType::Float), _, 32) => PackFormat::F32,
            (_, 16, 16) => PackFormat::I16,
            (_, 24, 24) => PackFormat::I24Packed,
            (_, 24, 32) => PackFormat::I24In32,
            (_, 32, 32) => PackFormat::I32,
            _ => return Err("设备返回了不支持的音频格式".into()),
        };
        Ok(Self {
            client,
            render,
            event,
            device_name: name,
            format: StreamFormat {
                exclusive: mix.is_none(),
                sample_rate: stream.get_samplespersec(),
                channels: stream.get_nchannels() as usize,
                valid_bits: stream.get_validbitspersample(),
                pack_fmt,
                block_align: stream.get_blockalign() as usize,
            },
            reported: mix.unwrap_or(stream),
            warning,
        })
    }

    pub fn format_label(&self) -> String {
        let valid = self.reported.get_validbitspersample();
        let container = self.reported.get_bitspersample();
        match self.reported.get_subformat() {
            Ok(SampleType::Float) => format!("{container}f"),
            _ if valid != container => format!("{valid}/{container}bit"),
            _ => format!("{valid}bit"),
        }
    }
}

fn try_open_exclusive(
    device: &Device,
    device_name: String,
    source_sr: u32,
    channels: usize,
    source_bits: u16,
) -> Result<WasapiOutput, String> {
    let formats: &[(usize, usize)] = match source_bits {
        ..=16 => &[(16, 16), (24, 24), (32, 24), (32, 32)],
        17..=24 => &[(24, 24), (32, 24), (32, 32), (16, 16)],
        _ => &[(32, 32), (32, 24), (24, 24), (16, 16)],
    };
    let candidates = formats
        .iter()
        .map(|&(bits, valid)| {
            WaveFormat::new(
                bits,
                valid,
                SampleType::Int,
                source_sr as usize,
                channels,
                None,
            )
        })
        .chain(std::iter::once(WaveFormat::new(
            32,
            32,
            SampleType::Float,
            source_sr as usize,
            channels,
            None,
        )));

    let mut last_err = String::from("设备不支持当前采样率");
    for cand in candidates {
        let mut client = device
            .get_iaudioclient()
            .map_err(|e| format!("无法打开设备: {e}"))?;
        let Ok(supported) = client.is_supported_exclusive_with_quirks(&cand) else {
            continue;
        };
        let (_def_period, min_period) = match client.get_device_period() {
            Ok(p) => p,
            Err(e) => {
                last_err = e.to_string();
                continue;
            }
        };
        let target_period = (min_period * 2).max(200_000);
        let aligned_period = client
            .calculate_aligned_period_near(target_period, Some(128), &supported)
            .unwrap_or(target_period);
        let mode = StreamMode::EventsExclusive {
            period_hns: aligned_period,
        };
        match client.initialize_client(&supported, Direction::Render, mode, None) {
            Ok(()) => {}
            Err(WasapiError::Windows(werr)) if werr.code() == AUDCLNT_E_BUFFER_SIZE_NOT_ALIGNED => {
                let frames = client.get_buffer_size().map_err(|e| e.to_string())?;
                let retry_period =
                    calculate_period_100ns(frames as i64, supported.get_samplespersec() as i64);
                client = device.get_iaudioclient().map_err(|e| e.to_string())?;
                client
                    .initialize_client(
                        &supported,
                        Direction::Render,
                        StreamMode::EventsExclusive {
                            period_hns: retry_period,
                        },
                        None,
                    )
                    .map_err(|e| format!("独占模式初始化失败: {e}"))?;
            }
            Err(WasapiError::Windows(werr)) => {
                let code = werr.code();
                if code == AUDCLNT_E_DEVICE_IN_USE {
                    return Err("设备正被其他程序独占使用".into());
                }
                if code == AUDCLNT_E_EXCLUSIVE_MODE_NOT_ALLOWED {
                    return Err("系统声音设置已禁用此设备的独占模式".into());
                }
                if code == AUDCLNT_E_UNSUPPORTED_FORMAT {
                    last_err = "设备不支持该独占格式".into();
                    continue;
                }
                last_err = format!("独占模式初始化失败: {}", werr.message());
                continue;
            }
            Err(e) => {
                last_err = e.to_string();
                continue;
            }
        }
        return WasapiOutput::new(client, device_name, supported, None, None);
    }
    Err(last_err)
}

fn open_shared(
    device: &Device,
    device_name: String,
    source_sr: u32,
    channels: usize,
    warning: Option<String>,
) -> Result<WasapiOutput, String> {
    let mut client = device
        .get_iaudioclient()
        .map_err(|e| format!("无法打开设备: {e}"))?;
    let mix = client
        .get_mixformat()
        .map_err(|e| format!("无法读取混音格式: {e}"))?;
    let desired = WaveFormat::new(
        32,
        32,
        SampleType::Float,
        source_sr as usize,
        channels,
        None,
    );
    // Feed frames at the decoder rate. Windows converts them to the endpoint mix.
    // Opening the mix rate here without a resampler would change pitch and tempo.
    client
        .initialize_client(
            &desired,
            Direction::Render,
            StreamMode::EventsShared {
                autoconvert: true,
                buffer_duration_hns: 400_000,
            },
            None,
        )
        .map_err(|err| format!("共享模式初始化失败：{err}"))?;
    WasapiOutput::new(client, device_name, desired, Some(mix), warning)
}

pub(super) fn open_output(
    mode: &str,
    device_id: &str,
    source_sr: u32,
    channels: usize,
    source_bits: u16,
) -> Result<WasapiOutput, String> {
    let enumerator = DeviceEnumerator::new().map_err(|e| format!("无法初始化 WASAPI: {e}"))?;
    let device = if !device_id.trim().is_empty() {
        enumerator
            .get_device(device_id)
            .map_err(|_| "所选音频设备不可用，请在设置中重新选择输出设备".to_string())?
    } else {
        enumerator
            .get_default_device(Direction::Render)
            .map_err(|e| format!("未找到默认音频输出设备: {e}"))?
    };
    let name = device
        .get_friendlyname()
        .unwrap_or_else(|_| "音频输出设备".into());

    if mode == "exclusive" {
        match try_open_exclusive(&device, name.clone(), source_sr, channels, source_bits) {
            Ok(out) => Ok(out),
            Err(reason) => open_shared(
                &device,
                name,
                source_sr,
                channels,
                Some(format!("独占模式不可用（{reason}），已回退到共享模式")),
            ),
        }
    } else {
        open_shared(&device, name, source_sr, channels, None)
    }
}
