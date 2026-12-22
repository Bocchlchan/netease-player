use std::mem::ManuallyDrop;
use symphonia::core::audio::{Channels, Layout};
use windows::core::{GUID, HSTRING, Interface};
use windows::Win32::Foundation::RPC_E_CHANGED_MODE;
use windows::Win32::Media::MediaFoundation::{
    IMFMediaBuffer, IMFMediaType, IMFSample, IMFSourceReader, IMFSourceReaderEx, IMFTransform,
    MFAudioFormat_Float, MFAudioFormat_PCM, MFCreateAttributes, MFCreateMediaType,
    MFCreateSourceReaderFromURL, MFMediaType_Audio, MFShutdown, MFStartup, MFT_CATEGORY_AUDIO_DECODER,
    MFT_ENUM_FLAG_HARDWARE, MFT_FRIENDLY_NAME_Attribute, MFSTARTUP_FULL,
    MF_MT_AUDIO_BITS_PER_SAMPLE, MF_MT_AUDIO_CHANNEL_MASK, MF_MT_AUDIO_NUM_CHANNELS,
    MF_MT_AUDIO_SAMPLES_PER_SECOND, MF_MT_MAJOR_TYPE, MF_MT_SUBTYPE, MF_PD_DURATION,
    MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED,
    MF_SOURCE_READERF_ENDOFSTREAM, MF_SOURCE_READER_ALL_STREAMS,
    MF_SOURCE_READER_FIRST_AUDIO_STREAM, MF_TRANSFORM_FLAGS_Attribute, MF_VERSION,
};
use windows::Win32::System::Com::StructuredStorage::{
    PropVariantClear, PropVariantToUInt64, PROPVARIANT, PROPVARIANT_0, PROPVARIANT_0_0,
    PROPVARIANT_0_0_0,
};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};
use windows::Win32::System::Variant::VT_I8;

const FIRST_AUDIO: u32 = MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32;
const ALL_STREAMS: u32 = MF_SOURCE_READER_ALL_STREAMS.0 as u32;

#[derive(Clone, Copy)]
enum SampleKind {
    F32,
    PcmI16,
    PcmI24,
    PcmI32,
}

struct ComGuard {
    should_uninit: bool,
}

impl ComGuard {
    fn init() -> Result<Self, String> {
        let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        if hr.is_ok() {
            Ok(Self {
                should_uninit: true,
            })
        } else if hr == RPC_E_CHANGED_MODE {
            Ok(Self {
                should_uninit: false,
            })
        } else {
            Err(format!("COM 初始化失败: {hr:?}"))
        }
    }
}

impl Drop for ComGuard {
    fn drop(&mut self) {
        if self.should_uninit {
            unsafe { CoUninitialize() };
        }
    }
}

struct MfGuard;

impl MfGuard {
    fn start() -> Result<Self, String> {
        unsafe { MFStartup(MF_VERSION, MFSTARTUP_FULL) }
            .map_err(|e| format!("Media Foundation 启动失败: {e}"))?;
        Ok(Self)
    }
}

impl Drop for MfGuard {
    fn drop(&mut self) {
        let _ = unsafe { MFShutdown() };
    }
}

fn channels_from_mask_or_count(mask: Option<u32>, count: u32) -> Channels {
    if let Some(m) = mask.filter(|&v| v != 0) {
        let mapped = m & (0x1 | 0x2 | 0x4 | 0x8 | 0x10 | 0x20 | 0x200 | 0x400);
        let mut bits = Channels::empty();
        if mapped & 0x1 != 0 {
            bits |= Channels::FRONT_LEFT;
        }
        if mapped & 0x2 != 0 {
            bits |= Channels::FRONT_RIGHT;
        }
        if mapped & 0x4 != 0 {
            bits |= Channels::FRONT_CENTRE;
        }
        if mapped & 0x8 != 0 {
            bits |= Channels::LFE1;
        }
        if mapped & 0x10 != 0 {
            bits |= Channels::REAR_LEFT;
        }
        if mapped & 0x20 != 0 {
            bits |= Channels::REAR_RIGHT;
        }
        if mapped & 0x200 != 0 {
            bits |= Channels::SIDE_LEFT;
        }
        if mapped & 0x400 != 0 {
            bits |= Channels::SIDE_RIGHT;
        }
        if bits.count() == count as usize {
            return bits;
        }
    }
    match count {
        1 => Layout::Mono.into_channels(),
        2 => Layout::Stereo.into_channels(),
        6 => Layout::FivePointOne.into_channels(),
        8 => Channels::FRONT_LEFT
            | Channels::FRONT_RIGHT
            | Channels::FRONT_CENTRE
            | Channels::LFE1
            | Channels::REAR_LEFT
            | Channels::REAR_RIGHT
            | Channels::SIDE_LEFT
            | Channels::SIDE_RIGHT,
        _ => Layout::Stereo.into_channels(),
    }
}

