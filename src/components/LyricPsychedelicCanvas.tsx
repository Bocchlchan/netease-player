import { useEffect, useRef } from 'react'
import { fillSpectrumBars, getBassEnergy } from '../core/audioReactive'
import { DEFAULT_FLUID_PALETTE, extractFluidPalette } from '../core/colorExtractor'
import { getClampedDpr, watchDevicePixelRatio } from '../core/dpr'
import {
  FX_PRESET_MAP,
  mapCoverPaletteToEngineUniforms,
  type FxEngine,
  type FxPreset,
} from '../core/lyricFxPresets'
import {
  buildLabFragSource,
  generateRandomVariant,
  type VariantUniforms,
} from '../core/shaderLab'
import { useLyricFxStore, type LyricFxMode } from '../store/lyricFxStore'
import { useWebGLCanvas } from './useWebGLCanvas'

export type ActiveLyricFxMode = Exclude<LyricFxMode, 'off'>

interface LyricPsychedelicCanvasProps {
  mode: ActiveLyricFxMode
  songKey?: number | string
  coverUrl?: string
  syncCoverColors?: boolean
  isPlaying: boolean
  active: boolean
  onUnavailable?: () => void
}

interface CompiledEngine {
  engine: FxEngine
  program: WebGLProgram
  aPos: number
  uRes: WebGLUniformLocation | null
  uTime: WebGLUniformLocation | null
  uBass: WebGLUniformLocation | null
  uMidHigh: WebGLUniformLocation | null
  uSpec: WebGLUniformLocation | null
  uCoverPrev: WebGLUniformLocation | null
  uCover: WebGLUniformLocation | null
  uCoverPrevAspect: WebGLUniformLocation | null
  uCoverAspect: WebGLUniformLocation | null
  uCoverMix: WebGLUniformLocation | null
  uC0: WebGLUniformLocation | null
  uC1: WebGLUniformLocation | null
  uC2: WebGLUniformLocation | null
  uC3: WebGLUniformLocation | null
  uP0: WebGLUniformLocation | null
  uP1: WebGLUniformLocation | null
  uP2: WebGLUniformLocation | null
  uP3: WebGLUniformLocation | null
}

interface FxSlot {
  preset: FxPreset
  compiled: CompiledEngine
  variantSeed: number
  variant: VariantUniforms | null
}

interface RenderTarget {
  fbo: WebGLFramebuffer
  tex: WebGLTexture
  w: number
  h: number
}

const SPEC_BINS = 32
const MAX_CANVAS_W = 1920
const MAX_CANVAS_H = 1080
const MAX_ENGINE_CACHE = 16
const FX_CROSSFADE_SEC = 1.4
const COVER_CROSSFADE_SEC = 0.85

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`

const BLEND_FRAG = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_texA;
uniform sampler2D u_texB;
uniform float u_mix;
void main() {
  vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec4 a = texture2D(u_texA, uv);
  vec4 b = texture2D(u_texB, uv);
  float m = clamp(u_mix, 0.0, 1.0);
  m = m * m * (3.0 - 2.0 * m);
  gl_FragColor = mix(a, b, m);
}
`

const NOISE_GLSL = `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 3; i++) {
    value += amp * snoise(p);
    p *= 2.02;
    amp *= 0.5;
  }
  return value;
}
`

const COMMON_UNIFORMS = `
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_time;
uniform float u_bass;
uniform float u_midHigh;
uniform sampler2D u_spec;
uniform vec3 u_c0;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;
uniform float u_p0;
uniform float u_p1;
uniform float u_p2;
uniform float u_p3;
`

const KALEIDOSCOPE_FRAG = `
${COMMON_UNIFORMS}
vec3 palette(float t, float hueShift) {
  return u_c0 + u_c1 * cos(6.2831853 * (u_c3 * t + u_c2 + hueShift));
}
void main() {
  vec2 uv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  float r = length(uv);
  float a = atan(uv.y, uv.x);
  float seg = 6.2831853 / max(u_p0, 3.0);
  a = mod(a + u_time * u_p1 + u_bass * 0.35, seg);
  a = abs(a - seg * 0.5);
  float zoom = 1.0 / (r + 0.09);
  vec2 p = vec2(a * 1.45, zoom * 0.55 - u_time * (0.55 + u_p1 * 1.2));
  vec2 fold = vec2(cos(a), sin(a)) * (r * (1.25 - u_bass * 0.22));
  float acc = 0.0;
  float ringSpec = texture2D(u_spec, vec2(clamp(r * 1.15, 0.0, 1.0), 0.5)).r;
  vec2 q = p;
  for (int i = 0; i < 3; i++) {
    q = fract(q * u_p2 + fold * 0.25) - 0.5;
    float d = length(q) * exp(-abs(r - 0.45));
    float wave = sin(d * 10.0 - u_time * 2.2 - u_bass * 3.0) / 10.0;
    acc += (0.018 / (abs(wave) + 0.022)) * (0.42 + float(i) * 0.14);
  }
  float hueShift = u_midHigh * 0.8 + u_time * 0.08 + ringSpec * 0.22;
  vec3 col = palette(r * 0.65 + zoom * 0.09 - u_time * 0.15, hueShift);
  col *= acc * (u_p3 + u_bass * 0.24 + ringSpec * 0.22);
  col += palette(u_time * 0.2 + 0.3, hueShift) * exp(-r * 3.4) * (0.28 + u_bass * 0.45);
  col *= 0.45 + 0.55 * smoothstep(1.38, 0.22, r);
  col = col / (vec3(1.0) + col * 0.65);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const MELT_FRAG = `
${COMMON_UNIFORMS}
uniform float u_coverPrevAspect;
uniform float u_coverAspect;
uniform float u_coverMix;
uniform sampler2D u_coverPrev;
uniform sampler2D u_cover;
${NOISE_GLSL}
vec2 coverUv(vec2 uv, float viewAspect, float imgAspect) {
  vec2 centered = uv - 0.5;
  if (viewAspect > imgAspect) centered.y *= imgAspect / max(viewAspect, 0.001);
  else centered.x *= viewAspect / max(imgAspect, 0.001);
  return centered + 0.5;
}
vec2 mirrorUv(vec2 uv) { return abs(mod(uv - 1.0, 2.0) - 1.0); }
vec3 sampleCoverMelt(sampler2D tex, float imgAspect, float viewAspect, vec2 warp, vec2 split, float warpAmp) {
  vec2 baseUv = coverUv(v_uv, viewAspect, max(imgAspect, 0.2));
  vec2 warped = baseUv + warp * warpAmp;
  return vec3(
    texture2D(tex, mirrorUv(warped + split)).r,
    texture2D(tex, mirrorUv(warped)).g,
    texture2D(tex, mirrorUv(warped - split)).b
  );
}
void main() {
  float viewAspect = u_res.x / max(u_res.y, 1.0);
  vec2 baseUv = coverUv(v_uv, viewAspect, max(u_coverAspect, 0.2));
  vec2 centered = v_uv - 0.5;
  float dist = length(centered * vec2(viewAspect, 1.0));
  vec2 dir = dist > 0.001 ? normalize(centered) : vec2(0.0);
  vec2 nCoord = baseUv * u_p0;
  vec2 q = vec2(fbm(nCoord + vec2(0.0, u_time * 0.14)), fbm(nCoord + vec2(4.7, 1.3 - u_time * 0.12)));
  vec2 w = vec2(fbm(nCoord + 1.45 * q + vec2(1.7, 8.3) + u_time * 0.10), fbm(nCoord + 1.45 * q + vec2(7.9, 2.6) - u_time * 0.09));
  float warpAmp = u_p1 + u_bass * (u_p1 * 2.0) + u_midHigh * 0.015;
  vec2 split = dir * (u_p2 + pow(u_bass, 1.55) * (0.010 + u_p2 * 2.0)) + w * (u_bass * 0.005);
  vec3 col = sampleCoverMelt(u_cover, u_coverAspect, viewAspect, w, split, warpAmp);
  if (u_coverMix < 0.999) {
    vec3 prevCol = sampleCoverMelt(u_coverPrev, u_coverPrevAspect, viewAspect, w, split, warpAmp);
    float m = clamp(u_coverMix, 0.0, 1.0);
    col = mix(prevCol, col, m * m * (3.0 - 2.0 * m));
  }
  if (u_p3 > 0.001) {
    vec3 tint = mix(u_c2, u_c3, clamp(v_uv.x * 0.7 + w.x * 0.5 + 0.2, 0.0, 1.0));
    tint = mix(u_c1, tint, clamp(v_uv.y * 0.8 + w.y * 0.4 + 0.1, 0.0, 1.0));
    col = mix(col, col * 0.55 + tint * 0.55, u_p3);
  }
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(luma), col, 1.18 + u_midHigh * 0.16);
  col += col * (exp(-dist * 1.9) * u_bass * 0.22 + clamp(length(w) * 0.18, 0.0, 0.24) * 0.45);
  col *= 0.30 + 0.42 * smoothstep(1.32, 0.18, dist);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const PLASMA_FRAG = `
${COMMON_UNIFORMS}
vec3 ringPalette(float t) {
  return u_c0 + u_c1 * cos(6.2831853 * (t + u_c2));
}
void main() {
  vec2 p = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  float r = length(p);
  float a = atan(p.y, p.x);
  float t = u_time;
  float plasma = (sin(p.x * u_p2 + t * 0.7) + sin(p.y * (u_p2 * 1.14) - t * 0.55) + sin((p.x + p.y) * (u_p2 * 0.85) + t * 0.45) + sin(r * 7.5 - t * 1.15)) * 0.25;
  float hueShift = u_midHigh * 0.7 + t * 0.09;
  vec3 bgCol = ringPalette(plasma * 0.32 + hueShift + r * 0.28) * (0.22 + 0.14 * (0.5 + 0.5 * sin(plasma * 3.14159)));
  float rp1 = fract(t * 0.55);
  float rp2 = fract(t * 0.55 + 0.5);
  float ripple = exp(-abs(r - rp1 * 1.05) * 18.0) * (1.0 - rp1) + exp(-abs(r - rp2 * 1.05) * 20.0) * (1.0 - rp2);
  bgCol += ringPalette(hueShift + r * 0.45) * ripple * (0.12 + u_bass * 0.68) * 0.65;
  float symA = abs(mod((a + t * 0.08) / 6.2831853 + 0.5, 1.0) - 0.5) * 2.0;
  float spec = texture2D(u_spec, vec2(symA, 0.5)).r;
  float ringBase = u_p0 + u_bass * 0.045;
  float ringOuter = ringBase + spec * u_p1;
  float spikeMask = smoothstep(ringBase - 0.012, ringBase + 0.004, r) * (1.0 - smoothstep(ringOuter - 0.014, ringOuter + 0.014, r));
  float ticks = 0.72 + 0.28 * cos(symA * u_p3 * 3.14159265);
  vec3 ringCol = ringPalette(symA * 0.55 + hueShift + spec * 0.25);
  vec3 col = bgCol + ringCol * (exp(-abs(r - ringBase) * 85.0) * (0.65 + u_bass * 0.55) + exp(-abs(r - ringBase) * 14.0) * 0.35 * (0.35 + u_bass * 0.5));
  col += ringCol * spikeMask * ticks * (0.45 + spec * 0.65);
  col += mix(ringCol, u_c3, 0.35) * exp(-abs(r - ringOuter) * 52.0) * (0.28 + spec * 0.72) * 0.58;
  col *= 0.42 + 0.58 * smoothstep(1.38, 0.15, r);
  col = col / (vec3(1.0) + col * 0.55);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const AURORA_FRAG = `
