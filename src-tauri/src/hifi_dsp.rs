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

/// Real-time creative playback effects (varispeed pitch+tempo shift & stereo reverb).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum AudioFxMode {
    #[default]
    Off,
    SlowedReverb,
    Nightcore,
}

impl AudioFxMode {
    pub fn parse(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "slowed_reverb" | "slowed-reverb" | "slowed" => Self::SlowedReverb,
            "nightcore" => Self::Nightcore,
            _ => Self::Off,
        }
    }

    pub fn is_active(self) -> bool {
        self != Self::Off
    }

    pub fn rate(self) -> f64 {
        match self {
            Self::Off => 1.0,
            Self::SlowedReverb => 0.85,
            Self::Nightcore => 1.22,
        }
    }
}

#[derive(Clone)]
struct DampedComb {
    buf: Vec<f64>,
    idx: usize,
    filter_store: f64,
    feedback: f64,
    damp1: f64,
    damp2: f64,
}

impl DampedComb {
    fn new(len: usize, feedback: f64, damp: f64) -> Self {
        Self {
            buf: vec![0.0; len.max(1)],
            idx: 0,
            filter_store: 0.0,
            feedback,
            damp1: damp,
            damp2: 1.0 - damp,
        }
    }

    #[inline]
    fn process(&mut self, input: f64) -> f64 {
        let out = self.buf[self.idx];
        self.filter_store = out * self.damp2 + self.filter_store * self.damp1;
        self.buf[self.idx] = input + self.filter_store * self.feedback;
        self.idx += 1;
        if self.idx >= self.buf.len() {
            self.idx = 0;
        }
        out
    }

    fn reset(&mut self) {
        self.buf.fill(0.0);
        self.idx = 0;
        self.filter_store = 0.0;
    }
}

#[derive(Clone)]
struct AllpassFilter {
    buf: Vec<f64>,
    idx: usize,
    feedback: f64,
}

impl AllpassFilter {
    fn new(len: usize, feedback: f64) -> Self {
        Self {
            buf: vec![0.0; len.max(1)],
            idx: 0,
            feedback,
        }
    }

    #[inline]
    fn process(&mut self, input: f64) -> f64 {
        let buf_out = self.buf[self.idx];
        let out = -input + buf_out;
        self.buf[self.idx] = input + buf_out * self.feedback;
        self.idx += 1;
        if self.idx >= self.buf.len() {
            self.idx = 0;
        }
        out
    }

    fn reset(&mut self) {
        self.buf.fill(0.0);
        self.idx = 0;
    }
}

/// Lush Freeverb-style stereo Schroeder reverb scaled to any output sample rate.
struct StereoReverb {
    sample_rate: f64,
    combs_l: [DampedComb; 4],
    combs_r: [DampedComb; 4],
    allpass_l: [AllpassFilter; 2],
    allpass_r: [AllpassFilter; 2],
}

impl StereoReverb {
    fn new(sample_rate: f64) -> Self {
        let sr = sample_rate.max(8000.0);
        let scale = sr / 44100.0;
        let scaled = |base: usize, spread: usize| -> usize {
            (((base + spread) as f64) * scale).round().max(1.0) as usize
        };
        let comb_bases = [1116usize, 1188, 1277, 1356];
        let ap_bases = [556usize, 441];
        Self {
            sample_rate: sr,
            combs_l: [
                DampedComb::new(scaled(comb_bases[0], 0), 0.84, 0.28),
                DampedComb::new(scaled(comb_bases[1], 0), 0.84, 0.28),
                DampedComb::new(scaled(comb_bases[2], 0), 0.84, 0.28),
                DampedComb::new(scaled(comb_bases[3], 0), 0.84, 0.28),
            ],
            combs_r: [
                DampedComb::new(scaled(comb_bases[0], 23), 0.84, 0.28),
                DampedComb::new(scaled(comb_bases[1], 23), 0.84, 0.28),
                DampedComb::new(scaled(comb_bases[2], 23), 0.84, 0.28),
                DampedComb::new(scaled(comb_bases[3], 23), 0.84, 0.28),
            ],
            allpass_l: [
                AllpassFilter::new(scaled(ap_bases[0], 0), 0.5),
                AllpassFilter::new(scaled(ap_bases[1], 0), 0.5),
            ],
            allpass_r: [
                AllpassFilter::new(scaled(ap_bases[0], 23), 0.5),
                AllpassFilter::new(scaled(ap_bases[1], 23), 0.5),
            ],
        }
    }

