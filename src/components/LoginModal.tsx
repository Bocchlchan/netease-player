import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { Globe, Loader2, RefreshCw, Smartphone, X } from '../icons'
import {
  checkLoginQr,
  getAccountInfo,
  getLoginQrKey,
  importOfficialClientSession,
  loginWithCookie,
  loginWithPhoneCaptcha,
  sendPhoneCaptcha,
} from '../api/netease'
import { startQrLogin, type QrState } from '../core/qrLogin'
import { showToastMessage } from '../store/toastStore'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { SegmentedTabs } from './SegmentedTabs'
import { SmoothHeight } from './SmoothHeight'

interface LoginModalProps {
  open: boolean
  onClose: () => void
  onSuccess: () => void
}

export function LoginModal({ open, onClose, onSuccess }: LoginModalProps) {
  const [mode, setMode] = useState<'qr' | 'phone' | 'cookie'>('qr')
  const [qrAttempt, setQrAttempt] = useState(0)
  const [qrState, setQrState] = useState<QrState>({ message: '正在生成二维码…' })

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
  const { rendered, closing } = useAnimatedPresence(open, 170)

  useEffect(() => {
    onCloseRef.current = onClose
    onSuccessRef.current = onSuccess
  }, [onClose, onSuccess])

  useEffect(() => {
    if (!open || mode !== 'qr') return
    return startQrLogin({
      getKey: getLoginQrKey,
      draw: (key) =>
        QRCode.toDataURL(`https://music.163.com/login?codekey=${encodeURIComponent(key)}`, {
          width: 220,
          margin: 2,
          color: { dark: '#161618', light: '#ffffff' },
        }),
      check: checkLoginQr,
      account: getAccountInfo,
      update: setQrState,
      success: () => {
        showToastMessage('登录成功')
        onSuccessRef.current()
        onCloseRef.current()
      },
    })
  }, [open, mode, qrAttempt])

  const refreshQr = () => {
    setQrState({ message: '正在生成二维码…' })
    setQrAttempt((value) => value + 1)
  }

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

  if (!rendered) return null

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

  const handleImportOfficial = async () => {
    if (loggingIn || webLoginStatus === 'verifying') return
    setLoggingIn(true)
    try {
      const res = await importOfficialClientSession()
      showToastMessage(`已导入 ${res.profile.nickname} 的官方客户端会话`)
      onSuccess()
      onClose()
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '导入本机官方客户端登录态失败')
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
    <div
      className={`fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 ${
        closing ? 'am-modal-backdrop-exit' : 'am-modal-backdrop'
      }`}
    >
      <div
        className={`w-full max-w-sm am-shell overflow-hidden bg-[var(--am-bg-modal)] relative text-center ${
          closing ? 'am-modal-card-exit' : 'am-modal-card'
        }`}
      >
        <div className="am-shell-header px-5 py-4 flex items-start justify-between gap-3 text-left">
          <div>
            <h2 className="text-base font-bold text-[var(--am-text-primary)]">登录网易云音乐</h2>
            <p className="text-xs text-[var(--am-text-muted)] mt-0.5">
              登录后可同步歌单、每日推荐并解锁更高音质
            </p>
          </div>
          <button
            aria-label="关闭登录"
            onClick={handleClose}
            className="w-7 h-7 rounded-none inline-flex items-center justify-center hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] am-press cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          <div className="flex justify-center">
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

          <SmoothHeight duration={260} className="-mx-1 -mb-1" innerClassName="px-1 pb-1">
          {mode === 'qr' ? (
            <>
              <div className="mt-5 flex justify-center">
                <div className="w-52 h-52 rounded-none bg-white p-2 flex items-center justify-center relative overflow-hidden">
                  {qrState.image ? (
                    <img src={qrState.image} alt="登录二维码" className="w-full h-full object-contain" />
                  ) : !qrState.retry && (
                    <Loader2 className="w-7 h-7 animate-spin text-zinc-700" />
                  )}

                  {qrState.retry && (
                    <button
                      type="button"
                      onClick={refreshQr}
                      className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center gap-2 text-white text-xs font-medium cursor-pointer"
                    >
                      <RefreshCw className="w-5 h-5" />
                      点击刷新二维码
                    </button>
                  )}
                </div>
              </div>
              <p role="status" className="mt-4 text-xs text-[var(--am-text-secondary)]">{qrState.message}</p>
            </>
          ) : mode === 'cookie' ? (
            <div className="mt-5 space-y-3.5 text-left">
              {window.electronAPI?.importOfficialSession && (
                <button
                  type="button"
                  disabled={loggingIn || webLoginStatus === 'verifying'}
                  onClick={() => void handleImportOfficial()}
                  className="w-full h-9 rounded-none bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 am-press"
                >
                  {loggingIn ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Smartphone className="w-3.5 h-3.5" />}
                  <span>一键导入本机官方客户端登录态</span>
                </button>
              )}
              <button
                type="button"
                disabled={webLoginStatus === 'verifying'}
                onClick={() => void handleOpenWebLogin()}
                className="w-full h-9 rounded-none bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-primary)] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 am-press"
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
                    className="w-full h-9 bg-[var(--am-bg-surface)] border-0 border-b border-[var(--am-border)] focus:border-[var(--am-accent)] rounded-none px-3 text-xs text-[var(--am-text-primary)] focus:outline-none"
                  />
                  <p className="text-[11px] text-[var(--am-text-faint)] leading-relaxed">
                    仅保存在本地客户端会话中；官方客户端 Cookie 受系统加密保护，推荐使用上方官方网页登录自动获取。
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={loggingIn || webLoginStatus === 'verifying'}
                  className="w-full h-9 mt-2 rounded-none bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] cursor-pointer disabled:opacity-60"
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
                      className="w-full h-9 bg-[var(--am-bg-surface)] border-0 border-b border-[var(--am-border)] focus:border-[var(--am-accent)] rounded-none pl-6 pr-2.5 text-xs text-[var(--am-text-primary)] tabular-nums focus:outline-none"
                    />
                  </div>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="请输入手机号"
                    className="flex-1 min-w-0 h-9 bg-[var(--am-bg-surface)] border-0 border-b border-[var(--am-border)] focus:border-[var(--am-accent)] rounded-none px-3 text-xs text-[var(--am-text-primary)] focus:outline-none"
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
                    className="flex-1 h-9 bg-[var(--am-bg-surface)] border-0 border-b border-[var(--am-border)] focus:border-[var(--am-accent)] rounded-none px-3 text-xs text-[var(--am-text-primary)] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={sendingCode || countdown > 0}
                    onClick={() => void handleSendCode()}
                    className="h-9 px-3 rounded-none bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-primary)] cursor-pointer disabled:opacity-50 shrink-0 tabular-nums"
                  >
                    {countdown > 0 ? `${countdown}s` : sendingCode ? '发送中...' : '获取验证码'}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={loggingIn}
                className="w-full h-9 mt-2 rounded-none bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] cursor-pointer disabled:opacity-60"
              >
                {loggingIn ? '登录中...' : '登录'}
              </button>
            </form>
          )}
          </SmoothHeight>
        </div>
      </div>
    </div>
  )
}
