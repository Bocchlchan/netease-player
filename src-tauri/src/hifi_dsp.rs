use rustfft::{num_complex::Complex, Fft, FftPlanner};
use std::f64::consts::PI;
use std::sync::Arc;

pub const EQ_BAND_COUNT: usize = 10;
pub const SPECTRUM_BARS: usize = 64;
const FFT_SIZE: usize = 2048;

#[derive(Clone, Copy, Debug)]
enum FilterKind {
    LowShelf,
    Peaking,
    HighShelf,
}

const EQ_SPECS: [(f64, FilterKind, f64); EQ_BAND_COUNT] = [
    (31.0, FilterKind::LowShelf, 0.7),
    (62.0, FilterKind::Peaking, 1.4),
    (125.0, FilterKind::Peaking, 1.4),
    (250.0, FilterKind::Peaking, 1.4),
    (500.0, FilterKind::Peaking, 1.4),
    (1000.0, FilterKind::Peaking, 1.4),
    (2000.0, FilterKind::Peaking, 1.4),
    (4000.0, FilterKind::Peaking, 1.4),
    (8000.0, FilterKind::Peaking, 1.4),
    (16000.0, FilterKind::HighShelf, 0.7),
];

#[derive(Clone, Copy, Debug)]
struct BiquadF64 {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
    z1: f64,
    z2: f64,
}

impl BiquadF64 {
    fn identity() -> Self {
        Self {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
            z1: 0.0,
            z2: 0.0,
        }
    }

    fn design(kind: FilterKind, freq: f64, q: f64, db_gain: f64, sample_rate: f64) -> Self {
        if db_gain.abs() < 1e-4 || sample_rate <= 0.0 || freq >= sample_rate * 0.49 {
            return Self::identity();
        }
        let a = 10.0_f64.powf(db_gain / 40.0);
        let w0 = 2.0 * PI * freq / sample_rate;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        let alpha = sin_w0 / (2.0 * q);

        let (b0, b1, b2, a0, a1, a2) = match kind {
            FilterKind::Peaking => (
                1.0 + alpha * a,
                -2.0 * cos_w0,
                1.0 - alpha * a,
                1.0 + alpha / a,
                -2.0 * cos_w0,
                1.0 - alpha / a,
            ),
            FilterKind::LowShelf => {
                let s = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) - (a - 1.0) * cos_w0 + s),
                    2.0 * a * ((a - 1.0) - (a + 1.0) * cos_w0),
                    a * ((a + 1.0) - (a - 1.0) * cos_w0 - s),
                    (a + 1.0) + (a - 1.0) * cos_w0 + s,
                    -2.0 * ((a - 1.0) + (a + 1.0) * cos_w0),
                    (a + 1.0) + (a - 1.0) * cos_w0 - s,
                )
            }
            FilterKind::HighShelf => {
                let s = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) + (a - 1.0) * cos_w0 + s),
                    -2.0 * a * ((a - 1.0) + (a + 1.0) * cos_w0),
                    a * ((a + 1.0) + (a - 1.0) * cos_w0 - s),
                    (a + 1.0) - (a - 1.0) * cos_w0 + s,
                    2.0 * ((a - 1.0) - (a + 1.0) * cos_w0),
                    (a + 1.0) - (a - 1.0) * cos_w0 - s,
                )
            }
        };

        Self {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
            z1: 0.0,
            z2: 0.0,
        }
    }

    #[inline]
    fn process(&mut self, x: f64) -> f64 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }

    #[inline]
    fn reset(&mut self) {
        self.z1 = 0.0;
        self.z2 = 0.0;
    }
}

pub fn compute_preamp_gain(enabled: bool, gains: &[f64; EQ_BAND_COUNT]) -> f64 {
    if !enabled {
        return 1.0;
    }
    let max_boost = gains
        .iter()
        .copied()
        .filter(|v| v.is_finite() && *v > 0.0)
        .fold(0.0_f64, f64::max);
    if max_boost <= 0.0 {
        1.0
    } else {
        10.0_f64.powf((-max_boost * 0.7) / 20.0)
    }
}