    fn reconfigure(&mut self, sample_rate: f64) {
        if (self.sample_rate - sample_rate).abs() < 1.0 {
            return;
        }
        *self = Self::new(sample_rate);
    }

    fn reset(&mut self) {
        for c in &mut self.combs_l {
            c.reset();
        }
        for c in &mut self.combs_r {
            c.reset();
        }
        for a in &mut self.allpass_l {
            a.reset();
        }
        for a in &mut self.allpass_r {
            a.reset();
        }
    }

    #[inline]
    fn process_stereo(&mut self, frame: [f64; 2]) -> [f64; 2] {
        let mono_in = (frame[0] + frame[1]) * 0.22;
        let mut out_l = 0.0;
        let mut out_r = 0.0;
        for c in &mut self.combs_l {
            out_l += c.process(mono_in);
        }
        for c in &mut self.combs_r {
            out_r += c.process(mono_in);
        }
        for a in &mut self.allpass_l {
            out_l = a.process(out_l);
        }
        for a in &mut self.allpass_r {
            out_r = a.process(out_r);
        }
        let dry = 0.84;
        let wet = 0.32;
        let soft = |v: f64| -> f64 {
            let a = v.abs();
            if a <= 0.94 {
                v
            } else {
                v.signum() * (0.94 + 0.06 * ((a - 0.94) / 0.06).tanh())
            }
        };
        [
            soft(frame[0] * dry + out_l * wet),
            soft(frame[1] * dry + out_r * wet),
        ]
    }
}

#[inline]
fn catmull_rom(y0: f64, y1: f64, y2: f64, y3: f64, t: f64) -> f64 {
    let t2 = t * t;
    let t3 = t2 * t;
    0.5 * ((2.0 * y1)
        + (-y0 + y2) * t
        + (2.0 * y0 - 5.0 * y1 + 4.0 * y2 - y3) * t2
        + (-y0 + 3.0 * y1 - 3.0 * y2 + y3) * t3)
}

/// Real-time 4-point Catmull-Rom varispeed resampler + stereo reverb processor.
pub struct FxProcessor {
    mode: AudioFxMode,
    reverb_enabled: bool,
    hist: [[f64; 2]; 4],
    primed: bool,
    phase: f64,
    reverb: StereoReverb,
    channels: usize,
}

impl FxProcessor {
    pub fn new(sample_rate: f64, channels: usize) -> Self {
        Self {
            mode: AudioFxMode::Off,
            reverb_enabled: false,
            hist: [[0.0; 2]; 4],
            primed: false,
            phase: 0.0,
            reverb: StereoReverb::new(sample_rate),
            channels: channels.clamp(1, 2),
        }
    }

    pub fn reconfigure(&mut self, sample_rate: f64, channels: usize) {
        self.channels = channels.clamp(1, 2);
        self.reverb.reconfigure(sample_rate);
    }

    pub fn set_params(&mut self, next: AudioFxMode, reverb_enabled: bool) {
        if self.mode == next && self.reverb_enabled == reverb_enabled {
            return;
        }
        let was_reverb = self.reverb_enabled;
        self.mode = next;
        self.reverb_enabled = reverb_enabled;
        if next == AudioFxMode::Off {
            self.primed = false;
            self.phase = 0.0;
        }
        if !was_reverb && reverb_enabled {
            self.reverb.reset();
        }
    }

    pub fn reset(&mut self) {
        self.hist = [[0.0; 2]; 4];
        self.primed = false;
        self.phase = 0.0;
        self.reverb.reset();
    }

