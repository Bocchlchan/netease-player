export type LabWarp =
  | 'polar'
  | 'kaleido'
  | 'invert'
  | 'tile'
  | 'hyper'
  | 'ribbon'
  | 'escher'
  | 'twirl'
  | 'diamond'
  | 'ripple'
export type LabPattern =
  | 'interference'
  | 'sdf_rings'
  | 'voronoi_edge'
  | 'fbm_marble'
  | 'truchet_arc'
  | 'star_mandala'
  | 'hex_grid'
  | 'plasma_grid'
  | 'laser_beams'
  | 'reaction'
export type LabPipe =
  | 'neon_cosine'
  | 'thin_film'
  | 'rgb_split'
  | 'solar_rim'
  | 'duotone_glow'
  | 'chrome_acid'

export interface LabEngineSpec {
  readonly id: `lab_${string}`
  readonly warp: LabWarp
  readonly pattern: LabPattern
  readonly pipe: LabPipe
  readonly group: string
  readonly kind: 'cos' | 'dark'
  readonly code: string
  readonly warpIndex: number
  readonly patternIndex: number
  readonly pipeIndex: number
}

const LAB_WARPS: readonly { id: LabWarp; group: string; code: string }[] = [
  { id: 'polar',   group: '极旋',   code: 'pol' },
  { id: 'kaleido', group: '折镜',   code: 'kal' },
  { id: 'invert',  group: '反演',   code: 'inv' },
  { id: 'tile',    group: '平铺',   code: 'til' },
  { id: 'hyper',   group: '双曲',   code: 'hyp' },
  { id: 'ribbon',  group: '流波',   code: 'rib' },
  { id: 'escher',  group: '艾舍尔', code: 'esc' },
  { id: 'twirl',   group: '漩涡',   code: 'twr' },
  { id: 'diamond', group: '菱镜',   code: 'dmd' },
  { id: 'ripple',  group: '漪澜',   code: 'rpl' },
]

const LAB_PATTERNS: readonly { id: LabPattern; code: string; name: string }[] = [
  { id: 'interference', code: 'int', name: '干涉' },
  { id: 'sdf_rings',    code: 'rng', name: '光环' },
  { id: 'voronoi_edge', code: 'vor', name: '晶膜' },
  { id: 'fbm_marble',   code: 'mrb', name: '云纹' },
  { id: 'truchet_arc',  code: 'tru', name: '弧路' },
  { id: 'star_mandala', code: 'mnd', name: '曼陀' },
  { id: 'hex_grid',     code: 'hex', name: '蜂巢' },
  { id: 'plasma_grid',  code: 'pls', name: '电浆' },
  { id: 'laser_beams',  code: 'lsr', name: '激光' },
  { id: 'reaction',     code: 'rxn', name: '斑纹' },
]

const LAB_PIPES: readonly { id: LabPipe; code: string; name: string; kind: 'cos' | 'dark' }[] = [
  { id: 'neon_cosine',  code: 'cos', name: '霓虹', kind: 'cos' },
  { id: 'thin_film',    code: 'flm', name: '虹膜', kind: 'dark' },
  { id: 'rgb_split',    code: 'rgb', name: '色散', kind: 'cos' },
  { id: 'solar_rim',    code: 'rim', name: '日冕', kind: 'dark' },
  { id: 'duotone_glow', code: 'duo', name: '双色', kind: 'dark' },
  { id: 'chrome_acid',  code: 'chr', name: '液铬', kind: 'dark' },
]

export const LAB_GROUPS: readonly string[] = LAB_WARPS.map((w) => w.group)

// Complete Cartesian product: 10 warps * 10 patterns * 6 pipes = 600 unique WebGL1 GLSL engines.
// All 175 prior lab_* IDs are strictly preserved.
export const LAB_ENGINE_SPECS: readonly LabEngineSpec[] = LAB_WARPS.flatMap((warp, wi) =>
  LAB_PATTERNS.flatMap((pattern, pi) =>
    LAB_PIPES.map((pipe, li): LabEngineSpec => ({
      id: `lab_${warp.code}_${pattern.code}_${pipe.code}`,
      warp: warp.id,
      pattern: pattern.id,
      pipe: pipe.id,
      group: warp.group,
      kind: pipe.kind,
      code: `${pattern.name}·${pipe.name}`,
      warpIndex: wi,
      patternIndex: pi,
      pipeIndex: li,
    })),
  ),
)

