import { getAudioFxRate, type AudioFxMode } from './audioFx'
import { computePreampGain, EQ_BANDS } from './equalizer'

interface DeckChain {
  audio: HTMLAudioElement
  source: MediaElementAudioSourceNode
  highpass: BiquadFilterNode
  gain: GainNode
}

let audioCtx: AudioContext | null = null
let analyser: AnalyserNode | null = null
let eqPreamp: GainNode | null = null
let eqFilters: BiquadFilterNode[] = []
let compNode: DynamicsCompressorNode | null = null
let compDryGain: GainNode | null = null
let compWetGain: GainNode | null = null
let fxDryGain: GainNode | null = null
let fxWetGain: GainNode | null = null
let fxConvolver: ConvolverNode | null = null
let fxReverbEnabled = false
let eqEnabled = false
let eqGains: number[] = EQ_BANDS.map(() => 0)
let loudnessNormalizeEnabled = false
const deckChains: [DeckChain | null, DeckChain | null] = [null, null]
let freqData: Uint8Array<ArrayBuffer> | null = null
let rollingPeak = 0.45
let rollingFloor = 0.12
let rollingSpectrumPeak = 0.78
let scratchRawLevels = new Float32Array(64)
let playbackActive = false
let webAudioEnabled = true
let stateChangeListenerBound = false
const registeredDecks: [HTMLAudioElement | null, HTMLAudioElement | null] = [null, null]
let activeAudioDeckIndex: 0 | 1 = 0
let clockAudioRef: HTMLAudioElement | null = null
let clockAnchorRaw = 0
let clockAnchorPerf = 0
let clockLastTickPerf = 0
let clockEstimated = 0
let clockInitialized = false
let extBars: number[] | null = null
let extBass = 0
let extEnergy = 0
let extUpdatedAt = 0
let extClockActive = false
let extClockPlaying = false
let extClockPos = 0
let extClockPerf = 0
let extClockRate = 1

export function setExternalSpectrum(bars: number[], bass: number, energy: number): void {
  extBars = bars
  extBass = bass
  extEnergy = energy
  extUpdatedAt = performance.now()
}

export function clearExternalSpectrum(): void {
  extBars = null
  extBass = 0
  extEnergy = 0
  extUpdatedAt = 0
}

export function setExternalPlaybackClock(positionSec: number, playing: boolean, rate = 1): void {
  const safe = Number.isFinite(positionSec) ? Math.max(0, positionSec) : 0
  extClockActive = true
  extClockPlaying = playing
  extClockPos = safe
  extClockPerf = performance.now()
  extClockRate = Number.isFinite(rate) && rate > 0 ? rate : 1
}

export function clearExternalPlaybackClock(): void {
  extClockActive = false
  extClockPlaying = false
  extClockPos = 0
  extClockPerf = 0
  extClockRate = 1
}

function hasFreshExternalSpectrum(): boolean {
  return Boolean(extBars && performance.now() - extUpdatedAt < 320)
}

export function registerAudioDecks(
  audio0: HTMLAudioElement | null,
  audio1: HTMLAudioElement | null,
  activeDeck: 0 | 1,
): void {
  registeredDecks[0] = audio0
  registeredDecks[1] = audio1
  activeAudioDeckIndex = activeDeck
}

export function setActiveAudioDeck(activeDeck: 0 | 1): void {
  if (activeAudioDeckIndex !== activeDeck) {
    activeAudioDeckIndex = activeDeck
    clockInitialized = false
  }
}

export function notifyAudioClockSeek(timeSec: number): void {
  const safe = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0
  const now = performance.now()
  clockAnchorRaw = safe
  clockAnchorPerf = now
  clockLastTickPerf = now
  clockEstimated = safe
  clockInitialized = true
  if (extClockActive) {
    extClockPos = safe
    extClockPerf = now
  }
}

