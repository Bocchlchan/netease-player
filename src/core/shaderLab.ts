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
  | 'mobius'
  | 'pinch'
  | 'bipolar'
  | 'cylinder'
  | 'sphere'
  | 'shear'
  | 'zigzag'
  | 'archimede'
  | 'cubic'
  | 'warp_curl'
  | 'mirror_grid'
  | 'fisheye'
  | 'fan'
  | 'droste'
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
  | 'topo'
  | 'flower'
  | 'lissajous'
  | 'circuit'
  | 'triangles'
  | 'weaving'
  | 'gears'
  | 'caustic_net'
  | 'spiro'
  | 'chevron'
  | 'bubbles'
  | 'kifs_2d'
  | 'bars_radial'
  | 'checker_warp'
export type LabPipe =
  | 'neon_cosine'
  | 'thin_film'
  | 'rgb_split'
  | 'solar_rim'
  | 'duotone_glow'
  | 'chrome_acid'
  | 'crt_scan'
  | 'thermal'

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
  { id: 'polar',       group: '极旋',     code: 'pol' },
  { id: 'kaleido',     group: '折镜',     code: 'kal' },
  { id: 'invert',      group: '反演',     code: 'inv' },
  { id: 'tile',        group: '平铺',     code: 'til' },
  { id: 'hyper',       group: '双曲',     code: 'hyp' },
  { id: 'ribbon',      group: '流波',     code: 'rib' },
  { id: 'escher',      group: '艾舍尔',   code: 'esc' },
  { id: 'twirl',       group: '漩涡',     code: 'twr' },
  { id: 'diamond',     group: '菱镜',     code: 'dmd' },
  { id: 'ripple',      group: '漪澜',     code: 'rpl' },
  { id: 'mobius',      group: '莫比乌斯', code: 'mob' },
  { id: 'pinch',       group: '坍缩',     code: 'pnc' },
  { id: 'bipolar',     group: '双极',     code: 'bip' },
  { id: 'cylinder',    group: '圆柱',     code: 'cyl' },
  { id: 'sphere',      group: '球面',     code: 'sph' },
  { id: 'shear',       group: '错切',     code: 'shr' },
  { id: 'zigzag',      group: '折线',     code: 'zig' },
  { id: 'archimede',   group: '螺线',     code: 'arc' },
  { id: 'cubic',       group: '立方',     code: 'cub' },
  { id: 'warp_curl',   group: '旋流',     code: 'crl' },
  { id: 'mirror_grid', group: '镜阵',     code: 'mgr' },
  { id: 'fisheye',     group: '鱼眼',     code: 'fsh' },
  { id: 'fan',         group: '折扇',     code: 'fan' },
  { id: 'droste',      group: '递归',     code: 'drs' },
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
  { id: 'topo',         code: 'tpo', name: '等高' },
  { id: 'flower',       code: 'flw', name: '莲格' },
  { id: 'lissajous',    code: 'lis', name: '利萨如' },
  { id: 'circuit',      code: 'cir', name: '电路' },
  { id: 'triangles',    code: 'tri', name: '三角' },
  { id: 'weaving',      code: 'wov', name: '编织' },
  { id: 'gears',        code: 'ger', name: '齿轮' },
  { id: 'caustic_net',  code: 'cst', name: '焦网' },
  { id: 'spiro',        code: 'spr', name: '旋画' },
  { id: 'chevron',      code: 'chv', name: '人字' },
  { id: 'bubbles',      code: 'bub', name: '气泡' },
  { id: 'kifs_2d',      code: 'kif', name: '分折' },
  { id: 'bars_radial',  code: 'bar', name: '律柱' },
  { id: 'checker_warp', code: 'chk', name: '棋盘' },
]

const LAB_PIPES: readonly { id: LabPipe; code: string; name: string; kind: 'cos' | 'dark' }[] = [
  { id: 'neon_cosine',  code: 'cos', name: '霓虹', kind: 'cos' },
  { id: 'thin_film',    code: 'flm', name: '虹膜', kind: 'dark' },
  { id: 'rgb_split',    code: 'rgb', name: '色散', kind: 'cos' },
  { id: 'solar_rim',    code: 'rim', name: '日冕', kind: 'dark' },
  { id: 'duotone_glow', code: 'duo', name: '双色', kind: 'dark' },
  { id: 'chrome_acid',  code: 'chr', name: '液铬', kind: 'dark' },
  { id: 'crt_scan',     code: 'crt', name: '显像', kind: 'dark' },
  { id: 'thermal',      code: 'thm', name: '热感', kind: 'dark' },
]

export const LAB_GROUPS: readonly string[] = LAB_WARPS.map((w) => w.group)

// ZERO (warp, pattern) duplicates!
// 24 warps * 24 patterns = 576 distinct geometric coordinate/pattern engines.
// Skip 7 evenly spaced shifted-diagonal entries (wi + 1 === pi && wi % 3 === 0, wi <= 18) -> EXACTLY 569 unique pairs.
// Combined with 31 hand-crafted flagship engines -> EXACTLY 600 structurally distinct engines.
// Each pair gets ONE balanced rendering pipeline (never duplicated just to swap colors!).
export const LAB_ENGINE_SPECS: readonly LabEngineSpec[] = (() => {
  const out: LabEngineSpec[] = []
  let seq = 0
  for (let wi = 0; wi < LAB_WARPS.length; wi++) {
    const warp = LAB_WARPS[wi]
    for (let pi = 0; pi < LAB_PATTERNS.length; pi++) {
      if (wi + 1 === pi && wi % 3 === 0 && wi <= 18) continue
      const pattern = LAB_PATTERNS[pi]
      // Guaranteed uniform across all 8 pipelines, zero diagonal clumping, pol_int keeps pipe 0 (cos).
      const li = seq % LAB_PIPES.length
      seq++
      const pipe = LAB_PIPES[li]
      out.push({
        id: `lab_${warp.code}_${pattern.code}_${pipe.code}`,
        warp: warp.id,
        pattern: pattern.id,
        pipe: pipe.id,
        group: warp.group,
        kind: pipe.kind,
        code: pattern.name,
        warpIndex: wi,
        patternIndex: pi,
        pipeIndex: li,
      })
    }
  }
  return out
})()

