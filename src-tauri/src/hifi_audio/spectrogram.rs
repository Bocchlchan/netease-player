use super::{audio_client, decoder::DecodedTrack};
use crate::config::AppState;
use base64::{engine::general_purpose::STANDARD, Engine};
use rustfft::{num_complex::Complex, FftPlanner};
use serde::Serialize;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, Instant};
use symphonia::core::codecs::{CODEC_TYPE_ALAC, CODEC_TYPE_FLAC};
use tauri::{ipc::Channel, AppHandle, State};

const SIZE: usize = 8192;
const HOP: usize = SIZE / 2;
const ROWS: usize = 512;
const MAX_COLUMNS: usize = 1024;
const BAND_HZ: f64 = 250.0;

static ACTIVE: Mutex<Option<(String, Arc<AtomicBool>)>> = Mutex::new(None);

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum Verdict {
    Genuine,
    Fake,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SpectrumFormat {
    sample_rate: u32,
    bit_depth: u16,
    channels: usize,
    codec: String,
}

#[derive(Serialize)]
struct SpectrumImage {
    seconds: f64,
    rows: usize,
    columns: usize,
    pixels: String,
}

impl SpectrumImage {
    fn new(columns: &[[u8; ROWS]], seconds: f64, limit: usize) -> Self {
        let stride = columns.len().div_ceil(limit).max(1);
        let mut pixels = Vec::with_capacity(columns.len().div_ceil(stride) * ROWS);
        for group in columns.chunks(stride) {
            let mut peak = group[0];
            for column in &group[1..] {
                for (dst, &value) in peak.iter_mut().zip(column) {
                    *dst = (*dst).max(value);
                }
            }
            pixels.extend(peak);
        }
        Self {
            seconds,
            rows: ROWS,
            columns: pixels.len() / ROWS,
            pixels: STANDARD.encode(&pixels),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum EdgeKind {
    Cutoff,
    Gap,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SpectralEdge {
    hz: u32,
    kind: EdgeKind,
    matching_blocks: usize,
    active_blocks: usize,
}

#[derive(Serialize)]
pub struct TrackSpectrogram {
    #[serde(flatten)]
    format: SpectrumFormat,
    #[serde(flatten)]
    image: SpectrumImage,
    edge: Option<SpectralEdge>,
    verdict: Verdict,
}

#[derive(Serialize)]
pub struct SpectrogramProgress {
    #[serde(flatten)]
    format: SpectrumFormat,
    #[serde(flatten)]
    image: SpectrumImage,
    duration: f64,
    edge: Option<SpectralEdge>,
    verdict: Option<Verdict>,
}

#[tauri::command]
pub async fn hifi_analyze_track(
    app: AppHandle,
    state: State<'_, AppState>,
    source: String,
    is_local: bool,
    job: String,
    progress: Channel<SpectrogramProgress>,
) -> Result<TrackSpectrogram, String> {
    let client = audio_client(&app, &state, is_local, &source)?;
    let stop = Arc::new(AtomicBool::new(false));
    if let Some((_, previous)) = ACTIVE.lock().unwrap().replace((job.clone(), stop.clone())) {
        previous.store(true, Ordering::Relaxed);
    }
    let result = tauri::async_runtime::spawn_blocking(move || {
        let track = DecodedTrack::open_symphonia(client, &source, is_local, String::new(), 1)?;
        analyze(track, &stop, |preview| {
            let _ = progress.send(preview);
        })
    })
    .await;
    let mut active = ACTIVE.lock().unwrap();
    if active.as_ref().is_some_and(|(id, _)| id == &job) {
        active.take();
    }
    result.map_err(|e| format!("声谱图分析中断：{e}"))?
}

#[tauri::command]
pub fn hifi_cancel_analysis(job: String) {
    if let Some((id, stop)) = ACTIVE.lock().unwrap().as_ref() {
        if id == &job {
            stop.store(true, Ordering::Relaxed);
        }
    }
}

struct SpectralEvidence {
    edges: Vec<[usize; 2]>,
    block_edges: Vec<[usize; 2]>,
    active_blocks: usize,
    wide_blocks: usize,
    block_active: usize,
    block_wide: usize,
}

impl SpectralEvidence {
    fn new(bands: usize) -> Self {
        Self {
            edges: vec![[0; 2]; bands],
            block_edges: vec![[0; 2]; bands],
            active_blocks: 0,
            wide_blocks: 0,
            block_active: 0,
            block_wide: 0,
        }
    }

    fn observe(&mut self, bands: &[f64], upper: &[f64], scale: f64, wide_start: usize) {
        if upper[0] * scale <= 1e-7 {
            return;
        }
        self.block_active += 1;
        let floor = (upper[0] * 1e-5).max(1e-9 / scale);
        let broadband = |band: &[f64]| {
            band.windows(3)
                .any(|width| width.iter().all(|&power| power > floor))
        };
        self.block_wide += usize::from(bands.get(wide_start..).is_some_and(broadband));

        for i in 56..bands.len().saturating_sub(7) {
            let hz = i as f64 * BAND_HZ;
            if hz > 24500.0
                && !(30750.0..=32500.0).contains(&hz)
                && !(42500.0..=48500.0).contains(&hz)
            {
                continue;
            }
            let before = bands[i - 4..i - 1]
                .iter()
                .copied()
                .fold(f64::INFINITY, f64::min);
            if before <= floor {
                continue;
            }
            let after = bands[i + 1..i + 4].iter().copied().fold(0.0_f64, f64::max);
            if before <= after * 100.0 {
                continue;
            }
            if before > upper[i + 4] * 316.0 {
                self.block_edges[i][0] += 1;
            } else if [
                16000.0, 20000.0, 22050.0, 24000.0, 32000.0, 44100.0, 48000.0,
            ]
            .iter()
            .any(|boundary| (hz - boundary).abs() <= 500.0)
                && upper[i + 4] > after * 100.0
                && broadband(&bands[i + 4..])
            {
                self.block_edges[i][1] += 1;
            }
        }
    }

    fn finish_block(&mut self) {
        if self.block_active >= 3 {
            self.active_blocks += 1;
            self.wide_blocks +=
                usize::from(self.block_wide >= 2 && self.block_wide * 5 >= self.block_active);
            for (total, block) in self.edges.iter_mut().zip(&self.block_edges) {
                for kind in 0..2 {
                    total[kind] +=
                        usize::from(block[kind] >= 3 && block[kind] * 2 >= self.block_active);
                }
            }
        }
        self.block_active = 0;
        self.block_wide = 0;
        self.block_edges.fill([0; 2]);
    }

    fn edge(&self) -> Option<SpectralEdge> {
        self.edges
            .iter()
            .enumerate()
            .flat_map(|(band, counts)| {
                [
                    (band, EdgeKind::Cutoff, counts[0]),
                    (band, EdgeKind::Gap, counts[1]),
                ]
            })
            .filter(|&(_, kind, count)| {
                count >= 2
                    && match kind {
                        EdgeKind::Cutoff => count * 5 >= self.active_blocks * 3,
                        EdgeKind::Gap => count >= 4 && count * 10 >= self.active_blocks * 7,
                    }
            })
            .max_by_key(|&(_, kind, count)| (count, kind == EdgeKind::Cutoff))
            .map(|(band, kind, count)| SpectralEdge {
                hz: (band as f64 * BAND_HZ) as u32,
                kind,
                matching_blocks: count,
                active_blocks: self.active_blocks,
            })
    }

    fn verdict(
        &self,
        lossless: bool,
        sample_rate: u32,
        bit_depth: u16,
        edge: Option<&SpectralEdge>,
    ) -> Verdict {
        if meets_format(lossless, sample_rate, bit_depth)
            && edge.is_none()
            && self.wide_blocks >= 2
            && self.wide_blocks * 4 >= self.active_blocks
        {
            Verdict::Genuine
        } else {
            Verdict::Fake
        }
    }
}

fn meets_format(lossless: bool, sample_rate: u32, bit_depth: u16) -> bool {
    lossless && sample_rate >= 44100 && (bit_depth == 0 || bit_depth >= 16)
}

fn analyze(
    mut track: DecodedTrack,
    stop: &AtomicBool,
    mut progress: impl FnMut(SpectrogramProgress),
) -> Result<TrackSpectrogram, String> {
    if stop.load(Ordering::Relaxed) || !track.decode_next_packet() {
        return Err(track
            .decode_error
            .unwrap_or_else(|| "没有可分析的音频".into()));
    }

    let channels = track.decoded_channels();
    let samples_per_second = channels as f64 * f64::from(track.sample_rate);
    let hz_per_bin = f64::from(track.sample_rate) / SIZE as f64;
    let nyquist = f64::from(track.sample_rate) / 2.0;
    let band_count = (nyquist / BAND_HZ).floor() as usize;
    let wide_start = if track.sample_rate > 48000 { 96 } else { 70 };
    let windows_per_block = (f64::from(track.sample_rate) / (2 * HOP) as f64)
        .round()
        .max(3.0) as usize;
    let codec_name = symphonia::default::get_codecs()
        .get_codec(track.codec)
        .map_or("", |desc| desc.short_name);
    let linear_pcm =
        codec_name.starts_with("pcm_") && !matches!(codec_name, "pcm_alaw" | "pcm_mulaw");
    let lossless = linear_pcm || matches!(track.codec, CODEC_TYPE_FLAC | CODEC_TYPE_ALAC);
    let format = SpectrumFormat {
        sample_rate: track.sample_rate,
        bit_depth: if lossless { track.bit_depth } else { 0 },
        channels,
        codec: if linear_pcm {
            "PCM".into()
        } else {
            codec_name.to_uppercase()
        },
    };
    let window: Vec<_> = (0..SIZE)
        .map(|i| {
            let angle = std::f64::consts::TAU * i as f64 / SIZE as f64;
            0.35875 - 0.48829 * angle.cos() + 0.14128 * (2.0 * angle).cos()
                - 0.01168 * (3.0 * angle).cos()
        })
        .collect();
    let scale = (2.0 / window.iter().sum::<f64>()).powi(2);
    let fft = FftPlanner::new().plan_fft_forward(SIZE);
    let mut scratch = vec![Complex::default(); fft.get_inplace_scratch_len()];
    let mut bins = vec![Complex::default(); SIZE];
    let mut powers = vec![0.0_f64; SIZE / 2 + 1];
    let mut bands = vec![0.0_f64; band_count];
    let mut upper = vec![0.0_f64; band_count + 1];
    let mut evidence = SpectralEvidence::new(band_count);
    let mut pcm = vec![0.0; SIZE * channels];
    let mut used = 0;
    let mut samples_read = 0;
    let mut windows = 0;
    let mut stride = 1;
    let mut columns = Vec::<[u8; ROWS]>::new();

    let mut inspect = |pcm: &[f64],
                       windows: usize,
                       columns: &mut Vec<[u8; ROWS]>,
                       evidence: &mut SpectralEvidence| {
        powers.fill(0.0);
        for channel in 0..channels {
            for (i, bin) in bins.iter_mut().enumerate() {
                let sample = pcm[i * channels + channel];
                *bin = Complex::new(
                    if sample.is_finite() {
                        sample * window[i]
                    } else {
                        0.0
                    },
                    0.0,
                );
            }
            fft.process_with_scratch(&mut bins, &mut scratch);
            for (power, bin) in powers.iter_mut().zip(&bins) {
                *power = power.max(bin.norm_sqr());
            }
        }

        if windows % stride == 0 && columns.len() == MAX_COLUMNS {
            for i in 0..MAX_COLUMNS / 2 {
                let right = columns[2 * i + 1];
                let left = columns[2 * i];
                columns[i] = std::array::from_fn(|row| left[row].max(right[row]));
            }
            columns.truncate(MAX_COLUMNS / 2);
            stride *= 2;
        }
        let column = windows / stride;
        if column == columns.len() {
            columns.push([0; ROWS]);
        }
        bands.fill(0.0);
        let mut image_power = [0.0_f64; ROWS];
        for (i, &power) in powers.iter().enumerate() {
            let row = (i * ROWS / (SIZE / 2)).min(ROWS - 1);
            image_power[row] = image_power[row].max(power);
            let band = (i as f64 * hz_per_bin / BAND_HZ) as usize;
            if band < band_count {
                bands[band] += power;
            }
        }

        for (pixel, power) in columns[column].iter_mut().zip(image_power) {
            let db = 10.0 * (power * scale).log10();
            *pixel = (*pixel).max(((db + 120.0) * (255.0 / 120.0)).clamp(0.0, 255.0) as u8);
        }

        for i in (0..band_count).rev() {
            upper[i] = upper[i + 1].max(bands[i]);
        }
        evidence.observe(&bands, &upper, scale, wide_start);
        if (windows + 1) % windows_per_block == 0 {
            evidence.finish_block();
        }
    };

    let mut last_update = None;
    loop {
        if stop.load(Ordering::Relaxed) {
            return Err("分析已取消".into());
        }
        if track.decoded_channels() != channels {
            return Err("声道布局变化，无法分析整首歌曲".into());
        }
        let mut packet = track.samples_slice();
        samples_read += packet.len();
        while !packet.is_empty() {
            let count = packet.len().min(pcm.len() - used);
            pcm[used..used + count].copy_from_slice(&packet[..count]);
            used += count;
            packet = &packet[count..];
            if used == pcm.len() {
                inspect(&pcm, windows, &mut columns, &mut evidence);
                windows += 1;
                pcm.copy_within(HOP * channels.., 0);
                used = HOP * channels;
            }
        }
        if windows >= 4
            && last_update.is_none_or(|time: Instant| time.elapsed() >= Duration::from_millis(850))
        {
            let edge = evidence.edge().filter(|edge| {
                edge.matching_blocks >= 4 && edge.matching_blocks * 5 >= edge.active_blocks * 4
            });
            let verdict = (edge.is_some()
                || !meets_format(lossless, track.sample_rate, track.bit_depth))
            .then_some(Verdict::Fake);
            progress(SpectrogramProgress {
                format: format.clone(),
                image: SpectrumImage::new(
                    &columns,
                    (windows * HOP + HOP) as f64 / f64::from(track.sample_rate),
                    256,
                ),
                duration: track.duration_sec,
                edge,
                verdict,
            });
            last_update = Some(Instant::now());
        }
        if !track.decode_next_packet() {
            break;
        }
    }
    if let Some(error) = track.decode_error {
        return Err(error);
    }
    if samples_read < SIZE * channels || used > HOP * channels {
        pcm[used..].fill(0.0);
        inspect(&pcm, windows, &mut columns, &mut evidence);
    }

    evidence.finish_block();
    let edge = evidence.edge();
    Ok(TrackSpectrogram {
        format,
        image: SpectrumImage::new(
            &columns,
            samples_read as f64 / samples_per_second,
            MAX_COLUMNS,
        ),
        verdict: evidence.verdict(lossless, track.sample_rate, track.bit_depth, edge.as_ref()),
        edge,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_a_repeated_gap_before_reporting_high_frequency_recovery() {
        let mut evidence = SpectralEvidence::new(192);
        let mut bands = vec![1.0; 192];
        bands[88..100].fill(1e-6);
        let upper = vec![1.0; 193];
        for block in 1..=4 {
            for _ in 0..8 {
                evidence.observe(&bands, &upper, 1.0, 96);
            }
            evidence.finish_block();
            if block < 4 {
                assert!(evidence.edge().is_none());
            }
        }
        let edge = evidence.edge().unwrap();
        assert_eq!(edge.kind, EdgeKind::Gap);
        assert!((21500..=22500).contains(&edge.hz));
        assert_eq!(
            evidence.verdict(true, 96000, 24, Some(&edge)),
            Verdict::Fake
        );
    }

    #[test]
    fn detects_bandwidth_in_phase_inverted_stereo() {
        for (last_tone, expected) in [(88, Verdict::Fake), (136, Verdict::Genuine)] {
            let sample_rate = 96000_u32;
            let period = 384;
            let waveform: Vec<_> = (0..period)
                .map(|i| {
                    let value: f64 = (1..=last_tone)
                        .map(|n| {
                            (std::f64::consts::TAU * n as f64 * i as f64 / period as f64).sin()
                        })
                        .sum();
                    (value * 150.0) as i16
                })
                .collect();
            let size = sample_rate * 4;
            let mut wav = b"RIFF".to_vec();
            wav.extend((36 + size).to_le_bytes());
            wav.extend(b"WAVEfmt \x10\0\0\0\x01\0\x02\0");
            wav.extend(sample_rate.to_le_bytes());
            wav.extend((sample_rate * 4).to_le_bytes());
            wav.extend(b"\x04\0\x10\0data");
            wav.extend(size.to_le_bytes());
            for sample in waveform.iter().cycle().take(sample_rate as usize) {
                wav.extend(sample.to_le_bytes());
                wav.extend((-sample).to_le_bytes());
            }
            let path = std::env::temp_dir().join(format!(
                "ctunes-spectrum-{:032x}.wav",
                rand::random::<u128>()
            ));
            std::fs::write(&path, wav).unwrap();
            let track = DecodedTrack::open(
                reqwest::Client::new(),
                path.to_str().unwrap(),
                true,
                String::new(),
            )
            .unwrap();
            let mut first_preview = None;
            let result = analyze(track, &AtomicBool::new(false), |preview| {
                first_preview.get_or_insert(preview.image.seconds);
            })
            .unwrap();
            assert!(first_preview.is_some_and(|seconds| seconds < 0.5));
            std::fs::remove_file(path).unwrap();
            assert_eq!(
                result.verdict,
                expected,
                "cutoff: {:?}",
                result.edge.as_ref().map(|edge| edge.hz)
            );
            assert_eq!(result.image.seconds, 1.0);
            assert_eq!(
                (
                    result.format.sample_rate,
                    result.format.bit_depth,
                    result.format.channels
                ),
                (96000, 16, 2)
            );
            let image = STANDARD.decode(result.image.pixels).unwrap();
            assert_eq!(image.len(), result.image.rows * result.image.columns);
            assert!(image
                .chunks_exact(ROWS)
                .all(|column| column.iter().any(|&pixel| pixel > 128)));
        }
        let silence = SpectralEvidence::new(192);
        assert_eq!(silence.verdict(false, 48000, 0, None), Verdict::Fake);
        assert_eq!(silence.verdict(true, 96000, 24, None), Verdict::Fake);
    }
}
