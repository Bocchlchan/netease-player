import { isMacDesktop } from '../core/platform'
import { getClampedDpr, watchDevicePixelRatio } from '../core/dpr'
import { useEffect, useRef } from 'react'
import { getBassEnergy } from '../core/audioReactive'
import { DEFAULT_FLUID_PALETTE, extractFluidPalette } from '../core/colorExtractor'
import { useWebGLCanvas } from './useWebGLCanvas'

interface FluidBackgroundProps {
  coverUrl: string
  isPlaying: boolean
}

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`

const FRAG_SRC = `
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_time;
uniform float u_bass;
uniform vec3 u_c0;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;

vec3 screenBlend(vec3 dst, vec3 src) {
  return 1.0 - (1.0 - dst) * (1.0 - src);
}

float blobFalloff(vec2 p, vec2 center, float radius) {
  float d = length(p - center) / max(radius, 0.001);
  float t = clamp(1.0 - d, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((v_uv.x - 0.5) * aspect + 0.5, v_uv.y);
  float maxScale = max(aspect, 1.0);

  vec3 col = u_c0 * 0.1 + vec3(0.031, 0.031, 0.039);
  float baseAlpha = min(0.95, 0.48 + u_bass * 0.45);

  vec2 c0 = vec2(
    (0.24 + sin(u_time * 0.42 + 0.4) * 0.22 - 0.5) * aspect + 0.5,
    0.30 + cos(u_time * 0.33 + 1.2) * 0.18
  );
  float a0 = blobFalloff(p, c0, 0.42 * maxScale * (1.0 + u_bass * 0.42)) * baseAlpha;
  col = screenBlend(col, u_c0 * a0);

  vec2 c1 = vec2(
    (0.76 + sin(u_time * 0.35 + 2.1) * 0.20 - 0.5) * aspect + 0.5,
    0.28 + cos(u_time * 0.47 + 0.7) * 0.22
  );
  float a1 = blobFalloff(p, c1, 0.39 * maxScale * (1.0 + u_bass * 0.28)) * baseAlpha;
  col = screenBlend(col, u_c1 * a1);

  vec2 c2 = vec2(
    (0.32 + sin(u_time * 0.31 + 4.0) * 0.24 - 0.5) * aspect + 0.5,
    0.74 + cos(u_time * 0.39 + 2.6) * 0.18
  );
  float a2 = blobFalloff(p, c2, 0.41 * maxScale * (1.0 + u_bass * 0.42)) * baseAlpha;
  col = screenBlend(col, u_c2 * a2);

  vec2 c3 = vec2(
    (0.72 + sin(u_time * 0.48 + 1.5) * 0.19 - 0.5) * aspect + 0.5,
    0.72 + cos(u_time * 0.29 + 3.9) * 0.22
  );
  float a3 = blobFalloff(p, c3, 0.37 * maxScale * (1.0 + u_bass * 0.28)) * baseAlpha;
  col = screenBlend(col, u_c3 * a3);

  vec2 c4 = vec2(
    (0.50 + sin(u_time * 0.52 + 3.1) * 0.18 - 0.5) * aspect + 0.5,
    0.50 + cos(u_time * 0.44 + 1.9) * 0.16
  );
  float a4 = blobFalloff(p, c4, 0.34 * maxScale * (1.0 + u_bass * 0.42)) * baseAlpha;
  col = screenBlend(col, u_c0 * a4);

  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = clamp(mix(vec3(luma), col, 1.45), 0.0, 1.0);

  gl_FragColor = vec4(col, 1.0);
}
`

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

export function FluidBackground({ coverUrl, isPlaying }: FluidBackgroundProps) {
  const { canvasRef, contextEpoch } = useWebGLCanvas()
  const targetColorsRef = useRef<[number, number, number][]>(DEFAULT_FLUID_PALETTE)
  const currentColorsRef = useRef<[number, number, number][]>(
    DEFAULT_FLUID_PALETTE.map((c) => [...c] as [number, number, number]),
  )
  const isPlayingRef = useRef(isPlaying)

  useEffect(() => {
    isPlayingRef.current = isPlaying
  }, [isPlaying])

  useEffect(() => {
    if (!coverUrl) {
      targetColorsRef.current = DEFAULT_FLUID_PALETTE
      return
    }
    let active = true
    void extractFluidPalette(coverUrl).then((palette) => {
      if (active) {
        targetColorsRef.current = palette
      }
    })
    return () => {
      active = false
    }
  }, [coverUrl])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || contextEpoch === null) return

    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: isMacDesktop,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    })

    if (!gl) return

    const vert = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC)
    const frag = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC)
    if (!vert || !frag) {
      if (vert) gl.deleteShader(vert)
      if (frag) gl.deleteShader(frag)
      return
    }

    const program = gl.createProgram()
    if (!program) {
      gl.deleteShader(vert)
      gl.deleteShader(frag)
      return
    }

    gl.attachShader(program, vert)
    gl.attachShader(program, frag)
    gl.linkProgram(program)

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program)
      gl.deleteShader(vert)
      gl.deleteShader(frag)
      return
    }

    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)

    const aPos = gl.getAttribLocation(program, 'a_pos')
    const uRes = gl.getUniformLocation(program, 'u_res')
    const uTime = gl.getUniformLocation(program, 'u_time')
    const uBass = gl.getUniformLocation(program, 'u_bass')
    const uC0 = gl.getUniformLocation(program, 'u_c0')
    const uC1 = gl.getUniformLocation(program, 'u_c1')
    const uC2 = gl.getUniformLocation(program, 'u_c2')
    const uC3 = gl.getUniformLocation(program, 'u_c3')

    gl.useProgram(program)
    gl.enableVertexAttribArray(aPos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

    const resize = () => {
      const parent = canvas.parentElement
      if (!parent) return
      const scale = isMacDesktop ? getClampedDpr(2) * 0.5 : 0.5
      const w = Math.max(320, Math.floor(parent.clientWidth * scale))
      const h = Math.max(180, Math.floor(parent.clientHeight * scale))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
        gl.viewport(0, 0, w, h)
      }
    }

    resize()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    if (observer && canvas.parentElement) {
      observer.observe(canvas.parentElement)
    }
    window.addEventListener('resize', resize)
    const stopDprWatch = watchDevicePixelRatio(resize)

    let rafId = 0
    let lastTime = performance.now()
    let simTime = 0
    let smoothBass = 0
    let active = true

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    const tick = (now: number) => {
      rafId = 0
      if (!active || document.hidden) return
      if (now - lastTime < 4) {
        rafId = window.requestAnimationFrame(tick)
        return
      }
      const dt = Math.min(0.05, Math.max(0.0001, (now - lastTime) / 1000))
      lastTime = now

      const rawBass = isPlayingRef.current ? getBassEnergy() : 0
      const rate = rawBass > smoothBass ? 24 : 7
      smoothBass += (rawBass - smoothBass) * (1 - Math.exp(-rate * dt))

      simTime += dt * (isPlayingRef.current ? 0.5 + smoothBass * 2.1 : 0.12)

      const cur = currentColorsRef.current
      const tgt = targetColorsRef.current
      const colorStep = 1 - Math.exp(-2.2 * dt)
      for (let i = 0; i < 4; i++) {
        cur[i][0] += (tgt[i][0] - cur[i][0]) * colorStep
        cur[i][1] += (tgt[i][1] - cur[i][1]) * colorStep
        cur[i][2] += (tgt[i][2] - cur[i][2]) * colorStep
      }

      gl.uniform2f(uRes, canvas.width, canvas.height)
      gl.uniform1f(uTime, simTime)
      gl.uniform1f(uBass, smoothBass)
      gl.uniform3f(uC0, cur[0][0] / 255, cur[0][1] / 255, cur[0][2] / 255)
      gl.uniform3f(uC1, cur[1][0] / 255, cur[1][1] / 255, cur[1][2] / 255)
      gl.uniform3f(uC2, cur[2][0] / 255, cur[2][1] / 255, cur[2][2] / 255)
      gl.uniform3f(uC3, cur[3][0] / 255, cur[3][1] / 255, cur[3][2] / 255)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

      if (active && !document.hidden) {
        rafId = window.requestAnimationFrame(tick)
      }
    }

    const startLoop = () => {
      if (!active || document.hidden || rafId) return
      lastTime = performance.now()
      rafId = window.requestAnimationFrame(tick)
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopLoop()
      } else {
        startLoop()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    startLoop()

    return () => {
      active = false
      stopLoop()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('resize', resize)
      stopDprWatch()
      observer?.disconnect()
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      gl.deleteShader(vert)
      gl.deleteShader(frag)
    }
  }, [canvasRef, contextEpoch])

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full pointer-events-none"
    />
  )
}