${COMMON_UNIFORMS}
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
vec3 auroraPalette(float t, float shift) {
  float p = fract(t + shift);
  if (p < 0.33) return mix(u_c0, u_c1, p * 3.0);
  if (p < 0.66) return mix(u_c1, u_c2, (p - 0.33) * 3.0);
  return mix(u_c2, u_c0, (p - 0.66) * 3.0);
}
void main() {
  vec2 uv = v_uv;
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec3 col = mix(u_c3, u_c3 * 1.9 + vec3(0.015, 0.008, 0.03), uv.y);
  vec2 starGrid = floor(uv * vec2(aspect * 38.0, 38.0));
  vec2 starF = fract(uv * vec2(aspect * 38.0, 38.0)) - 0.5;
  float rnd = hash21(starGrid);
  if (rnd > u_p3) {
    float twinkle = 0.45 + 0.55 * sin(u_time * (1.8 + rnd * 3.0) + rnd * 40.0);
    col += vec3(0.84, 0.92, 1.0) * exp(-length(starF) * 26.0) * twinkle * (0.45 + u_midHigh * 0.6) * (1.0 - uv.y * 0.65);
  }
  float spec = texture2D(u_spec, vec2(clamp(uv.x, 0.0, 1.0), 0.5)).r;
  float shift = u_midHigh * 0.28 + u_time * 0.04;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float freq = u_p0 + fi * 0.95;
    float spd = 0.34 + fi * 0.11;
    float wave = sin(uv.x * freq * aspect * 0.6 + u_time * spd + fi * 1.9) * (u_p1 + u_bass * 0.045) + cos(uv.x * freq * 0.42 - u_time * spd * 0.72 + fi * 3.1) * 0.045;
    float up = (0.42 + fi * 0.11 + wave - spec * (0.04 + fi * 0.015)) - uv.y;
    float curtain = exp(-max(0.0, up) * (4.8 - u_bass * 1.1)) * smoothstep(-0.045, 0.025, up);
    float rays = 0.55 + 0.45 * sin(uv.x * (u_p2 + fi * 7.0) + u_time * (0.65 + fi * 0.18) + fi * 2.3);
    col += auroraPalette(fi * 0.24 + uv.x * 0.32, shift) * (curtain * rays * (0.34 + spec * 0.42 + u_bass * 0.24) + exp(-abs(up) * 24.0) * 0.45 * (0.32 + u_bass * 0.35));
  }
  col = col / (vec3(1.0) + col * 0.52);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const TUNNEL_FRAG = `
${COMMON_UNIFORMS}
vec3 neonHue(float t) {
  return u_c0 + u_c1 * cos(6.2831853 * (t + u_c2));
}
void main() {
  vec2 p = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  float r = length(p);
  float a = atan(p.y, p.x);
  float ta = a + u_time * 0.18 + sin(u_time * 0.4) * 0.22 + (u_p2 / (r + 0.32)) * (0.2 + u_bass * 0.3);
  float z = 0.48 / max(r, 0.04) + u_time * (u_p3 + u_bass * 0.35);
  float lineW = 0.055 + u_bass * 0.025;
  float gridSpokes = smoothstep(lineW, 0.0, abs(fract((ta / 6.2831853) * u_p0) - 0.5));
  float gridRings = smoothstep(lineW * 1.15, 0.0, abs(fract(z * u_p1) - 0.5));
  float symA = abs(mod(a / 6.2831853 + 0.5, 1.0) - 0.5) * 2.0;
  float spec = texture2D(u_spec, vec2(symA, 0.5)).r;
  float hue = u_midHigh * 0.6 + u_time * 0.08 + z * 0.07;
  vec3 wallCol = neonHue(hue) * (0.12 + 0.22 * spec + 0.12 * gridRings);
  vec3 lineCol = neonHue(hue + 0.18) * max(gridSpokes, gridRings) * (0.85 + u_bass * 0.85 + spec * 0.5);
  float streak = pow(max(0.0, cos(ta * (u_p0 * 1.5) + sin(z * 0.7))), 16.0);
  vec3 col = (wallCol + lineCol + neonHue(hue + 0.45) * streak * smoothstep(0.05, 0.6, r) * (0.22 + u_bass * 0.45)) * smoothstep(0.02, 0.26, r);
  col += mix(neonHue(hue + 0.12), u_c3, 0.35) * exp(-r * 7.2) * (0.65 + u_bass * 0.8);
  col *= 0.45 + 0.55 * smoothstep(1.38, 0.18, r);
  col = col / (vec3(1.0) + col * 0.62);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const VORONOI_FRAG = `
${COMMON_UNIFORMS}
vec2 hash22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
vec3 glassPalette(float t) {
  return u_c0 + u_c1 * cos(6.2831853 * (t + u_c2));
}
void main() {
  vec2 uv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  float dist = length(uv);
  vec2 p = uv * (u_p0 - u_bass * 0.35) + vec2(u_time * 0.12, -u_time * 0.09);
  vec2 n = floor(p);
  vec2 f = fract(p);
  float f1 = 8.0;
  float f2 = 8.0;
  vec2 bestId = vec2(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 rnd = hash22(n + g);
      vec2 diff = g + 0.5 + 0.42 * sin(u_time * u_p3 + 6.2831853 * rnd) - f;
      float d = dot(diff, diff);
      if (d < f1) { f2 = f1; f1 = d; bestId = rnd; }
      else if (d < f2) { f2 = d; }
    }
  }
  float d1 = sqrt(f1);
  float edge = sqrt(f2) - d1;
  float spec = texture2D(u_spec, vec2(clamp(bestId.x, 0.0, 1.0), 0.5)).r;
  vec3 cellCol = glassPalette(bestId.x * 0.85 + bestId.y * 0.35 + u_midHigh * 0.55 + u_time * 0.07);
  float interior = u_p2 > 0.5
    ? (0.24 + 0.42 * smoothstep(0.0, 0.85, edge) + spec * 0.25)
    : ((1.0 - smoothstep(0.0, 0.9, d1)) * (0.28 + spec * 0.38));
  float membrane = exp(-edge * (u_p1 - u_bass * 4.5)) * (0.55 + u_bass * 0.72 + spec * 0.35);
  vec3 col = cellCol * interior + mix(cellCol, u_c3, 0.32) * (membrane + exp(-d1 * 7.5) * (0.18 + spec * 0.5));
  col *= 0.34 + 0.56 * smoothstep(1.36, 0.16, dist);
  col = col / (vec3(1.0) + col * 0.58);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const WAVEFORM_FRAG = `
${COMMON_UNIFORMS}
vec3 synthHue(float t) {
  float p = fract(t);
  if (p < 0.5) return mix(u_c0, u_c1, p * 2.0);
  return mix(u_c1, u_c2, (p - 0.5) * 2.0);
}
void main() {
  vec2 uv = v_uv;
  float aspect = u_res.x / max(u_res.y, 1.0);
  float horizonY = 0.52;
  vec3 col = mix(u_c3 * 0.32, u_c3, smoothstep(0.0, horizonY + 0.08, uv.y));
  vec2 sunP = (uv - vec2(0.5, horizonY - 0.04)) * vec2(aspect, 1.0);
  float sunR = length(sunP);
  if (u_p0 > 0.5) {
    float sunDisk = smoothstep(0.22 + u_bass * 0.02, 0.20 + u_bass * 0.02, sunR);
    float stripes = clamp(smoothstep(-0.2, 0.15, sin(uv.y * 125.0 + u_time * 1.4)) + smoothstep(horizonY - 0.12, 0.24, uv.y), 0.0, 1.0);
    col += mix(u_c0, u_c2, clamp((uv.y - 0.26) * 3.8, 0.0, 1.0)) * sunDisk * stripes * 0.68;
  }
  col += synthHue(u_midHigh * 0.5 + u_time * 0.06) * exp(-sunR * 3.6) * (0.28 + u_bass * 0.42);
  if (uv.y > horizonY) {
    float gDepth = 1.0 / max(uv.y - horizonY, 0.015);
    float gz = gDepth * 0.55 - u_time * (u_p1 + u_bass * 0.35);
    float gx = (uv.x - 0.5) * aspect * gDepth * 0.85;
    float grid = max(smoothstep(0.06, 0.0, abs(fract(gx) - 0.5)), smoothstep(0.06, 0.0, abs(fract(gz) - 0.5)));
    col = mix(u_c3 * 0.25, col, 0.28) + synthHue(u_midHigh * 0.35 + 0.55 + gz * 0.03) * grid * smoothstep(horizonY, horizonY + 0.22, uv.y) * (0.38 + u_bass * 0.42);
  }
  float shift = u_midHigh * 0.4 + u_time * 0.05;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float symX = abs(uv.x - 0.5) * 2.0;
    float spec = texture2D(u_spec, vec2(clamp(symX * 0.75 + fi * 0.06, 0.0, 1.0), 0.5)).r;
    float waves = sin(uv.x * (u_p3 + fi * 2.2) + u_time * (0.7 + fi * 0.16) + fi * 1.7) * 0.018 + cos(uv.x * (u_p3 * 1.85 + fi * 1.4) - u_time * (0.5 + fi * 0.12)) * 0.008;
    float ridgeY = horizonY + 0.03 + fi * 0.085 - (spec * (u_p2 + u_bass * 0.075) * (0.55 + 0.45 * smoothstep(1.0, 0.12, symX)) + waves);
    vec3 rCol = synthHue(shift + fi * 0.18);
    if (uv.y > ridgeY) {
      col = mix(col, u_c3 * (0.2 + fi * 0.12) + rCol * exp(-(uv.y - ridgeY) * 14.0) * 0.22, 0.76);
    }
    col += rCol * exp(-abs(uv.y - ridgeY) * 95.0) * (0.55 + spec * 0.65 + u_bass * 0.3);
  }
  col = col / (vec3(1.0) + col * 0.52);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const CAUSTICS_FRAG = `