    /// Generates the next stereo frame using `pull` whenever more source frames are needed.
    pub fn next_frame<F>(&mut self, mut pull: F) -> Option<[f64; 2]>
    where
        F: FnMut() -> Option<[f64; 2]>,
    {
        if self.mode == AudioFxMode::Off {
            let dry = pull()?;
            return Some(if self.reverb_enabled {
                self.reverb.process_stereo(dry)
            } else {
                dry
            });
        }
        if !self.primed {
            let first = pull()?;
            let second = pull().unwrap_or(first);
            let third = pull().unwrap_or(second);
            let fourth = pull().unwrap_or(third);
            self.hist = [first, second, third, fourth];
            self.primed = true;
            self.phase = 0.0;
        } else {
            while self.phase >= 1.0 {
                let next = pull()?;
                self.hist[0] = self.hist[1];
                self.hist[1] = self.hist[2];
                self.hist[2] = self.hist[3];
                self.hist[3] = next;
                self.phase -= 1.0;
            }
        }
        let t = self.phase;
        let out_l = catmull_rom(
            self.hist[0][0],
            self.hist[1][0],
            self.hist[2][0],
            self.hist[3][0],
            t,
        );
        let out_r = if self.channels > 1 {
            catmull_rom(
                self.hist[0][1],
                self.hist[1][1],
                self.hist[2][1],
                self.hist[3][1],
                t,
            )
        } else {
            out_l
        };
        self.phase += self.mode.rate();
        let dry = [out_l, out_r];
        if self.reverb_enabled {
            Some(self.reverb.process_stereo(dry))
        } else {
            Some(dry)
        }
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

    #[test]
    fn fx_modes_resampler_and_reverb_behave_accurately() {
        assert_eq!(AudioFxMode::parse("slowed_reverb"), AudioFxMode::SlowedReverb);
        assert_eq!(AudioFxMode::parse("nightcore"), AudioFxMode::Nightcore);
        assert_eq!(AudioFxMode::parse("anything"), AudioFxMode::Off);
        assert!((AudioFxMode::SlowedReverb.rate() - 0.85).abs() < 1e-9);
        assert!((AudioFxMode::Nightcore.rate() - 1.22).abs() < 1e-9);

        let mut fx_slow = FxProcessor::new(48000.0, 2);
        fx_slow.set_params(AudioFxMode::SlowedReverb, true);
        let mut consumed = 0usize;
        let mut energy_tail = 0.0_f64;
        for out_i in 0..12000 {
            let frame = fx_slow.next_frame(|| {
                consumed += 1;
                Some(if consumed <= 128 {
                    let s = (2.0 * PI * 440.0 * consumed as f64 / 48000.0).sin() * 0.7;
                    [s, s]
                } else {
                    [0.0, 0.0]
                })
            });
            if out_i > 2000 {
                if let Some([l, r]) = frame {
                    energy_tail += l.abs() + r.abs();
                }
            }
        }
        // Slowed consumes ~0.85 * 12000 ~= 10200 frames and produces a lush reverb tail.
        assert!(consumed > 10000 && consumed < 10400, "consumed={consumed}");
        assert!(energy_tail > 2.0, "energy_tail={energy_tail}");

        // Independent reverb works at normal 1.0x speed too.
        let mut fx_orig_rev = FxProcessor::new(48000.0, 2);
        fx_orig_rev.set_params(AudioFxMode::Off, true);
        let mut orig_consumed = 0usize;
        let mut orig_tail = 0.0_f64;
        for out_i in 0..6000 {
            let frame = fx_orig_rev.next_frame(|| {
                orig_consumed += 1;
                Some(if orig_consumed <= 128 { [0.6, 0.6] } else { [0.0, 0.0] })
            });
            if out_i > 2000 {
                if let Some([l, r]) = frame {
                    orig_tail += l.abs() + r.abs();
                }
            }
        }
        assert_eq!(orig_consumed, 6000);
        assert!(orig_tail > 1.0, "orig_tail={orig_tail}");

        let mut fx_nc = FxProcessor::new(48000.0, 2);
        fx_nc.set_params(AudioFxMode::Nightcore, false);
        let mut nc_consumed = 0usize;
        for _ in 0..1000 {
            let _ = fx_nc.next_frame(|| {
                nc_consumed += 1;
                Some([0.2, -0.2])
            });
        }
        // Nightcore consumes ~1.22 * 1000 ~= 1220 frames.
        assert!(nc_consumed > 1200 && nc_consumed < 1250, "nc_consumed={nc_consumed}");

        // Slowed without reverb has zero lingering tail after the burst finishes.
        let mut fx_slow_dry = FxProcessor::new(48000.0, 2);
        fx_slow_dry.set_params(AudioFxMode::SlowedReverb, false);
        let mut dry_consumed = 0usize;
        let mut dry_tail = 0.0_f64;
        for out_i in 0..6000 {
            let frame = fx_slow_dry.next_frame(|| {
                dry_consumed += 1;
                Some(if dry_consumed <= 128 { [0.6, 0.6] } else { [0.0, 0.0] })
            });
            if out_i > 2000 {
                if let Some([l, r]) = frame {
                    dry_tail += l.abs() + r.abs();
                }
            }
        }
        assert_eq!(dry_tail, 0.0);
    }
}
