import type { CSSProperties } from 'react'
import { usePlayerStore } from '../store/playerStore'

interface SnowParticle {
  left: string
  size: number
  opacity: number
  duration: number
  delay: number
  swayDuration: number
  drift: string
  sway: string
  crystal?: boolean
}

interface FairyLight {
  left: string
  color: string
  glow: string
  size: number
  duration: number
  delay: number
}

const SNOW_PARTICLES: readonly SnowParticle[] = [
  { left: '4%', size: 2.5, opacity: 0.28, duration: 19, delay: -3, swayDuration: 5.5, drift: '28px', sway: '12px' },
  { left: '10%', size: 10, opacity: 0.18, duration: 28, delay: -14, swayDuration: 8.2, drift: '36px', sway: '18px', crystal: true },
  { left: '15%', size: 2, opacity: 0.22, duration: 16, delay: -9, swayDuration: 4.8, drift: '-20px', sway: '9px' },
  { left: '21%', size: 3.5, opacity: 0.32, duration: 22, delay: -1, swayDuration: 6.1, drift: '22px', sway: '14px' },
  { left: '27%', size: 2, opacity: 0.18, duration: 17, delay: -11, swayDuration: 5.2, drift: '-18px', sway: '8px' },
  { left: '33%', size: 3, opacity: 0.26, duration: 24, delay: -6, swayDuration: 6.8, drift: '30px', sway: '11px' },
  { left: '39%', size: 1.8, opacity: 0.2, duration: 15, delay: -13, swayDuration: 4.4, drift: '-24px', sway: '10px' },
  { left: '46%', size: 3.2, opacity: 0.3, duration: 21, delay: -4, swayDuration: 5.9, drift: '24px', sway: '13px' },
  { left: '53%', size: 11, opacity: 0.16, duration: 31, delay: -19, swayDuration: 9.0, drift: '-34px', sway: '16px', crystal: true },
  { left: '59%', size: 2.2, opacity: 0.24, duration: 18, delay: -8, swayDuration: 5.1, drift: '18px', sway: '10px' },
  { left: '66%', size: 3.6, opacity: 0.29, duration: 23, delay: -2, swayDuration: 6.4, drift: '-26px', sway: '14px' },
  { left: '72%', size: 2, opacity: 0.2, duration: 16, delay: -12, swayDuration: 4.7, drift: '20px', sway: '9px' },
  { left: '79%', size: 9, opacity: 0.19, duration: 27, delay: -7, swayDuration: 7.8, drift: '-30px', sway: '15px', crystal: true },
  { left: '85%', size: 2.6, opacity: 0.28, duration: 20, delay: -15, swayDuration: 5.6, drift: '26px', sway: '11px' },
  { left: '91%', size: 3, opacity: 0.25, duration: 25, delay: -5, swayDuration: 6.9, drift: '-22px', sway: '13px' },
  { left: '96%', size: 2, opacity: 0.22, duration: 17, delay: -10, swayDuration: 4.9, drift: '-16px', sway: '8px' },
  { left: '12%', size: 2.4, opacity: 0.19, duration: 21, delay: -16, swayDuration: 5.8, drift: '16px', sway: '10px' },
  { left: '42%', size: 2.2, opacity: 0.21, duration: 20, delay: -17, swayDuration: 5.3, drift: '20px', sway: '9px' },
  { left: '63%', size: 2.4, opacity: 0.2, duration: 22, delay: -14, swayDuration: 6.0, drift: '-20px', sway: '11px' },
  { left: '88%', size: 10, opacity: 0.14, duration: 30, delay: -22, swayDuration: 8.6, drift: '-28px', sway: '16px', crystal: true },
]

const FAIRY_LIGHTS: readonly FairyLight[] = [
  { left: '6%', color: '#f3d79e', glow: 'rgba(227, 191, 124, 0.72)', size: 2.5, duration: 4.6, delay: 0.2 },
  { left: '16%', color: '#fff8ec', glow: 'rgba(245, 239, 230, 0.58)', size: 2, duration: 5.4, delay: 1.4 },
  { left: '27%', color: '#dc6573', glow: 'rgba(201, 56, 74, 0.65)', size: 2.5, duration: 4.9, delay: 2.1 },
  { left: '39%', color: '#f3d79e', glow: 'rgba(227, 191, 124, 0.72)', size: 2, duration: 6.1, delay: 0.8 },
  { left: '50%', color: '#fff8ec', glow: 'rgba(245, 239, 230, 0.65)', size: 3, duration: 4.4, delay: 1.9 },
  { left: '61%', color: '#f3d79e', glow: 'rgba(227, 191, 124, 0.70)', size: 2, duration: 5.8, delay: 0.5 },
  { left: '73%', color: '#dc6573', glow: 'rgba(201, 56, 74, 0.65)', size: 2.5, duration: 5.1, delay: 2.6 },
  { left: '84%', color: '#fff8ec', glow: 'rgba(245, 239, 230, 0.58)', size: 2, duration: 4.8, delay: 1.1 },
  { left: '94%', color: '#f3d79e', glow: 'rgba(227, 191, 124, 0.72)', size: 2.5, duration: 5.6, delay: 1.7 },
]