export function getLiveAudioPlaybackTime(fallbackTime: number, now = performance.now()): number {
  if (extClockActive) {
    if (!extClockPlaying || !playbackActive) return extClockPos
    return extClockPos + Math.max(0, (now - extClockPerf) / 1000) * extClockRate
  }
  if (!webAudioEnabled) return fallbackTime
  const audio = registeredDecks[activeAudioDeckIndex] ?? deckChains[activeAudioDeckIndex]?.audio ?? null
  if (!audio || !Number.isFinite(audio.currentTime) || audio.readyState === 0) {
    clockInitialized = false
    return fallbackTime
  }

  const raw = audio.currentTime
  if (audio.paused || audio.ended || !playbackActive) {
    clockAudioRef = audio
    clockAnchorRaw = raw
    clockAnchorPerf = now
    clockLastTickPerf = now
    clockEstimated = raw
    clockInitialized = true
    return raw
  }

  if (clockAudioRef !== audio || !clockInitialized || Math.abs(raw - clockEstimated) > 0.14) {
    clockAudioRef = audio
    clockAnchorRaw = raw
    clockAnchorPerf = now
    clockLastTickPerf = now
    clockEstimated = raw
    clockInitialized = true
    return raw
  }

  if (Math.abs(raw - clockAnchorRaw) > 0.0005) {
    clockAnchorRaw = raw
    clockAnchorPerf = now
  }

  const dt = Math.min(0.05, Math.max(0, (now - clockLastTickPerf) / 1000))
  clockLastTickPerf = now
  const rate = Number.isFinite(audio.playbackRate) && audio.playbackRate > 0 ? audio.playbackRate : 1
  const target = clockAnchorRaw + ((now - clockAnchorPerf) / 1000) * rate
  let next = clockEstimated + dt * rate
  next += (target - next) * Math.min(1, dt * 8)
  clockEstimated = Math.max(clockEstimated, next)
  return clockEstimated
}

export function setPlaybackActive(active: boolean, useWebAudio = true): void {
  playbackActive = active
  webAudioEnabled = useWebAudio
  if (!useWebAudio && audioCtx?.state === 'running') {
    void audioCtx.suspend().catch(() => {})
  } else if (active) {
    void resumeAudioContext()
  }
}

export async function resumeAudioContext(): Promise<boolean> {
  if (!webAudioEnabled || !audioCtx) return false
  if (audioCtx.state === 'suspended') {
    try {
      await audioCtx.resume()
    } catch {
      return false
    }
  }
  return audioCtx.state === 'running'
}

function applyEqualizerNodes(immediate = false): void {
  if (!audioCtx || !eqPreamp || eqFilters.length !== EQ_BANDS.length) return
  const now = audioCtx.currentTime
  const preamp = computePreampGain(eqEnabled, eqGains)
  if (immediate) {
    eqPreamp.gain.setValueAtTime(preamp, now)
  } else {
    eqPreamp.gain.cancelScheduledValues(now)
    eqPreamp.gain.setTargetAtTime(preamp, now, 0.015)
  }
  for (let i = 0; i < eqFilters.length; i++) {
    const db = eqEnabled ? (eqGains[i] ?? 0) : 0
    const param = eqFilters[i].gain
    if (immediate) {
      param.setValueAtTime(db, now)
    } else {
      param.cancelScheduledValues(now)
      param.setTargetAtTime(db, now, 0.015)
    }
  }
}

export function setEqualizerParams(enabled: boolean, gains: readonly number[]): void {
  eqEnabled = enabled
  eqGains = EQ_BANDS.map((_, i) => gains[i] ?? 0)
  applyEqualizerNodes(false)
}

function applyCompressorNodes(immediate = false): void {
  if (!audioCtx || !compDryGain || !compWetGain) return
  const now = audioCtx.currentTime
  const dry = loudnessNormalizeEnabled ? 0 : 1
  const wet = loudnessNormalizeEnabled ? 1 : 0
  if (immediate) {
    compDryGain.gain.setValueAtTime(dry, now)
    compWetGain.gain.setValueAtTime(wet, now)
  } else {
    compDryGain.gain.cancelScheduledValues(now)
    compWetGain.gain.cancelScheduledValues(now)
    compDryGain.gain.setTargetAtTime(dry, now, 0.025)
    compWetGain.gain.setTargetAtTime(wet, now, 0.025)
  }
}

let preferredOutputDeviceId = ''

function applyAudioContextSinkId(): void {
  if (!audioCtx) return
  const ctxWithSink = audioCtx as AudioContext & {
    setSinkId?: (id: string) => Promise<void>
  }
  if (typeof ctxWithSink.setSinkId === 'function') {
    void ctxWithSink.setSinkId(preferredOutputDeviceId || '').catch(() => {})
  }
}

export function setAudioOutputDevice(deviceId: string): void {
  preferredOutputDeviceId = deviceId || ''
  applyAudioContextSinkId()
}