export const LAB_ENGINE_IDS: readonly `lab_${string}`[] = LAB_ENGINE_SPECS.map((s) => s.id)

export const LAB_ENGINE_MAP: ReadonlyMap<string, LabEngineSpec> = new Map(
  LAB_ENGINE_SPECS.map((s) => [s.id, s]),
)

export function isLabEngineId(id: string): id is `lab_${string}` {
  return LAB_ENGINE_MAP.has(id)
}

export function getLabEngineSpec(id: string): LabEngineSpec | undefined {
  return LAB_ENGINE_MAP.get(id)
}

function getWarpGlsl(warp: LabWarp): string {
  switch (warp) {
    case 'polar':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float r = length(uv);
  float a = labAtan(uv.y, uv.x);
  float seg = 6.2831853 / floor(clamp(3.0 + p0 * 3.0, 3.0, 9.0));
  float fa = abs(mod(a + 3.1415926 + t * 0.14 + r * (0.95 + bass * 0.45), seg) - seg * 0.5);
  float logR = log(r + 0.16) * (0.9 + p0 * 0.3) - t * (0.34 + bass * 0.12);
  return vec2(fa * 2.15 + sin(logR * 1.4) * (0.18 + mid * 0.12), logR);
}`
    case 'kaleido':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float folds = floor(clamp(4.0 + p0 * 3.2, 4.0, 10.0));
  float seg = 6.2831853 / folds;
  float r = length(uv);
  float a = labAtan(uv.y, uv.x) + t * 0.16 + sin(r * 2.6 - t * 0.5) * (0.28 + bass * 0.25);
  a = abs(mod(a + 3.1415926, seg) - seg * 0.5);
  vec2 q = vec2(cos(a), sin(a)) * (r * (1.28 + mid * 0.18));
  return q * 1.35 + vec2(sin(t * 0.21) * 0.25, cos(t * 0.17) * 0.25);
}`
    case 'invert':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float ang = t * 0.14;
  float cs = cos(ang);
  float sn = sin(ang);
  vec2 p = vec2(uv.x * cs - uv.y * sn, uv.x * sn + uv.y * cs);
  vec2 shift = vec2(sin(t * 0.31), cos(t * 0.23)) * (0.18 + bass * 0.08);
  vec2 v = p - shift;
  float d2 = dot(v, v) + 0.38;
  vec2 inv = v / d2;
  inv *= 0.85 + 0.22 * clamp(p0, 0.4, 2.0);
  inv += vec2(cos(t * 0.19), sin(t * 0.27)) * (0.24 + mid * 0.12);
  return inv;
}`
    case 'tile':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float ang = t * 0.11 + bass * 0.12;
  float cs = cos(ang);
  float sn = sin(ang);
  vec2 p = vec2(uv.x * cs - uv.y * sn, uv.x * sn + uv.y * cs);
  float bow = 1.0 + dot(p, p) * (0.42 + p0 * 0.18);
  p *= bow * (1.15 + mid * 0.15);
  p += vec2(t * 0.18, -t * 0.12);
  vec2 cell = abs(fract(p * 0.65) - 0.5) * 2.0;
  return (cell - 0.5) * 1.9 + vec2(sin(p.y * 1.2), cos(p.x * 1.2)) * 0.16;
}`
    case 'hyper':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float d2 = min(dot(uv, uv), 0.72);
  float bend = 1.0 / (1.0 - d2 * clamp(0.45 + p0 * 0.16, 0.45, 0.74));
  vec2 q = uv * bend * (0.85 + bass * 0.12);
  float ang = d2 * (0.9 + p0 * 0.5) + t * 0.18;
  float cs = cos(ang);
  float sn = sin(ang);
  q = vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs);
  return q + vec2(sin(q.y * 1.6 + t * 0.4), cos(q.x * 1.6 - t * 0.35)) * (0.14 + mid * 0.1);
}`
    case 'ribbon':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  vec2 q = uv * (1.25 + p0 * 0.25);
  float amp = 0.28 + bass * 0.14 + mid * 0.1;
  q.x += sin(q.y * 3.1 + t * 0.55) * amp;
  q.y += cos(q.x * 2.9 - t * 0.48) * amp;
  q.x += sin(q.y * 5.2 - t * 0.34) * (amp * 0.42);
  q.y += sin((q.x + q.y) * 2.4 + t * 0.28) * (amp * 0.38);
  return q;
}`
    case 'escher':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float r = length(uv);
  float a = labAtan(uv.y, uv.x);
  float lr = log(max(r, 0.15));
  float seg = 6.2831853 / floor(clamp(4.0 + p0 * 2.2, 4.0, 8.0));
  float spiral = lr * 1.3 + a;
  float fa = abs(mod(spiral + 3.1415926 - t * 0.22, seg) - seg * 0.5);
  float rad = lr * (1.05 + bass * 0.16) - t * 0.32 + sin(fa * 3.0) * (0.12 + mid * 0.08);
  return vec2(cos(fa * 2.2) * 0.9 + sin(rad * 1.8) * 0.45, rad * 0.85 + fa * 0.9);
}`
    case 'twirl':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float r = length(uv);
  float swirl = exp(-r * 1.15) * (2.6 + p0 * 1.2 + bass * 0.9) * sin(t * 0.28 + r * 0.8);
  float counter = -r * (0.9 + mid * 0.45) + t * 0.16;
  float ang = swirl + counter;
  float cs = cos(ang);
  float sn = sin(ang);
  vec2 q = vec2(uv.x * cs - uv.y * sn, uv.x * sn + uv.y * cs);
  return q * (1.28 + 0.18 * sin(r * 3.0 - t * 0.45));
}`
    case 'diamond':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float ang = 0.7853982 + t * 0.10;
  float cs = cos(ang);
  float sn = sin(ang);
  vec2 p = vec2(uv.x * cs - uv.y * sn, uv.x * sn + uv.y * cs);
  p = abs(p) * (1.22 + p0 * 0.18 + bass * 0.12);
  p = abs(fract(p * 0.72 + vec2(t * 0.08, -t * 0.06)) - 0.5) * 2.0;
  float pinch = 0.85 + 0.25 * (p.x + p.y) * (0.6 + mid * 0.4);
  return (p - 0.45) * pinch * 1.5;
}`
    case 'ripple':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  vec2 c1 = vec2(sin(t * 0.37) * 0.42, cos(t * 0.29) * 0.34);
  vec2 c2 = vec2(cos(t * 0.31) * 0.46, sin(t * 0.41) * 0.32);
  vec2 v1 = uv - c1;
  vec2 v2 = uv - c2;
  float d1 = length(v1);
  float d2 = length(v2);
  float w1 = sin(d1 * (9.5 + p0 * 2.2) - t * 2.1) / (d1 + 0.42);
  float w2 = sin(d2 * (8.8 + p0 * 1.8) - t * 1.85) / (d2 + 0.46);
  vec2 dir1 = v1 / max(d1, 0.02);
  vec2 dir2 = v2 / max(d2, 0.02);
  float amp = 0.10 + bass * 0.08 + mid * 0.05;
  return uv * 1.2 + (dir1 * w1 + dir2 * w2) * amp;
}`
  }
}