${COMMON_UNIFORMS}
void main() {
  vec2 uv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  float dist = length(uv);
  float spec = texture2D(u_spec, vec2(clamp(dist * 0.9, 0.0, 1.0), 0.5)).r;
  vec2 p = uv * (u_p0 - u_bass * 0.35);
  float t = u_time * u_p1;
  float inten = 0.05;
  float c = 0.0;
  vec2 i = p;
  for (int n = 0; n < 3; n++) {
    float fn = float(n) + 1.0;
    float tt = t * (1.0 - 0.38 / fn);
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    float sx = sin(i.x + tt);
    float sy = cos(i.y + tt);
    sx = abs(sx) < 0.02 ? 0.02 : sx;
    sy = abs(sy) < 0.02 ? 0.02 : sy;
    c += 1.0 / max(length(vec2(p.x * inten / sx, p.y * inten / sy)), 0.08);
  }
  c = c / 3.0;
  c = clamp(pow(max(abs(1.17 - pow(max(c, 0.0001), 1.4)), 0.0001), u_p2) * 0.14, 0.0, 1.2);
  float hue = sin(i.x * 0.6 + i.y * 0.6 + u_midHigh * 2.5 + u_time * 0.25) * 0.5 + 0.5;
  vec3 webCol = mix(u_c1, u_c2, clamp(c * 0.9 + u_p3 * hue * 0.6, 0.0, 1.0));
  vec3 base = mix(u_c0, u_c3, clamp(0.5 + 0.5 * sin(uv.x * 2.2 - uv.y * 1.8 + t * 0.4), 0.0, 1.0));
  vec3 col = base * (0.65 + u_bass * 0.35) + webCol * c * (0.85 + u_bass * 0.75 + spec * 0.55);
  col *= 0.42 + 0.58 * smoothstep(1.38, 0.18, dist);
  col = col / (vec3(1.0) + col * 0.55);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const NEBULA_FRAG = `
${COMMON_UNIFORMS}
${NOISE_GLSL}
float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
void main() {
  vec2 uv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  float r = length(uv);
  vec2 p = uv * u_p0;
  float ang = u_time * 0.06 + r * u_p1 * 0.25;
  mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
  p = rot * p;
  vec2 q = vec2(fbm(p + vec2(0.0, u_time * 0.08)), fbm(p + vec2(5.2, 1.3 - u_time * 0.07)));
  float n1 = fbm(p + 1.8 * q + vec2(1.7, 9.2) + u_time * 0.05);
  float n2 = fbm(p + 1.4 * q + vec2(8.3, 2.8) - u_time * 0.04);
  float spec = texture2D(u_spec, vec2(clamp(r * 0.95, 0.0, 1.0), 0.5)).r;
  float cloud1 = clamp(n1 * 0.8 + 0.42, 0.0, 1.0);
  float cloud2 = clamp(n2 * 0.85 + 0.35, 0.0, 1.0);
  vec3 col = u_c0;
  col += u_c1 * cloud1 * (0.55 + u_bass * 0.35);
  col += u_c2 * cloud2 * (0.48 + u_midHigh * 0.42);
  col += u_c3 * (cloud1 * cloud2) * (0.42 + spec * 0.55);
  col += mix(u_c2, u_c3, 0.5) * exp(-r * 3.0) * (u_p3 * (0.35 + u_bass * 0.65));
  vec2 sg = floor(v_uv * vec2((u_res.x / max(u_res.y, 1.0)) * 46.0, 46.0));
  vec2 sf = fract(v_uv * vec2((u_res.x / max(u_res.y, 1.0)) * 46.0, 46.0)) - 0.5;
  float rnd = hash21(sg);
  if (rnd > u_p2) {
    col += vec3(0.92, 0.95, 1.0) * exp(-length(sf) * 28.0) * (0.4 + 0.6 * sin(u_time * 2.5 + rnd * 50.0)) * (0.6 + u_midHigh * 0.6);
  }
  col *= 0.42 + 0.58 * smoothstep(1.38, 0.2, r);
  col = col / (vec3(1.0) + col * 0.55);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const MATRIX_FRAG = `
${COMMON_UNIFORMS}
float hash11(float p) { return fract(sin(p * 127.1) * 43758.5453); }
void main() {
  vec2 uv = v_uv;
  vec3 col = u_c0;
  if (u_p0 < 0.5) {
    float cols = u_p1;
    float colIdx = floor(uv.x * cols);
    float colF = fract(uv.x * cols);
    float spec = texture2D(u_spec, vec2(clamp(abs(uv.x - 0.5) * 1.9, 0.0, 1.0), 0.5)).r;
    float spd = u_p2 * (0.6 + hash11(colIdx) * 0.9);
    float phase = hash11(colIdx + 17.3) * 10.0;
    float yHead = fract(uv.y - u_time * spd * 0.35 + phase);
    float trail = pow(yHead, 2.2 + u_p3) * (0.45 + spec * 0.85 + u_bass * 0.35);
    float bar = smoothstep(0.46, 0.14, abs(colF - 0.5));
    float head = exp(-(1.0 - yHead) * 32.0) * (0.55 + spec * 0.85);
    col += mix(u_c1, u_c2, hash11(colIdx + 4.1) * 0.7 + u_midHigh * 0.3) * trail * bar * 0.75;
    col += u_c3 * head * bar * 0.65;
  } else if (u_p0 < 1.5) {
    float rows = u_p1;
    float rowIdx = floor(uv.y * rows);
    float rowF = fract(uv.y * rows) - 0.5;
    float spec = texture2D(u_spec, vec2(clamp(abs(rowIdx / rows - 0.5) * 1.95, 0.0, 1.0), 0.5)).r;
    float sweep = 0.5 + 0.45 * sin(u_time * u_p2 + rowIdx * 0.65 + u_bass * 1.8);
    float beam = exp(-abs(rowF) * (10.0 + u_p3 * 6.0));
    float seg = exp(-abs(uv.x - sweep) * (3.2 - u_bass * 1.1));
    col += mix(u_c1, u_c2, clamp(uv.x + u_midHigh * 0.35, 0.0, 1.0)) * beam * seg * (0.5 + spec * 0.85 + u_bass * 0.35);
    col += u_c3 * beam * exp(-abs(uv.x - sweep) * 20.0) * (0.4 + u_bass * 0.5);
  } else {
    float cols = u_p1;
    float aspect = u_res.x / max(u_res.y, 1.0);
    float rows = floor(cols / max(aspect, 0.6) * 0.75);
    vec2 cell = vec2(floor(uv.x * cols), floor(uv.y * rows));
    vec2 cf = vec2(fract(uv.x * cols), fract(uv.y * rows));
    float specX = clamp(abs(cell.x / cols - 0.5) * 1.95, 0.0, 1.0);
    float spec = texture2D(u_spec, vec2(specX, 0.5)).r;
    float height = 1.0 - cell.y / max(rows, 1.0);
    float lit = smoothstep(height - 0.08, height + 0.08, spec * (0.85 + u_bass * 0.42) + 0.08 * sin(u_time * u_p2 + cell.x * 0.7));
    float pad = smoothstep(0.10, 0.22, cf.x) * smoothstep(0.90, 0.78, cf.x) * smoothstep(0.12, 0.24, cf.y) * smoothstep(0.88, 0.76, cf.y);
    vec3 barCol = mix(u_c1, u_c2, clamp(height * 1.1 + u_midHigh * 0.2, 0.0, 1.0));
    barCol = mix(barCol, u_c3, smoothstep(0.62, 0.95, height));
    col += barCol * pad * (0.06 + lit * (0.68 + u_bass * 0.28));
  }
  col = col / (vec3(1.0) + col * 0.55);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const METABALL_FRAG = `
${COMMON_UNIFORMS}
float hash11(float p) { return fract(sin(p * 127.1) * 43758.5453); }
void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = (v_uv - 0.5) * vec2(aspect, 1.0);
  float t = u_time * u_p2;
  float field = 0.0;
  vec3 tint = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    if (fi >= u_p0) break;
    float h1 = hash11(fi + 1.7);
    float h2 = hash11(fi + 9.3);
    float h3 = hash11(fi + 4.1);
    vec2 c = vec2(
      sin(t * (0.35 + h1 * 0.5) + fi * 2.1) * (0.38 + h2 * 0.22) * aspect * 0.8,
      cos(t * (0.30 + h2 * 0.5) + fi * 1.3) * (0.28 + h3 * 0.16)
    );
    float spec = texture2D(u_spec, vec2(fract(fi * 0.13 + 0.05) * 0.8, 0.5)).r;
    float r = u_p1 * (0.7 + h3 * 0.6) * (1.0 + u_bass * 0.35 + spec * 0.3);
    vec2 dv = p - c;
    float f = r * r / (dot(dv, dv) + 0.0006);
    field += f;
    vec3 bc = mix(u_c1, u_c2, h1);
    bc = mix(bc, u_c3, clamp(h2 * 0.5 + u_midHigh * 0.3, 0.0, 1.0));
    tint += bc * f;
  }
  vec3 base = tint / max(field, 0.0001);
  float body = smoothstep(0.9, 1.25, field);
  float rim = smoothstep(0.55, 0.9, field) - body;
  vec3 col = u_c0;
  col += base * (rim * 0.9 + body * 0.75 * (0.8 + 0.4 * sin(min(field, 3.0) * 0.9 - u_time)));
  col += base * min(field, 3.0) * 0.07 * u_p3;
  col += u_c3 * smoothstep(2.4, 4.0, field) * 0.22;
  col *= 0.5 + 0.5 * smoothstep(1.4, 0.2, length(p));
  col = col / (vec3(1.0) + col * 0.6);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const MARBLE_FRAG = `
${COMMON_UNIFORMS}
${NOISE_GLSL}
void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 centered = (v_uv - 0.5) * vec2(aspect, 1.0);
  vec2 p = centered * u_p0;
  float t = u_time * u_p2;
  vec2 q = vec2(fbm(p + vec2(0.0, t * 0.3)), fbm(p + vec2(5.2, 1.3) - t * 0.25));
  vec2 r = vec2(
    fbm(p + u_p1 * q + vec2(1.7, 9.2) + t * 0.2),
    fbm(p + u_p1 * q + vec2(8.3, 2.8) - t * 0.18)
  );
  float f = fbm(p + u_p1 * r + u_bass * 0.4);
  float m = clamp(f * 0.5 + 0.5, 0.0, 1.0);
  vec3 col = mix(u_c0, u_c1, smoothstep(0.1, 0.6, m));
  col = mix(col, u_c2, smoothstep(0.45, 0.9, length(q) * 1.2));
  col = mix(col, u_c3, smoothstep(0.55, 1.0, length(r)) * 0.8);
  float vein = pow(1.0 - abs(sin((f * 2.2 + r.x * 1.1) * 2.0 * u_p3 + t * 0.6)), 14.0);
  col += u_c3 * vein * (0.16 + u_bass * 0.3 + u_midHigh * 0.14);
  col *= 0.8;
  col *= 0.35 + 0.65 * smoothstep(1.45, 0.15, length(centered));
  col = col / (vec3(1.0) + col * 0.45);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const RAYS_FRAG = `
${COMMON_UNIFORMS}
void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = (v_uv - vec2(0.5, 0.62)) * vec2(aspect, 1.0) + vec2(0.0004, 0.0009);
  float r = length(p);
  float a = atan(p.y, p.x);
  float t = u_time;
  float symA = abs(mod(a / 6.2831853 + 0.5, 1.0) - 0.5) * 2.0;
  float spec = texture2D(u_spec, vec2(symA, 0.5)).r;
  float rays = 0.5 + 0.5 * sin(a * u_p0 + t * u_p1 + sin(a * 3.0 - t * 0.3) * 1.5);
  rays = pow(rays, 2.0 + u_p3 * 3.0);
  float rays2 = 0.5 + 0.5 * sin(a * u_p0 * 0.5 - t * u_p1 * 0.6 + 1.7);
  rays2 = pow(rays2, 3.0);
  float fall = exp(-r * (1.6 - u_bass * 0.4));
  vec3 col = u_c0 * (1.0 + (1.0 - v_uv.y) * 0.6);
  col += mix(u_c1, u_c2, clamp(r * 1.2 + u_midHigh * 0.3, 0.0, 1.0)) * (rays * 0.75 + rays2 * 0.4) * fall * (0.5 + spec * 0.9 + u_bass * 0.4);
  float sun = u_p2 + u_bass * 0.03;
  col += u_c3 * exp(-max(r - sun, 0.0) * 14.0) * (0.6 + u_bass * 0.7);
  col += u_c3 * smoothstep(sun, sun * 0.3, r) * 0.5;
  col = col / (vec3(1.0) + col * 0.6);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const SILK_FRAG = `
${COMMON_UNIFORMS}
void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 uv = v_uv;
  vec3 col = u_c0 * (1.0 + uv.y * 0.6);
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    if (fi >= u_p0) break;
    float k = fi / max(u_p0 - 1.0, 1.0);
    float spec = texture2D(u_spec, vec2(fract(fi * 0.17 + uv.x * 0.3) * 0.7, 0.5)).r;
    float y0 = 0.18 + k * 0.64;
    float w = sin(uv.x * aspect * (2.2 + k * 1.6) + u_time * u_p2 * (0.6 + k * 0.5) + fi * 1.3) * u_p1
      + sin(uv.x * aspect * (4.1 - k) - u_time * u_p2 * 0.7 + fi * 2.7) * u_p1 * 0.5
      + (spec * 0.05 + u_bass * 0.035) * sin(uv.x * 10.0 + fi);
    float d = abs(uv.y - (y0 + w));
    float thick = u_p3 * (0.7 + 0.5 * sin(uv.x * 3.0 + fi * 1.7 + u_time * 0.3));
    float core = smoothstep(thick, 0.0, d);
    float glow = exp(-d / (thick * 4.0));
    vec3 rc = mix(u_c1, u_c2, k);
    rc = mix(rc, u_c3, 0.5 + 0.5 * sin(uv.x * 2.0 + fi + u_time * 0.2));
    col += rc * (core * 0.55 + glow * 0.22) * (0.6 + spec * 0.6 + u_bass * 0.3);
  }
  col *= 0.55 + 0.45 * smoothstep(1.1, 0.2, length((uv - 0.5) * vec2(aspect, 1.0)));
  col = col / (vec3(1.0) + col * 0.55);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const BOKEH_FRAG = `
${COMMON_UNIFORMS}
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 uv = (v_uv - 0.5) * vec2(aspect, 1.0);
  vec3 col = mix(u_c0 * 1.5, u_c0 * 0.6, clamp(length(uv), 0.0, 1.0));
  for (int L = 0; L < 3; L++) {
    float fl = float(L);
    float scale = u_p0 * (1.0 + fl * 0.9);
    float sp = u_p2 * (0.4 + fl * 0.35);
    vec2 g = uv * scale + vec2(u_time * sp * 0.35, -u_time * sp * 0.6) + fl * 17.0;
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    float h = hash21(id + fl * 3.1);
    float h2 = hash21(id + 7.7 + fl);
    if (h < 0.55) continue;
    vec2 off = (vec2(h2, fract(h * 13.7)) - 0.5) * 0.3;
    float rad = (0.12 + 0.22 * h2) * u_p1 * (1.0 + u_bass * 0.25);
    float d = length(f - off);
    float spec = texture2D(u_spec, vec2(h2 * 0.8, 0.5)).r;
    float tw = 0.55 + 0.45 * sin(u_time * (0.8 + h * 2.0) + h * 40.0);
    float disk = smoothstep(rad, rad * 0.82, d);
    float ring = smoothstep(rad * 0.15, 0.0, abs(d - rad * 0.9)) * 0.6;
    vec3 bc = mix(u_c1, u_c2, h2);
    bc = mix(bc, u_c3, fract(h * 7.0) * 0.6);
    col += bc * (disk * 0.42 + ring * 0.5) * tw * (1.0 - fl * 0.25) * (0.7 + spec * 0.9 + u_bass * 0.3);
  }
  col = col / (vec3(1.0) + col * 0.55);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const MOIRE_FRAG = `
${COMMON_UNIFORMS}
vec3 acidPal(float t) {
  return u_c0 + u_c1 * cos(6.2831853 * (t + u_c2));
}
float grating(vec2 p, float freq, float ang, float phase) {
  float ca = cos(ang), sa = sin(ang);
  vec2 rp = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
  float radial = length(rp + vec2(sin(phase * 0.7) * 0.24, cos(phase * 0.5) * 0.18));
  return sin(radial * freq - phase * 2.2) * 0.6 + sin(rp.x * freq * 0.55 + phase) * 0.4;
}
void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = (v_uv - 0.5) * vec2(aspect, 1.0);
  float r = length(p);
  float spec = texture2D(u_spec, vec2(clamp(r * 1.1, 0.0, 1.0), 0.5)).r;
  float lens = 1.0 + u_bass * 0.22 * exp(-r * 2.0) + spec * 0.08;
  p *= lens;
  float freq = u_p0;
  float spd = u_p1;
  float spread = u_p2;
  float t = u_time * spd;
  float shift = u_p3 * (0.5 + u_bass * 1.8 + u_midHigh * 0.8);

  float a1 = t * 0.35 + sin(t * 0.22) * 0.6;
  float a2 = -t * 0.28 + cos(t * 0.19) * 0.8 + spread;
  float a3 = t * 0.17 + spread * 1.7 + r * 0.85;

  // RGB chromatic phase offset for genuine op-art acid shimmer.
  vec3 w1 = vec3(
    grating(p, freq, a1, t + shift),
    grating(p, freq, a1, t),
    grating(p, freq, a1, t - shift)
  );
  vec3 w2 = vec3(
    grating(p, freq * 1.07, a2, -t * 0.9 - shift * 0.7),
    grating(p, freq * 1.07, a2, -t * 0.9),
    grating(p, freq * 1.07, a2, -t * 0.9 + shift * 0.7)
  );
  vec3 w3 = vec3(
    grating(p, freq * 0.78, a3, t * 0.65 + shift * 0.5),
    grating(p, freq * 0.78, a3, t * 0.65),
    grating(p, freq * 0.78, a3, t * 0.65 - shift * 0.5)
  );

  vec3 interference = (w1 + w2) * 0.5 + w3 * 0.35;
  vec3 ridges = pow(max(vec3(0.0), 1.0 - abs(interference) * 0.95), vec3(2.8));
  float hueBase = dot(interference, vec3(0.333)) * 0.45 + r * 0.5 - u_time * 0.14 + u_midHigh * 0.45;
  vec3 pal = acidPal(hueBase);
  vec3 col = pal * (0.28 + 0.72 * ridges);
  col += acidPal(hueBase + 0.35) * ridges * (0.35 + u_bass * 0.55 + spec * 0.35);
  col += mix(u_c3, acidPal(u_time * 0.25), 0.4) * pow(max(0.0, 1.0 - abs(w1.g - w2.g)), 6.0) * 0.18;
  col *= 0.38 + 0.62 * smoothstep(1.42, 0.16, r);
  col = col / (vec3(1.0) + col * 0.78);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const FRACTAL_FRAG = `
${COMMON_UNIFORMS}
vec3 fracPal(float t) {
  return u_c0 + u_c1 * cos(6.2831853 * (t + u_c2));
}
void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = (v_uv - 0.5) * vec2(aspect, 1.0) * u_p0;
  float r0 = length(p);
  float spec = texture2D(u_spec, vec2(clamp(r0 * 0.55, 0.0, 1.0), 0.5)).r;
  float rot = u_time * 0.14 + sin(u_time * 0.23) * 0.28;
  float cr = cos(rot), sr = sin(rot);
  p = vec2(p.x * cr - p.y * sr, p.x * sr + p.y * cr);
  if (u_p3 > 2.5) {
    float a = atan(p.y, p.x);
    float seg = 6.2831853 / u_p3;
    a = abs(mod(a, seg) - seg * 0.5);
    p = vec2(cos(a), sin(a)) * length(p);
  }
  float t = u_time * u_p1;
  // Classic drifting Julia constants that stay rich and connected.
  vec2 c = vec2(
    u_p2 * cos(t * 0.7) + 0.11 * sin(t * 1.13) + u_bass * 0.035,
    u_p2 * sin(t * 0.53) + 0.09 * cos(t * 0.89) - u_midHigh * 0.03
  );
  vec2 z = p;
  float trap = 100.0;
  float trapCross = 100.0;
  float glow = 0.0;
  float iter = 0.0;
  for (int i = 0; i < 28; i++) {
    z = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c;
    float m2 = dot(z, z);
    trap = min(trap, abs(length(z) - 0.65));
    trapCross = min(trapCross, min(abs(z.x), abs(z.y)));
    glow += exp(-m2 * 0.45) * 0.055;
    if (m2 > 24.0) {
      iter = float(i) - log2(max(log2(max(m2, 1.001)), 0.001));
      break;
    }
    iter = float(i);
  }
  float fi = iter / 28.0;
  float hue = fi * 1.35 + trap * 0.9 - u_time * 0.11 + u_midHigh * 0.35;
  float filament = exp(-trapCross * (9.0 - u_bass * 2.5)) + exp(-trap * 11.0) * 0.75;
  vec3 col = fracPal(hue) * (0.24 + glow * (0.95 + u_bass * 0.55));
  col += fracPal(hue + 0.32) * filament * (0.55 + u_bass * 0.55 + spec * 0.45);
  col += mix(u_c3, fracPal(hue + 0.55), 0.5) * pow(clamp(fi, 0.0, 1.0), 1.8) * (0.45 + spec * 0.45);
  col *= 0.42 + 0.58 * smoothstep(2.4, 0.2, r0);
  col = col / (vec3(1.0) + col * 0.72);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const HYPERGRID_FRAG = `
${COMMON_UNIFORMS}
vec3 hyperPal(float t) {
  return u_c0 + u_c1 * cos(6.2831853 * (t + u_c2));
}
void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 uv = (v_uv - 0.5) * vec2(aspect, 1.0);
  float r0 = length(uv);
  float spec = texture2D(u_spec, vec2(clamp(r0 * 1.15, 0.0, 1.0), 0.5)).r;
  float t = u_time * u_p2;
  vec2 p = uv * u_p0 * (1.0 - u_bass * 0.14);
  float rot0 = t * 0.18;
  float c0 = cos(rot0), s0 = sin(rot0);
  p = vec2(p.x * c0 - p.y * s0, p.x * s0 + p.y * c0);

  vec3 col = vec3(0.0);
  float fold = u_p1 + sin(t * 0.45) * 0.14 + u_bass * 0.08;
  float twist = u_p3;
  float cs = cos(twist + sin(t * 0.31) * 0.35);
  float sn = sin(twist + sin(t * 0.31) * 0.35);

  float minDist = 10.0;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    p = abs(p) - fold;
    float d2 = max(dot(p, p), 0.38);
    p = (p / d2) * 0.88;
    p = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs);
    p += vec2(sin(t * 0.37 + fi * 0.9), cos(t * 0.29 + fi * 1.1)) * 0.08;
    float lp = length(p);
    minDist = min(minDist, abs(lp - 0.92));
    float arch = exp(-abs(sin(p.x * 1.45 + t * 0.7) * sin(p.y * 1.45 - t * 0.55)) * 7.5);
    float ring = exp(-abs(lp - 0.88 - 0.28 * sin(t * 0.65 + fi * 1.4)) * 9.0);
    float hue = fi * 0.22 + lp * 0.38 - t * 0.16 + u_midHigh * 0.4;
    col += hyperPal(hue) * arch * (0.26 + fi * 0.05 + u_bass * 0.18);
    col += mix(hyperPal(hue + 0.36), u_c3, 0.32) * ring * (0.42 + spec * 0.52 + u_bass * 0.24);
  }
  col += hyperPal(minDist * 1.8 - t * 0.2 + r0 * 0.5) * exp(-minDist * 10.0) * (0.42 + u_bass * 0.45);
  col *= 0.44 + 0.56 * smoothstep(1.38, 0.15, r0);
  col = col / (vec3(1.0) + col * 0.78);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const FERRO_FRAG = `
${COMMON_UNIFORMS}
float ferroHeight(vec2 p, float t, float freq, float rip) {
  float h = 0.0;
  h += sin(p.x * freq + t * 1.2) * cos(p.y * freq * 0.92 - t * 0.9);
  h += 0.6 * sin((p.x * 0.72 + p.y * 0.69) * freq * 1.55 - t * 1.45);
  h += 0.45 * cos((p.x * -0.58 + p.y * 0.81) * freq * 2.05 + t * 1.15);
  float r = sqrt(dot(p, p) + 0.012);
  h += sin(r * (freq * 3.1) - t * 2.4) * (0.38 + rip);
  return h;
}
vec3 thinFilm(float phase) {
  // Soap-bubble / liquid-chrome rainbow interference modulated by palette hues.
  vec3 spec = 0.5 + 0.5 * cos(6.2831853 * (phase + vec3(0.0, 0.33, 0.67)));
  vec3 tint = mix(u_c1, u_c2, 0.5 + 0.5 * sin(phase * 3.14159));
  tint = mix(tint, u_c3, 0.5 + 0.5 * cos(phase * 2.1 + 1.1));
  return mix(spec, tint, u_p3);
}
void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = (v_uv - 0.5) * vec2(aspect, 1.0);
  float r = length(p);
  float spec = texture2D(u_spec, vec2(clamp(r * 1.2, 0.0, 1.0), 0.5)).r;
  float t = u_time * u_p1;
  float freq = u_p0;
  float rip = u_bass * 0.55 + spec * 0.35;
  float eps = 0.015;
  float h0 = ferroHeight(p, t, freq, rip);
  float hx = ferroHeight(p + vec2(eps, 0.0), t, freq, rip);
  float hy = ferroHeight(p + vec2(0.0, eps), t, freq, rip);
  vec3 n = normalize(vec3((h0 - hx) * u_p2, (h0 - hy) * u_p2, 1.0));
  vec3 viewDir = normalize(vec3(-p * 0.6, 1.0));
  vec3 refl = reflect(-viewDir, n);
  float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 2.6);
  float filmPhase = dot(n, viewDir) * 2.4 + h0 * 0.28 + refl.x * 0.45 - u_time * 0.14 + u_midHigh * 0.45;
  vec3 irid = thinFilm(filmPhase);

  vec3 l1 = normalize(vec3(sin(t * 0.65), cos(t * 0.5), 0.75));
  vec3 l2 = normalize(vec3(-cos(t * 0.48), sin(t * 0.72), 0.68));
  float s1 = pow(max(dot(refl, l1), 0.0), 18.0);
  float s2 = pow(max(dot(refl, l2), 0.0), 14.0);
  vec3 col = u_c0 + irid * (0.28 + 0.92 * fresnel) * (0.80 + u_bass * 0.42);
  col += mix(u_c1, irid, 0.65) * s1 * (1.10 + spec * 0.75);
  col += mix(u_c2, u_c3, 0.45) * s2 * (0.95 + u_bass * 0.55);
  col *= 0.46 + 0.54 * smoothstep(1.42, 0.14, r);
  col = col / (vec3(1.0) + col * 0.7);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const WARP_FRAG = `