export function setLoudnessNormalize(enabled: boolean): void {
  loudnessNormalizeEnabled = enabled
  applyCompressorNodes(false)
}

export const REVERB_DRY_GAIN = 0.8
export const REVERB_WET_GAIN = 0.33

export function generateReverbImpulseChannel(
  sampleRate: number,
  random: () => number = Math.random,
): Float32Array {
  const sr = Math.max(8000, sampleRate || 48000)
  const length = Math.floor(sr * 2.4)
  const data = new Float32Array(length)
  // Band-limit the tail (140 Hz–3.2 kHz) independently of sample rate so bass stays tight
  // and high frequencies decay warmly like the Rust Schroeder reverb.
  const lpAlpha = 1 - Math.exp((-2 * Math.PI * 3200) / sr)
  const hpAlpha = 1 - Math.exp((-2 * Math.PI * 140) / sr)
  let lp = 0
  let hpState = 0
  let sumSq = 0
  for (let i = 0; i < length; i++) {
    const t = i / length
    const env = Math.pow(1 - t, 2.4)
    const white = random() * 2 - 1
    lp += (white - lp) * lpAlpha
    hpState += (lp - hpState) * hpAlpha
    const v = (lp - hpState) * env
    data[i] = v
    sumSq += v * v
  }
  // Normalize to predictable music-band loudness across 44.1 / 48 / 96 / 192 kHz instead of
  // relying on ConvolverNode's default -58 dB GainCalibration scaling.
  const norm = sumSq > 0 ? Math.sqrt(44100 / sr) / Math.sqrt(sumSq) : 1
  for (let i = 0; i < length; i++) {
    data[i] *= norm
  }
  return data
}

function buildReverbImpulse(ctx: AudioContext): AudioBuffer {
  const sr = ctx.sampleRate || 48000
  const length = Math.floor(sr * 2.4)
  const buf = ctx.createBuffer(2, length, sr)
  for (let ch = 0; ch < 2; ch++) {
    buf.getChannelData(ch).set(generateReverbImpulseChannel(sr))
  }
  return buf
}

function applyFxNodes(immediate = false): void {
  if (!audioCtx || !fxDryGain || !fxWetGain) return
  const now = audioCtx.currentTime
  const reverb = fxReverbEnabled
  const dry = reverb ? REVERB_DRY_GAIN : 1
  const wet = reverb ? REVERB_WET_GAIN : 0
  if (immediate) {
    fxDryGain.gain.setValueAtTime(dry, now)
    fxWetGain.gain.setValueAtTime(wet, now)
  } else {
    fxDryGain.gain.cancelScheduledValues(now)
    fxWetGain.gain.cancelScheduledValues(now)
    fxDryGain.gain.setTargetAtTime(dry, now, 0.03)
    fxWetGain.gain.setTargetAtTime(wet, now, 0.03)
  }
}

export function setWebAudioFxMode(mode: AudioFxMode, reverbEnabled?: boolean): void {
  fxReverbEnabled = reverbEnabled ?? mode === 'slowed_reverb'
  applyFxNodes(false)
  const rate = getAudioFxRate(mode)
  for (const el of registeredDecks) {
    if (!el) continue
    const pitchedEl = el as HTMLAudioElement & {
      preservesPitch?: boolean
      mozPreservesPitch?: boolean
      webkitPreservesPitch?: boolean
    }
    const preserve = mode === 'off'
    if ('preservesPitch' in pitchedEl) pitchedEl.preservesPitch = preserve
    if ('mozPreservesPitch' in pitchedEl) pitchedEl.mozPreservesPitch = preserve
    if ('webkitPreservesPitch' in pitchedEl) pitchedEl.webkitPreservesPitch = preserve
    if (mode !== 'off') el.playbackRate = rate
  }
}

export function rampDeckGain(
  deckIndex: 0 | 1,
  targetGain: number,
  durationMs = 150,
  startGain?: number,
): boolean {
  const chain = deckChains[deckIndex]
  if (!chain || !audioCtx) return false
  const now = audioCtx.currentTime
  const clamped = Math.max(0, Math.min(1, targetGain))
  const dur = Math.max(0.02, durationMs / 1000)
  const param = chain.gain.gain
  param.cancelScheduledValues(now)
  const initial =
    startGain !== undefined ? Math.max(0, Math.min(1, startGain)) : param.value
  param.setValueAtTime(initial, now)
  param.linearRampToValueAtTime(clamped, now + dur)
  return true
}

