export interface CheckinActionResult {
  ok: boolean
  alreadySigned?: boolean
  message: string
}

export interface AutoCheckinDeps {
  isSignedInToday: (uid: number) => boolean
  isVinylSignedInToday: (uid: number) => boolean
  markSignedInToday: (uid: number) => void
  markVinylSignedInToday: (uid: number) => void
  dailySignin: () => Promise<CheckinActionResult>
  vinylCheckin: () => Promise<CheckinActionResult>
}

export interface AutoCheckinOutcome {
  ran: boolean
  dailyDone: boolean
  vinylDone: boolean
  needLogin: boolean
  message: string
}

const inFlightUids = new Set<number>()

function isAlreadySignedMessage(msg: string): boolean {
  return /已签到|已打卡|已完成|重复/.test(msg)
}

export async function runAutoCheckin(
  uid: number,
  deps: AutoCheckinDeps,
): Promise<AutoCheckinOutcome> {
  const empty: AutoCheckinOutcome = {
    ran: false,
    dailyDone: false,
    vinylDone: false,
    needLogin: false,
    message: '',
  }
  if (!uid || inFlightUids.has(uid)) return empty

  const needDaily = !deps.isSignedInToday(uid)
  const needVinyl = !deps.isVinylSignedInToday(uid)
  if (!needDaily && !needVinyl) return empty

  inFlightUids.add(uid)
  try {
    let dailyDone = false
    let vinylDone = false
    let dailyMsg = ''
    let vinylMsg = ''
    let needLogin = false

    if (needDaily) {
      try {
        const res = await deps.dailySignin()
        if (res.ok || res.alreadySigned) {
          deps.markSignedInToday(uid)
          if (!isAlreadySignedMessage(res.message)) {
            dailyDone = true
            dailyMsg = res.message
          }
        }
      } catch (err) {
        if (err instanceof Error && err.message === 'NEED_LOGIN') {
          needLogin = true
        }
      }
    }

    if (needVinyl && !needLogin) {
      try {
        const res = await deps.vinylCheckin()
        if (res.ok || res.alreadySigned) {
          deps.markVinylSignedInToday(uid)
          if (!isAlreadySignedMessage(res.message)) {
            vinylDone = true
            vinylMsg = res.message
          }
        }
      } catch (err) {
        if (err instanceof Error && err.message === 'NEED_LOGIN') {
          needLogin = true
        }
      }
    }

    let message = ''
    if (dailyDone && vinylDone) {
      message = '已自动完成每日签到与黑胶乐签'
    } else if (dailyDone) {
      message = dailyMsg ? `已自动签到：${dailyMsg}` : '已自动完成每日签到'
    } else if (vinylDone) {
      message = vinylMsg ? `已自动打卡：${vinylMsg}` : '已自动完成黑胶乐签'
    }

    return { ran: true, dailyDone, vinylDone, needLogin, message }
  } finally {
    inFlightUids.delete(uid)
  }
}
