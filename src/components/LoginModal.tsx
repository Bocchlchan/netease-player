import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { Globe, Loader2, RefreshCw, Smartphone, X } from 'lucide-react'
import {
  checkLoginQr,
  getLoginQrKey,
  loginWithCookie,
  loginWithPhoneCaptcha,
  sendPhoneCaptcha,
} from '../api/netease'
import { showToastMessage } from '../store/toastStore'
import { SegmentedTabs } from './SegmentedTabs'

interface LoginModalProps {
  open: boolean
  onClose: () => void
  onSuccess: () => void
}

export function LoginModal({ open, onClose, onSuccess }: LoginModalProps) {
  const [mode, setMode] = useState<'qr' | 'phone' | 'cookie'>('qr')
  const [qrImg, setQrImg] = useState<string>('')
  const [statusText, setStatusText] = useState('正在生成二维码...')
  const [expired, setExpired] = useState(false)
  const [loading, setLoading] = useState(false)

  const [phone, setPhone] = useState('')
  const [countryCode, setCountryCode] = useState('86')
  const [captcha, setCaptcha] = useState('')
  const [cookieInput, setCookieInput] = useState('')
  const [webLoginStatus, setWebLoginStatus] = useState<'idle' | 'waiting' | 'verifying'>('idle')
  const [countdown, setCountdown] = useState(0)
  const [sendingCode, setSendingCode] = useState(false)
  const [loggingIn, setLoggingIn] = useState(false)
  const onCloseRef = useRef(onClose)
  const onSuccessRef = useRef(onSuccess)

  useEffect(() => {
    onCloseRef.current = onClose
    onSuccessRef.current = onSuccess
  }, [onClose, onSuccess])

  const initQr = async () => {
    setLoading(true)
    setExpired(false)
    setStatusText('请使用网易云音乐 App 扫码登录')
    try {
      const key = await getLoginQrKey()
      const url = `https://music.163.com/login?codekey=${key}`
      const dataUrl = await QRCode.toDataURL(url, {
        width: 220,
        margin: 2,
        color: { dark: '#161618', light: '#ffffff' },
      })
      setQrImg(dataUrl)
      return key
    } catch (err) {
      setStatusText(err instanceof Error ? err.message : '生成二维码失败')
      return null
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!open || mode !== 'qr') return

    let active = true
    let timer: number | undefined

    const start = async () => {
      const key = await initQr()
      if (!key || !active) return

      timer = window.setInterval(async () => {
        try {
          const res = await checkLoginQr(key)
          if (!active) return
          if (res.code === 800) {
            setExpired(true)
            setStatusText('二维码已过期，请点击刷新')
            window.clearInterval(timer)
          } else if (res.code === 801) {
            setStatusText('请使用网易云音乐 App 扫码登录')
          } else if (res.code === 802) {
            setStatusText('已扫码，请在手机上点击确认登录')
          } else if (res.code === 803) {
            window.clearInterval(timer)
            setStatusText('登录成功！')
            onSuccessRef.current()
            onCloseRef.current()
          }
        } catch {
        }
      }, 2000)
    }

    void start()

    return () => {
      active = false
      if (timer) window.clearInterval(timer)
    }
  }, [open, mode])

  useEffect(() => {
    if (countdown <= 0) return
    const timer = window.setTimeout(() => setCountdown((c) => c - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [countdown])

  useEffect(() => {
    if (!open || !window.electronAPI?.onWebLoginState) return
    return window.electronAPI.onWebLoginState((payload) => {
      if (payload.status === 'waiting') {
        setWebLoginStatus('waiting')
      } else if (payload.status === 'verifying') {
        setWebLoginStatus('verifying')
      } else if (payload.status === 'success') {
        setWebLoginStatus('idle')
        setCookieInput('')
        showToastMessage('登录成功')
        onSuccessRef.current()
        onCloseRef.current()
      } else if (payload.status === 'cancelled') {
        setWebLoginStatus('idle')
      } else if (payload.status === 'error') {
        setWebLoginStatus('idle')
        showToastMessage(payload.message || '网页登录失败，请重试')
      }
    })
  }, [open])

  if (!open) return null

  const handleClose = () => {
    setCookieInput('')
    onClose()
  }

  const handleSendCode = async () => {
    if (sendingCode || countdown > 0) return
    const normalizedCode = countryCode.replace(/\D/g, '')
    if (!/^\d{1,4}$/.test(normalizedCode)) {
      showToastMessage('请输入有效的国家或地区区号')
      return
    }
    const trimmed = phone.trim()
    if (!/^\d{6,15}$/.test(trimmed)) {
      showToastMessage('请输入有效的手机号')
      return
    }
    setSendingCode(true)
    try {
      await sendPhoneCaptcha(trimmed, normalizedCode)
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
    const normalizedCode = countryCode.replace(/\D/g, '')
    if (!/^\d{1,4}$/.test(normalizedCode)) {
      showToastMessage('请输入有效的国家或地区区号')
      return
    }
    if (!phone.trim() || !captcha.trim()) {
      showToastMessage('请输入手机号与验证码')
      return
    }
    setLoggingIn(true)
    try {
      await loginWithPhoneCaptcha(phone.trim(), captcha.trim(), normalizedCode)
      showToastMessage('登录成功')
      onSuccess()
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
      await loginWithCookie(trimmed)
      setCookieInput('')
      showToastMessage('登录成功')
      onSuccess()
      onClose()
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : 'Cookie 登录失败')
    } finally {
      setLoggingIn(false)
    }
  }

  const handleOpenWebLogin = async () => {
    if (webLoginStatus === 'verifying') return
    if (!window.electronAPI?.openWebLogin) {
      showToastMessage('当前版本不支持官方网页自动登录，请重启或更新客户端')
      return
    }
    try {
      const opened = await window.electronAPI.openWebLogin()
      setWebLoginStatus('waiting')
      if (opened) {
        showToastMessage('已打开网易云官方网页，完成后将自动登录')
      }
    } catch (err) {
      setWebLoginStatus('idle')
      showToastMessage(err instanceof Error ? err.message : '无法打开官方登录窗口')
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 am-modal-backdrop">
      <div className="w-full max-w-sm rounded-2xl bg-[var(--am-bg-modal)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] p-6 relative text-center am-modal-card">
        <button
          aria-label="关闭登录"
          onClick={handleClose}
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
            items={[
              { value: 'qr', label: '扫码登录' },
              { value: 'phone', label: '手机号登录' },
              { value: 'cookie', label: 'Cookie' },
            ]}
            value={mode}
            onChange={setMode}
            size="sm"
            ariaLabel="登录方式"
          />
        </div>

        {mode === 'qr' ? (
          <>
            <div className="mt-5 flex justify-center">
              <div className="w-52 h-52 rounded-2xl bg-white border border-[var(--am-border)] p-2 flex items-center justify-center relative overflow-hidden">
                {loading ? (
                  <Loader2 className="w-7 h-7 animate-spin text-zinc-700" />
                ) : qrImg ? (
                  <img src={qrImg} alt="登录二维码" className="w-full h-full object-contain" />
                ) : null}

                {expired && (
                  <button
                    onClick={() => void initQr()}
                    className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center gap-2 text-white text-xs font-medium cursor-pointer"
                  >
                    <RefreshCw className="w-5 h-5" />
                    点击刷新二维码
                  </button>
                )}
              </div>
            </div>
            <p className="mt-4 text-xs text-[var(--am-text-secondary)]">{statusText}</p>
          </>
        ) : mode === 'cookie' ? (
          <div className="mt-5 space-y-3.5 text-left">
            <button
              type="button"
              disabled={webLoginStatus === 'verifying'}
              onClick={() => void handleOpenWebLogin()}
              className="w-full h-9 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 am-press"
            >
              {webLoginStatus === 'verifying' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Globe className="w-3.5 h-3.5" />
              )}
              <span>
                {webLoginStatus === 'verifying'
                  ? '验证登录状态...'
                  : webLoginStatus === 'waiting'
                    ? '正在等待网页登录（点击切换至窗口）'
                    : '打开官方网页登录'}
              </span>
            </button>
            <div className="flex items-center gap-2 text-[11px] text-[var(--am-text-faint)]">
              <span className="flex-1 h-px bg-[var(--am-border)]" />
              <span>或手动粘贴</span>
              <span className="flex-1 h-px bg-[var(--am-border)]" />
            </div>
            <form onSubmit={(e) => void handleCookieLogin(e)} className="space-y-3">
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
                  仅保存在本地客户端会话中；官方客户端 Cookie 受系统加密保护，推荐使用上方官方网页登录自动获取。
                </p>
              </div>
              <button
                type="submit"
                disabled={loggingIn || webLoginStatus === 'verifying'}
                className="w-full h-9 mt-2 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] cursor-pointer disabled:opacity-60"
              >
                {loggingIn ? '验证中...' : '登录'}
              </button>
            </form>
          </div>
        ) : (
          <form onSubmit={(e) => void handlePhoneLogin(e)} className="mt-5 space-y-3 text-left">
            <div className="space-y-1">
              <label className="text-xs text-[var(--am-text-muted)] inline-flex items-center gap-1">
                <Smartphone className="w-3.5 h-3.5" /> 手机号
              </label>
              <div className="flex items-center gap-2">
                <div className="relative w-20 shrink-0">
                  <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-[var(--am-text-muted)] select-none">
                    +
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label="国家或地区区号"
                    maxLength={4}
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="86"
                    className="w-full h-9 bg-[var(--am-bg-main)] border border-[var(--am-border)] rounded-lg pl-6 pr-2.5 text-xs text-[var(--am-text-primary)] tabular-nums focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
                  />
                </div>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="请输入手机号"
                  className="flex-1 min-w-0 h-9 bg-[var(--am-bg-main)] border border-[var(--am-border)] rounded-lg px-3 text-xs text-[var(--am-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
                />
              </div>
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