fn make_output_type(
    subtype: GUID,
    sample_rate: Option<u32>,
    channels: Option<u32>,
    bits: Option<u32>,
) -> Result<IMFMediaType, String> {
    unsafe {
        let mt = MFCreateMediaType().map_err(|e| format!("创建媒体类型失败: {e}"))?;
        mt.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)
            .map_err(|e| format!("设置音频主类型失败: {e}"))?;
        mt.SetGUID(&MF_MT_SUBTYPE, &subtype)
            .map_err(|e| format!("设置音频子类型失败: {e}"))?;
        if let Some(sr) = sample_rate.filter(|&v| v > 0) {
            let _ = mt.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, sr);
        }
        if let Some(ch) = channels.filter(|&v| v > 0) {
            let _ = mt.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, ch);
        }
        if let Some(b) = bits.filter(|&v| v > 0) {
            let _ = mt.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, b);
        }
        Ok(mt)
    }
}

fn inspect_current_type(
    mt: &IMFMediaType,
) -> Result<(u32, u32, Channels, u16, SampleKind), String> {
    unsafe {
        let sr = mt
            .GetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND)
            .map_err(|e| format!("无法获取采样率: {e}"))?;
        let ch = mt
            .GetUINT32(&MF_MT_AUDIO_NUM_CHANNELS)
            .map_err(|e| format!("无法获取声道数: {e}"))?;
        if sr == 0 || ch == 0 {
            return Err("无效的音频格式参数".into());
        }
        let mask = mt.GetUINT32(&MF_MT_AUDIO_CHANNEL_MASK).ok();
        let subtype = mt
            .GetGUID(&MF_MT_SUBTYPE)
            .map_err(|e| format!("无法获取音频子类型: {e}"))?;
        let raw_bits = mt.GetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE).ok().unwrap_or(32);
        let kind = if subtype == MFAudioFormat_Float {
            SampleKind::F32
        } else if subtype == MFAudioFormat_PCM {
            match raw_bits {
                16 => SampleKind::PcmI16,
                24 => SampleKind::PcmI24,
                32 => SampleKind::PcmI32,
                other => return Err(format!("不支持的 PCM 位深: {other}")),
            }
        } else {
            return Err(format!("不支持的系统解码输出格式: {subtype:?}"));
        };
        let layout = channels_from_mask_or_count(mask, ch);
        Ok((sr, ch, layout, raw_bits.min(64) as u16, kind))
    }
}

fn read_mf_string(attrs: &windows::Win32::Media::MediaFoundation::IMFAttributes, key: &GUID) -> Option<String> {
    unsafe {
        let len = attrs.GetStringLength(key).ok()?;
        if len == 0 || len > 256 {
            return None;
        }
        let mut buf = vec![0u16; len as usize + 1];
        let mut written = 0u32;
        attrs.GetString(key, &mut buf, Some(&mut written)).ok()?;
        let end = buf.iter().position(|&c| c == 0).unwrap_or(written as usize);
        let text = String::from_utf16_lossy(&buf[..end]).trim().to_string();
        if text.is_empty() {
            None
        } else {
            Some(text)
        }
    }
}

