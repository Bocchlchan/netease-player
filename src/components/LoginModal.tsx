import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { Loader2, RefreshCw, Smartphone, X } from 'lucide-react'
import {
  checkLoginQr,
  getLoginQrKey,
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
  const [mode, setMode] = useState<'qr' | 'phone'>('qr')
  const [qrImg, setQrImg] = useState<string>('')
  const [statusText, setStatusText] = useState('正在生成二维码...')
  const [expired, setExpired] = useState(false)
  const [loading, setLoading] = useState(false)

  const [phone, setPhone] = useState('')
  const [captcha, setCaptcha] = useState('')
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
      await loginWithPhoneCaptcha(phone.trim(), captcha.trim())
      showToastMessage('登录成功')
      onSuccess()
      onClose()
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '手机号登录失败')
    } finally {
      setLoggingIn(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 am-modal-backdrop">
      <div className="w-full max-w-sm rounded-2xl bg-[var(--am-bg-modal)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] p-6 relative text-center am-modal-card">
        <button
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
          <SegmentedTabs<'qr' | 'phone'>
            items={[
              { value: 'qr', label: '扫码登录' },
              { value: 'phone', label: '手机号登录' },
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
