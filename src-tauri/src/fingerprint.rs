use aes::Aes128;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use cipher::block_padding::Pkcs7;
use cipher::{BlockEncryptMut, KeyInit};
use flate2::write::ZlibEncoder;
use flate2::Compression;
use rustfft::num_complex::Complex;
use rustfft::FftPlanner;
use std::f64::consts::PI;
use std::io::Write;

type Aes128EcbEnc = ecb::Encryptor<Aes128>;

pub const FINGERPRINT_SAMPLE_RATE: usize = 8000;
const FRAME_LENGTH: usize = 2048;
const HOP_LENGTH: usize = 160;
const LOW_BIN: usize = 25;
const HIGH_BIN: usize = 1024;
const BAND_BINS: usize = HIGH_BIN - LOW_BIN;
const MIN_FRAMES: usize = 10;
const MAGNITUDE_FLOOR: f32 = 0.000_001;
const MASK_BINS: usize = 10;
const MASK_FRAMES: usize = 5;
const MASK_LEVEL: f32 = 2.0;
const MASK_CONTRAST: f32 = 1.0;
const SPREAD_BINS: usize = 30;
const SPREAD_FRAMES: usize = 8;
const CLIENT_VERSION: &str = "hyai_1.2.0_client_1.0.0";
const CIPHER_KEY: &[u8; 16] = b"4B97221F27F02907";

#[derive(Debug, Clone, Copy)]
struct Peak {
    bin: usize,
    frame: usize,
    value: f32,
}

struct Grid {
    frames: usize,
    cells: Vec<f32>,
}

impl Grid {
    fn new(frames: usize) -> Self {
        Self {
            frames,
            cells: vec![0.0; BAND_BINS * frames],
        }
    }

    fn at(&self, bin: usize, frame: usize) -> f32 {
        self.cells[bin * self.frames + frame]
    }

    fn at_mut(&mut self, bin: usize, frame: usize) -> &mut f32 {
        &mut self.cells[bin * self.frames + frame]
    }

    fn exceeded(&self, bin: usize, frame: usize, bin_span: usize, frame_span: usize) -> bool {
        let value = self.at(bin, frame);
        let b0 = bin.saturating_sub(bin_span);
        let b1 = (bin + bin_span + 1).min(BAND_BINS);
        let f0 = frame.saturating_sub(frame_span);
        let f1 = (frame + frame_span + 1).min(self.frames);
        for b in b0..b1 {
            for f in f0..f1 {
                if self.at(b, f) > value {
                    return true;
                }
            }
        }
        false
    }

    fn neighborhood_mean(&self, bin: usize, frame: usize) -> f32 {
        let b0 = bin.saturating_sub(MASK_BINS);
        let b1 = (bin + MASK_BINS + 1).min(BAND_BINS);
        let f0 = frame.saturating_sub(MASK_FRAMES);
        let f1 = (frame + MASK_FRAMES + 1).min(self.frames);
        let mut sum = 0.0f32;
        let mut count = 0u32;
        for b in b0..b1 {
            for f in f0..f1 {
                sum += self.at(b, f);
            }
            count += (f1 - f0) as u32;
        }
        sum / (count as f32)
    }
}

fn log_spectrogram(samples: &[f32], frames: usize) -> Grid {
    let mut planner = FftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(FRAME_LENGTH);
    let window: Vec<f32> = (0..FRAME_LENGTH)
        .map(|n| (0.54 - 0.46 * (2.0 * PI * n as f64 / (FRAME_LENGTH - 1) as f64).cos()) as f32)
        .collect();
    let mut buf = vec![Complex::new(0.0f32, 0.0f32); FRAME_LENGTH];
    let mut grid = Grid::new(frames);
    for frame in 0..frames {
        let chunk = &samples[frame * HOP_LENGTH..frame * HOP_LENGTH + FRAME_LENGTH];
        for n in 0..FRAME_LENGTH {
            buf[n] = Complex::new(chunk[n] * window[n], 0.0);
        }
        fft.process(&mut buf);
        for bin in 0..BAND_BINS {
            let c = buf[bin + LOW_BIN];
            *grid.at_mut(bin, frame) = c.re * c.re + c.im * c.im;
        }
    }
    let mut total = 0.0f64;
    for cell in &mut grid.cells {
        let mag = cell.sqrt().max(MAGNITUDE_FLOOR);
        *cell = mag.ln();
        total += *cell as f64;
    }
    let mean = (total / grid.cells.len() as f64) as f32;
    for cell in &mut grid.cells {
        *cell -= mean;
    }
    grid
}