fn probe_decoder_info(reader: &IMFSourceReader) -> (&'static str, String) {
    let Ok(reader_ex) = reader.cast::<IMFSourceReaderEx>() else {
        return ("unknown", "Media Foundation".to_string());
    };
    let mut fallback: Option<(&'static str, String)> = None;
    for idx in 0..8u32 {
        let mut category = GUID::zeroed();
        let mut transform: Option<IMFTransform> = None;
        let hr = unsafe {
            reader_ex.GetTransformForStream(
                FIRST_AUDIO,
                idx,
                Some(&mut category),
                &mut transform,
            )
        };
        if hr.is_err() {
            break;
        }
        let Some(mft) = transform else {
            continue;
        };
        let is_audio_decoder = category == MFT_CATEGORY_AUDIO_DECODER;
        let (mode, name) = if let Ok(attrs) = unsafe { mft.GetAttributes() } {
            let flags = unsafe { attrs.GetUINT32(&MF_TRANSFORM_FLAGS_Attribute) }.unwrap_or(0);
            let mode = if (flags & MFT_ENUM_FLAG_HARDWARE.0 as u32) != 0 {
                "hardware"
            } else {
                "software"
            };
            let name = read_mf_string(&attrs, &MFT_FRIENDLY_NAME_Attribute)
                .unwrap_or_else(|| "Media Foundation".to_string());
            (mode, name)
        } else {
            ("unknown", "Media Foundation".to_string())
        };
        if is_audio_decoder {
            return (mode, name);
        }
        if fallback.is_none() {
            fallback = Some((mode, name));
        }
    }
    fallback.unwrap_or(("unknown", "Media Foundation".to_string()))
}

pub(super) struct MfTrack {
    reader: Option<IMFSourceReader>,
    pub sample_rate: u32,
    pub raw_channels: u32,
    pub layout: Channels,
    pub bit_depth: u16,
    pub duration_sec: f64,
    pub decode_mode: &'static str,
    pub decoder_name: String,
    sample_kind: SampleKind,
    _mf: MfGuard,
    _com: ComGuard,
}

// IMFSourceReader is exclusively owned and only mutated via &mut self after MTA init.
unsafe impl Send for MfTrack {}

impl Drop for MfTrack {
    fn drop(&mut self) {
        self.reader.take();
    }
}

impl MfTrack {
    pub fn open(source: &str) -> Result<Self, String> {
        let com = ComGuard::init()?;
        let mf = MfGuard::start()?;

        let attrs = unsafe {
            let mut attrs = None;
            MFCreateAttributes(&mut attrs, 1)
                .map_err(|e| format!("创建 Media Foundation 属性失败: {e}"))?;
            if let Some(a) = attrs.as_ref() {
                let _ = a.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1);
            }
            attrs
        };

        let url = HSTRING::from(source);
        let reader = unsafe { MFCreateSourceReaderFromURL(&url, attrs.as_ref()) }
            .map_err(|e| format!("系统解码器无法打开音频: {e}"))?;

        unsafe {
            let _ = reader.SetStreamSelection(ALL_STREAMS, false);
            reader
                .SetStreamSelection(FIRST_AUDIO, true)
                .map_err(|e| format!("无法选择音轨: {e}"))?;
        }

        let (native_sr, native_ch) = unsafe {
            let mt = reader
                .GetNativeMediaType(FIRST_AUDIO, 0)
                .map_err(|e| format!("无法读取原始音频格式: {e}"))?;
            (
                mt.GetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND).ok(),
                mt.GetUINT32(&MF_MT_AUDIO_NUM_CHANNELS).ok(),
            )
        };

        let attempts = [
            make_output_type(MFAudioFormat_Float, native_sr, native_ch, None)?,
            make_output_type(MFAudioFormat_Float, native_sr, Some(2), None)?,
            make_output_type(MFAudioFormat_Float, None, None, None)?,
            make_output_type(MFAudioFormat_PCM, native_sr, native_ch, Some(16))?,
            make_output_type(MFAudioFormat_PCM, native_sr, Some(2), Some(16))?,
            make_output_type(MFAudioFormat_PCM, None, None, Some(16))?,
        ];

        let mut negotiated = false;
        let mut last_err = String::new();
        for mt in attempts {
            match unsafe { reader.SetCurrentMediaType(FIRST_AUDIO, None, &mt) } {
                Ok(()) => {
                    negotiated = true;
                    break;
                }
                Err(e) => {
                    last_err = e.to_string();
                }
            }
        }
        if !negotiated {
            return Err(format!("未找到可用的杜比/系统音频解码格式: {last_err}"));
        }

        let current_mt = unsafe { reader.GetCurrentMediaType(FIRST_AUDIO) }
            .map_err(|e| format!("无法获取输出音频格式: {e}"))?;
        let (sample_rate, raw_channels, layout, bit_depth, sample_kind) =
            inspect_current_type(&current_mt)?;

        let duration_sec = unsafe {
            match reader.GetPresentationAttribute(ALL_STREAMS, &MF_PD_DURATION) {
                Ok(mut pv) => {
                    let hns = PropVariantToUInt64(&pv).unwrap_or(0);
                    let _ = PropVariantClear(&mut pv);
                    hns as f64 / 10_000_000.0
                }
                Err(_) => 0.0,
            }
        };

        let (decode_mode, decoder_name) = probe_decoder_info(&reader);

        Ok(Self {
            reader: Some(reader),
            sample_rate,
            raw_channels,
            layout,
            bit_depth,
            duration_sec,
            decode_mode,
            decoder_name,
            sample_kind,
            _mf: mf,
            _com: com,
        })
    }

    pub fn seek(&mut self, seconds: f64) -> Result<(), String> {
        let reader = self.reader.as_ref().ok_or("解码器已关闭")?;
        let hns = (seconds.max(0.0) * 10_000_000.0).round() as i64;
        let mut pv = PROPVARIANT {
            Anonymous: PROPVARIANT_0 {
                Anonymous: ManuallyDrop::new(PROPVARIANT_0_0 {
                    vt: VT_I8,
                    wReserved1: 0,
                    wReserved2: 0,
                    wReserved3: 0,
                    Anonymous: PROPVARIANT_0_0_0 { hVal: hns },
                }),
            },
        };
        let res = unsafe { reader.SetCurrentPosition(&GUID::zeroed(), &pv) };
        unsafe {
            let _ = PropVariantClear(&mut pv);
        }
        res.map_err(|e| format!("定位失败: {e}"))
    }

    pub fn decode_next(&mut self, out: &mut Vec<f64>) -> Result<bool, String> {
        let reader = self.reader.as_ref().ok_or("解码器已关闭")?;
        out.clear();

        loop {
            let mut flags = 0u32;
            let mut sample: Option<IMFSample> = None;
            unsafe {
                reader
                    .ReadSample(
                        FIRST_AUDIO,
                        0,
                        None,
                        Some(&mut flags),
                        None,
                        Some(&mut sample),
                    )
                    .map_err(|e| format!("系统音频解码失败: {e}"))?;
            }

            if (flags & MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED.0 as u32) != 0 {
                if let Ok(mt) = unsafe { reader.GetCurrentMediaType(FIRST_AUDIO) } {
                    if let Ok((sr, ch, layout, bits, kind)) = inspect_current_type(&mt) {
                        if sr != self.sample_rate {
                            return Err("音频采样率发生变化，请重新播放".into());
                        }
                        self.raw_channels = ch;
                        self.layout = layout;
                        self.bit_depth = bits;
                        self.sample_kind = kind;
                    }
                }
            }

            if (flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32) != 0 {
                return Ok(false);
            }

            let Some(sample) = sample else {
                continue;
            };

            let buffer: IMFMediaBuffer = unsafe { sample.ConvertToContiguousBuffer() }
                .map_err(|e| format!("无法读取音频缓冲区: {e}"))?;
            let mut ptr = std::ptr::null_mut();
            let mut cur_len = 0u32;
            unsafe {
                buffer
                    .Lock(&mut ptr, None, Some(&mut cur_len))
                    .map_err(|e| format!("无法锁定音频缓冲区: {e}"))?;
            }

            let read_result = if cur_len > 0 && !ptr.is_null() {
                let bytes = unsafe { std::slice::from_raw_parts(ptr, cur_len as usize) };
                match self.sample_kind {
                    SampleKind::F32 => {
                        out.reserve(bytes.len() / 4);
                        for chunk in bytes.chunks_exact(4) {
                            let s = f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
                            out.push(if s.is_finite() { s as f64 } else { 0.0 });
                        }
                    }
                    SampleKind::PcmI16 => {
                        out.reserve(bytes.len() / 2);
                        for chunk in bytes.chunks_exact(2) {
                            let s = i16::from_le_bytes([chunk[0], chunk[1]]);
                            out.push(s as f64 / 32768.0);
                        }
                    }
                    SampleKind::PcmI24 => {
                        out.reserve(bytes.len() / 3);
                        for chunk in bytes.chunks_exact(3) {
                            let raw = ((chunk[0] as i32)
                                | ((chunk[1] as i32) << 8)
                                | ((chunk[2] as i32) << 16))
                                << 8
                                >> 8;
                            out.push(raw as f64 / 8388608.0);
                        }
                    }
                    SampleKind::PcmI32 => {
                        out.reserve(bytes.len() / 4);
                        for chunk in bytes.chunks_exact(4) {
                            let s = i32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
                            out.push(s as f64 / 2147483648.0);
                        }
                    }
                }
                !out.is_empty()
            } else {
                false
            };

            unsafe {
                let _ = buffer.Unlock();
            }

            if read_result {
                return Ok(true);
            }
        }
    }
}
