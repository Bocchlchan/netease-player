import type { UserProfile } from '../api/types'

export interface QrState {
  image?: string
  message: string
  retry?: boolean
}

interface QrSession {
  getKey: (signal: AbortSignal) => Promise<string>
  draw: (key: string) => Promise<string>
  check: (key: string, signal: AbortSignal) => Promise<{ code: number; message?: string; msg?: string }>
  account?: (signal: AbortSignal) => Promise<UserProfile | null>
  update: (state: QrState) => void
  success: (profile?: UserProfile) => void
}

const scan = '请使用网易云音乐 App 扫码登录'
const expired = '二维码已过期，请点击刷新'

// One session per QR code. A cancelled session can never publish a late response.
export function startQrLogin({ getKey, draw, check, account, update, success }: QrSession) {
  const controller = new AbortController()
  const { signal } = controller
  let image = ''
  let timer: ReturnType<typeof setTimeout>
  let deadline: ReturnType<typeof setTimeout>

  function stop() {
    controller.abort()
    clearTimeout(timer)
    clearTimeout(deadline)
  }

  function retry(message: string) {
    if (signal.aborted) return
    stop()
    update({ image, message, retry: true })
  }

  function watchRequest() {
    timer = setTimeout(() => retry('登录请求超时，请点击刷新'), 15000)
  }

  async function poll(key: string) {
    watchRequest()
    try {
      const { code, message, msg } = await check(key, signal)
      if (signal.aborted) return
      clearTimeout(timer)
      if (code === 800) return retry(expired)
      if (code === 803) {
        clearTimeout(deadline)
        let profile: UserProfile | null = null
        if (account) {
          update({ image, message: '正在确认登录状态…' })
          watchRequest()
          profile = await account(signal)
          if (signal.aborted) return
          if (!profile?.userId) return retry('未能确认登录状态，请刷新二维码后重试')
        }
        stop()
        success(profile ?? undefined)
        return
      }
      if (code !== 801 && code !== 802) {
        const detail = message || msg || (code === -462 ? '触发安全验证，请稍后重试或导入 Cookie' : `错误码 ${code}`)
        return retry(`扫码登录失败：${detail}`)
      }
      update({ image, message: code === 802 ? '已扫码，请在手机上点击确认登录' : scan })
      timer = setTimeout(() => void poll(key), 2000)
    } catch {
      retry('无法确认登录状态，请检查网络后刷新')
    }
  }

  async function generate() {
    watchRequest()
    try {
      const key = await getKey(signal)
      if (signal.aborted) return
      image = await draw(key)
      if (signal.aborted) return
      clearTimeout(timer)
      update({ image, message: scan })
      deadline = setTimeout(() => retry(expired), 180000)
      timer = setTimeout(() => void poll(key), 2000)
    } catch {
      retry('无法生成二维码，请检查网络后刷新')
    }
  }

  timer = setTimeout(() => void generate(), 0)
  return stop
}