const LAB_HELPERS_GLSL = `
float labAtan(float y, float x) {
  return atan(y, abs(x) + abs(y) < 1e-5 ? 1e-5 : x);
}

float labHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 labHash22(vec2 p) {
  float n = sin(dot(p, vec2(127.1, 311.7)));
  return fract(vec2(262144.0, 32768.0) * n);
}

float labHexDist(vec2 p) {
  p = abs(p);
  float c = dot(p, normalize(vec2(1.0, 1.7320508)));
  return max(c, p.x);
}
`

function getPatternGlsl(pattern: LabPattern): string {
  switch (pattern) {
    case 'interference':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 1.6 + p1 * 0.85;
  vec2 q = p * sc;
  float spd = t * (0.65 + p2 * 0.55);
  vec2 cA = vec2(sin(spd * 0.41), cos(spd * 0.33)) * 0.72;
  vec2 cB = vec2(cos(spd * 0.29), sin(spd * 0.47)) * 0.82;
  float w1 = sin(length(q - cA) * 5.2 - spd * 1.8);
  float w2 = sin(length(q + cB) * 4.8 - spd * 1.5);
  float w3 = sin(dot(q, vec2(0.8, 0.6)) * 4.4 + spd * 1.15);
  float v = (w1 + w2 + w3) * 0.3333;
  float ridge = pow(max(0.0, 1.0 - abs(v)), 3.2);
  float contour = pow(max(0.0, abs(sin(v * 6.2831853))), 4.5);
  float glow = clamp(ridge * (0.95 + bass * 0.75) + contour * (0.42 + spec * 0.7), 0.0, 1.6);
  float structure = clamp(0.5 + 0.5 * v, 0.0, 1.0);
  float hue = v * 0.55 + length(rawUv) * 0.42 + t * 0.07 + mid * 0.14;
  return vec3(structure, glow, hue);
}`
    case 'sdf_rings':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 1.35 + p1 * 0.45;
  vec2 q = p * sc;
  float r = length(q);
  float a = labAtan(q.y, q.x);
  float spd = t * (0.7 + p2 * 0.65);
  float wave = sin(a * 6.0 + spd * 0.8) * 0.08 * (0.5 + bass * 1.2);
  float rings = abs(sin((r + wave) * (6.2 + p1 * 0.9) - spd * 1.6));
  float rim = 0.055 / (rings + 0.052);
  float ticks = smoothstep(0.62, 0.96, abs(sin(a * 14.0 - r * 2.0 + spd * 0.4)));
  float band = smoothstep(0.35, 0.95, 1.0 - abs(fract(r * 1.35 - spd * 0.35) - 0.5) * 2.0);
  float glow = clamp(rim * 0.58 + ticks * band * (0.35 + spec * 0.85), 0.0, 1.6);
  float structure = clamp(smoothstep(0.0, 1.0, rim * 0.45) + 0.22 * band, 0.0, 1.0);
  float hue = r * 0.38 + sin(a * 2.0) * 0.18 + t * 0.06 + mid * 0.16;
  return vec3(structure, glow, hue);
}`
    case 'voronoi_edge':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 1.9 + p1 * 0.55;
  vec2 q = p * sc;
  vec2 n = floor(q);
  vec2 f = fract(q);
  float spd = t * (0.48 + p2 * 0.52);
  float md1 = 8.0;
  float md2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = labHash22(n + g);
      o = 0.5 + 0.42 * sin(spd + 6.2831853 * o);
      vec2 dvec = g + o - f;
      float d = dot(dvec, dvec);
      if (d < md1) {
        md2 = md1;
        md1 = d;
      } else if (d < md2) {
        md2 = d;
      }
    }
  }
  float edge = sqrt(max(md2, 0.0)) - sqrt(max(md1, 0.0));
  float mem = exp(-edge * (7.5 + bass * 2.2));
  float spark = exp(-sqrt(max(md1, 0.0)) * 5.2) * (0.4 + spec * 0.9);
  float glow = clamp(mem * (1.05 + bass * 0.55) + spark * 0.55, 0.0, 1.6);
  float structure = clamp(1.0 - edge * 1.4, 0.0, 1.0);
  float hue = edge * 0.65 + length(rawUv) * 0.42 + t * 0.08 + mid * 0.14;
  return vec3(structure, glow, hue);
}`
    case 'fbm_marble':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 0.88 + p1 * 0.26;
  vec2 q = p * sc;
  float spd = t * (0.24 + p2 * 0.30);
  float n1 = fbm(q * 0.72 + vec2(spd * 0.35, -spd * 0.22));
  float n2 = fbm(q * 0.92 + vec2(n1 * 0.95, -n1 * 0.75) + vec2(-spd * 0.20, spd * 0.26));
  float veins = abs(sin((q.x * 1.15 + q.y * 0.9 + n2 * 2.1) * 1.55 - spd));
  float filament = pow(max(0.0, 1.0 - veins), 2.8);
  float mist = smoothstep(-0.42, 0.72, n2) * (0.58 + mid * 0.24);
  float glow = clamp(filament * (1.05 + bass * 0.62 + spec * 0.42) + mist * 0.46, 0.0, 1.6);
  float structure = clamp(mist * 0.68 + filament * 0.55, 0.0, 1.0);
  float hue = n2 * 0.65 + n1 * 0.3 + length(rawUv) * 0.28 + t * 0.06;
  return vec3(structure, glow, hue);
}`
    case 'truchet_arc':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 1.85 + p1 * 0.52;
  vec2 q = p * sc;
  vec2 id = floor(q);
  vec2 f = fract(q) - 0.5;
  float h = labHash21(id);
  if (h > 0.5) f.x = -f.x;
  float dA = abs(length(f - vec2(0.5, 0.5)) - 0.5);
  float dB = abs(length(f + vec2(0.5, 0.5)) - 0.5);
  float d = min(dA, dB);
  float ang = (dA < dB) ? labAtan(f.y - 0.5, f.x - 0.5) : labAtan(f.y + 0.5, f.x + 0.5);
  float spd = t * (0.8 + p2 * 0.85);
  float pulse = 0.55 + 0.45 * sin(ang * 4.0 - spd * 2.2 + length(id) * 0.8);
  float tube = exp(-d * (14.5 - bass * 2.0));
  float core = exp(-d * 34.0) * (0.5 + spec * 0.75);
  float glow = clamp(tube * (0.75 + pulse * 0.55) + core * 0.5, 0.0, 1.6);
  float structure = clamp(tube * 0.85 + pulse * 0.2, 0.0, 1.0);
  float hue = dot(rawUv, vec2(0.42, 0.36)) + length(rawUv) * 0.44 + t * 0.07 + mid * 0.14;
  return vec3(structure, glow, hue);
}`
    case 'star_mandala':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 1.2 + p1 * 0.35;
  vec2 q = p * sc;
  float r = length(q);
  float a = labAtan(q.y, q.x);
  float spd = t * (0.45 + p2 * 0.55);
  float petals = 5.0 + floor(mod(p1 * 2.0, 6.0));
  float rose1 = cos(a * petals + spd * 0.65) * 0.26 + 0.54;
  float rose2 = cos(a * (petals + 2.0) - spd * 0.52) * 0.20 + 0.38;
  float d1 = abs(fract(r * 1.45 - spd * 0.18) - rose1 * 0.65);
  float d2 = abs(fract(r * 2.1 + spd * 0.14) - rose2 * 0.75);
  float line = 0.036 / (d1 + 0.034) + 0.026 / (d2 + 0.030);
  float center = exp(-r * 2.8) * (0.45 + bass * 0.6);
  float glow = clamp(line * (0.42 + spec * 0.42) + center, 0.0, 1.6);
  float structure = clamp(0.45 + 0.45 * sin((r - rose1) * 7.5), 0.0, 1.0);
  float hue = r * 0.4 + sin(a * 3.0) * 0.16 + t * 0.07 + mid * 0.16;
  return vec3(structure, glow, hue);
}`
    case 'hex_grid':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 1.9 + p1 * 0.5;
  vec2 q = p * sc;
  vec2 r = vec2(1.0, 1.7320508);
  vec2 h = r * 0.5;
  vec2 a = mod(q, r) - h;
  vec2 b = mod(q - h, r) - h;
  vec2 gv = dot(a, a) < dot(b, b) ? a : b;
  vec2 id = q - gv;
  float d = 0.5 - labHexDist(gv);
  float spd = t * (0.65 + p2 * 0.65);
  float sweep = 0.5 + 0.5 * sin(length(id) * 1.15 - spd * 1.9);
  float bevel = exp(-abs(d) * (17.0 - bass * 2.5));
  float inner = smoothstep(0.08, 0.36, d) * sweep * (0.35 + spec * 0.72);
  float glow = clamp(bevel * (0.9 + bass * 0.5) + inner * 0.62, 0.0, 1.6);
  float structure = clamp(bevel * 0.75 + sweep * 0.35, 0.0, 1.0);
  float hue = dot(rawUv, vec2(0.35, 0.48)) + length(rawUv) * 0.36 + sweep * 0.2 + t * 0.07 + mid * 0.12;
  return vec3(structure, glow, hue);
}`
    case 'plasma_grid':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 2.0 + p1 * 0.65;
  vec2 q = p * sc;
  float spd = t * (0.72 + p2 * 0.65);
  float gx = abs(sin(q.x * 2.1 + sin(q.y * 1.4 + spd * 0.8) * 0.72));
  float gy = abs(sin(q.y * 2.1 + cos(q.x * 1.4 - spd * 0.7) * 0.72));
  float wire = 0.055 / (gx + 0.05) + 0.055 / (gy + 0.05);
  float node = exp(-(gx * gx + gy * gy) * (10.0 - bass * 2.4)) * (0.65 + spec * 0.85);
  float glow = clamp(wire * 0.44 + node * 0.92, 0.0, 1.6);
  float structure = clamp((1.0 - min(gx, gy)) * 0.78 + node * 0.35, 0.0, 1.0);
  float hue = (q.x - q.y) * 0.14 + length(rawUv) * 0.38 + t * 0.08 + mid * 0.16;
  return vec3(structure, glow, hue);
}`
    case 'laser_beams':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 1.15 + p1 * 0.28;
  vec2 q = p * sc;
  float spd = t * (0.55 + p2 * 0.55);
  float acc = 0.0;
  float width = 0.055 + bass * 0.036 + spec * 0.025;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float a = spd * (0.36 + fi * 0.17) + fi * 0.7853982;
    vec2 n = vec2(cos(a), sin(a));
    float off = sin(spd * (0.48 + fi * 0.13) + fi * 1.9) * 1.35;
    float d = abs(sin(dot(q, n) * 1.95 - off));
    acc += width / (d + width * 0.88);
  }
  float core = pow(clamp(acc * 0.36, 0.0, 1.4), 1.9);
  float glow = clamp(acc * 0.38 + core * 0.32, 0.0, 1.6);
  float structure = clamp(acc * 0.24, 0.0, 1.0);
  float hue = dot(rawUv, vec2(0.45, -0.35)) + acc * 0.16 + t * 0.09 + mid * 0.18;
  return vec3(structure, glow, hue);
}`
    case 'reaction':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 1.65 + p1 * 0.55;
  vec2 q = p * sc;
  float spd = t * (0.38 + p2 * 0.42);
  vec2 r1 = q + vec2(sin(q.y * 1.7 + spd), cos(q.x * 1.6 - spd * 0.85)) * 0.65;
  vec2 r2 = r1 + vec2(cos(r1.y * 2.1 - spd * 0.7), sin(r1.x * 2.0 + spd * 0.9)) * 0.48;
  float field = sin(r2.x * 2.4) * cos(r2.y * 2.4) + 0.5 * sin((r2.x + r2.y) * 1.9 + spd * 0.6);
  float edge = 1.0 - smoothstep(0.0, 0.46, abs(field));
  float ridge = pow(max(0.0, edge), 2.0);
  float body = smoothstep(-0.25, 0.45, field);
  float glow = clamp(ridge * (1.12 + bass * 0.65 + spec * 0.5) + body * 0.30, 0.0, 1.6);
  float structure = clamp(body * 0.68 + ridge * 0.52, 0.0, 1.0);
  float hue = field * 0.42 + length(rawUv) * 0.4 + t * 0.07 + mid * 0.14;
  return vec3(structure, glow, hue);
}`
  }
}