function SnowflakeGlyph({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="#f7f1e7"
      strokeWidth="0.95"
      strokeLinecap="round"
    >
      <path d="M8 1.2v13.6M1.2 8h13.6M3.2 3.2l9.6 9.6M12.8 3.2l-9.6 9.6" />
    </svg>
  )
}

export function ChristmasAtmosphere() {
  const themeMode = usePlayerStore((s) => s.themeMode)
  if (themeMode !== 'christmas') return null

  return (
    <>
      <div aria-hidden="true" className="absolute inset-0 pointer-events-none overflow-hidden z-0">
        <div
          className="am-xmas-bokeh absolute -top-24 -left-16 w-[440px] h-[280px] rounded-full blur-[68px]"
          style={{
            background: 'radial-gradient(circle, rgba(227, 191, 124, 0.13) 0%, transparent 72%)',
            animationDuration: '11s',
          }}
        />
        <div
          className="am-xmas-bokeh absolute -top-28 left-1/2 -translate-x-1/2 w-[520px] h-[240px] rounded-full blur-[74px]"
          style={{
            background: 'radial-gradient(circle, rgba(245, 224, 178, 0.085) 0%, transparent 74%)',
            animationDuration: '14s',
            animationDelay: '-5s',
          }}
        />
        <div
          className="am-xmas-bokeh absolute -top-20 -right-16 w-[420px] h-[280px] rounded-full blur-[68px]"
          style={{
            background: 'radial-gradient(circle, rgba(201, 56, 74, 0.14) 0%, transparent 72%)',
            animationDuration: '13s',
            animationDelay: '-2.5s',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 90% 60% at 50% 108%, rgba(28, 60, 48, 0.24) 0%, transparent 65%)',
          }}
        />
      </div>

      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-4 pointer-events-none z-20">
        <div
          className="h-px w-full"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, rgba(227, 191, 124, 0.34) 18%, rgba(201, 56, 74, 0.22) 50%, rgba(227, 191, 124, 0.34) 82%, transparent 100%)',
          }}
        />
        {FAIRY_LIGHTS.map((light) => (
          <span
            key={light.left}
            className="am-xmas-light absolute top-[1px] -translate-x-1/2 rounded-full"
            style={{
              left: light.left,
              width: light.size,
              height: light.size,
              backgroundColor: light.color,
              boxShadow: `0 0 8px 2px ${light.glow}`,
              animationDuration: `${light.duration}s`,
              animationDelay: `${light.delay}s`,
            }}
          />
        ))}
      </div>

      <div aria-hidden="true" className="absolute inset-0 pointer-events-none overflow-hidden z-[15]">
        {SNOW_PARTICLES.map((flake, idx) => {
          const style: CSSProperties = {
            left: flake.left,
            top: '-16px',
            opacity: flake.opacity,
            animationDuration: `${flake.duration}s`,
            animationDelay: `${flake.delay}s`,
            ['--xmas-drift' as string]: flake.drift,
            ['--xmas-sway' as string]: flake.sway,
          }
          return (
            <span key={idx} className="am-xmas-flake absolute" style={style}>
              <span
                className="am-xmas-flake-inner block"
                style={{
                  animationDuration: `${flake.swayDuration}s`,
                  animationDelay: `${flake.delay * 0.5}s`,
                }}
              >
                {flake.crystal ? (
                  <SnowflakeGlyph size={flake.size} />
                ) : (
                  <span
                    className="block rounded-full"
                    style={{
                      width: flake.size,
                      height: flake.size,
                      backgroundColor: '#f7f1e7',
                      boxShadow: flake.size >= 3 ? '0 0 4px rgba(247, 241, 231, 0.5)' : undefined,
                    }}
                  />
                )}
              </span>
            </span>
          )
        })}
      </div>
    </>
  )
}