const LAB_PAIR_MAP: ReadonlyMap<string, `lab_${string}`> = new Map(
  LAB_ENGINE_SPECS.map((s) => [`${s.id.slice(4, 11)}`, s.id]),
)

export function findLabEngineByWarpPattern(prefix7: string): `lab_${string}` | undefined {
  return LAB_PAIR_MAP.get(prefix7)
}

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
  float rawR = length(uv);
  float r = sqrt(dot(uv, uv) + 0.10);
  float a = labAtan(uv.y, uv.x);
  float seg = 6.2831853 / floor(clamp(3.0 + p0 * 3.0, 3.0, 9.0));
  float dFold = mod(a + 3.1415926 + t * 0.14 + r * (0.95 + bass * 0.45), seg) - seg * 0.5;
  float fold = sqrt(dFold * dFold + 0.012);
  float fa = mix(seg * 0.26, fold, smoothstep(0.02, 0.38, rawR));
  float logR = log(r + 0.16) * (0.9 + p0 * 0.3) - t * (0.34 + bass * 0.12);
  return vec2(fa * 2.15 + sin(logR * 1.4) * (0.18 + mid * 0.12), logR);
}`
    case 'kaleido':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float folds = floor(clamp(4.0 + p0 * 3.2, 4.0, 10.0));
  float seg = 6.2831853 / folds;
  float rawR = length(uv);
  float rSoft = sqrt(dot(uv, uv) + 0.06);
  float poleFade = smoothstep(0.0, 0.26, rawR);
  float a = labAtan(uv.y, uv.x) + t * 0.16 + sin(rSoft * 2.6 - t * 0.5) * (0.28 + bass * 0.25);
  float dFold = mod(a + 3.1415926, seg) - seg * 0.5;
  a = sqrt(dFold * dFold + 0.008);
  float rr = rawR * mix(0.65, 1.0, poleFade) * (1.28 + mid * 0.18);
  vec2 q = vec2(cos(a), sin(a)) * rr;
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
  float rawR = length(uv);
  float r = sqrt(dot(uv, uv) + 0.14);
  float a = labAtan(uv.y, uv.x);
  float lr = log(r);
  float seg = 6.2831853 / floor(clamp(4.0 + p0 * 2.2, 4.0, 8.0));
  float spiral = lr * 1.3 + a;
  float dFold = mod(spiral + 3.1415926 - t * 0.22, seg) - seg * 0.5;
  float rawFa = sqrt(dFold * dFold + 0.014);
  float fa = mix(seg * 0.26, rawFa, smoothstep(0.04, 0.42, rawR));
  float rad = lr * (1.05 + bass * 0.16) - t * 0.32 + sin(fa * 3.0) * (0.12 + mid * 0.08);
  return vec2(cos(fa * 2.2) * 0.9 + sin(rad * 1.8) * 0.45, rad * 0.85 + fa * 0.9);
}`
    case 'twirl':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float r = sqrt(dot(uv, uv) + 0.08);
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
  float d1 = sqrt(dot(v1, v1) + 0.035);
  float d2 = sqrt(dot(v2, v2) + 0.035);
  float w1 = sin(d1 * (9.5 + p0 * 2.2) - t * 2.1) / (d1 + 0.45);
  float w2 = sin(d2 * (8.8 + p0 * 1.8) - t * 1.85) / (d2 + 0.48);
  vec2 dir1 = v1 / (d1 + 0.24);
  vec2 dir2 = v2 / (d2 + 0.24);
  float amp = 0.10 + bass * 0.08 + mid * 0.05;
  return uv * 1.2 + (dir1 * w1 + dir2 * w2) * amp;
}`
    case 'mobius':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  vec2 z = uv * (1.28 + p0 * 0.18);
  vec2 c = vec2(sin(t * 0.24) * 0.42, cos(t * 0.19) * 0.36);
  vec2 num = z - c;
  vec2 den = vec2(1.0 - (z.x * c.x + z.y * c.y), -(z.y * c.x - z.x * c.y));
  float denom = max(dot(den, den), 0.18);
  vec2 m = vec2(num.x * den.x + num.y * den.y, num.y * den.x - num.x * den.y) / denom;
  float ang = t * 0.18 + bass * 0.22;
  float cs = cos(ang), sn = sin(ang);
  return vec2(m.x * cs - m.y * sn, m.x * sn + m.y * cs) * (1.15 + mid * 0.14);
}`
    case 'pinch':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float rSoft = sqrt(dot(uv, uv) + 0.18);
  float power = 0.68 + 0.16 * sin(t * 0.32) + p0 * 0.06 + bass * 0.12;
  float scale = pow(rSoft, power - 1.0);
  float twist = (1.0 - smoothstep(0.0, 1.15, rSoft)) * (1.25 + mid * 0.45) * cos(t * 0.25);
  float cs = cos(twist), sn = sin(twist);
  vec2 td = vec2(uv.x * cs - uv.y * sn, uv.x * sn + uv.y * cs);
  return td * scale * 1.42;
}`
    case 'bipolar':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float f = 0.46 + 0.10 * sin(t * 0.27) + bass * 0.06;
  vec2 a = uv - vec2(f, 0.0);
  vec2 b = uv + vec2(f, 0.0);
  float da2 = dot(a, a) + 0.16;
  float db2 = dot(b, b) + 0.16;
  float xi = 0.5 * log(da2 / db2);
  float denom = sqrt(da2 * db2);
  float cosEta = clamp((dot(a, b) + 0.06) / denom, -1.0, 1.0);
  float sinEta = clamp((a.y * b.x - a.x * b.y) / denom, -1.0, 1.0);
  float eta = sinEta * (1.25 + 0.35 * cosEta);
  return vec2(xi * (0.9 + p0 * 0.16) + t * 0.22, eta * 0.95 + sin(t * 0.31) * (0.2 + mid * 0.16));
}`
    case 'cylinder':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float x = clamp(uv.x * (1.1 + p0 * 0.15), -0.92, 0.92);
  float z = sqrt(max(1.0 - x * x, 0.08));
  float ang = labAtan(x, z);
  float cy = uv.y / max(z * 0.85, 0.28);
  return vec2(ang * 1.35 + t * 0.24, cy * (1.15 + mid * 0.15) - t * (0.18 + bass * 0.12));
}`
    case 'sphere':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  vec2 q = uv * (1.18 + p0 * 0.14);
  float r2 = dot(q, q);
  float sphereZ = sqrt(max(1.0 - min(r2, 0.92), 0.08));
  vec2 sp = q / max(sphereZ * 0.72 + 0.38, 0.25);
  float ang = t * 0.16 + bass * 0.14;
  float cs = cos(ang), sn = sin(ang);
  vec2 rs = vec2(sp.x * cs - sp.y * sn, sp.x * sn + sp.y * cs);
  return rs + vec2(t * 0.18, sin(t * 0.23) * (0.18 + mid * 0.1));
}`
    case 'shear':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float bands = 4.0 + floor(clamp(p0 * 2.0, 0.0, 4.0));
  float s1 = sin(uv.y * bands * 2.2 + t * 0.75) * (0.28 + bass * 0.18);
  float s2 = cos(uv.x * bands * 1.8 - t * 0.62) * (0.24 + mid * 0.14);
  float stepBand = sin(floor(uv.y * bands + 0.5) * 2.4 + t * 0.55) * 0.14;
  return vec2(uv.x * 1.35 + s1 + stepBand, uv.y * 1.35 + s2);
}`
    case 'zigzag':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float freq = 2.6 + p0 * 0.9;
  float zx = abs(fract(uv.x * freq * 0.5 + t * 0.12) - 0.5) * 2.0;
  float zy = abs(fract(uv.y * freq * 0.5 - t * 0.10) - 0.5) * 2.0;
  vec2 pleat = vec2(zx - 0.5, zy - 0.5) * 1.65;
  return pleat + uv * (0.65 + bass * 0.18) + vec2(zx * zy * (0.35 + mid * 0.22));
}`
    case 'archimede':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float rawR = length(uv);
  float r = sqrt(dot(uv, uv) + 0.10);
  float a = labAtan(uv.y, uv.x);
  float poleFade = smoothstep(0.02, 0.38, rawR);
  float turns = 3.2 + p0 * 1.2 + bass * 0.45;
  float spAngle = r * turns * 3.1415926 - a - t * 1.4;
  float sx = sin(spAngle) * poleFade + r * 0.72;
  float sy = cos(spAngle) * poleFade + r * 0.55;
  return vec2(sx, sy) * (1.25 + mid * 0.18);
}`
    case 'cubic':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float ang = t * 0.10;
  float cs = cos(ang), sn = sin(ang);
  vec2 p = vec2(uv.x * cs - uv.y * sn, uv.x * sn + uv.y * cs) * (1.28 + p0 * 0.16);
  vec2 n1 = vec2(0.8660254, 0.5);
  vec2 n2 = vec2(-0.8660254, 0.5);
  p -= n1 * min(0.0, dot(p, n1)) * 2.0;
  p -= n2 * min(0.0, dot(p, n2)) * 2.0;
  p.y = abs(p.y + 0.12) - 0.12;
  return p * (1.35 + bass * 0.18) + vec2(sin(t * 0.28) * 0.16, cos(t * 0.22) * (0.14 + mid * 0.1));
}`
    case 'warp_curl':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  vec2 q = uv * (1.25 + p0 * 0.2);
  float eps = 0.08 + bass * 0.05;
  for (int i = 0; i < 2; i++) {
    float n1 = sin(q.x * 2.6 + t * 0.45) * cos(q.y * 2.5 - t * 0.38);
    float n2 = cos(q.x * 2.4 - t * 0.32) * sin(q.y * 2.7 + t * 0.42);
    q += vec2(-n2, n1) * (0.28 + mid * 0.12 + eps);
  }
  return q;
}`
    case 'mirror_grid':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  vec2 q = abs(uv) * (1.55 + p0 * 0.22);
  q = abs(q - 0.72);
  float ang = 0.35 + t * 0.12 + bass * 0.14;
  float cs = cos(ang), sn = sin(ang);
  q = vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs);
  q = abs(q - 0.34);
  return q * (1.45 + mid * 0.18) - 0.22;
}`
    case 'fisheye':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float rSoft = sqrt(dot(uv, uv) + 0.08);
  float k = 1.45 + p0 * 0.28 + bass * 0.22;
  float nr = sin(min(rSoft * k, 1.48));
  float scale = nr / rSoft;
  float ang = t * 0.14 + nr * 0.35;
  float cs = cos(ang), sn = sin(ang);
  vec2 q = uv * scale * (1.35 + mid * 0.15);
  return vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs);
}`
    case 'fan':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float rawR = length(uv);
  float r = sqrt(dot(uv, uv) + 0.10);
  float a = labAtan(uv.y, uv.x) + t * 0.12;
  float blades = 6.0 + floor(clamp(p0 * 2.5, 0.0, 6.0));
  float sec = 6.2831853 / blades;
  float idx = floor((a + 3.1415926) / sec);
  float poleFade = smoothstep(0.04, 0.40, rawR);
  float localA = (mod(a + 3.1415926, sec) - sec * 0.5) * poleFade;
  float stepR = r + sin(idx * 2.3 + t * 0.65) * (0.08 + bass * 0.06) * poleFade;
  return vec2(localA * (1.9 + mid * 0.35), stepR * 1.45 - t * 0.22);
}`
    case 'droste':
      return `
vec2 warpUv(vec2 uv, float t, float bass, float mid, float p0) {
  float rawR = length(uv);
  float r = sqrt(dot(uv, uv) + 0.14);
  float a = labAtan(uv.y, uv.x);
  float poleFade = smoothstep(0.04, 0.42, rawR);
  float zoom = fract(log(r) * 0.85 - t * (0.34 + bass * 0.12));
  float sr = exp((zoom - 0.5) * 1.35 * poleFade);
  float ang = a + (zoom - 0.5) * (0.55 + p0 * 0.22) * poleFade + t * 0.16;
  return vec2(cos(ang), sin(ang)) * sr * poleFade * (1.28 + mid * 0.18);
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
  float rawR = length(q);
  float r = sqrt(dot(q, q) + 0.05);
  float poleFade = smoothstep(0.02, 0.36, rawR);
  float a = labAtan(q.y, q.x);
  float spd = t * (0.7 + p2 * 0.65);
  float wave = sin(a * 6.0 + spd * 0.8) * 0.08 * (0.5 + bass * 1.2) * poleFade;
  float rings = abs(sin((r + wave) * (6.2 + p1 * 0.9) - spd * 1.6));
  float rim = 0.055 / (rings + 0.052);
  float ticks = smoothstep(0.62, 0.96, abs(sin(a * 14.0 - r * 2.0 + spd * 0.4))) * poleFade;
  float band = smoothstep(0.35, 0.95, 1.0 - abs(fract(r * 1.35 - spd * 0.35) - 0.5) * 2.0);
  float glow = clamp(rim * 0.58 + ticks * band * (0.35 + spec * 0.85), 0.0, 1.6);
  float structure = clamp(smoothstep(0.0, 1.0, rim * 0.45) + 0.22 * band, 0.0, 1.0);
  float hue = r * 0.38 + sin(a * 2.0) * 0.18 * poleFade + t * 0.06 + mid * 0.16;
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
  float rawR = length(q);
  float r = sqrt(dot(q, q) + 0.04);
  float poleFade = smoothstep(0.02, 0.34, rawR);
  float a = labAtan(q.y, q.x);
  float spd = t * (0.45 + p2 * 0.55);
  float petals = 5.0 + floor(mod(p1 * 2.0, 6.0));
  float rose1 = cos(a * petals + spd * 0.65) * 0.26 * poleFade + 0.54;
  float rose2 = cos(a * (petals + 2.0) - spd * 0.52) * 0.20 * poleFade + 0.38;
  float d1 = abs(fract(r * 1.45 - spd * 0.18) - rose1 * 0.65);
  float d2 = abs(fract(r * 2.1 + spd * 0.14) - rose2 * 0.75);
  float line = 0.036 / (d1 + 0.034) + 0.026 / (d2 + 0.030);
  float center = exp(-r * 2.8) * (0.45 + bass * 0.6);
  float glow = clamp(line * (0.42 + spec * 0.42) + center, 0.0, 1.6);
  float structure = clamp(0.45 + 0.45 * sin((r - rose1) * 7.5), 0.0, 1.0);
  float hue = r * 0.4 + sin(a * 3.0) * 0.16 * poleFade + t * 0.07 + mid * 0.16;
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
    case 'topo':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 1.45 + p1 * 0.42;
  vec2 q = p * sc;
  float spd = t * (0.28 + p2 * 0.34);
  float h = sin(q.x * 1.45 + spd * 0.55) * cos(q.y * 1.35 - spd * 0.42);
  h += 0.55 * sin((q.x * 0.9 - q.y * 1.2) * 1.9 + spd * 0.38);
  h += 0.32 * cos((q.x + q.y) * 2.7 - spd * 0.62 + h * 1.6);
  float level = h * 3.8 + bass * 0.65;
  float band = abs(fract(level) - 0.5);
  float line = smoothstep(0.14, 0.02, band);
  float major = smoothstep(0.11, 0.015, abs(fract(level * 0.25) - 0.5));
  float glow = clamp(line * (0.72 + spec * 0.55) + major * (0.85 + bass * 0.55), 0.0, 1.6);
  float structure = clamp(0.5 + 0.36 * h + major * 0.25, 0.0, 1.0);
  float hue = h * 0.38 + length(rawUv) * 0.32 + t * 0.06 + mid * 0.14;
  return vec3(structure, glow, hue);
}`
    case 'flower':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 1.85 + p1 * 0.48;
  vec2 q = p * sc;
  float spd = t * (0.48 + p2 * 0.52);
  vec2 r = vec2(1.0, 1.7320508);
  vec2 h = r * 0.5;
  float acc = 0.0;
  float d0 = abs(length(mod(q, r) - h) - 0.50);
  float d1 = abs(length(mod(q - h, r) - h) - 0.50);
  float d2 = abs(length(mod(q + vec2(0.0, 0.5773503), r) - h) - 0.50);
  acc += exp(-d0 * (16.5 - bass * 2.5));
  acc += exp(-d1 * (16.5 - bass * 2.5));
  acc += exp(-d2 * (18.0 - bass * 2.5)) * 0.85;
  float wave = 0.55 + 0.45 * sin(length(rawUv) * 5.2 - spd * 2.1);
  float glow = clamp(acc * (0.48 + wave * 0.42 + spec * 0.38), 0.0, 1.6);
  float structure = clamp(acc * 0.42 + wave * 0.22, 0.0, 1.0);
  float hue = length(rawUv) * 0.48 + acc * 0.12 + t * 0.07 + mid * 0.15;
  return vec3(structure, glow, hue);
}`
    case 'lissajous':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 1.25 + p1 * 0.32;
  vec2 q = p * sc;
  float spd = t * (0.52 + p2 * 0.48);
  float acc = 0.0;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float fx = 2.0 + fi;
    float fy = 3.0 + mod(fi, 2.0);
    float d = abs(sin(q.x * fx + spd * (0.7 + fi * 0.12)) - cos(q.y * fy - spd * (0.6 + fi * 0.15)));
    acc += 0.048 / (d + 0.048);
  }
  float glow = clamp(acc * (0.36 + bass * 0.22 + spec * 0.24), 0.0, 1.6);
  float structure = clamp(acc * 0.26, 0.0, 1.0);
  float hue = dot(rawUv, vec2(0.45, 0.32)) + acc * 0.12 + t * 0.07 + mid * 0.14;
  return vec3(structure, glow, hue);
}`
    case 'circuit':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 2.4 + p1 * 0.65;
  vec2 q = p * sc;
  vec2 id = floor(q);
  vec2 f = fract(q) - 0.5;
  float h = labHash21(id);
  float spd = t * (0.72 + p2 * 0.58);
  float horz = step(0.5, h);
  float lineD = horz > 0.5 ? abs(f.y) : abs(f.x);
  float elbow = min(abs(f.x - 0.22), abs(f.y + 0.22));
  float d = min(lineD, mix(lineD, elbow, step(0.68, h)));
  float pulse = 0.45 + 0.55 * sin((id.x + id.y) * 1.4 - spd * 2.4 + h * 6.283);
  float trace = exp(-d * (19.0 - bass * 3.0)) * (0.65 + pulse * 0.62);
  float via = exp(-length(f) * 12.0) * (0.55 + spec * 0.85);
  float glow = clamp(trace + via * 0.72, 0.0, 1.6);
  float structure = clamp(trace * 0.75 + via * 0.35, 0.0, 1.0);
  float hue = dot(rawUv, vec2(0.38, -0.42)) + pulse * 0.22 + t * 0.07 + mid * 0.14;
  return vec3(structure, glow, hue);
}`
    case 'triangles':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 2.3 + p1 * 0.55;
  vec2 q = p * sc;
  float spd = t * (0.58 + p2 * 0.52);
  vec2 r = vec2(1.0, 1.7320508);
  vec2 g1 = fract(q / r) * r - r * 0.5;
  float d1 = abs(g1.y);
  float d2 = abs(dot(g1, vec2(0.8660254, 0.5)));
  float d3 = abs(dot(g1, vec2(-0.8660254, 0.5)));
  float edge = min(min(d1, d2), d3);
  float wire = exp(-edge * (16.5 - bass * 2.5));
  float facet = 0.5 + 0.5 * sin(floor(q.x * 1.2) * 1.7 + floor(q.y * 1.2) * 2.3 - spd * 1.6);
  float glow = clamp(wire * (0.95 + bass * 0.5) + facet * (0.24 + spec * 0.48), 0.0, 1.6);
  float structure = clamp(wire * 0.65 + facet * 0.42, 0.0, 1.0);
  float hue = facet * 0.35 + length(rawUv) * 0.42 + t * 0.07 + mid * 0.14;
  return vec3(structure, glow, hue);
}`
    case 'weaving':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 2.2 + p1 * 0.58;
  vec2 q = p * sc;
  float spd = t * (0.48 + p2 * 0.45);
  float bx = cos(q.x * 3.14159 + sin(q.y * 1.5 + spd) * 0.35);
  float by = cos(q.y * 3.14159 + sin(q.x * 1.5 - spd * 0.8) * 0.35);
  float maskX = step(0.0, sin(q.y * 1.570796) * cos(q.x * 1.570796));
  float ribbon = mix(by, bx, maskX);
  float edge = pow(max(0.0, abs(ribbon)), 1.6);
  float gap = exp(-abs(ribbon) * (8.0 - bass * 1.5));
  float glow = clamp(edge * (0.65 + spec * 0.45) + gap * (0.52 + bass * 0.42), 0.0, 1.6);
  float structure = clamp(0.5 + 0.5 * ribbon, 0.0, 1.0);
  float hue = maskX * 0.28 + (q.x + q.y) * 0.12 + t * 0.07 + mid * 0.14;
  return vec3(structure, glow, hue);
}`
    case 'gears':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 1.6 + p1 * 0.42;
  vec2 q = p * sc;
  vec2 id = floor(q);
  vec2 f = fract(q) - 0.5;
  float spin = mod(id.x + id.y, 2.0) * 2.0 - 1.0;
  float r = sqrt(dot(f, f) + 0.01);
  float poleFade = smoothstep(0.08, 0.20, r);
  float a = labAtan(f.y, f.x) + t * (0.75 + p2 * 0.55) * spin;
  float teeth = 0.34 + 0.055 * smoothstep(-0.2, 0.2, sin(a * 8.0)) * poleFade;
  float ring = abs(r - teeth);
  float hole = abs(r - 0.14);
  float d = min(ring, hole);
  float line = exp(-d * (22.0 - bass * 3.0));
  float fill = smoothstep(teeth, teeth - 0.04, r) * smoothstep(0.10, 0.16, r) * (0.28 + spec * 0.42);
  float glow = clamp(line * (0.98 + bass * 0.48) + fill, 0.0, 1.6);
  float structure = clamp(line * 0.78 + fill * 0.45, 0.0, 1.0);
  float hue = spin * 0.22 + length(rawUv) * 0.44 + t * 0.07 + mid * 0.12;
  return vec3(structure, glow, hue);
}`
    case 'caustic_net':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 1.65 + p1 * 0.45;
  vec2 q = p * sc;
  float spd = t * (0.38 + p2 * 0.38);
  float c = 0.0;
  vec2 v = q;
  for (int i = 0; i < 4; i++) {
    float fi = float(i) + 1.0;
    v += vec2(sin(v.y * fi + spd), cos(v.x * fi - spd * 0.8)) * 0.52;
    c += 1.0 / (abs(sin(v.x + v.y)) + 0.22);
  }
  float normC = clamp(c * 0.095, 0.0, 1.6);
  float glow = pow(normC, 1.55) * (0.95 + bass * 0.52 + spec * 0.35);
  float structure = clamp(normC * 0.75, 0.0, 1.0);
  float hue = normC * 0.45 + length(rawUv) * 0.38 + t * 0.06 + mid * 0.14;
  return vec3(structure, clamp(glow, 0.0, 1.6), hue);
}`
    case 'spiro':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 1.25 + p1 * 0.35;
  vec2 q = p * sc;
  float rawR = length(q);
  float r = sqrt(dot(q, q) + 0.04);
  float poleFade = smoothstep(0.02, 0.32, rawR);
  float a = labAtan(q.y, q.x);
  float spd = t * (0.45 + p2 * 0.42);
  float acc = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float k = 3.0 + fi * 2.0;
    float curveR = 0.56 + 0.34 * cos(a * k + spd * (0.8 - fi * 0.2) + fi * 1.4) * poleFade;
    acc += 0.048 / (abs(r - curveR) + 0.032);
  }
  float glow = clamp(acc * (0.58 + bass * 0.32 + spec * 0.32), 0.0, 1.6);
  float structure = clamp(acc * 0.32, 0.0, 1.0);
  float hue = r * 0.52 + sin(a * 3.0) * 0.16 * poleFade + t * 0.08 + mid * 0.16;
  return vec3(structure, glow, hue);
}`
    case 'chevron':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 2.0 + p1 * 0.55;
  vec2 q = p * sc;
  float spd = t * (0.95 + p2 * 0.72);
  float zag = abs(fract(q.x * 0.5) - 0.5) * 2.0;
  float wave = fract((q.y + zag * 1.15) * 0.85 - spd * 0.55);
  float band = exp(-abs(wave - 0.5) * (10.5 - bass * 2.2));
  float rim = exp(-abs(wave - 0.5) * 28.0) * (0.5 + spec * 0.8);
  float glow = clamp(band * 0.88 + rim * 0.65, 0.0, 1.6);
  float structure = clamp(wave, 0.0, 1.0);
  float hue = zag * 0.3 + length(rawUv) * 0.38 - spd * 0.06 + mid * 0.15;
  return vec3(structure, glow, hue);
}`
    case 'bubbles':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 2.0 + p1 * 0.52;
  vec2 q = p * sc;
  float spd = t * (0.48 + p2 * 0.42);
  float acc = 0.0;
  float film = 0.0;
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    vec2 g = q * (1.0 + fi * 0.65) + vec2(spd * (0.18 - fi * 0.1), -spd * (0.24 + fi * 0.12));
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    float h = labHash21(id + fi * 13.7);
    vec2 c = vec2(sin(spd + h * 6.283), cos(spd * 0.85 + h * 9.1)) * 0.16;
    float rad = 0.20 + h * 0.16 + bass * 0.03;
    float d = length(f - c);
    float ring = exp(-abs(d - rad) * 24.0);
    float gloss = exp(-length(f - c - vec2(-rad * 0.35, rad * 0.35)) * 18.0);
    acc += ring + gloss * (0.55 + spec * 0.55);
    film += smoothstep(rad, rad * 0.2, d) * 0.28;
  }
  float glow = clamp(acc * 0.65 + film * 0.42, 0.0, 1.6);
  float structure = clamp(film + acc * 0.35, 0.0, 1.0);
  float hue = film * 0.8 + length(rawUv) * 0.42 + t * 0.07 + mid * 0.15;
  return vec3(structure, glow, hue);
}`
    case 'kifs_2d':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  vec2 q = p * (1.05 + p1 * 0.25);
  float spd = t * (0.25 + p2 * 0.28);
  float acc = 0.0;
  float ang = 0.65 + sin(spd * 0.7) * 0.25 + bass * 0.08;
  float cs = cos(ang), sn = sin(ang);
  for (int i = 0; i < 4; i++) {
    q = abs(q) - vec2(0.46, 0.38);
    q = vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs) * 1.28;
    float d = min(abs(q.x), abs(q.y));
    acc += 0.036 / (d + 0.042);
  }
  float glow = clamp(acc * (0.36 + bass * 0.18 + spec * 0.22), 0.0, 1.6);
  float structure = clamp(acc * 0.24, 0.0, 1.0);
  float hue = length(q) * 0.24 + length(rawUv) * 0.42 + t * 0.07 + mid * 0.15;
  return vec3(structure, glow, hue);
}`
    case 'bars_radial':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 3.2 + p1 * 0.9;
  vec2 q = p * sc;
  vec2 id = floor(q);
  vec2 f = fract(q) - 0.5;
  float spd = t * (1.1 + p2 * 0.75);
  float h = 0.5 + 0.5 * sin(id.x * 0.85 + spd) * cos(id.y * 0.75 - spd * 0.8);
  float box = max(abs(f.x) - 0.34, abs(f.y) - 0.34);
  float frame = smoothstep(0.06, 0.0, abs(box));
  float body = smoothstep(0.02, -0.06, box) * smoothstep(0.28, 0.92, h + bass * 0.22 + spec * 0.35);
  float glow = clamp(frame * 0.72 + body * (0.85 + bass * 0.35), 0.0, 1.6);
  float structure = clamp(body * 0.75 + frame * 0.35, 0.0, 1.0);
  float hue = h * 0.42 + length(rawUv) * 0.42 + t * 0.07 + mid * 0.12;
  return vec3(structure, glow, hue);
}`
    case 'checker_warp':
      return `
vec3 evalField(vec2 p, vec2 rawUv, float t, float bass, float mid, float spec, float p1, float p2) {
  float sc = 2.6 + p1 * 0.65;
  vec2 q = p * sc;
  float spd = t * (0.42 + p2 * 0.42);
  float cx = sin(q.x * 3.1415926 + spd * 0.5);
  float cy = sin(q.y * 3.1415926 - spd * 0.4);
  float chk = cx * cy;
  float edge = exp(-abs(chk) * (9.5 - bass * 2.0));
  float tile = smoothstep(-0.18, 0.18, chk);
  float glow = clamp(edge * (1.05 + bass * 0.52) + tile * (0.32 + spec * 0.44), 0.0, 1.6);
  float structure = clamp(tile * 0.72 + edge * 0.45, 0.0, 1.0);
  float hue = tile * 0.32 + length(rawUv) * 0.44 + t * 0.06 + mid * 0.15;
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
  vec2 rawUv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0) * (1.0 - u_bass * 0.06);
  float spec = texture2D(u_spec, vec2(clamp(length(rawUv) * 1.25, 0.0, 1.0), 0.5)).r;
  vec2 p = warpUv(rawUv, u_time, u_bass, u_midHigh, u_p0);
  vec3 f = evalField(p, rawUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  vec3 cA = max(palette(f.z), vec3(0.0));
  vec3 cB = max(palette(f.z + 0.34), vec3(0.0));
  vec3 col = mix(cA * 0.10, cA * 0.96, f.x * 0.55);
  float energy = pow(max(f.y, 0.0), 1.05) * (0.86 + u_p3 * 0.46 + u_bass * 0.48 + u_midHigh * 0.22);
  col += cB * energy * 1.18;
  col += mix(cA, vec3(1.0), 0.5) * pow(max(f.y, 0.0), 2.4) * (0.44 + u_bass * 0.38);
  col += mix(cA, cB, 0.5) * u_bass * 0.08;
  float vig = smoothstep(1.38 + u_bass * 0.18, 0.16, length(rawUv));
  col *= (0.30 + 0.70 * vig);
  col = col / (vec3(1.0) + col * 0.68);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`
    case 'thin_film':
      return `
void main() {
  vec2 rawUv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0) * (1.0 - u_bass * 0.06);
  float spec = texture2D(u_spec, vec2(clamp(length(rawUv) * 1.25, 0.0, 1.0), 0.5)).r;
  vec2 p = warpUv(rawUv, u_time, u_bass, u_midHigh, u_p0);
  vec3 f = evalField(p, rawUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  float phase = 6.2831853 * (f.z * 1.15 + f.x * 0.45 + u_midHigh * 0.12);
  float w1 = 0.5 + 0.5 * sin(phase);
  float w2 = 0.5 + 0.5 * sin(phase + 2.0943951);
  float w3 = 0.5 + 0.5 * sin(phase + 4.1887902);
  vec3 irid = (u_c1 * w1 + u_c2 * w2 + u_c3 * w3) * 0.96;
  float sheen = pow(max(f.y, 0.0), 1.22) * (0.64 + u_p3 * 0.42 + u_bass * 0.50 + u_midHigh * 0.22);
  vec3 col = u_c0 * (1.12 + u_bass * 0.18) + irid * (f.x * 0.32 + sheen * 0.92);
  col += mix(u_c3, vec3(1.0), 0.5) * pow(max(f.y, 0.0), 2.9) * (0.36 + u_bass * 0.36);
  float vig = smoothstep(1.36 + u_bass * 0.18, 0.14, length(rawUv));
  col *= (0.28 + 0.72 * vig);
  col = col / (vec3(1.0) + col * 0.80);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`
    case 'rgb_split':
      return `
vec3 palette(float t) {
  return u_c0 + u_c1 * cos(6.2831853 * (u_c3 * t + u_c2));
}
void main() {
  vec2 rawUv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0) * (1.0 - u_bass * 0.06);
  float spec = texture2D(u_spec, vec2(clamp(length(rawUv) * 1.25, 0.0, 1.0), 0.5)).r;
  vec2 p = warpUv(rawUv, u_time, u_bass, u_midHigh, u_p0);
  float dispAmt = (0.020 + u_bass * 0.058 + u_midHigh * 0.028) * clamp(u_p3, 0.35, 1.6);
  vec2 dir = (rawUv / (length(rawUv) + 0.28)) * dispAmt;
  vec3 fR = evalField(p + dir, rawUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  vec3 fB = evalField(p - dir, rawUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  float gStr = (fR.x + fB.x) * 0.5;
  float gGlow = (fR.y + fB.y) * 0.5;
  float hue = (fR.z + fB.z) * 0.5;
  vec3 chroma = vec3(fR.y, gGlow * 0.94, fB.y) * (1.16 + u_p3 * 0.54 + u_bass * 0.52 + u_midHigh * 0.22);
  vec3 tint = mix(max(palette(hue), vec3(0.08)), vec3(1.0), 0.24);
  vec3 base = max(palette(hue + 0.5), vec3(0.0)) * gStr * 0.28;
  vec3 col = base + chroma * tint * 1.25;
  col += mix(tint, vec3(1.0), 0.42) * pow(max(gGlow, 0.0), 2.5) * (0.44 + u_bass * 0.38);
  float vig = smoothstep(1.36 + u_bass * 0.18, 0.18, length(rawUv));
  col *= (0.30 + 0.70 * vig);
  col = col / (vec3(1.0) + col * 0.68);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`
    case 'solar_rim':
      return `
void main() {
  vec2 rawUv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0) * (1.0 - u_bass * 0.06);
  float spec = texture2D(u_spec, vec2(clamp(length(rawUv) * 1.25, 0.0, 1.0), 0.5)).r;
  vec2 p = warpUv(rawUv, u_time, u_bass, u_midHigh, u_p0);
  vec3 f = evalField(p, rawUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  float rim = pow(clamp(f.y, 0.0, 1.6), 1.55) * (0.72 + u_p3 * 0.42 + u_bass * 0.55 + u_midHigh * 0.24);
  float hot = pow(clamp(f.y, 0.0, 1.6), 3.1) * (1.0 + u_bass * 0.55);
  vec3 edgeCol = mix(u_c1, u_c2, 0.5 + 0.5 * sin(f.z * 6.2831853 + u_midHigh * 0.6));
  vec3 col = u_c0 * (0.95 + 0.4 * f.x) + edgeCol * rim * 0.96;
  col += mix(u_c3, vec3(1.0), 0.35) * hot * 0.58;
  float corona = exp(-length(rawUv) * (2.6 - u_bass * 0.55)) * (0.14 + u_bass * 0.32);
  col += u_c1 * corona;
  float vig = smoothstep(1.34 + u_bass * 0.18, 0.14, length(rawUv));
  col *= (0.24 + 0.76 * vig);
  col = col / (vec3(1.0) + col * 0.76);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`
    case 'duotone_glow':
      return `
void main() {
  vec2 rawUv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0) * (1.0 - u_bass * 0.06);
  float spec = texture2D(u_spec, vec2(clamp(length(rawUv) * 1.25, 0.0, 1.0), 0.5)).r;
  vec2 p = warpUv(rawUv, u_time, u_bass, u_midHigh, u_p0);
  vec3 f = evalField(p, rawUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  float tone = smoothstep(0.12, 0.88, f.x);
  vec3 duo = mix(u_c1, u_c2, tone);
  float pulse = 0.82 + 0.18 * sin(f.z * 6.2831853 + u_time * 0.9);
  float glow = pow(clamp(f.y, 0.0, 1.6), 1.05) * (1.0 + u_p3 * 0.50 + u_bass * 0.52 + u_midHigh * 0.24) * pulse;
  vec3 col = u_c0 * (1.02 + u_bass * 0.16) + duo * (f.x * 0.28 + glow * 1.22);
  col += mix(u_c3, vec3(1.0), 0.38) * pow(clamp(f.y, 0.0, 1.6), 2.3) * (0.52 + u_bass * 0.42);
  float grain = (labHash21(gl_FragCoord.xy + fract(u_time)) - 0.5) * 0.020;
  float vig = smoothstep(1.36 + u_bass * 0.18, 0.16, length(rawUv));
  col = col * (0.30 + 0.70 * vig) + grain;
  col = col / (vec3(1.0) + max(col, vec3(0.0)) * 0.68);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`
    case 'chrome_acid':
      return `
void main() {
  vec2 rawUv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0) * (1.0 - u_bass * 0.06);
  float spec = texture2D(u_spec, vec2(clamp(length(rawUv) * 1.25, 0.0, 1.0), 0.5)).r;
  vec2 p = warpUv(rawUv, u_time, u_bass, u_midHigh, u_p0);
  vec3 f = evalField(p, rawUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  float liquid = 0.5 + 0.5 * sin(f.z * 6.2831853 + f.x * 3.6 + u_midHigh * 0.5);
  float glint = pow(max(0.0, abs(sin(f.z * 9.424778 - f.x * 2.8 + u_time * 0.45))), 3.8);
  vec3 metal = mix(u_c1, u_c2, liquid);
  vec3 rimCol = mix(u_c2, u_c3, glint);
  float energy = pow(clamp(f.y, 0.0, 1.6), 1.12) * (0.94 + u_p3 * 0.46 + u_bass * 0.54 + u_midHigh * 0.24);
  vec3 col = u_c0 * (1.02 + u_bass * 0.16) + metal * (f.x * 0.42 + energy * 0.74);
  col += mix(rimCol, vec3(1.0), 0.36) * (glint * energy * 0.68 + pow(clamp(f.y, 0.0, 1.6), 2.6) * (0.42 + u_bass * 0.38));
  float vig = smoothstep(1.36 + u_bass * 0.18, 0.14, length(rawUv));
  col *= (0.28 + 0.72 * vig);
  col = col / (vec3(1.0) + max(col, vec3(0.0)) * 0.70);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`
    case 'crt_scan':
      return `
void main() {
  vec2 rawUv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0) * (1.0 - u_bass * 0.06);
  float r2 = dot(rawUv, rawUv);
  vec2 bowedUv = rawUv * (1.0 + r2 * (0.14 + u_bass * 0.06));
  float spec = texture2D(u_spec, vec2(clamp(length(bowedUv) * 1.25, 0.0, 1.0), 0.5)).r;
  vec2 p = warpUv(bowedUv, u_time, u_bass, u_midHigh, u_p0);
  vec3 f = evalField(p, bowedUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  vec3 ph = mix(u_c1, u_c2, 0.5 + 0.5 * sin(f.z * 6.2831853 + u_midHigh * 0.5));
  float e = pow(clamp(f.y, 0.0, 1.6), 1.08) * (0.94 + u_p3 * 0.44 + u_bass * 0.52 + u_midHigh * 0.24);
  vec3 col = u_c0 * (1.12 + u_bass * 0.18) + ph * (f.x * 0.34 + e * 0.96) + mix(u_c3, vec3(1.0), 0.4) * pow(clamp(f.y, 0.0, 1.6), 2.4) * (0.40 + u_bass * 0.36);
  float scan = 0.78 + 0.22 * sin(gl_FragCoord.y * 1.65 + u_time * 4.0);
  float triad = 0.90 + 0.10 * sin(gl_FragCoord.x * 2.0943951);
  vec3 mask = vec3(
    0.88 + 0.12 * sin(gl_FragCoord.x * 2.0943951),
    0.88 + 0.12 * sin(gl_FragCoord.x * 2.0943951 + 2.0943951),
    0.88 + 0.12 * sin(gl_FragCoord.x * 2.0943951 + 4.1887902)
  );
  col *= scan * triad * mask;
  float crtEdge = smoothstep(1.38 + u_bass * 0.18, 0.18, length(bowedUv));
  col *= (0.24 + 0.76 * crtEdge);
  col = col / (vec3(1.0) + max(col, vec3(0.0)) * 0.72);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`
    case 'thermal':
      return `
void main() {
  vec2 rawUv = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0) * (1.0 - u_bass * 0.06);
  float spec = texture2D(u_spec, vec2(clamp(length(rawUv) * 1.25, 0.0, 1.0), 0.5)).r;
  vec2 p = warpUv(rawUv, u_time, u_bass, u_midHigh, u_p0);
  vec3 f = evalField(p, rawUv, u_time, u_bass, u_midHigh, spec, u_p1, u_p2);
  float heat = clamp(f.x * 0.44 + f.y * (0.54 + u_bass * 0.28 + u_midHigh * 0.14) + 0.12 * sin(f.z * 6.2831853 + u_time * 0.4), 0.0, 1.0);
  vec3 cool = mix(u_c0 * 1.2, u_c1 * 0.85, smoothstep(0.0, 0.38, heat));
  vec3 midC = mix(cool, u_c2 * 1.08, smoothstep(0.32, 0.70, heat));
  vec3 hotC = mix(midC, mix(u_c3, vec3(1.0, 0.96, 0.88), 0.42) * (1.0 + u_p3 * 0.25 + u_bass * 0.32), smoothstep(0.62, 0.96, heat));
  float iso = smoothstep(0.10, 0.015, abs(fract(heat * 8.0) - 0.5));
  vec3 col = hotC + mix(u_c2, u_c3, 0.5) * iso * (0.28 + u_bass * 0.52);
  float vig = smoothstep(1.36 + u_bass * 0.18, 0.16, length(rawUv));
  col *= (0.28 + 0.72 * vig);
  col = col / (vec3(1.0) + max(col, vec3(0.0)) * 0.74);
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