function getPipeMainGlsl(pipe: LabPipe): string {
  switch (pipe) {
    case 'neon_cosine':
      return `
vec3 palette(float t) {
  return u_c0 + u_c1 * cos(6.2831853 * (u_c3 * t + u_c2));
}
void main() {
  vec2 rawUv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  float spec = texture2D(u_spec, vec2(clamp(length(rawUv) * 1.25, 0.0, 1.0), 0.5)).r;
  vec2 p = warpUv(rawUv, u_time, u_bass, u_midHigh, u_p0);
  vec3 f = evalField(p, rawUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  vec3 cA = max(palette(f.z), vec3(0.0));
  vec3 cB = max(palette(f.z + 0.34), vec3(0.0));
  vec3 col = mix(cA * 0.10, cA * 0.92, f.x * 0.55);
  float energy = pow(max(f.y, 0.0), 1.08) * (0.88 + u_p3 * 0.48);
  col += cB * energy * 1.15;
  col += mix(cA, vec3(1.0), 0.5) * pow(max(f.y, 0.0), 2.5) * 0.48;
  float vig = smoothstep(1.38, 0.16, length(rawUv));
  col *= (0.30 + 0.70 * vig);
  col = col / (vec3(1.0) + col * 0.68);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`
    case 'thin_film':
      return `
void main() {
  vec2 rawUv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  float spec = texture2D(u_spec, vec2(clamp(length(rawUv) * 1.25, 0.0, 1.0), 0.5)).r;
  vec2 p = warpUv(rawUv, u_time, u_bass, u_midHigh, u_p0);
  vec3 f = evalField(p, rawUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  float phase = 6.2831853 * (f.z * 1.15 + f.x * 0.45);
  float w1 = 0.5 + 0.5 * sin(phase);
  float w2 = 0.5 + 0.5 * sin(phase + 2.0943951);
  float w3 = 0.5 + 0.5 * sin(phase + 4.1887902);
  vec3 irid = (u_c1 * w1 + u_c2 * w2 + u_c3 * w3) * 0.92;
  float sheen = pow(max(f.y, 0.0), 1.25) * (0.65 + u_p3 * 0.42);
  vec3 col = u_c0 * 1.15 + irid * (f.x * 0.32 + sheen * 0.88);
  col += mix(u_c3, vec3(1.0), 0.5) * pow(max(f.y, 0.0), 3.1) * 0.38;
  float vig = smoothstep(1.36, 0.14, length(rawUv));
  col *= (0.28 + 0.72 * vig);
  col = col / (vec3(1.0) + col * 0.82);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`
    case 'rgb_split':
      return `
vec3 palette(float t) {
  return u_c0 + u_c1 * cos(6.2831853 * (u_c3 * t + u_c2));
}
void main() {
  vec2 rawUv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  float spec = texture2D(u_spec, vec2(clamp(length(rawUv) * 1.25, 0.0, 1.0), 0.5)).r;
  vec2 p = warpUv(rawUv, u_time, u_bass, u_midHigh, u_p0);
  float dispAmt = (0.024 + u_bass * 0.028 + u_midHigh * 0.018) * clamp(u_p3, 0.35, 1.6);
  vec2 dir = (rawUv / max(length(rawUv), 0.001)) * dispAmt;
  vec3 fR = evalField(p + dir, rawUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  vec3 fB = evalField(p - dir, rawUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  float gStr = (fR.x + fB.x) * 0.5;
  float gGlow = (fR.y + fB.y) * 0.5;
  float hue = (fR.z + fB.z) * 0.5;
  vec3 chroma = vec3(fR.y, gGlow * 0.94, fB.y) * (1.18 + u_p3 * 0.56);
  vec3 tint = mix(max(palette(hue), vec3(0.08)), vec3(1.0), 0.24);
  vec3 base = max(palette(hue + 0.5), vec3(0.0)) * gStr * 0.28;
  vec3 col = base + chroma * tint * 1.25;
  col += mix(tint, vec3(1.0), 0.42) * pow(max(gGlow, 0.0), 2.6) * 0.48;
  float vig = smoothstep(1.36, 0.18, length(rawUv));
  col *= (0.30 + 0.70 * vig);
  col = col / (vec3(1.0) + col * 0.68);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`
    case 'solar_rim':
      return `
void main() {
  vec2 rawUv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  float spec = texture2D(u_spec, vec2(clamp(length(rawUv) * 1.25, 0.0, 1.0), 0.5)).r;
  vec2 p = warpUv(rawUv, u_time, u_bass, u_midHigh, u_p0);
  vec3 f = evalField(p, rawUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  float rim = pow(clamp(f.y, 0.0, 1.6), 1.65) * (0.72 + u_p3 * 0.42);
  float hot = pow(clamp(f.y, 0.0, 1.6), 3.3);
  vec3 edgeCol = mix(u_c1, u_c2, 0.5 + 0.5 * sin(f.z * 6.2831853));
  vec3 col = u_c0 * (0.95 + 0.4 * f.x) + edgeCol * rim * 0.92;
  col += mix(u_c3, vec3(1.0), 0.35) * hot * 0.55;
  float corona = exp(-length(rawUv) * 2.6) * (0.14 + u_bass * 0.16);
  col += u_c1 * corona;
  float vig = smoothstep(1.34, 0.14, length(rawUv));
  col *= (0.24 + 0.76 * vig);
  col = col / (vec3(1.0) + col * 0.76);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`
    case 'duotone_glow':
      return `
void main() {
  vec2 rawUv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  float spec = texture2D(u_spec, vec2(clamp(length(rawUv) * 1.25, 0.0, 1.0), 0.5)).r;
  vec2 p = warpUv(rawUv, u_time, u_bass, u_midHigh, u_p0);
  vec3 f = evalField(p, rawUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  float tone = smoothstep(0.12, 0.88, f.x);
  vec3 duo = mix(u_c1, u_c2, tone);
  float pulse = 0.82 + 0.18 * sin(f.z * 6.2831853 + u_time * 0.9);
  float glow = pow(clamp(f.y, 0.0, 1.6), 1.08) * (1.02 + u_p3 * 0.52) * pulse;
  vec3 col = u_c0 * 1.05 + duo * (f.x * 0.28 + glow * 1.22);
  col += mix(u_c3, vec3(1.0), 0.38) * pow(clamp(f.y, 0.0, 1.6), 2.4) * 0.58;
  float grain = (labHash21(gl_FragCoord.xy + fract(u_time)) - 0.5) * 0.020;
  float vig = smoothstep(1.36, 0.16, length(rawUv));
  col = col * (0.30 + 0.70 * vig) + grain;
  col = col / (vec3(1.0) + max(col, vec3(0.0)) * 0.68);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`
    case 'chrome_acid':
      return `
void main() {
  vec2 rawUv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  float spec = texture2D(u_spec, vec2(clamp(length(rawUv) * 1.25, 0.0, 1.0), 0.5)).r;
  vec2 p = warpUv(rawUv, u_time, u_bass, u_midHigh, u_p0);
  vec3 f = evalField(p, rawUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  float liquid = 0.5 + 0.5 * sin(f.z * 6.2831853 + f.x * 3.6);
  float glint = pow(max(0.0, abs(sin(f.z * 9.424778 - f.x * 2.8 + u_time * 0.45))), 4.0);
  vec3 metal = mix(u_c1, u_c2, liquid);
  vec3 rimCol = mix(u_c2, u_c3, glint);
  float energy = pow(clamp(f.y, 0.0, 1.6), 1.15) * (0.95 + u_p3 * 0.48);
  vec3 col = u_c0 * 1.05 + metal * (f.x * 0.42 + energy * 0.72);
  col += mix(rimCol, vec3(1.0), 0.36) * (glint * energy * 0.62 + pow(clamp(f.y, 0.0, 1.6), 2.8) * 0.46);
  float vig = smoothstep(1.36, 0.14, length(rawUv));
  col *= (0.28 + 0.72 * vig);
  col = col / (vec3(1.0) + max(col, vec3(0.0)) * 0.70);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`
  }
}

export function buildLabFragSource(
  id: string,
  commonUniforms: string,
  noiseGlsl: string,
): string | null {
  const spec = LAB_ENGINE_MAP.get(id)
  if (!spec) return null
  const noiseBlock = spec.pattern === 'fbm_marble' ? noiseGlsl : ''
  return `${commonUniforms}
${noiseBlock}
${LAB_HELPERS_GLSL}
${getWarpGlsl(spec.warp)}
${getPatternGlsl(spec.pattern)}
${getPipeMainGlsl(spec.pipe)}
`
}