/// 64-bit double-precision 10-band parametric equalizer matching frontend `EQ_BANDS`.
pub struct Peq10 {
    enabled: bool,
    gains: [f64; EQ_BAND_COUNT],
    sample_rate: f64,
    channels: usize,
    preamp: f64,
    filters: Vec<[BiquadF64; EQ_BAND_COUNT]>,
}

impl Peq10 {
    pub fn new(sample_rate: f64, channels: usize) -> Self {
        let ch = channels.max(1);
        Self {
            enabled: false,
            gains: [0.0; EQ_BAND_COUNT],
            sample_rate,
            channels: ch,
            preamp: 1.0,
            filters: vec![[BiquadF64::identity(); EQ_BAND_COUNT]; ch],
        }
    }

    pub fn reconfigure(&mut self, sample_rate: f64, channels: usize) {
        let ch = channels.max(1);
        if (self.sample_rate - sample_rate).abs() < 1e-3 && self.channels == ch {
            return;
        }
        self.sample_rate = sample_rate;
        self.channels = ch;
        self.filters = vec![[BiquadF64::identity(); EQ_BAND_COUNT]; ch];
        self.rebuild();
    }

    pub fn set_params(&mut self, enabled: bool, gains: [f64; EQ_BAND_COUNT]) {
        self.enabled = enabled;
        self.gains = gains.map(|g| {
            if g.is_finite() {
                g.clamp(-12.0, 12.0)
            } else {
                0.0
            }
        });
        self.rebuild();
    }

    fn rebuild(&mut self) {
        self.preamp = compute_preamp_gain(self.enabled, &self.gains);
        for ch_filters in &mut self.filters {
            for (idx, (freq, kind, q)) in EQ_SPECS.iter().enumerate() {
                let z1 = ch_filters[idx].z1;
                let z2 = ch_filters[idx].z2;
                let mut next = if self.enabled {
                    BiquadF64::design(*kind, *freq, *q, self.gains[idx], self.sample_rate)
                } else {
                    BiquadF64::identity()
                };
                next.z1 = z1;
                next.z2 = z2;
                ch_filters[idx] = next;
            }
        }
    }

    pub fn reset(&mut self) {
        for ch_filters in &mut self.filters {
            for f in ch_filters {
                f.reset();
            }
        }
    }

    #[inline]
    pub fn process_sample(&mut self, channel: usize, input: f64) -> f64 {
        if !self.enabled {
            return input;
        }
        let mut x = input * self.preamp;
        if let Some(ch_filters) = self.filters.get_mut(channel) {
            for f in ch_filters {
                x = f.process(x);
            }
        }
        x
    }
}

/// Simple soft RMS loudness leveller for shared/DSP mode (never runs in bit-perfect mode).
pub struct SoftLimiter {
    gain: f64,
    rms_sq: f64,
}

impl SoftLimiter {
    pub fn new() -> Self {
        Self {
            gain: 1.0,
            rms_sq: 0.04,
        }
    }

    pub fn reset(&mut self) {
        self.gain = 1.0;
        self.rms_sq = 0.04;
    }