function ensureMixerContext(): boolean {
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return false

    if (!audioCtx) {
      audioCtx = new Ctx()
      stateChangeListenerBound = false
      applyAudioContextSinkId()
    }
    if (!stateChangeListenerBound) {
      stateChangeListenerBound = true
      audioCtx.addEventListener('statechange', () => {
        if (playbackActive) void resumeAudioContext()
      })
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {})
    }
    if (!analyser) {
      analyser = audioCtx.createAnalyser()
      analyser.fftSize = 4096
      analyser.minDecibels = -85
      analyser.maxDecibels = -12
      analyser.smoothingTimeConstant = 0.48
      analyser.connect(audioCtx.destination)
      freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount))
    }
    if (!eqPreamp || eqFilters.length !== EQ_BANDS.length) {
      eqPreamp = audioCtx.createGain()
      eqFilters = EQ_BANDS.map((band) => {
        const filter = audioCtx!.createBiquadFilter()
        filter.type = band.type
        filter.frequency.value = band.frequency
        filter.Q.value = band.q
        filter.gain.value = 0
        return filter
      })
      let tail: AudioNode = eqPreamp
      for (const filter of eqFilters) {
        tail.connect(filter)
        tail = filter
      }
      fxDryGain = audioCtx.createGain()
      fxWetGain = audioCtx.createGain()
      fxConvolver = audioCtx.createConvolver()
      // Disable built-in W3C GainCalibration normalization so wet energy matches WASAPI reverb.
      fxConvolver.normalize = false
      fxConvolver.buffer = buildReverbImpulse(audioCtx)
      const fxMerge = audioCtx.createGain()
      tail.connect(fxDryGain)
      fxDryGain.connect(fxMerge)
      tail.connect(fxConvolver)
      fxConvolver.connect(fxWetGain)
      fxWetGain.connect(fxMerge)
      tail = fxMerge

      compNode = audioCtx.createDynamicsCompressor()
      compNode.threshold.value = -18
      compNode.knee.value = 24
      compNode.ratio.value = 4
      compNode.attack.value = 0.008
      compNode.release.value = 0.2
      compDryGain = audioCtx.createGain()
      compWetGain = audioCtx.createGain()
      tail.connect(compDryGain)
      compDryGain.connect(analyser)
      tail.connect(compNode)
      compNode.connect(compWetGain)
      compWetGain.connect(analyser)
      applyEqualizerNodes(true)
      applyFxNodes(true)
      applyCompressorNodes(true)
    }
    return true
  } catch {
    return false
  }
}

function attachDeck(index: 0 | 1, audio: HTMLAudioElement, initialGain: number): boolean {
  if (!audioCtx || !analyser) return false
  const existing = deckChains[index]
  if (existing && existing.audio === audio) return true

  try {
    const source = audioCtx.createMediaElementSource(audio)
    const highpass = audioCtx.createBiquadFilter()
    highpass.type = 'highpass'
    highpass.frequency.value = 18
    highpass.Q.value = 0.55

    const gain = audioCtx.createGain()
    gain.gain.value = initialGain

    source.connect(highpass)
    highpass.connect(gain)
    gain.connect(eqPreamp ?? analyser)

    deckChains[index] = { audio, source, highpass, gain }
    return true
  } catch {
    return false
  }
}

export function attachDualAudioMixer(
  audio0: HTMLAudioElement,
  audio1: HTMLAudioElement,
  activeDeck: 0 | 1 = 0,
): boolean {
  registerAudioDecks(audio0, audio1, activeDeck)
  if (!ensureMixerContext()) return false
  const ok0 = attachDeck(0, audio0, activeDeck === 0 ? 1 : 0)
  const ok1 = attachDeck(1, audio1, activeDeck === 1 ? 1 : 0)
  return ok0 && ok1
}

export function cancelMixAutomation(deckIndex: 0 | 1): boolean {
  const chain = deckChains[deckIndex]
  if (!chain || !audioCtx) return false
  const now = audioCtx.currentTime
  chain.gain.gain.cancelScheduledValues(now)
  chain.highpass.frequency.cancelScheduledValues(now)
  return true
}

