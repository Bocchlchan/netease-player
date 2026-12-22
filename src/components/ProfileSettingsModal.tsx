import { useEffect, useState } from 'react'
import { ExternalLink, Link2, Loader2, X } from 'lucide-react'
import {
  getAccountBindings,
  getUserDetail,
  updateUserProfile,
  type AccountBindingItem,
  type UserDetailInfo,
  type UserProfile,
} from '../api/netease'
import { showToastMessage } from '../store/toastStore'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { SegmentedTabs } from './SegmentedTabs'
import { SmoothHeight } from './SmoothHeight'

interface ProfileSettingsModalProps {
  open: boolean
  user: UserProfile | null
  userDetail: UserDetailInfo | null
  onClose: () => void
  onSaved: (patch: { nickname: string; signature: string; gender: number; birthday: number }) => void
}

function timestampToDateInput(ts?: number): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return ''
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ''
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function dateInputToTimestamp(value: string, fallback: number): number {
  const trimmed = value.trim()
  if (!trimmed) return fallback > 0 ? fallback : -1
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (!match) return fallback > 0 ? fallback : -1
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0)
  return Number.isNaN(d.getTime()) ? -1 : d.getTime()
}

function openExternalUrl(url: string) {
  if (window.electronAPI?.openExternal) {
    void window.electronAPI.openExternal(url)
  } else {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

function ProfileSettingsForm({
  user,
  userDetail,
  onClose,
  onSaved,
}: {
  user: UserProfile
  userDetail: UserDetailInfo | null
  onClose: () => void
  onSaved: ProfileSettingsModalProps['onSaved']
}) {
  const initialProfile = userDetail?.profile?.userId === user.userId ? userDetail.profile : user
  const [nickname, setNickname] = useState(initialProfile.nickname ?? '')
  const [signature, setSignature] = useState(initialProfile.signature ?? '')
  const [gender, setGender] = useState<number>(initialProfile.gender ?? 0)
  const [birthdayStr, setBirthdayStr] = useState(() => timestampToDateInput(initialProfile.birthday))
  const [baseRegion, setBaseRegion] = useState(() => ({
    province: initialProfile.province ?? 0,
    city: initialProfile.city ?? 0,
    birthday: initialProfile.birthday ?? -1,
  }))
  const [saving, setSaving] = useState(false)
  const [bindings, setBindings] = useState<AccountBindingItem[] | null>(null)
  const [bindingsError, setBindingsError] = useState('')

  useEffect(() => {
    let active = true
    void getUserDetail(user.userId)
      .then((detail) => {
        if (!active || detail?.profile?.userId !== user.userId) return
        const p = detail.profile
        setBaseRegion({
          province: p.province ?? 0,
          city: p.city ?? 0,
          birthday: p.birthday ?? -1,
        })
        if (p.birthday && p.birthday > 0) {
          const nextDate = timestampToDateInput(p.birthday)
          setBirthdayStr((cur) => cur || nextDate)
        }
        if (typeof p.gender === 'number') setGender(p.gender)
        if (typeof p.signature === 'string') {
          const nextSig = p.signature
          setSignature((cur) => cur || nextSig)
        }
      })
      .catch(() => {})

    void getAccountBindings(user.userId)
      .then((list) => {
        if (!active) return
        setBindings(list)
      })
      .catch((err) => {
        if (!active) return
        setBindingsError(err instanceof Error ? err.message : '加载绑定信息失败')
      })

    return () => {
      active = false
    }
  }, [user.userId])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    const trimmedName = nickname.trim()
    if (!trimmedName) {
      showToastMessage('昵称不能为空')
      return
    }
    const birthday = dateInputToTimestamp(birthdayStr, baseRegion.birthday)
    setSaving(true)
    try {
      await updateUserProfile({
        nickname: trimmedName,
        signature,
        gender,
        birthday,
        province: baseRegion.province,
        city: baseRegion.city,
      })
      onSaved({
        nickname: trimmedName,
        signature: signature.trim(),
        gender,
        birthday,
      })
      showToastMessage('个人信息已保存')
      onClose()
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4 text-left">
      <div className="space-y-1">
        <label className="text-xs text-[var(--am-text-muted)]">昵称</label>
        <input
          type="text"
          maxLength={30}
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          placeholder="请输入昵称"
          className="w-full h-9 bg-[var(--am-bg-main)] border border-[var(--am-border)] rounded-lg px-3 text-xs text-[var(--am-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
        />
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <label className="text-xs text-[var(--am-text-muted)]">个人简介</label>
          <span className="text-[11px] text-[var(--am-text-faint)] tabular-nums">
            {signature.length}/300
          </span>
        </div>
        <textarea
          rows={3}
          maxLength={300}
          value={signature}
          onChange={(e) => setSignature(e.target.value)}
          placeholder="写点什么介绍自己…"
          className="w-full bg-[var(--am-bg-main)] border border-[var(--am-border)] rounded-lg px-3 py-2 text-xs text-[var(--am-text-primary)] resize-none focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-xs text-[var(--am-text-muted)] block">性别</label>
          <SegmentedTabs<number>
            items={[
              { value: 0, label: '保密' },
              { value: 1, label: '男' },
              { value: 2, label: '女' },
            ]}
            value={gender}
            onChange={setGender}
            size="sm"
            ariaLabel="性别"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-[var(--am-text-muted)] block">生日</label>
          <input
            type="date"
            value={birthdayStr}
            onChange={(e) => setBirthdayStr(e.target.value)}
            className="w-full h-8 bg-[var(--am-bg-main)] border border-[var(--am-border)] rounded-lg px-2.5 text-xs text-[var(--am-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
          />
        </div>
      </div>

      <div className="pt-2 border-t border-[var(--am-border-subtle)] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-[var(--am-text-muted)] inline-flex items-center gap-1.5">
            <Link2 className="w-3.5 h-3.5" />
            已绑定社交账号（只读）
          </span>
          <button
            type="button"
            onClick={() => openExternalUrl('https://music.163.com/user/binding')}
            className="text-[11px] text-[var(--am-accent)] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <span>网页管理</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>

        {bindingsError ? (
          <p className="text-[11px] text-[var(--am-text-faint)]">{bindingsError}</p>
        ) : !bindings ? (
          <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--am-text-faint)]">
            <Loader2 className="w-3 h-3 animate-spin" />
            正在读取绑定状态…
          </div>
        ) : bindings.length === 0 ? (
          <p className="text-[11px] text-[var(--am-text-faint)]">未查询到已绑定账号</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {bindings.map((item) => (
              <span
                key={item.type}
                className={`px-2 py-1 rounded-md border text-[11px] inline-flex items-center gap-1.5 ${
                  item.expired
                    ? 'border-[var(--am-border-subtle)] bg-[var(--am-bg-main)] text-[var(--am-text-faint)]'
                    : 'border-[var(--am-border)] bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)]'
                }`}
              >
                <span>{item.label}</span>
                <span className={item.expired ? 'text-amber-400' : 'text-[var(--am-accent)]'}>
                  {item.expired ? '已过期' : '已绑定'}
                </span>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="pt-2 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="h-8 px-3.5 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-secondary)] cursor-pointer"
        >
          取消
        </button>
        <button
          type="submit"
          disabled={saving}
          className="h-8 px-4 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>{saving ? '保存中…' : '保存'}</span>
        </button>
      </div>
    </form>
  )
}

export function ProfileSettingsModal({
  open,
  user,
  userDetail,
  onClose,
  onSaved,
}: ProfileSettingsModalProps) {
  const [cachedUser, setCachedUser] = useState(user)
  if (user && user !== cachedUser) setCachedUser(user)
  const { rendered, closing } = useAnimatedPresence(Boolean(open && user), 170)
  const activeUser = user ?? cachedUser
  if (!rendered || !activeUser) return null
  return (
    <div
      onClick={onClose}
      className={`fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 ${
        closing ? 'am-modal-backdrop-exit' : 'am-modal-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-2xl bg-[var(--am-bg-modal)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] p-6 relative ${
          closing ? 'am-modal-card-exit' : 'am-modal-card'
        }`}
      >
        <button
          type="button"
          aria-label="关闭个人信息设置"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-full hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] am-press cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
        <h2 className="text-lg font-bold text-[var(--am-text-primary)]">个人信息设置</h2>
        <p className="text-xs text-[var(--am-text-muted)] mt-1">
          修改基础资料；头像与社交绑定请前往网易云网页端调整
        </p>
        <SmoothHeight duration={240} className="-mx-1 -mb-1" innerClassName="px-1 pb-1">
          <ProfileSettingsForm
            key={activeUser.userId}
            user={activeUser}
            userDetail={userDetail}
            onClose={onClose}
            onSaved={onSaved}
          />
        </SmoothHeight>
      </div>
    </div>
  )
}