    #[inline]
    pub fn process_frame(&mut self, frame: &mut [f64], enabled: bool) {
        if !enabled {
            return;
        }
        let energy = frame.iter().map(|s| s * s).sum::<f64>() / frame.len().max(1) as f64;
        let coeff = if energy > self.rms_sq { 0.004 } else { 0.0005 };
        self.rms_sq += (energy - self.rms_sq) * coeff;
        let rms = self.rms_sq.sqrt().max(1e-4);
        let target_rms = 0.18;
        let target_gain = (target_rms / rms).clamp(0.45, 1.85);
        self.gain += (target_gain - self.gain) * 0.001;
        for s in frame {
            let scaled = *s * self.gain;
            *s = scaled.clamp(-0.995, 0.995);
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PackFormat {
    I16,
    I24Packed,
    I24In32,
    I32,
    F32,
}

// Symphonia normalizes integer PCM by powers of two. f64 preserves all 32 bits.
// Restore the same scale, saturating positive full scale instead of wrapping.
#[inline]
pub fn pack_f64_sample(sample: f64, fmt: PackFormat, dst: &mut Vec<u8>) {
    let s = if sample.is_finite() {
        sample.clamp(-1.0, 1.0)
    } else {
        0.0
    };
    match fmt {
        PackFormat::F32 => dst.extend_from_slice(&(s as f32).to_le_bytes()),
        PackFormat::I16 => dst.extend_from_slice(&((s * 32768.0).round() as i16).to_le_bytes()),
        PackFormat::I32 => {
            dst.extend_from_slice(&((s * 2147483648.0).round() as i32).to_le_bytes())
        }
        PackFormat::I24Packed | PackFormat::I24In32 => {
            let value = (s * 8388608.0).round().min(8388607.0) as i32;
            if fmt == PackFormat::I24In32 {
                dst.push(0);
            }
            dst.extend_from_slice(&value.to_le_bytes()[..3]);
        }
    }
}

/// Read-only FFT tap for spectrum visualization and WebGL reactive effects.
/// Never touches the outgoing audio stream.
pub struct SpectrumAnalyzer {
    fft: Arc<dyn Fft<f32>>,
    window: Vec<f32>,
    ring: Vec<f32>,
    write_pos: usize,
    filled: usize,
    scratch: Vec<Complex<f32>>,
    rolling_peak: f32,
    rolling_bass_peak: f32,
    rolling_bass_floor: f32,
}

pub struct SpectrumSnapshot {
    pub bars: Vec<f32>,
    pub bass: f32,
    pub energy: f32,
}

impl SpectrumAnalyzer {
    pub fn new() -> Self {
        let mut planner = FftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(FFT_SIZE);
        let window: Vec<f32> = (0..FFT_SIZE)
            .map(|i| {
                0.5 * (1.0 - (2.0 * std::f32::consts::PI * i as f32 / (FFT_SIZE - 1) as f32).cos())
            })
            .collect();
        Self {
            fft,
            window,
            ring: vec![0.0; FFT_SIZE],
            write_pos: 0,
            filled: 0,
            scratch: vec![Complex::new(0.0, 0.0); FFT_SIZE],
            rolling_peak: 0.52,
            rolling_bass_peak: 0.45,
            rolling_bass_floor: 0.12,
        }
    }

    pub fn reset(&mut self) {
        self.ring.fill(0.0);
        self.write_pos = 0;
        self.filled = 0;
    }

    #[inline]
    pub fn push_mono(&mut self, sample: f32) {
        self.ring[self.write_pos] = if sample.is_finite() { sample } else { 0.0 };
        self.write_pos = (self.write_pos + 1) % FFT_SIZE;
        self.filled = (self.filled + 1).min(FFT_SIZE);
    }

    pub fn compute(&mut self, sample_rate: f32) -> SpectrumSnapshot {
        if self.filled < FFT_SIZE / 4 || sample_rate <= 0.0 {
            return SpectrumSnapshot {
                bars: vec![0.0; SPECTRUM_BARS],
                bass: 0.0,
                energy: 0.0,
            };
        }
        for i in 0..FFT_SIZE {
            let idx = (self.write_pos + i) % FFT_SIZE;
            self.scratch[i] = Complex::new(self.ring[idx] * self.window[i], 0.0);
        }
        self.fft.process(&mut self.scratch);

        let bin_count = FFT_SIZE / 2;
        let nyquist = sample_rate * 0.5;
        let scale = 4.0 / FFT_SIZE as f32;

        // Convert FFT magnitudes to perceptual dB-mapped 0..1 bins (matching Web Audio AnalyserNode).
        let mut bins = vec![0.0_f32; bin_count];
        for i in 0..bin_count {
            let mag = (self.scratch[i].norm() * scale).max(1e-7);
            let db = 20.0 * mag.log10();
            bins[i] = ((db + 88.0) / 76.0).clamp(0.0, 1.0);
        }

        // Output energy (45–6000 Hz)
        let e_lo = ((45.0 / nyquist) * bin_count as f32).floor().max(1.0) as usize;
        let e_hi = ((6000.0 / nyquist) * bin_count as f32)
            .ceil()
            .min(bin_count as f32)
            .max((e_lo + 4) as f32) as usize;
        let energy = (bins[e_lo..e_hi].iter().map(|v| v * v).sum::<f32>()
            / (e_hi - e_lo).max(1) as f32)
            .sqrt();

        // Bass energy (35–220 Hz)
        let b_lo = ((35.0 / nyquist) * bin_count as f32).floor().max(1.0) as usize;
        let b_hi = ((220.0 / nyquist) * bin_count as f32)
            .ceil()
            .min(bin_count as f32)
            .max((b_lo + 2) as f32) as usize;
        let mut wsum = 0.0_f32;
        let mut wtot = 0.0_f32;
        for (i, &bin) in bins.iter().enumerate().take(b_hi).skip(b_lo) {
            let t = (i - b_lo) as f32 / (b_hi - b_lo).max(1) as f32;
            let w = 1.8 - t * 0.8;
            wsum += bin * w;
            wtot += w;
        }
        let bass_raw = if wtot > 0.0 { wsum / wtot } else { 0.0 };
        let bass = if bass_raw <= 0.001 {
            0.0
        } else {
            self.rolling_bass_peak = self.rolling_bass_peak.max(bass_raw).max(0.28);
            self.rolling_bass_peak = (self.rolling_bass_peak * 0.992).max(bass_raw).max(0.28);
            self.rolling_bass_floor = self
                .rolling_bass_floor
                .min(bass_raw)
                .min(self.rolling_bass_floor * 0.995 + bass_raw * 0.005);
            let span = (self.rolling_bass_peak - self.rolling_bass_floor).max(0.12);
            ((bass_raw - self.rolling_bass_floor) / span)
                .clamp(0.0, 1.0)
                .powf(1.45)
        };

        // 64 logarithmic bars (50 Hz – 14.5 kHz)
        let min_freq = 50.0_f32;
        let max_freq = (nyquist * 0.85).min(14500.0).max(min_freq * 2.0);
        let ratio = max_freq / min_freq;
        let mut raw_levels = [0.0_f32; SPECTRUM_BARS];
        let mut frame_max = 0.0_f32;
        for (i, level) in raw_levels.iter_mut().enumerate() {
            let f0 = min_freq * ratio.powf(i as f32 / SPECTRUM_BARS as f32);
            let f1 = min_freq * ratio.powf((i + 1) as f32 / SPECTRUM_BARS as f32);
            let p0 = (f0 / nyquist) * bin_count as f32;
            let p1 = (f1 / nyquist) * bin_count as f32;
            let val = if p1 - p0 < 1.25 {
                let pc = (p0 + p1) * 0.5;
                let lo = (pc.floor() as usize).min(bin_count - 1);
                let hi = (lo + 1).min(bin_count - 1);
                let frac = (pc - lo as f32).clamp(0.0, 1.0);
                bins[lo] * (1.0 - frac) + bins[hi] * frac
            } else {
                let lo = (p0.floor() as usize).min(bin_count - 1);
                let hi = (p1.ceil() as usize).clamp(lo + 1, bin_count);
                let slice = &bins[lo..hi];
                let peak = slice.iter().copied().fold(0.0_f32, f32::max);
                let mean = slice.iter().sum::<f32>() / slice.len().max(1) as f32;
                peak * 0.65 + mean * 0.35
            };
            *level = val;
            if val > frame_max {
                frame_max = val;
            }
        }

        if frame_max <= 0.03 {
            return SpectrumSnapshot {
                bars: vec![0.0; SPECTRUM_BARS],
                bass,
                energy,
            };
        }

        self.rolling_peak = (self.rolling_peak * 0.994).max(frame_max).max(0.52);
        let norm_scale = (0.92 / self.rolling_peak).min(1.35);
        let noise_gate = 0.05;
        let denom = (SPECTRUM_BARS - 1).max(1) as f32;
        for (i, v) in raw_levels.iter_mut().enumerate() {
            if *v <= noise_gate {
                *v = 0.0;
                continue;
            }
            let t = i as f32 / denom;
            let gated = ((*v - noise_gate) / (1.0 - noise_gate) * norm_scale).min(1.0);
            let tilt = 0.82 + t.powf(0.82) * 1.18;
            let gamma = 1.32 - t * 0.42;
            *v = (gated * tilt).min(1.0).powf(gamma).clamp(0.0, 1.0);
        }

        let mut bars = vec![0.0_f32; SPECTRUM_BARS];
        for i in 0..SPECTRUM_BARS {
            let prev = raw_levels[i.saturating_sub(1)];
            let curr = raw_levels[i];
            let next = raw_levels[(i + 1).min(SPECTRUM_BARS - 1)];
            bars[i] = prev * 0.08 + curr * 0.84 + next * 0.08;
        }
        SpectrumSnapshot { bars, bass, energy }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn peq_flat_is_bit_exact_identity_and_boost_raises_target_band() {
        let mut peq = Peq10::new(48000.0, 2);
        peq.set_params(true, [0.0; EQ_BAND_COUNT]);
        let y = peq.process_sample(0, 0.3141592653589793);
        assert!((y - 0.3141592653589793).abs() < 1e-12);

        let mut boosted = [0.0; EQ_BAND_COUNT];
        boosted[5] = 6.0; // 1 kHz
        let preamp = compute_preamp_gain(true, &boosted);
        assert!(preamp < 1.0);
        peq.set_params(true, boosted);
        let mut peak = 0.0_f64;
        for n in 0..2048 {
            let x = (2.0 * PI * 1000.0 * n as f64 / 48000.0).sin() * 0.25;
            let out = peq.process_sample(0, x);
            if n > 512 {
                peak = peak.max(out.abs());
            }
        }
        // +6 dB boost with -4.2 dB preamp yields ~+1.8 dB net gain (> 1.0).
        assert!(peak > 0.25 * 1.15);
    }

    #[test]
    fn integer_pcm_round_trips_exactly_including_extremes() {
        for (format, bits) in [
            (PackFormat::I16, 16),
            (PackFormat::I24Packed, 24),
            (PackFormat::I24In32, 24),
            (PackFormat::I32, 32),
        ] {
            let scale = 1i64 << (bits - 1);
            let mut bytes = Vec::new();
            for sample in [-scale, -1, 0, 1, scale - 1, scale] {
                bytes.clear();
                pack_f64_sample(sample as f64 / scale as f64, format, &mut bytes);
                let value = sample.min(scale - 1) as i32;
                if format == PackFormat::I24In32 {
                    assert_eq!(bytes, (value << 8).to_le_bytes());
                } else {
                    assert_eq!(bytes, &value.to_le_bytes()[..bits / 8]);
                }
            }
        }
    }

    #[test]
    fn fft_detects_100hz_bass_tone() {
        let mut analyzer = SpectrumAnalyzer::new();
        for n in 0..FFT_SIZE {
            let x = (2.0 * std::f32::consts::PI * 100.0 * n as f32 / 48000.0).sin() * 0.7;
            analyzer.push_mono(x);
        }
        let snap = analyzer.compute(48000.0);
        assert!(snap.energy > 0.05);
        assert!(snap.bass > 0.1);
        let max_low = snap.bars[..20].iter().copied().fold(0.0_f32, f32::max);
        let max_high = snap.bars[48..].iter().copied().fold(0.0_f32, f32::max);
        assert!(max_low > max_high);
    }
}
