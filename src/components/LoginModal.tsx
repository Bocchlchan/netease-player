import { useEffect, useEffectEvent, useState } from 'react'
import QRCode from 'qrcode'
import { Loader2, RefreshCw, Smartphone, X } from 'lucide-react'
import {
  checkLoginQr,
  getAccountInfo,
  getLoginQrKey,
  loginWithCookie,
  loginWithPhoneCaptcha,
  sendPhoneCaptcha,
  type UserProfile,
} from '../api/netease'
import { startQrLogin, type QrState } from '../core/qrLogin'
import { showToastMessage } from '../store/toastStore'
import { SegmentedTabs } from './SegmentedTabs'

interface LoginModalProps {
  open: boolean
  onClose: () => void
  onSuccess: (profile?: UserProfile) => void
}

function LoginQr({ desktop, onSuccess }: { desktop: boolean; onSuccess: LoginModalProps['onSuccess'] }) {
  const [attempt, setAttempt] = useState(0)
  const [{ image, message, retry }, setQr] = useState<QrState>({ message: '正在生成二维码…' })
  const success = useEffectEvent(onSuccess)

  useEffect(() => startQrLogin({
    getKey: getLoginQrKey,
    draw: (key) => QRCode.toDataURL(`https://music.163.com/login?codekey=${encodeURIComponent(key)}`, {
      width: 220,
      margin: 2,
      color: { dark: '#161618', light: '#ffffff' },
    }),
    check: checkLoginQr,
    account: desktop ? undefined : getAccountInfo,
    update: setQr,
    success: (profile) => success(profile),
  }), [desktop, attempt])

  function refresh() {
    setQr({ message: '正在生成二维码…' })
    setAttempt((value) => value + 1)
  }

  return (
    <>
      <div className="mt-5 flex justify-center">
        <div className="w-52 h-52 rounded-2xl bg-white border border-[var(--am-border)] p-2 flex items-center justify-center relative overflow-hidden">
          {image ? (
            <img src={image} alt="登录二维码" className="w-full h-full object-contain" />
          ) : !retry && (
            <Loader2 className="w-7 h-7 animate-spin text-zinc-700" />
          )}
          {retry && (
            <button
              type="button"
              onClick={refresh}
              className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center gap-2 text-white text-xs font-medium cursor-pointer"
            >
              <RefreshCw className="w-5 h-5" />
              点击刷新二维码
            </button>
          )}
        </div>
      </div>
      <p role="status" className="mt-4 text-xs text-[var(--am-text-secondary)]">{message}</p>
    </>
  )
}