fn extract_peaks(samples: &[f32]) -> Vec<Peak> {
    if samples.len() < FRAME_LENGTH {
        return Vec::new();
    }
    let frames = (samples.len() - FRAME_LENGTH) / HOP_LENGTH + 1;
    if frames < MIN_FRAMES {
        return Vec::new();
    }
    let grid = log_spectrogram(samples, frames);
    let mut candidates = Vec::new();
    for bin in 0..BAND_BINS {
        let mut frame = 0;
        while frame < frames {
            if grid.exceeded(bin, frame, 1, 1) {
                frame += 1;
                continue;
            }
            candidates.push(Peak {
                bin,
                frame,
                value: grid.at(bin, frame),
            });
            frame += 2;
        }
    }
    let mut peaks = Vec::new();
    for peak in candidates {
        let value = grid.at(peak.bin, peak.frame);
        if value <= 0.0 {
            continue;
        }
        let mean = grid.neighborhood_mean(peak.bin, peak.frame);
        if !(mean > MASK_LEVEL || value - mean > MASK_CONTRAST) {
            continue;
        }
        if grid.exceeded(peak.bin, peak.frame, SPREAD_BINS, SPREAD_FRAMES) {
            continue;
        }
        peaks.push(Peak {
            bin: peak.bin + LOW_BIN,
            frame: peak.frame,
            value: peak.value,
        });
    }
    peaks.sort_by_key(|p| (p.frame, p.bin));
    peaks
}

fn serialize_peaks(peaks: &[Peak], sample_count: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(96 + peaks.len() * 12);
    let put_str = |buf: &mut Vec<u8>, s: &str| {
        buf.extend_from_slice(&(s.len() as u32).to_le_bytes());
        buf.extend_from_slice(s.as_bytes());
    };
    put_str(&mut out, CLIENT_VERSION);
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&0.0f32.to_le_bytes());
    let dur = (sample_count as f32) / (FINGERPRINT_SAMPLE_RATE as f32);
    out.extend_from_slice(&dur.to_le_bytes());
    out.extend_from_slice(b"FPVER");
    put_str(&mut out, CLIENT_VERSION);
    out.extend_from_slice(b"Peak");
    out.extend_from_slice(&(peaks.len() as u32).to_le_bytes());
    for p in peaks {
        out.extend_from_slice(&(p.bin as u32).to_le_bytes());
        out.extend_from_slice(&(p.frame as u32).to_le_bytes());
        out.extend_from_slice(&p.value.to_le_bytes());
    }
    out
}

pub fn encode_audio_fingerprint(samples: &[f32]) -> Result<String, String> {
    let peaks = extract_peaks(samples);
    if peaks.is_empty() {
        return Err("未能提取到有效音频指纹，请靠近音源重试".into());
    }
    let plain = serialize_peaks(&peaks, samples.len());
    let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
    enc.write_all(&plain).map_err(|e| e.to_string())?;
    let packed = enc.finish().map_err(|e| e.to_string())?;
    let cipher = Aes128EcbEnc::new(CIPHER_KEY.into()).encrypt_padded_vec_mut::<Pkcs7>(&packed);
    Ok(BASE64.encode(cipher))
}

#[tauri::command]
pub fn audio_encode_fingerprint(samples: Vec<f32>) -> Result<String, String> {
    encode_audio_fingerprint(&samples)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_fingerprint_from_synthetic_chord() {
        let count = FINGERPRINT_SAMPLE_RATE * 3;
        let samples: Vec<f32> = (0..count)
            .map(|i| {
                let t = i as f32 / FINGERPRINT_SAMPLE_RATE as f32;
                0.4 * (2.0 * std::f32::consts::PI * 440.0 * t).sin()
                    + 0.3 * (2.0 * std::f32::consts::PI * 660.0 * t).sin()
                    + 0.2 * (2.0 * std::f32::consts::PI * 880.0 * t).sin()
            })
            .collect();
        let fp = encode_audio_fingerprint(&samples).unwrap();
        assert!(fp.len() > 24);
    }
}