${COMMON_UNIFORMS}
vec3 warpPal(float t) {
  return u_c0 + u_c1 * cos(6.2831853 * (t + u_c2));
}
float spiralPattern(float lr, float a, float t, float arms, float twist, float waveAmp) {
  float ang = a * arms + lr * twist - t * 2.0;
  float wave = sin(lr * 5.2 - t * 2.8 + sin(ang) * waveAmp);
  float armsBand = sin(ang + sin(lr * 3.0 - t) * 1.1);
  return wave * 0.55 + armsBand * 0.55;
}
void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = (v_uv - 0.5) * vec2(aspect, 1.0);
  float r = length(p);
  float lr = log(max(r, 0.015));
  float a = atan(p.y, p.x);
  float symA = abs(mod(a / 6.2831853 + 0.5, 1.0) - 0.5) * 2.0;
  float spec = texture2D(u_spec, vec2(symA, 0.5)).r;
  float t = u_time * u_p2;
  float arms = u_p0;
  float twist = u_p1 + sin(t * 0.38) * 1.4 + u_bass * 0.75;
  float waveAmp = u_p3 + spec * 0.85;
  float lag = 0.09 + u_bass * 0.12 + u_midHigh * 0.08;

  // RGB time-lag spiral creates unmistakable psychedelic trail separation.
  float vR = spiralPattern(lr, a, t + lag, arms, twist, waveAmp);
  float vG = spiralPattern(lr, a, t, arms, twist, waveAmp);
  float vB = spiralPattern(lr, a, t - lag, arms, twist, waveAmp);
  vec3 v = vec3(vR, vG, vB);
  vec3 sharp = smoothstep(-0.35, 0.65, v);
  vec3 glowEdge = exp(-abs(v) * 4.2);
  float hue = (vG * 0.35 + lr * 0.28 + a / 6.2831853) - u_time * 0.12 + u_midHigh * 0.38;
  vec3 col = warpPal(hue) * (0.20 + 0.58 * sharp);
  col += mix(warpPal(hue + 0.28), u_c3, 0.25) * glowEdge * (0.48 + u_bass * 0.48 + spec * 0.32);
  // Dark pulsing iris at center keeps lyrics calm and adds hypnosis depth.
  float pupil = smoothstep(0.03, 0.17, r);
  col *= pupil;
  col += warpPal(u_time * 0.22 + 0.2) * exp(-abs(r - (0.09 + u_bass * 0.03)) * 34.0) * (0.55 + u_bass * 0.55);
  col *= 0.42 + 0.58 * smoothstep(1.38, 0.18, r);
  col = col / (vec3(1.0) + col * 0.76);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const GYROID_FRAG = `
${COMMON_UNIFORMS}
vec3 gyrPal(float t) {
  return u_c0 + u_c1 * cos(6.2831853 * (t + u_c2));
}
vec2 gyrPath(float z) {
  return vec2(sin(z * 0.24) * 0.85, cos(z * 0.19) * 0.65);
}
float gyrField(vec3 p, float scale) {
  p *= scale;
  return dot(sin(p), cos(p.yzx));
}
float gyrMap(vec3 p, float scale, float carve) {
  vec2 tunnel = p.xy - gyrPath(p.z);
  float cyl = carve - length(tunnel);
  float g = gyrField(p, scale) / max(scale, 0.2);
  float g2 = gyrField(p * 1.9 + vec3(0.0, 0.0, u_time * 0.35), scale) * 0.16;
  return max(cyl, -abs(g) * 0.55 + 0.16 + g2);
}
void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 uv = (v_uv - 0.5) * vec2(aspect, 1.0);
  float spec = texture2D(u_spec, vec2(clamp(length(uv) * 1.1, 0.0, 1.0), 0.5)).r;
  float spd = u_p0;
  float scale = u_p1;
  float carve = u_p2 + u_bass * 0.22;
  float glowAmt = u_p3;

  float z0 = u_time * spd;
  vec3 ro = vec3(gyrPath(z0), z0);
  vec3 look = vec3(gyrPath(z0 + 1.8), z0 + 1.8);
  vec3 fwd = normalize(look - ro);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
  vec3 up = cross(fwd, right);
  float roll = sin(u_time * 0.22) * 0.35;
  float cr = cos(roll), sr = sin(roll);
  uv = vec2(uv.x * cr - uv.y * sr, uv.x * sr + uv.y * cr);
  vec3 rd = normalize(fwd + uv.x * right * 1.15 + uv.y * up * 1.15);

  float t = 0.0;
  vec3 acc = vec3(0.0);
  bool hit = false;
  for (int i = 0; i < 36; i++) {
    vec3 p = ro + rd * t;
    float d = gyrMap(p, scale, carve);
    float hue = t * 0.14 + p.z * 0.06 - u_time * 0.12 + u_midHigh * 0.4;
    acc += gyrPal(hue) * (0.014 * glowAmt / (abs(d) + 0.045));
    if (d < 0.008) {
      hit = true;
      break;
    }
    t += clamp(d * 0.65, 0.04, 0.45);
    if (t > 14.0) break;
  }

  vec3 col = acc * (0.72 + u_bass * 0.35 + spec * 0.28);
  if (hit) {
    vec3 p = ro + rd * t;
    float e = 0.015;
    float d0 = gyrMap(p, scale, carve);
    vec3 n = normalize(vec3(
      gyrMap(p + vec3(e, 0.0, 0.0), scale, carve) - d0,
      gyrMap(p + vec3(0.0, e, 0.0), scale, carve) - d0,
      gyrMap(p + vec3(0.0, 0.0, e), scale, carve) - d0
    ));
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
    float rim = max(dot(reflect(rd, n), normalize(vec3(0.3, 0.6, 0.7))), 0.0);
    float hue = p.z * 0.08 + dot(n, rd) * 0.4 - u_time * 0.1;
    vec3 surf = gyrPal(hue) * (0.18 + fres * 0.95) + u_c3 * pow(rim, 14.0) * (0.55 + spec * 0.65);
    float fog = exp(-t * 0.17);
    col = mix(col * 0.85, surf + col * 0.55, fog);
  }
  col += gyrPal(u_time * 0.15 + 0.4) * exp(-t * 0.28) * 0.16;
  col *= 0.46 + 0.54 * smoothstep(1.38, 0.14, length(uv));
  col = col / (vec3(1.0) + col * 0.82);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const SINGULARITY_FRAG = `