export function LoginModal({ open, onClose, onSuccess }: LoginModalProps) {
  const [mode, setMode] = useState<'qr' | 'phone' | 'cookie'>('qr')
  const desktop = typeof window !== 'undefined' && Boolean(window.electronAPI)
  const [phone, setPhone] = useState('')
  const [captcha, setCaptcha] = useState('')
  const [cookieInput, setCookieInput] = useState('')
  const [countdown, setCountdown] = useState(0)
  const [sendingCode, setSendingCode] = useState(false)
  const [loggingIn, setLoggingIn] = useState(false)

  useEffect(() => {
    if (countdown <= 0) return
    const timer = window.setTimeout(() => setCountdown((c) => c - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [countdown])

  if (!open) return null

  const handleSendCode = async () => {
    if (sendingCode || countdown > 0) return
    const trimmed = phone.trim()
    if (!/^\d{6,15}$/.test(trimmed)) {
      showToastMessage('请输入有效的手机号')
      return
    }
    setSendingCode(true)
    try {
      await sendPhoneCaptcha(trimmed)
      setCountdown(60)
      showToastMessage('验证码已发送，请注意查收短信')
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '发送验证码失败')
    } finally {
      setSendingCode(false)
    }
  }

  const handlePhoneLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loggingIn) return
    if (!phone.trim() || !captcha.trim()) {
      showToastMessage('请输入手机号与验证码')
      return
    }
    setLoggingIn(true)
    try {
      const loginProfile = await loginWithPhoneCaptcha(phone.trim(), captcha.trim())
      const verified = desktop
        ? loginProfile ?? undefined
        : (loginProfile?.userId ? loginProfile : await getAccountInfo()) ?? undefined
      if (!desktop && !verified?.userId) {
        throw new Error('登录状态未生效，请重试或改用扫码登录')
      }
      showToastMessage('登录成功')
      onSuccess(verified)
      onClose()
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '手机号登录失败')
    } finally {
      setLoggingIn(false)
    }
  }

  const handleCookieLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loggingIn) return
    const trimmed = cookieInput.trim()
    if (!trimmed) {
      showToastMessage('请粘贴导出的 Cookie 或 MUSIC_U')
      return
    }
    setLoggingIn(true)
    try {
      const profile = await loginWithCookie(trimmed)
      setCookieInput('')
      showToastMessage('登录成功')
      onSuccess(profile)
      onClose()
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : 'Cookie 登录失败')
    } finally {
      setLoggingIn(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 am-modal-backdrop">
      <div className="w-full max-w-sm rounded-2xl bg-[var(--am-bg-modal)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] p-6 relative text-center am-modal-card">
        <button
          aria-label="关闭登录"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-full hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] am-press cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <h2 className="text-lg font-bold text-[var(--am-text-primary)]">登录网易云音乐</h2>
        <p className="text-xs text-[var(--am-text-muted)] mt-1">
          登录后可同步歌单、每日推荐并解锁更高音质
        </p>

        <div className="mt-4 flex justify-center">
          <SegmentedTabs<'qr' | 'phone' | 'cookie'>
            items={
              desktop
                ? [
                    { value: 'qr', label: '扫码登录' },
                    { value: 'phone', label: '手机号登录' },
                  ]
                : [
                    { value: 'qr', label: '扫码登录' },
                    { value: 'phone', label: '手机号登录' },
                    { value: 'cookie', label: 'Cookie' },
                  ]
            }
            value={desktop && mode === 'cookie' ? 'qr' : mode}
            onChange={setMode}
            size="sm"
            ariaLabel="登录方式"
          />
        </div>

        {mode === 'qr' || (desktop && mode === 'cookie') ? (
          <LoginQr desktop={desktop} onSuccess={(profile) => {
            onSuccess(profile)
            onClose()
          }} />
        ) : mode === 'cookie' ? (
          <form onSubmit={(e) => void handleCookieLogin(e)} className="mt-5 space-y-3 text-left">
            <div className="space-y-1.5">
              <label className="text-xs text-[var(--am-text-muted)]">
                粘贴导出的 Cookie 或 MUSIC_U
              </label>
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={cookieInput}
                onChange={(e) => setCookieInput(e.target.value)}
                placeholder="MUSIC_U=...; __csrf=..."
                className="w-full h-9 bg-[var(--am-bg-main)] border border-[var(--am-border)] rounded-lg px-3 text-xs text-[var(--am-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
              />
              <p className="text-[11px] text-[var(--am-text-faint)] leading-relaxed">
                在桌面端「设置 → 系统与网络 → 导出登录 Cookie」复制，仅加密存入 HttpOnly Cookie。
              </p>
            </div>
            <button
              type="submit"
              disabled={loggingIn}
              className="w-full h-9 mt-2 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] cursor-pointer disabled:opacity-60"
            >
              {loggingIn ? '验证中...' : '登录'}
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => void handlePhoneLogin(e)} className="mt-5 space-y-3 text-left">
            <div className="space-y-1">
              <label className="text-xs text-[var(--am-text-muted)] inline-flex items-center gap-1">
                <Smartphone className="w-3.5 h-3.5" /> 手机号 (+86)
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="请输入手机号"
                className="w-full h-9 bg-[var(--am-bg-main)] border border-[var(--am-border)] rounded-lg px-3 text-xs text-[var(--am-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--am-text-muted)]">短信验证码</label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={captcha}
                  onChange={(e) => setCaptcha(e.target.value)}
                  placeholder="请输入验证码"
                  className="flex-1 h-9 bg-[var(--am-bg-main)] border border-[var(--am-border)] rounded-lg px-3 text-xs text-[var(--am-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
                />
                <button
                  type="button"
                  disabled={sendingCode || countdown > 0}
                  onClick={() => void handleSendCode()}
                  className="h-9 px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] cursor-pointer disabled:opacity-50 shrink-0 tabular-nums"
                >
                  {countdown > 0 ? `${countdown}s` : sendingCode ? '发送中...' : '获取验证码'}
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={loggingIn}
              className="w-full h-9 mt-2 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] cursor-pointer disabled:opacity-60"
            >
              {loggingIn ? '登录中...' : '登录'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
