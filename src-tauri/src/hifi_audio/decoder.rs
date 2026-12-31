use super::mf_decoder::MfTrack;
use super::output::StreamFormat;
use super::stream::{start_http_stream, StreamHandle};
use super::HifiPlayRequest;
use crate::hifi_dsp::{
    pack_f64_sample, AudioFxMode, FxProcessor, PackFormat, ParametricEq, SoftLimiter,
    SpectrumAnalyzer,
};
use std::fs::File;
use std::io;
use std::path::Path;
use symphonia::core::audio::{Channels, Layout, SampleBuffer, SignalSpec};
use symphonia::core::codecs::{CodecType, Decoder, DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::{FormatOptions, FormatReader, SeekMode, SeekTo};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::core::units::{Time, TimeBase};

struct SymphoniaTrack {
    format: Box<dyn FormatReader>,
    decoder: Box<dyn Decoder>,
    audio_track_id: u32,
    time_base: Option<TimeBase>,
    samples: SampleBuffer<f64>,
    _stream_handle: Option<StreamHandle>,
}

enum TrackBackend {
    Symphonia(SymphoniaTrack),
    MediaFoundation(MfTrack),
}

pub(super) struct DecodedTrack {
    pub track_id_str: String,
    backend: TrackBackend,
    pub sample_rate: u32,
    pub channels: usize,
    pub bit_depth: u16,
    pub codec: CodecType,
    lossless_pcm: bool,
    pub duration_sec: f64,
    mf_samples: Vec<f64>,
    sample_pos: usize,
    layout: Channels,
    eof: bool,
    pub decode_error: Option<String>,
    frames_played: u64,
}

impl DecodedTrack {
    pub(super) fn open_symphonia(
        client: reqwest::Client,
        source: &str,
        is_local: bool,
        track_id_str: String,
        prefetch: u64,
    ) -> Result<Self, String> {
        let mut hint = Hint::new();
        let (mss, stream_handle): (MediaSourceStream, Option<StreamHandle>) = if is_local {
            let path = Path::new(source);
            if crate::ncm_file::is_ncm_path(path) {
                let reader = crate::ncm_file::NcmReader::open(path)
                    .map_err(|e| format!("无法解密 NCM 文件: {e}"))?;
                hint.with_extension(reader.format_ext());
                (
                    MediaSourceStream::new(Box::new(reader), Default::default()),
                    None,
                )
            } else {
                if let Some(ext) = path.extension().and_then(|s| s.to_str()) {
                    hint.with_extension(ext);
                }
                let file = File::open(path).map_err(|e| format!("无法打开本地文件: {e}"))?;
                (
                    MediaSourceStream::new(Box::new(file), Default::default()),
                    None,
                )
            }
        } else {
            let parsed = url::Url::parse(source).map_err(|_| "无效的音频地址".to_string())?;
            if !matches!(parsed.scheme(), "http" | "https") {
                return Err("不支持的音频协议".into());
            }
            if let Some(ext) = Path::new(parsed.path())
                .extension()
                .and_then(|s| s.to_str())
            {
                hint.with_extension(ext);
            }
            let (grow, handle) = start_http_stream(client, source.to_string(), prefetch)?;
            (
                MediaSourceStream::new(Box::new(grow), Default::default()),
                Some(handle),
            )
        };

        let probed = symphonia::default::get_probe()
            .format(
                &hint,
                mss,
                &FormatOptions::default(),
                &MetadataOptions::default(),
            )
            .map_err(|e| format!("无法解析音频格式: {e}"))?;

        let format = probed.format;
        let track = format
            .tracks()
            .iter()
            .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
            .ok_or_else(|| "未找到可用音轨".to_string())?;
        let audio_track_id = track.id;
        let cp = track.codec_params.clone();
        let sample_rate = cp.sample_rate.filter(|&v| v > 0).ok_or("无法识别采样率")?;
        let layout = cp
            .channels
            .filter(|c| !c.is_empty())
            .unwrap_or(Layout::Stereo.into_channels());
        let channels = layout.count().min(2);
        let bit_depth = cp.bits_per_sample.filter(|&bits| bits <= 64).unwrap_or(0) as u16;
        let time_base = cp.time_base;
        let duration_sec = match (cp.n_frames, cp.sample_rate) {
            (Some(frames), Some(sr)) if sr > 0 => frames as f64 / sr as f64,
            _ => 0.0,
        };

        let decoder = symphonia::default::get_codecs()
            .make(&cp, &DecoderOptions::default())
            .map_err(|e| format!("无法创建解码器: {e}"))?;

        Ok(Self {
            track_id_str,
            backend: TrackBackend::Symphonia(SymphoniaTrack {
                format,
                decoder,
                audio_track_id,
                time_base,
                samples: SampleBuffer::new(0, SignalSpec::new(sample_rate, layout)),
                _stream_handle: stream_handle,
            }),
            sample_rate,
            channels,
            bit_depth,
            codec: cp.codec,
            lossless_pcm: is_integer_lossless(&cp),
            duration_sec,
            mf_samples: Vec::new(),
            sample_pos: 0,
            layout,
            eof: false,
            decode_error: None,
            frames_played: 0,
        })
    }

    pub fn open(
        client: reqwest::Client,
        source: &str,
        is_local: bool,
        track_id_str: String,
    ) -> Result<Self, String> {
        let sym_err =
            match Self::open_symphonia(client, source, is_local, track_id_str.clone(), 96 * 1024) {
                Ok(track) => return Ok(track),
                Err(err) => err,
            };

        let mf_err = match MfTrack::open(source) {
            Ok(mf) => {
                let sample_rate = mf.sample_rate;
                let layout = mf.layout;
                let channels = (mf.raw_channels as usize).clamp(1, 2);
                let bit_depth = mf.bit_depth;
                let duration_sec = mf.duration_sec;

                return Ok(Self {
                    track_id_str,
                    backend: TrackBackend::MediaFoundation(mf),
                    sample_rate,
                    channels,
                    bit_depth,
                    codec: CODEC_TYPE_NULL,
                    lossless_pcm: false,
                    duration_sec,
                    mf_samples: Vec::new(),
                    sample_pos: 0,
                    layout,
                    eof: false,
                    decode_error: None,
                    frames_played: 0,
                });
            }
            Err(err) => err,
        };

        Err(format!("{sym_err}；系统解码失败: {mf_err}"))
    }

    fn samples_len(&self) -> usize {
        match &self.backend {
            TrackBackend::Symphonia(s) => s.samples.len(),
            TrackBackend::MediaFoundation(_) => self.mf_samples.len(),
        }
    }

    pub fn samples_slice(&self) -> &[f64] {
        match &self.backend {
            TrackBackend::Symphonia(s) => s.samples.samples(),
            TrackBackend::MediaFoundation(_) => &self.mf_samples,
        }
    }

    pub fn decoded_channels(&self) -> usize {
        self.layout.count()
    }

    pub fn decode_info(&self) -> (&'static str, String) {
        match &self.backend {
            TrackBackend::Symphonia(_) => ("software", "Symphonia".to_string()),
            TrackBackend::MediaFoundation(mf) => (mf.decode_mode, mf.decoder_name.clone()),
        }
    }

    pub fn bit_perfect(&self, out: &StreamFormat, requested: bool, volume: f64) -> bool {
        requested
            && volume == 1.0
            && self.lossless_pcm
            && out.exclusive
            && out.pack_fmt != PackFormat::F32
            && out.channels == self.channels
            && out.sample_rate == self.sample_rate
            && out.valid_bits >= self.bit_depth
    }

    pub fn seek(&mut self, seconds: f64) -> Result<(), String> {
        let safe = seconds.max(0.0);
        let clamped = if self.duration_sec > 0.0 {
            safe.min((self.duration_sec - 0.1).max(0.0))
        } else {
            safe
        };
        match &mut self.backend {
            TrackBackend::Symphonia(s) => {
                let seeked = s.format.seek(
                    SeekMode::Accurate,
                    SeekTo::Time {
                        time: Time::from(clamped),
                        track_id: Some(s.audio_track_id),
                    },
                );
                if let Ok(res) = seeked {
                    s.decoder.reset();
                    s.samples.clear();
                    self.sample_pos = 0;
                    self.eof = false;
                    self.decode_error = None;
                    if let Some(tb) = s.time_base {
                        let t = tb.calc_time(res.actual_ts);
                        self.frames_played =
                            ((t.seconds as f64 + t.frac) * self.sample_rate as f64) as u64;
                    } else {
                        self.frames_played = (clamped * self.sample_rate as f64) as u64;
                    }
                    return Ok(());
                }
                Err("定位失败".into())
            }
            TrackBackend::MediaFoundation(mf) => {
                mf.seek(clamped)?;
                self.mf_samples.clear();
                self.sample_pos = 0;
                self.eof = false;
                self.decode_error = None;
                self.frames_played = (clamped * self.sample_rate as f64) as u64;
                Ok(())
            }
        }
    }

    pub fn position_sec(&self) -> f64 {
        if self.sample_rate == 0 {
            return 0.0;
        }
        self.frames_played as f64 / self.sample_rate as f64
    }

    pub fn decode_next_packet(&mut self) -> bool {
        if self.eof {
            return false;
        }
        match &mut self.backend {
            TrackBackend::Symphonia(s) => loop {
                let packet = match s.format.next_packet() {
                    Ok(p) => p,
                    Err(SymphoniaError::IoError(e)) if e.kind() == io::ErrorKind::UnexpectedEof => {
                        self.eof = true;
                        return false;
                    }
                    Err(SymphoniaError::ResetRequired) => {
                        s.decoder.reset();
                        continue;
                    }
                    Err(err) => {
                        self.decode_error = Some(format!("读取音频失败：{err}"));
                        self.eof = true;
                        return false;
                    }
                };
                if packet.track_id() != s.audio_track_id {
                    continue;
                }
                match s.decoder.decode(&packet) {
                    Ok(decoded) => {
                        let spec = *decoded.spec();
                        if decoded.frames() == 0 || spec.channels.is_empty() {
                            continue;
                        }
                        if spec.rate != self.sample_rate {
                            self.decode_error = Some("音频采样率发生变化，请重新播放".into());
                            self.eof = true;
                            return false;
                        }
                        self.lossless_pcm &= spec.channels == self.layout;
                        self.layout = spec.channels;
                        if s.samples.capacity() < decoded.frames() * self.layout.count() {
                            s.samples = SampleBuffer::new(decoded.capacity() as u64, spec);
                        }
                        s.samples.copy_interleaved_ref(decoded);
                        self.sample_pos = 0;
                        return true;
                    }
                    Err(err) => {
                        self.decode_error = Some(format!("解码音频失败：{err}"));
                        self.eof = true;
                        return false;
                    }
                }
            },
            TrackBackend::MediaFoundation(mf) => match mf.decode_next(&mut self.mf_samples) {
                Ok(true) => {
                    self.layout = mf.layout;
                    self.sample_pos = 0;
                    true
                }
                Ok(false) => {
                    self.eof = true;
                    false
                }
                Err(err) => {
                    self.decode_error = Some(err);
                    self.eof = true;
                    false
                }
            },
        }
    }
}

fn is_integer_lossless(cp: &symphonia::core::codecs::CodecParameters) -> bool {
    use symphonia::core::codecs::*;
    cp.channels.is_some_and(|c| matches!(c.count(), 1 | 2))
        && matches!(cp.bits_per_sample, Some(1..=32))
        && matches!(cp.sample_rate, Some(1..))
        && matches!(
            cp.codec,
            CODEC_TYPE_FLAC
                | CODEC_TYPE_ALAC
                | CODEC_TYPE_PCM_U8
                | CODEC_TYPE_PCM_S8
                | CODEC_TYPE_PCM_S16LE
                | CODEC_TYPE_PCM_S16BE
                | CODEC_TYPE_PCM_S24LE
                | CODEC_TYPE_PCM_S24BE
                | CODEC_TYPE_PCM_S32LE
                | CODEC_TYPE_PCM_S32BE
                | CODEC_TYPE_PCM_U16LE
                | CODEC_TYPE_PCM_U16BE
                | CODEC_TYPE_PCM_U24LE
                | CODEC_TYPE_PCM_U24BE
                | CODEC_TYPE_PCM_U32LE
                | CODEC_TYPE_PCM_U32BE
        )
}

fn downmix(layout: Channels, samples: &[f64]) -> [f64; 2] {
    use std::f64::consts::FRAC_1_SQRT_2 as K;
    let mut mix = [0.0; 2];
    for (channel, &sample) in layout.iter().zip(samples) {
        let gains = match channel {
            Channels::FRONT_LEFT => [1.0, 0.0],
            Channels::FRONT_RIGHT => [0.0, 1.0],
            Channels::REAR_LEFT | Channels::SIDE_LEFT => [K, 0.0],
            Channels::REAR_RIGHT | Channels::SIDE_RIGHT => [0.0, K],
            Channels::LFE1 | Channels::LFE2 => [0.0, 0.0],
            _ => [K, K],
        };
        mix[0] += sample * gains[0];
        mix[1] += sample * gains[1];
    }
    mix.map(|v| {
        let a = v.abs();
        if a <= 0.92 {
            v
        } else {
            v.signum() * (0.92 + 0.08 * ((a - 0.92) / 0.08).tanh())
        }
    })
}

pub(super) struct Renderer {
    pub peq: ParametricEq,
    pub fx: FxProcessor,
    pub analyzer: SpectrumAnalyzer,
    limiter: SoftLimiter,
}

impl Renderer {
    pub fn new() -> Self {
        Self {
            peq: ParametricEq::new(48000., 2),
            fx: FxProcessor::new(48000., 2),
            analyzer: SpectrumAnalyzer::new(),
            limiter: SoftLimiter::new(),
        }
    }

    pub fn reset(&mut self) {
        self.peq.reset();
        self.fx.reset();
        self.analyzer.reset();
        self.limiter.reset();
    }

    pub fn append(
        &mut self,
        track: &mut DecodedTrack,
        out: &StreamFormat,
        prefs: &HifiPlayRequest,
        frames_needed: usize,
        raw_out: &mut Vec<u8>,
    ) -> usize {
        let fx_mode = AudioFxMode::parse(&prefs.fx_mode);
        let fx_reverb = prefs
            .fx_reverb
            .unwrap_or(fx_mode == AudioFxMode::SlowedReverb);
        let fx_active = fx_mode.is_active() || fx_reverb;
        let use_bit_perfect = track.bit_perfect(out, prefs.bit_perfect, prefs.volume) && !fx_active;
        let frame_tmp = &mut [0.0; 2][..out.channels];
        raw_out.reserve(frames_needed * out.block_align);
        for written in 0..frames_needed {
            let stereo_opt = if !use_bit_perfect && fx_active {
                self.fx.next_frame(|| pull_stereo_frame(track))
            } else {
                pull_stereo_frame(track)
            };
            let Some(raw_stereo) = stereo_opt else {
                return written;
            };
            for (ch, dest) in frame_tmp.iter_mut().enumerate() {
                let sample = raw_stereo[ch.min(1)];
                let sample = if sample.is_finite() { sample } else { 0.0 };
                *dest = if !use_bit_perfect && prefs.eq_enabled {
                    self.peq.process_sample(ch, sample)
                } else {
                    sample
                };
            }
            self.limiter
                .process_frame(frame_tmp, !use_bit_perfect && prefs.loudness_normalize);
            let mut sum = 0.0;
            for &sample in frame_tmp.iter() {
                let scaled = sample * prefs.volume;
                pack_f64_sample(scaled, out.pack_fmt, raw_out);
                sum += scaled;
            }
            self.analyzer.push_mono((sum / out.channels as f64) as f32);
        }
        frames_needed
    }
}

fn pull_stereo_frame(track: &mut DecodedTrack) -> Option<[f64; 2]> {
    if track.sample_pos >= track.samples_len() && !track.decode_next_packet() {
        return None;
    }
    let start = track.sample_pos;
    track.sample_pos += track.layout.count();
    let src = &track.samples_slice()[start..track.sample_pos];
    let out = if src.len() > 2 {
        downmix(track.layout, src)
    } else {
        let l = src.first().copied().unwrap_or(0.0);
        let r = src.get(1).copied().unwrap_or(l);
        [
            if l.is_finite() { l } else { 0.0 },
            if r.is_finite() { r } else { 0.0 },
        ]
    };
    track.frames_played += 1;
    Some(out)
}

#[cfg(test)]
mod pcm_tests {
    use super::*;
    use symphonia::core::codecs::*;

    #[test]
    fn direct_playback_respects_mute_and_appends_without_padding() {
        let mut wav = b"RIFF0\0\0\0WAVEfmt \x10\0\0\0\x01\0\x02\0\x44\xac\0\0\x10\xb1\x02\0\x04\0\x10\0data\x0c\0\0\0".to_vec();
        for _ in 0..3 {
            wav.extend_from_slice(&[0, 64, 0, 192]);
        }
        let path =
            std::env::temp_dir().join(format!("ctunes-test-{:032x}.wav", rand::random::<u128>()));
        std::fs::write(&path, wav).unwrap();
        let mut track = DecodedTrack::open(
            reqwest::Client::new(),
            path.to_str().unwrap(),
            true,
            "test".into(),
        )
        .unwrap();
        let mut out = StreamFormat {
            exclusive: true,
            sample_rate: 44100,
            channels: 2,
            valid_bits: 16,
            pack_fmt: PackFormat::I16,
            block_align: 4,
        };
        let mut renderer = Renderer::new();
        let mut raw = Vec::new();
        for volume in [1.0, 0.5, 0.0] {
            let prefs = HifiPlayRequest {
                bit_perfect: true,
                volume,
                ..Default::default()
            };
            assert_eq!(track.bit_perfect(&out, true, volume), volume == 1.0);
            assert_eq!(renderer.append(&mut track, &out, &prefs, 1, &mut raw), 1);
        }
        out.exclusive = false;
        assert!(!track.bit_perfect(&out, true, 1.0));
        assert_eq!(
            renderer.append(&mut track, &out, &Default::default(), 32, &mut raw),
            0
        );
        drop(track);
        std::fs::remove_file(path).unwrap();
        assert_eq!(raw, [0, 64, 0, 192, 0, 32, 0, 224, 0, 0, 0, 0]);
    }

    #[test]
    fn direct_requires_known_lossless_source_and_unmodified_layout() {
        let mut cp = CodecParameters::new();
        cp.with_channels(Layout::Stereo.into_channels())
            .with_sample_rate(44100)
            .for_codec(CODEC_TYPE_FLAC);
        assert!(!is_integer_lossless(&cp));
        cp.with_bits_per_sample(24);
        assert!(is_integer_lossless(&cp));
        for codec in [CODEC_TYPE_PCM_F32LE, CODEC_TYPE_PCM_F64LE, CODEC_TYPE_MP3] {
            assert!(!is_integer_lossless(cp.for_codec(codec)));
        }
        cp.for_codec(CODEC_TYPE_PCM_S24LE);
        assert!(is_integer_lossless(&cp));
        cp.with_channels(Layout::FivePointOne.into_channels());
        assert!(!is_integer_lossless(&cp));
    }

    #[test]
    fn surround_fold_preserves_center_and_headroom() {
        let layout = Layout::FivePointOne.into_channels();
        let [fl, fr] = downmix(layout, &[0.5, 0., 0., 0., 0., 0.]);
        assert!((fl - 0.5).abs() < 1e-9 && fr == 0.0);
        let [l, r] = downmix(layout, &[0., 0., 1., 0., 0., 0.]);
        assert!((l - std::f64::consts::FRAC_1_SQRT_2).abs() < 1e-9 && l == r);
        assert!(downmix(layout, &[1.; 6])
            .iter()
            .all(|&s| s > 0.92 && s <= 1.0));
        assert!(downmix(layout, &[-1.; 6])
            .iter()
            .all(|&s| s < -0.92 && s >= -1.0));
    }
}