${COMMON_UNIFORMS}
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
float fbm2(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p *= 2.04;
    a *= 0.5;
  }
  return v;
}
vec3 diskColor(float temp, float streak, float doppler) {
  vec3 c = mix(u_c2, u_c1, smoothstep(0.0, 0.65, temp));
  c = mix(c, u_c3, smoothstep(0.45, 1.0, temp * 0.85 + streak * 0.45));
  return c * (0.28 + streak * 1.15) * doppler;
}
void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 uv = (v_uv - 0.5) * vec2(aspect, 1.0);
  float roll = -0.22 + sin(u_time * 0.14) * 0.06;
  float cr = cos(roll), sr = sin(roll);
  vec2 p = vec2(uv.x * cr - uv.y * sr, uv.x * sr + uv.y * cr);

  float rs = 0.175 + u_bass * 0.012;
  float spin = u_p2;
  float diskOuter = 0.58 * (u_p3 / 3.25) + u_bass * 0.06;
  float r = length(p);
  float a = atan(p.y, p.x);
  float symA = abs(mod(a / 6.2831853 + 0.5, 1.0) - 0.5) * 2.0;
  float spec = texture2D(u_spec, vec2(symA, 0.5)).r;

  // Warped background starfield lensed radially outward around the event horizon.
  vec2 lensUv = p * (1.0 - (rs * rs * 1.15) / max(r * r + 0.02, 0.02));
  vec2 sg = floor(lensUv * 26.0), sf = fract(lensUv * 26.0) - 0.5;
  float starRnd = hash21(sg);
  vec3 col = u_c0 * (0.75 + 0.35 * smoothstep(0.9, 0.2, r));
  if (starRnd > 0.94 && r > rs * 1.08) {
    float tw = 0.55 + 0.45 * sin(u_time * (1.6 + starRnd * 3.0) + starRnd * 30.0);
    col += mix(u_c3, vec3(1.0), 0.65) * exp(-length(sf) * 22.0) * tw * (0.75 + u_midHigh * 0.6);
  }

  // Relativistic Doppler beaming: left/approaching side burns brighter.
  float doppler = clamp(0.72 + 0.52 * (-p.x / max(r, 0.12)), 0.32, 1.48);

  // 1) Gravitationally lensed far-side disk arching OVER the top and UNDER the bottom of the black hole.
  float archBase = rs * 1.14;
  float archW = 0.085 + 0.095 * abs(sin(a));
  float archDist = max(0.0, r - archBase);
  float archBand = smoothstep(rs * 0.96, rs * 1.08, r) * exp(-archDist / max(archW, 0.05));
  float archSwirl = fbm2(vec2(archDist * 14.0 - u_time * spin * 0.9, a * 3.2 - u_time * spin * 1.1));
  float archStreaks = fbm2(vec2(archDist * 28.0, a * 6.0 - u_time * spin * 1.7));
  float archTemp = clamp(1.0 - archDist / max(archW * 2.1, 0.1), 0.0, 1.0);
  vec3 archCol = diskColor(archTemp, archSwirl * 0.65 + archStreaks * 0.55, doppler);
  col += archCol * archBand * (0.78 + abs(sin(a)) * 0.55) * (0.85 + u_bass * 0.35 + spec * 0.32);

  // 2) Pitch-black event horizon shadow sphere (hides rear half inside rs).
  float shadow = 1.0 - smoothstep(rs - 0.014, rs + 0.014, r);
  col *= 1.0 - shadow;

  // 3) Foreground equatorial accretion disk sweeping cleanly across the front!
  vec2 dp = vec2(p.x, p.y * (5.6 - u_p0 * 3.0));
  float dr = length(dp);
  float da = atan(dp.y, dp.x);
  float diskMask = smoothstep(rs * 1.02, rs * 1.38, dr) * (1.0 - smoothstep(diskOuter * 0.55, diskOuter, dr));
  float frontMask = smoothstep(-0.08, 0.03, -p.y) + (1.0 - shadow) * smoothstep(-0.03, 0.08, p.y);
  frontMask = clamp(frontMask, 0.0, 1.0);
  float dSwirl = fbm2(vec2(dr * 9.0 - u_time * spin * 0.75, da * 2.4 + dr * 7.0 - u_time * spin * 1.35));
  float dStreaks = fbm2(vec2(dr * 22.0 + u_time * 0.3, da * 4.0 - u_time * spin * 2.1));
  float dTemp = clamp(1.0 - (dr - rs) / max(diskOuter - rs, 0.15), 0.0, 1.0);
  vec3 dCol = diskColor(dTemp, dSwirl * 0.6 + dStreaks * 0.65, doppler);
  // Thin razor edge right at the front equator creates the iconic Interstellar glow bar.
  float equatorGlow = exp(-abs(p.y) * 32.0) * smoothstep(rs * 0.92, rs * 1.25, abs(p.x)) * (1.0 - smoothstep(diskOuter * 0.5, diskOuter * 1.05, abs(p.x)));
  col += dCol * diskMask * frontMask * (0.95 + u_bass * 0.38 + spec * 0.45);
  col += mix(u_c1, u_c3, 0.72) * equatorGlow * doppler * (0.65 + u_bass * 0.45);

  // 4) Razor-sharp Einstein photon ring hugging the black shadow edge.
  float photonRing = exp(-abs(r - rs * 1.015) * 48.0);
  col += mix(u_c1, u_c3, 0.75) * photonRing * (1.1 + u_bass * 0.55);

  // Soft outer corona haze.
  col += mix(u_c2, u_c1, 0.45) * exp(-max(r - rs, 0.0) * 5.2) * (1.0 - shadow) * 0.18;

  col *= 0.48 + 0.52 * smoothstep(1.38, 0.16, r);
  col = col / (vec3(1.0) + col * 0.72);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const PRISMCUBE_FRAG = `
${COMMON_UNIFORMS}
vec3 prismPal(float t) {
  return u_c0 + u_c1 * cos(6.2831853 * (t + u_c2));
}
float sdOcta(vec3 p, float s) {
  p = abs(p);
  return (p.x + p.y + p.z - s) * 0.57735027;
}
float sdBoxFrame(vec3 p, float b, float e) {
  p = abs(p) - b;
  vec3 q = abs(p + e) - e;
  return min(min(
    length(max(vec3(p.x, q.y, q.z), 0.0)) + min(max(p.x, max(q.y, q.z)), 0.0),
    length(max(vec3(q.x, p.y, q.z), 0.0)) + min(max(q.x, max(p.y, q.z)), 0.0)),
    length(max(vec3(q.x, q.y, p.z), 0.0)) + min(max(q.x, max(q.y, p.z)), 0.0));
}
mat2 rot2(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float prismMap(vec3 p, float cell, float twist, out float matId) {
  p.xy *= rot2(p.z * twist + u_time * 0.14);
  vec3 q = mod(p + cell * 0.5, cell) - cell * 0.5;
  q.xz *= rot2(u_time * 0.65);
  q.xy *= rot2(u_time * 0.48);
  float oct = sdOcta(q, 0.34 + u_bass * 0.11);
  float frame = sdBoxFrame(q, 0.58 + u_midHigh * 0.06, 0.025);
  float ring = abs(length(q.xy) - (0.72 + u_bass * 0.08)) + abs(q.z) * 0.6 - 0.018;
  float d = min(oct, min(frame, ring));
  matId = d == oct ? 0.0 : (d == frame ? 1.0 : 2.0);
  return d;
}
void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 uv = (v_uv - 0.5) * vec2(aspect, 1.0);
  float spec = texture2D(u_spec, vec2(clamp(length(uv) * 1.15, 0.0, 1.0), 0.5)).r;
  float spd = u_p0;
  float cell = u_p1;
  float twist = u_p2;
  float glowAmt = u_p3;

  vec3 ro = vec3(0.0, 0.0, u_time * spd);
  vec3 rd = normalize(vec3(uv * 1.18, 1.0));
  float t = 0.25;
  vec3 col = vec3(0.0);
  float matId = 0.0;

  // Crisp dark-space volumetric neon raymarching glow.
  for (int i = 0; i < 36; i++) {
    vec3 p = ro + rd * t;
    float d = prismMap(p, cell, twist, matId);
    float hue = t * 0.095 + p.z * 0.075 + matId * 0.32 - u_time * 0.16 + u_midHigh * 0.38;
    float pulse = 0.85 + 0.45 * u_bass + spec * 0.4;
    float fall = exp(-t * 0.16);
    float energy = (0.0052 * glowAmt / (abs(d) + 0.014)) * fall * pulse;
    col += (matId < 0.5 ? mix(prismPal(hue), u_c3, 0.3) : prismPal(hue)) * energy * energy * 3.8;
    t += max(abs(d) * 0.72, 0.06);
    if (t > 13.0) break;
  }
  col = col + u_c0 * 0.05;
  col *= 0.45 + 0.55 * smoothstep(1.35, 0.14, length(uv));
  col = col / (vec3(1.0) + col * 0.78);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const PROTEAN_FRAG = `