export function scheduleMixAutomation(
  outgoingDeck: 0 | 1,
  incomingDeck: 0 | 1,
  durationSec: number,
): boolean {
  const outChain = deckChains[outgoingDeck]
  const inChain = deckChains[incomingDeck]
  if (!outChain || !inChain || !audioCtx) return false

  try {
    const safeDuration = Math.max(0.05, durationSec)
    const now = audioCtx.currentTime
    const steps = 128
    const outGainCurve = new Float32Array(steps)
    const inGainCurve = new Float32Array(steps)
    const outHpCurve = new Float32Array(steps)
    const inHpCurve = new Float32Array(steps)

    for (let i = 0; i < steps; i++) {
      const p = i / (steps - 1)
      outGainCurve[i] = Math.cos(p * Math.PI * 0.5)
      inGainCurve[i] = Math.sin(p * Math.PI * 0.5)
      const outHpProgress = Math.max(0, Math.min(1, (p - 0.2) / 0.65))
      outHpCurve[i] = 18 + Math.pow(outHpProgress, 1.4) * 220
      const inHpProgress = Math.max(0, Math.min(1, (p - 0.1) / 0.55))
      inHpCurve[i] = 200 - Math.pow(inHpProgress, 0.85) * 182
    }
    outGainCurve[steps - 1] = 0
    inGainCurve[steps - 1] = 1
    outHpCurve[steps - 1] = 238
    inHpCurve[steps - 1] = 18

    outChain.gain.gain.cancelScheduledValues(now)
    outChain.highpass.frequency.cancelScheduledValues(now)
    inChain.gain.gain.cancelScheduledValues(now)
    inChain.highpass.frequency.cancelScheduledValues(now)

    outChain.gain.gain.setValueCurveAtTime(outGainCurve, now, safeDuration)
    outChain.highpass.frequency.setValueCurveAtTime(outHpCurve, now, safeDuration)
    inChain.gain.gain.setValueCurveAtTime(inGainCurve, now, safeDuration)
    inChain.highpass.frequency.setValueCurveAtTime(inHpCurve, now, safeDuration)
    return true
  } catch {
    return false
  }
}

export function setDeckMixParams(
  deckIndex: 0 | 1,
  gainValue: number,
  highpassHz = 18,
): boolean {
  const chain = deckChains[deckIndex]
  if (!chain || !audioCtx) return false
  const now = audioCtx.currentTime
  const clampedGain = Math.max(0, Math.min(1, gainValue))
  const clampedHz = Math.max(18, Math.min(1200, highpassHz))
  chain.gain.gain.cancelScheduledValues(now)
  chain.highpass.frequency.cancelScheduledValues(now)
  chain.gain.gain.setTargetAtTime(clampedGain, now, 0.015)
  chain.highpass.frequency.setTargetAtTime(clampedHz, now, 0.02)
  return true
}

export function getOutputEnergy(): number {
  if (hasFreshExternalSpectrum()) return extEnergy
  if (!analyser || !freqData || !audioCtx || audioCtx.state !== 'running') {
    return 1
  }
  analyser.getByteFrequencyData(freqData)

  const nyquist = (audioCtx.sampleRate || 48000) / 2
  const binCount = freqData.length
  const minBin = Math.max(1, Math.floor((45 / nyquist) * binCount))
  const maxBin = Math.min(binCount, Math.max(minBin + 4, Math.ceil((6000 / nyquist) * binCount)))

  let sumSq = 0
  let count = 0
  for (let i = minBin; i < maxBin; i++) {
    const v = freqData[i] / 255
    sumSq += v * v
    count += 1
  }
  return count > 0 ? Math.sqrt(sumSq / count) : 1
}

export function getBassEnergy(): number {
  if (hasFreshExternalSpectrum()) return extBass
  if (!analyser || !freqData || !audioCtx || audioCtx.state !== 'running') return 0
  analyser.getByteFrequencyData(freqData)

  const nyquist = (audioCtx.sampleRate || 48000) / 2
  const binCount = freqData.length
  const minBin = Math.max(1, Math.floor((35 / nyquist) * binCount))
  const maxBin = Math.min(binCount, Math.max(minBin + 2, Math.ceil((220 / nyquist) * binCount)))

  let weightedSum = 0
  let weightTotal = 0
  for (let i = minBin; i < maxBin; i++) {
    const t = (i - minBin) / Math.max(1, maxBin - minBin)
    const w = 1.8 - t * 0.8
    weightedSum += freqData[i] * w
    weightTotal += w
  }

  if (weightTotal === 0) return 0
  const raw = weightedSum / (weightTotal * 255)
  if (raw <= 0.001) return 0

  rollingPeak = Math.max(raw, rollingPeak * 0.992, 0.28)
  rollingFloor = Math.min(raw, rollingFloor * 0.995 + raw * 0.005)
  const span = Math.max(0.12, rollingPeak - rollingFloor)
  const norm = (raw - rollingFloor) / span
  return Math.max(0, Math.min(1, Math.pow(norm, 1.45)))
}