${COMMON_UNIFORMS}
${NOISE_GLSL}
float cloudMap(vec3 p, float t, float freq) {
  vec2 q = p.xy * freq;
  float z = p.z * 0.52 - t * 0.42;
  float a = z * 0.45;
  float c = cos(a), s = sin(a);
  q = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  float w = fbm(q + vec2(sin(z), cos(z)) * 0.9);
  float w2 = fbm(q * 1.65 - vec2(z * 0.65, w * 1.4));
  return smoothstep(0.22, 0.88, w * 0.8 + w2 * 0.9 + 0.15);
}
void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 uv = (v_uv - 0.5) * vec2(aspect, 1.0);
  float r0 = length(uv);
  float spec = texture2D(u_spec, vec2(clamp(r0 * 1.05, 0.0, 1.0), 0.5)).r;
  float spd = u_p0;
  float freq = u_p1;
  float densityMul = u_p2;
  float boltAmt = u_p3;
  float t = u_time * spd;

  vec3 ro = vec3(sin(t * 0.2) * 0.35, cos(t * 0.16) * 0.28, t * 0.85);
  vec3 rd = normalize(vec3(uv * 1.25, 1.0));
  vec3 col = u_c0 * (0.45 + 0.55 * (1.0 - r0));
  float trans = 1.0;

  // High-contrast volumetric storm vortex: dark voids + blazing glowing cloud edges + lightning core.
  for (int i = 0; i < 16; i++) {
    float fi = float(i);
    float d = 0.75 + fi * 0.26;
    vec3 p = ro + rd * d;
    float dens = cloudMap(p, t, freq) * densityMul;
    if (dens < 0.01) continue;
    float densLit = cloudMap(p + vec3(0.0, 0.18, 0.20), t, freq) * densityMul;
    float shadow = clamp(1.0 - (densLit - dens) * 4.5, 0.08, 1.4);
    float depthT = fi / 15.0;
    vec3 tint = mix(u_c1, u_c2, clamp(depthT + 0.3 * sin(p.z * 0.7 + u_midHigh * 2.0), 0.0, 1.0));
    float core = exp(-length(p.xy - ro.xy) * 2.6);
    float rim = smoothstep(0.01, 0.22, dens) * exp(-dens * 1.8);
    float flash = boltAmt * pow(max(0.0, sin(t * 3.5 + fi * 1.7) * sin(t * 2.1 + p.x * 2.8)), 9.0) * (0.35 + u_bass * 1.5);
    vec3 sampleCol = tint * (0.14 + shadow * 0.88) + mix(tint, u_c3, 0.7) * (rim * 0.42 + core * 0.45 + flash * 1.45 + spec * 0.2);
    float alpha = clamp(dens * 0.30, 0.0, 0.52);
    col += trans * sampleCol * alpha * (0.9 + u_bass * 0.35);
    trans *= 1.0 - alpha * 0.92;
    if (trans < 0.05) break;
  }
  col += mix(u_c1, u_c3, 0.45) * exp(-r0 * 4.8) * (0.28 + u_bass * 0.38);
  col *= 0.44 + 0.56 * smoothstep(1.38, 0.14, r0);
  col = col / (vec3(1.0) + col * 0.78);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const TRUCHET_FRAG = `
${COMMON_UNIFORMS}
float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
vec3 truPal(float t) {
  return u_c0 + u_c1 * cos(6.2831853 * (t + u_c2));
}
vec3 truchetLayer(vec2 uv, float scale, float t, float width, float packetSpd, float spec) {
  vec2 g = uv * scale;
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5;
  float h = hash21(id);
  if (h < 0.5) f.x = -f.x;
  vec2 c1 = f - vec2(0.5);
  vec2 c2 = f + vec2(0.5);
  bool pickFirst = length(c1) < length(c2);
  vec2 c = pickFirst ? c1 : c2;
  float d = abs(length(c) - 0.5);
  float ang = atan(c.y, c.x);
  float check = mod(id.x + id.y, 2.0) * 2.0 - 1.0;
  float flow = sin(ang * 4.0 + t * packetSpd * check + h * 12.0);
  float packet = pow(max(0.0, flow), 5.0);
  float tube = exp(-d * (width - u_bass * 4.0));
  float core = smoothstep(0.055 + u_bass * 0.015, 0.0, d);
  float hue = dot(uv, vec2(0.45, 0.35)) + length(uv) * 0.42 - t * 0.14 + u_midHigh * 0.4;
  vec3 tint = truPal(hue);
  vec3 col = tint * tube * (0.55 + u_bass * 0.4 + spec * 0.35);
  col += mix(tint, u_c3, 0.55) * core * (0.35 + packet * (0.95 + u_bass * 0.55));
  return col;
}
void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 uv = (v_uv - 0.5) * vec2(aspect, 1.0);
  float r = length(uv);
  float spec = texture2D(u_spec, vec2(clamp(r * 1.1, 0.0, 1.0), 0.5)).r;
  float scale = u_p0;
  float spd = u_p1;
  float width = u_p2;
  float rotSpd = u_p3;
  float t = u_time * spd;

  float a1 = u_time * rotSpd;
  float c1 = cos(a1), s1 = sin(a1);
  vec2 uv1 = vec2(uv.x * c1 - uv.y * s1, uv.x * s1 + uv.y * c1) + vec2(t * 0.18, t * 0.11);
  float a2 = -u_time * rotSpd * 0.6 + 0.7;
  float c2 = cos(a2), s2 = sin(a2);
  vec2 uv2 = vec2(uv.x * c2 - uv.y * s2, uv.x * s2 + uv.y * c2) + vec2(-t * 0.12, t * 0.15);

  vec3 col = truchetLayer(uv1, scale, t, width, 2.2, spec);
  col += truchetLayer(uv2, scale * 1.75, -t * 0.85, width * 1.15, 2.8, spec) * 0.52;
  col *= 0.44 + 0.56 * smoothstep(1.38, 0.15, r);
  col = col / (vec3(1.0) + col * 0.78);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

function getEngineFragSource(engine: FxEngine): string {
  switch (engine) {
    case 'kaleidoscope':
      return KALEIDOSCOPE_FRAG
    case 'melt':
      return MELT_FRAG
    case 'plasma':
      return PLASMA_FRAG
    case 'aurora':
      return AURORA_FRAG
    case 'tunnel':
      return TUNNEL_FRAG
    case 'voronoi':
      return VORONOI_FRAG
    case 'waveform':
      return WAVEFORM_FRAG
    case 'caustics':
      return CAUSTICS_FRAG
    case 'nebula':
      return NEBULA_FRAG
    case 'matrix':
      return MATRIX_FRAG
    case 'metaball':
      return METABALL_FRAG
    case 'marble':
      return MARBLE_FRAG
    case 'rays':
      return RAYS_FRAG
    case 'silk':
      return SILK_FRAG
    case 'bokeh':
      return BOKEH_FRAG
    case 'moire':
      return MOIRE_FRAG
    case 'fractal':
      return FRACTAL_FRAG
    case 'hypergrid':
      return HYPERGRID_FRAG
    case 'ferro':
      return FERRO_FRAG
    case 'warp':
      return WARP_FRAG
    case 'gyroid':
      return GYROID_FRAG
    case 'singularity':
      return SINGULARITY_FRAG
    case 'prismcube':
      return PRISMCUBE_FRAG
    case 'protean':
      return PROTEAN_FRAG
    case 'truchet':
      return TRUCHET_FRAG
    default: {
      const labSrc = buildLabFragSource(engine, COMMON_UNIFORMS, NOISE_GLSL)
      return labSrc ?? KALEIDOSCOPE_FRAG
    }
  }
}

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, src)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

function linkProgram(
  gl: WebGLRenderingContext,
  vert: WebGLShader,
  fragSrc: string,
): WebGLProgram | null {
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc)
  if (!frag) return null
  const program = gl.createProgram()
  if (!program) {
    gl.deleteShader(frag)
    return null
  }
  gl.attachShader(program, vert)
  gl.attachShader(program, frag)
  gl.linkProgram(program)
  gl.deleteShader(frag)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return null
  }
  return program
}

function compileEngine(
  gl: WebGLRenderingContext,
  vert: WebGLShader,
  engine: FxEngine,
): CompiledEngine | null {
  const program = linkProgram(gl, vert, getEngineFragSource(engine))
  if (!program) return null
  return {
    engine,
    program,
    aPos: gl.getAttribLocation(program, 'a_pos'),
    uRes: gl.getUniformLocation(program, 'u_res'),
    uTime: gl.getUniformLocation(program, 'u_time'),
    uBass: gl.getUniformLocation(program, 'u_bass'),
    uMidHigh: gl.getUniformLocation(program, 'u_midHigh'),
    uSpec: gl.getUniformLocation(program, 'u_spec'),
    uCoverPrev: gl.getUniformLocation(program, 'u_coverPrev'),
    uCover: gl.getUniformLocation(program, 'u_cover'),
    uCoverPrevAspect: gl.getUniformLocation(program, 'u_coverPrevAspect'),
    uCoverAspect: gl.getUniformLocation(program, 'u_coverAspect'),
    uCoverMix: gl.getUniformLocation(program, 'u_coverMix'),
    uC0: gl.getUniformLocation(program, 'u_c0'),
    uC1: gl.getUniformLocation(program, 'u_c1'),
    uC2: gl.getUniformLocation(program, 'u_c2'),
    uC3: gl.getUniformLocation(program, 'u_c3'),
    uP0: gl.getUniformLocation(program, 'u_p0'),
    uP1: gl.getUniformLocation(program, 'u_p1'),
    uP2: gl.getUniformLocation(program, 'u_p2'),
    uP3: gl.getUniformLocation(program, 'u_p3'),
  }
}

function createRenderTarget(gl: WebGLRenderingContext, w: number, h: number): RenderTarget | null {
  const tex = gl.createTexture()
  const fbo = gl.createFramebuffer()
  if (!tex || !fbo) {
    if (tex) gl.deleteTexture(tex)
    if (fbo) gl.deleteFramebuffer(fbo)
    return null
  }
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  if (!ok) {
    gl.deleteTexture(tex)
    gl.deleteFramebuffer(fbo)
    return null
  }
  return { fbo, tex, w, h }
}

function uploadFallbackCover(gl: WebGLRenderingContext) {
  const pixels = new Uint8Array([36, 18, 72, 255, 180, 48, 128, 255, 24, 98, 148, 255, 66, 26, 98, 255])
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
}

function createFallbackCoverTexture(gl: WebGLRenderingContext): WebGLTexture | null {
  const tex = gl.createTexture()
  if (!tex) return null
  gl.bindTexture(gl.TEXTURE_2D, tex)
  uploadFallbackCover(gl)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return tex
}

function createSpectrumTexture(gl: WebGLRenderingContext): WebGLTexture | null {
  const tex = gl.createTexture()
  if (!tex) return null
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, SPEC_BINS, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, new Uint8Array(SPEC_BINS))
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return tex
}

export function LyricPsychedelicCanvas({
  mode,
  songKey,
  coverUrl,
  syncCoverColors = true,
  isPlaying,
  active,
  onUnavailable,
}: LyricPsychedelicCanvasProps) {
  const { canvasRef, contextEpoch } = useWebGLCanvas()
  const isPlayingRef = useRef(isPlaying)
  const activeRef = useRef(active)
  const syncCoverColorsRef = useRef(syncCoverColors)
  const variantSeed = useLyricFxStore((s) => s.variantSeed)
  const variantSeedRef = useRef(variantSeed)
  const onUnavailableRef = useRef(onUnavailable)
  const glRef = useRef<WebGLRenderingContext | null>(null)
  const coverPrevTexRef = useRef<WebGLTexture | null>(null)
  const coverTexRef = useRef<WebGLTexture | null>(null)
  const coverPrevAspectRef = useRef(1.0)
  const coverAspectRef = useRef(1.0)
  const coverMixRef = useRef(1.0)
  const loadedCoverUrlRef = useRef('')
  const targetPaletteRef = useRef<[number, number, number][]>(
    DEFAULT_FLUID_PALETTE.map((c) => [...c] as [number, number, number]),
  )
  const displayPaletteRef = useRef<[number, number, number][]>(
    DEFAULT_FLUID_PALETTE.map((c) => [...c] as [number, number, number]),
  )
  const currentPresetIdRef = useRef<string | null>(null)
  const lastRandomSongKeyRef = useRef<number | string | undefined | null>(null)
  const switchToPresetRef = useRef<((presetId: string) => void) | null>(null)
  const wakeLoopRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    isPlayingRef.current = isPlaying
  }, [isPlaying])

  useEffect(() => {
    syncCoverColorsRef.current = syncCoverColors
    wakeLoopRef.current?.()
  }, [syncCoverColors])

  useEffect(() => {
    variantSeedRef.current = variantSeed
    wakeLoopRef.current?.()
  }, [variantSeed])

  useEffect(() => {
    onUnavailableRef.current = onUnavailable
  }, [onUnavailable])

  useEffect(() => {
    activeRef.current = active
    if (active) wakeLoopRef.current?.()
  }, [active])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || contextEpoch === null) return
    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    })
    if (!gl) {
      onUnavailableRef.current?.()
      return
    }
    glRef.current = gl

    const vert = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC)
    if (!vert) {
      glRef.current = null
      onUnavailableRef.current?.()
      return
    }

    const blendProgram = linkProgram(gl, vert, BLEND_FRAG)
    const blendAPos = blendProgram ? gl.getAttribLocation(blendProgram, 'a_pos') : -1
    const blendTexA = blendProgram ? gl.getUniformLocation(blendProgram, 'u_texA') : null
    const blendTexB = blendProgram ? gl.getUniformLocation(blendProgram, 'u_texB') : null
    const blendMix = blendProgram ? gl.getUniformLocation(blendProgram, 'u_mix') : null

    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)

    const specTex = createSpectrumTexture(gl)
    const coverPrevTex = createFallbackCoverTexture(gl)
    const coverTex = createFallbackCoverTexture(gl)
    coverPrevTexRef.current = coverPrevTex
    coverTexRef.current = coverTex
    coverPrevAspectRef.current = 1.0
    coverAspectRef.current = 1.0
    coverMixRef.current = 1.0
    loadedCoverUrlRef.current = ''

    const engineCache = new Map<FxEngine, CompiledEngine>()
    let activeSlot: FxSlot | null = null
    let prevSlot: FxSlot | null = null
    let fxMix = 1.0
    let rtA: RenderTarget | null = null
    let rtB: RenderTarget | null = null

    const getCompiledEngine = (engine: FxEngine): CompiledEngine | null => {
      const cached = engineCache.get(engine)
      if (cached) {
        engineCache.delete(engine)
        engineCache.set(engine, cached)
        return cached
      }
      const created = compileEngine(gl, vert, engine)
      if (!created) return null
      if (engineCache.size >= MAX_ENGINE_CACHE) {
        const pinnedA = activeSlot?.compiled.engine
        const pinnedB = prevSlot?.compiled.engine
        for (const [key, entry] of engineCache.entries()) {
          if (key === pinnedA || key === pinnedB) continue
          gl.deleteProgram(entry.program)
          engineCache.delete(key)
          if (engineCache.size < MAX_ENGINE_CACHE) break
        }
      }
      engineCache.set(engine, created)
      return created
    }

    const deleteRT = (rt: RenderTarget | null) => {
      if (!rt) return
      gl.deleteTexture(rt.tex)
      gl.deleteFramebuffer(rt.fbo)
    }

    const ensureRTs = (w: number, h: number): boolean => {
      if (rtA && rtA.w === w && rtA.h === h && rtB && rtB.w === w && rtB.h === h) return true
      deleteRT(rtA)
      deleteRT(rtB)
      rtA = createRenderTarget(gl, w, h)
      rtB = createRenderTarget(gl, w, h)
      if (!rtA || !rtB) {
        deleteRT(rtA)
        deleteRT(rtB)
        rtA = null
        rtB = null
        return false
      }
      return true
    }

    const resize = () => {
      const parent = canvas.parentElement
      if (!parent) return
      const dpr = getClampedDpr(1.5)
      let w = Math.max(320, Math.round(parent.clientWidth * dpr))
      let h = Math.max(180, Math.round(parent.clientHeight * dpr))
      const scale = Math.min(1, MAX_CANVAS_W / w, MAX_CANVAS_H / h)
      w = Math.max(320, Math.round(w * scale))
      h = Math.max(180, Math.round(h * scale))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
        gl.viewport(0, 0, w, h)
        if (prevSlot) ensureRTs(w, h)
      }
    }

    resize()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    if (observer && canvas.parentElement) observer.observe(canvas.parentElement)
    window.addEventListener('resize', resize)
    const stopDprWatch = watchDevicePixelRatio(resize)

    const rawSpec = new Float32Array(SPEC_BINS)
    const smoothSpec = new Float32Array(SPEC_BINS)
    const byteSpec = new Uint8Array(SPEC_BINS)

    let rafId = 0
    let disposed = false
    let lastTime = performance.now()
    let simTime = 0
    let smoothBass = 0
    let smoothMidHigh = 0

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    const drawFxSlot = (slot: FxSlot, targetFbo: WebGLFramebuffer | null) => {
      const { compiled, preset } = slot
      gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.useProgram(compiled.program)
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      if (compiled.aPos >= 0) {
        gl.enableVertexAttribArray(compiled.aPos)
        gl.vertexAttribPointer(compiled.aPos, 2, gl.FLOAT, false, 0, 0)
      }
      if (compiled.uSpec && specTex) {
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, specTex)
        gl.uniform1i(compiled.uSpec, 0)
      }
      if (compiled.uCoverPrev && coverPrevTexRef.current) {
        gl.activeTexture(gl.TEXTURE1)
        gl.bindTexture(gl.TEXTURE_2D, coverPrevTexRef.current)
        gl.uniform1i(compiled.uCoverPrev, 1)
      }
      if (compiled.uCover && coverTexRef.current) {
        gl.activeTexture(gl.TEXTURE2)
        gl.bindTexture(gl.TEXTURE_2D, coverTexRef.current)
        gl.uniform1i(compiled.uCover, 2)
      }
      if (compiled.uRes) gl.uniform2f(compiled.uRes, canvas.width, canvas.height)
      if (compiled.uTime) gl.uniform1f(compiled.uTime, simTime)
      if (compiled.uBass) gl.uniform1f(compiled.uBass, smoothBass)
      if (compiled.uMidHigh) gl.uniform1f(compiled.uMidHigh, smoothMidHigh)
      if (compiled.uCoverPrevAspect) gl.uniform1f(compiled.uCoverPrevAspect, coverPrevAspectRef.current)
      if (compiled.uCoverAspect) gl.uniform1f(compiled.uCoverAspect, coverAspectRef.current)
      if (compiled.uCoverMix) gl.uniform1f(compiled.uCoverMix, coverMixRef.current)
      const vSeed = variantSeedRef.current
      if (vSeed !== slot.variantSeed) {
        slot.variantSeed = vSeed
        slot.variant = vSeed > 0 ? generateRandomVariant(preset, vSeed) : null
      }
      const variant = slot.variant
      const colors = syncCoverColorsRef.current
        ? mapCoverPaletteToEngineUniforms(preset.engine, displayPaletteRef.current)
        : (variant ?? preset)
      const params = variant ? variant.params : preset.params
      if (compiled.uC0) gl.uniform3f(compiled.uC0, colors.c0[0], colors.c0[1], colors.c0[2])
      if (compiled.uC1) gl.uniform3f(compiled.uC1, colors.c1[0], colors.c1[1], colors.c1[2])
      if (compiled.uC2) gl.uniform3f(compiled.uC2, colors.c2[0], colors.c2[1], colors.c2[2])
      if (compiled.uC3) gl.uniform3f(compiled.uC3, colors.c3[0], colors.c3[1], colors.c3[2])
      if (compiled.uP0) gl.uniform1f(compiled.uP0, params[0])
      if (compiled.uP1) gl.uniform1f(compiled.uP1, params[1])
      if (compiled.uP2) gl.uniform1f(compiled.uP2, params[2])
      if (compiled.uP3) gl.uniform1f(compiled.uP3, params[3])
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }

    const tick = (now: number) => {
      rafId = 0
      if (disposed || document.hidden || !activeRef.current) return
      const dt = Math.min(0.05, Math.max(0.0001, (now - lastTime) / 1000))
      lastTime = now

      const playing = isPlayingRef.current
      const rawBass = playing ? getBassEnergy() : 0
      if (playing) fillSpectrumBars(rawSpec)
      else rawSpec.fill(0)

      const bassRate = rawBass > smoothBass ? 24 : 7
      smoothBass += (rawBass - smoothBass) * (1 - Math.exp(-bassRate * dt))

      let midHighSum = 0
      for (let i = 0; i < SPEC_BINS; i++) {
        const target = rawSpec[i]
        const rate = target > smoothSpec[i] ? 22 : 8
        smoothSpec[i] += (target - smoothSpec[i]) * (1 - Math.exp(-rate * dt))
        byteSpec[i] = Math.max(0, Math.min(255, Math.round(smoothSpec[i] * 255)))
        if (i >= 8 && i < 28) midHighSum += smoothSpec[i]
      }
      const rawMidHigh = Math.min(1, (midHighSum / 20) * 1.35)
      const mhRate = rawMidHigh > smoothMidHigh ? 14 : 5
      smoothMidHigh += (rawMidHigh - smoothMidHigh) * (1 - Math.exp(-mhRate * dt))

      simTime += dt * (playing ? 0.65 + smoothBass * 1.35 : 0.16)
      if (coverMixRef.current < 1) {
        coverMixRef.current = Math.min(1, coverMixRef.current + dt / COVER_CROSSFADE_SEC)
      }
      const paletteStep = 1 - Math.exp(-3.5 * dt)
      const curPal = displayPaletteRef.current
      const tgtPal = targetPaletteRef.current
      for (let i = 0; i < 4; i++) {
        curPal[i][0] += (tgtPal[i][0] - curPal[i][0]) * paletteStep
        curPal[i][1] += (tgtPal[i][1] - curPal[i][1]) * paletteStep
        curPal[i][2] += (tgtPal[i][2] - curPal[i][2]) * paletteStep
      }

      if (specTex) {
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, specTex)
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SPEC_BINS, 1, gl.LUMINANCE, gl.UNSIGNED_BYTE, byteSpec)
      }

      if (activeSlot) {
        if (prevSlot && fxMix < 1) {
          fxMix = Math.min(1, fxMix + dt / FX_CROSSFADE_SEC)
          if (blendProgram && blendAPos >= 0 && ensureRTs(canvas.width, canvas.height) && rtA && rtB) {
            drawFxSlot(prevSlot, rtA.fbo)
            drawFxSlot(activeSlot, rtB.fbo)
            gl.bindFramebuffer(gl.FRAMEBUFFER, null)
            gl.viewport(0, 0, canvas.width, canvas.height)
            gl.useProgram(blendProgram)
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
            gl.enableVertexAttribArray(blendAPos)
            gl.vertexAttribPointer(blendAPos, 2, gl.FLOAT, false, 0, 0)
            gl.activeTexture(gl.TEXTURE3)
            gl.bindTexture(gl.TEXTURE_2D, rtA.tex)
            if (blendTexA) gl.uniform1i(blendTexA, 3)
            gl.activeTexture(gl.TEXTURE4)
            gl.bindTexture(gl.TEXTURE_2D, rtB.tex)
            if (blendTexB) gl.uniform1i(blendTexB, 4)
            if (blendMix) gl.uniform1f(blendMix, fxMix)
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
          } else {
            drawFxSlot(activeSlot, null)
            prevSlot = null
            fxMix = 1
          }
          if (prevSlot && fxMix >= 1) prevSlot = null
        } else {
          drawFxSlot(activeSlot, null)
        }
      }

      if (!disposed && !document.hidden && activeRef.current) {
        rafId = window.requestAnimationFrame(tick)
      }
    }

    const startLoop = () => {
      if (disposed || document.hidden || !activeRef.current || rafId) return
      lastTime = performance.now()
      rafId = window.requestAnimationFrame(tick)
    }
    wakeLoopRef.current = startLoop

    switchToPresetRef.current = (presetId: string) => {
      if (disposed) return
      if (activeSlot?.preset.id === presetId) return
      const preset = FX_PRESET_MAP.get(presetId)
      if (!preset) return
      const compiled = getCompiledEngine(preset.engine)
      if (!compiled) {
        onUnavailableRef.current?.()
        return
      }
      const vSeed = variantSeedRef.current
      const nextSlot: FxSlot = {
        preset,
        compiled,
        variantSeed: vSeed,
        variant: vSeed > 0 ? generateRandomVariant(preset, vSeed) : null,
      }
      if (activeSlot && blendProgram) {
        prevSlot = activeSlot
        activeSlot = nextSlot
        fxMix = 0
      } else {
        activeSlot = nextSlot
        fxMix = 1
      }
      currentPresetIdRef.current = presetId
      startLoop()
    }

    const handleVisibilityChange = () => {
      if (document.hidden) stopLoop()
      else startLoop()
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      disposed = true
      wakeLoopRef.current = null
      switchToPresetRef.current = null
      stopLoop()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('resize', resize)
      stopDprWatch()
      observer?.disconnect()
      deleteRT(rtA)
      deleteRT(rtB)
      for (const compiled of engineCache.values()) gl.deleteProgram(compiled.program)
      engineCache.clear()
      if (blendProgram) gl.deleteProgram(blendProgram)
      if (specTex) gl.deleteTexture(specTex)
      if (coverPrevTex) gl.deleteTexture(coverPrevTex)
      if (coverTex) gl.deleteTexture(coverTex)
      coverPrevTexRef.current = null
      coverTexRef.current = null
      glRef.current = null
      gl.deleteBuffer(buffer)
      gl.deleteShader(vert)
    }
  }, [canvasRef, contextEpoch])

  useEffect(() => {
    if (contextEpoch === null || !switchToPresetRef.current) return
    if (mode === 'random') {
      const current = currentPresetIdRef.current
      const nextId = current && lastRandomSongKeyRef.current === songKey
        ? current
        : useLyricFxStore.getState().drawRandomMode(current)
      lastRandomSongKeyRef.current = songKey
      switchToPresetRef.current(nextId)
      return
    }
    if (mode === 'random_10s') {
      lastRandomSongKeyRef.current = null
      const drawNext = () => {
        const nextId = useLyricFxStore.getState().drawRandomMode(currentPresetIdRef.current)
        switchToPresetRef.current?.(nextId)
      }
      drawNext()
      const timer = window.setInterval(() => {
        if (!document.hidden && activeRef.current) {
          drawNext()
        }
      }, 10_000)
      return () => window.clearInterval(timer)
    }
    lastRandomSongKeyRef.current = null
    switchToPresetRef.current(mode)
  }, [mode, songKey, contextEpoch])

  useEffect(() => {
    if (!syncCoverColors || !coverUrl) {
      targetPaletteRef.current = DEFAULT_FLUID_PALETTE.map((c) => [...c] as [number, number, number])
      wakeLoopRef.current?.()
      return
    }
    let cancelled = false
    void extractFluidPalette(coverUrl).then((palette) => {
      if (cancelled) return
      targetPaletteRef.current = palette.map((c) => [...c] as [number, number, number])
      wakeLoopRef.current?.()
    })
    return () => {
      cancelled = true
    }
  }, [coverUrl, syncCoverColors])

  useEffect(() => {
    const src = coverUrl ?? ''
    if (contextEpoch === null || src === loadedCoverUrlRef.current) return
    const gl = glRef.current
    const prevTex = coverPrevTexRef.current
    const currTex = coverTexRef.current
    if (!gl || !prevTex || !currTex) return
    const applyCover = (image?: HTMLImageElement) => {
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_2D, prevTex)
      if (image) {
        try {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
          if (gl.getError() !== gl.NO_ERROR) image = undefined
        } catch {
          image = undefined
        }
      }
      if (!image) uploadFallbackCover(gl)
      coverPrevTexRef.current = currTex
      coverTexRef.current = prevTex
      coverPrevAspectRef.current = coverAspectRef.current
      coverAspectRef.current = image ? image.naturalWidth / image.naturalHeight : 1
      coverMixRef.current = 0
      loadedCoverUrlRef.current = image ? src : ''
      wakeLoopRef.current?.()
    }
    if (!src) {
      applyCover()
      return
    }
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => applyCover(img)
    img.onerror = () => applyCover()
    img.src = src
    return () => {
      img.onload = null
      img.onerror = null
    }
  }, [coverUrl, contextEpoch])

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full pointer-events-none"
    />
  )
}