function sampleBandLevel(
  bins: Uint8Array,
  binCount: number,
  nyquist: number,
  f0: number,
  f1: number,
): number {
  const p0 = (f0 / nyquist) * binCount
  const p1 = (f1 / nyquist) * binCount

  if (p1 - p0 < 1.25) {
    const pCenter = (p0 + p1) * 0.5
    const lo = Math.max(0, Math.min(binCount - 1, Math.floor(pCenter)))
    const hi = Math.min(binCount - 1, lo + 1)
    const frac = Math.max(0, Math.min(1, pCenter - lo))
    return (bins[lo] * (1 - frac) + bins[hi] * frac) / 255
  }

  const idx0 = Math.max(0, Math.min(binCount - 1, Math.floor(p0)))
  const idx1 = Math.max(idx0 + 1, Math.min(binCount, Math.ceil(p1)))
  let sum = 0
  let peak = 0
  for (let b = idx0; b < idx1; b++) {
    const v = bins[b]
    sum += v
    if (v > peak) peak = v
  }
  const mean = sum / Math.max(1, idx1 - idx0)
  return (peak * 0.65 + mean * 0.35) / 255
}

export function fillSpectrumBars(out: Float32Array): void {
  if (hasFreshExternalSpectrum() && extBars) {
    const n = out.length
    const srcLen = extBars.length
    if (srcLen === 0) {
      out.fill(0)
      return
    }
    for (let i = 0; i < n; i++) {
      const idx = Math.min(srcLen - 1, Math.floor((i / n) * srcLen))
      out[i] = extBars[idx]
    }
    return
  }
  if (!analyser || !freqData || !audioCtx || audioCtx.state !== 'running') {
    out.fill(0)
    return
  }
  analyser.getByteFrequencyData(freqData)

  const nyquist = (audioCtx.sampleRate || 48000) / 2
  const binCount = freqData.length
  const minFreq = 50
  const maxFreq = Math.min(14500, nyquist * 0.85)
  const ratio = maxFreq / minFreq
  const count = out.length
  if (scratchRawLevels.length < count) {
    scratchRawLevels = new Float32Array(count)
  }

  const rawLevels = scratchRawLevels
  let frameMax = 0
  for (let i = 0; i < count; i++) {
    const f0 = minFreq * Math.pow(ratio, i / count)
    const f1 = minFreq * Math.pow(ratio, (i + 1) / count)
    const bandU = sampleBandLevel(freqData, binCount, nyquist, f0, f1)
    rawLevels[i] = bandU
    if (bandU > frameMax) frameMax = bandU
  }

  if (frameMax <= 0.03) {
    out.fill(0)
    return
  }

  rollingSpectrumPeak = Math.max(frameMax, rollingSpectrumPeak * 0.994, 0.52)
  const normScale = Math.min(1.35, 0.92 / rollingSpectrumPeak)
  const denom = Math.max(1, count - 1)
  const noiseGate = 0.05

  for (let i = 0; i < count; i++) {
    const bandU = rawLevels[i]
    if (bandU <= noiseGate) {
      rawLevels[i] = 0
      continue
    }

    const t = i / denom
    const gated = Math.min(1, ((bandU - noiseGate) / (1 - noiseGate)) * normScale)
    const tiltGain = 0.82 + Math.pow(t, 0.82) * 1.18
    const gamma = 1.32 - t * 0.42
    rawLevels[i] = Math.max(0, Math.min(1, Math.pow(Math.min(1, gated * tiltGain), gamma)))
  }

  for (let i = 0; i < count; i++) {
    const prev = rawLevels[Math.max(0, i - 1)]
    const curr = rawLevels[i]
    const next = rawLevels[Math.min(count - 1, i + 1)]
    out[i] = prev * 0.08 + curr * 0.84 + next * 0.08
  }
}
