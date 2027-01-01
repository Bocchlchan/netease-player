import { useEffect, useState } from 'react'
import { ExternalLink, Link2, Loader2, X } from '../icons'
import {
  getAccountBindings,
  getUserDetail,
  updateUserProfile,
  checkNicknameAvailable,
  getRegionCodes,
  uploadUserAvatar,
  type AccountBindingItem,
  type RegionTable,
  type UserDetailInfo,
  type UserProfile,
} from '../api/netease'
import { cropImageToSquareDataUrl } from '../core/imageCrop'
import { showToastMessage } from '../store/toastStore'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { openExternalUrl } from '../tauriBridge'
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
  const [regions, setRegions] = useState<RegionTable>({ version: '', provinces: [] })
  const [nicknameHint, setNicknameHint] = useState('')
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [avatarPreview, setAvatarPreview] = useState(initialProfile.avatarUrl ?? '')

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

    void getRegionCodes()
      .then((table) => {
        if (active) setRegions(table)
      })
      .catch(() => {})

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

  const handleCheckNickname = async () => {
    const trimmed = nickname.trim()
    if (!trimmed) return
    if (trimmed === user.nickname) {
      setNicknameHint('当前正在使用该昵称')
      return
    }
    try {
      const res = await checkNicknameAvailable(trimmed)
      setNicknameHint(
        res.duplicated
          ? res.candidates.length > 0
            ? `昵称已被占用，可参考：${res.candidates.slice(0, 3).join(' / ')}`
            : '昵称已被占用'
          : '昵称可用',
      )
    } catch {
      setNicknameHint('查重失败，请稍后重试')
    }
  }

  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || uploadingAvatar) return
    setUploadingAvatar(true)
    try {
      const { dataUrl, ext, size } = await cropImageToSquareDataUrl(file, 180, 512)
      const nextUrl = await uploadUserAvatar(dataUrl, ext, size, 0, 0)
      if (nextUrl) setAvatarPreview(nextUrl)
      showToastMessage('头像已更新')
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '上传头像失败')
    } finally {
      setUploadingAvatar(false)
    }
  }

  const selectedProvince = regions.provinces.find((p) => p.id === baseRegion.province)
  const cities = selectedProvince?.cities ?? []

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="text-left">
      <div className="p-5 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-full overflow-hidden bg-[var(--am-bg-surface)] shrink-0">
            {avatarPreview && (
              <img src={avatarPreview} alt={user.nickname} className="w-full h-full object-cover" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-medium text-[var(--am-text-primary)] truncate">
              {user.nickname}
            </div>
            {window.electronAPI?.uploadImageNos && (
              <label className="inline-flex items-center gap-1 text-[11px] text-[var(--am-accent)] hover:underline cursor-pointer mt-0.5">
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void handleAvatarFile(e)} />
                <span>{uploadingAvatar ? '上传中…' : '更换头像（自动居中裁剪）'}</span>
              </label>
            )}
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs text-[var(--am-text-muted)]">昵称</label>
            <button
              type="button"
              onClick={() => void handleCheckNickname()}
              className="text-[11px] text-[var(--am-accent)] hover:underline cursor-pointer"
            >
              检测重名
            </button>
          </div>
          <input
            type="text"
            maxLength={30}
            value={nickname}
            onChange={(e) => {
              setNickname(e.target.value)
              setNicknameHint('')
            }}
            placeholder="请输入昵称"
            className="w-full h-9 bg-[var(--am-bg-surface)] border-0 border-b border-[var(--am-border)] focus:border-[var(--am-accent)] rounded-none px-3 text-xs text-[var(--am-text-primary)] focus:outline-none"
          />
          {nicknameHint && (
            <p className="text-[11px] text-[var(--am-text-muted)]">{nicknameHint}</p>
          )}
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
            className="w-full bg-[var(--am-bg-surface)] border-0 border-b border-[var(--am-border)] focus:border-[var(--am-accent)] rounded-none px-3 py-2 text-xs text-[var(--am-text-primary)] resize-none focus:outline-none"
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
              className="w-full h-8 bg-[var(--am-bg-surface)] border-0 border-b border-[var(--am-border)] focus:border-[var(--am-accent)] rounded-none px-2.5 text-xs text-[var(--am-text-primary)] focus:outline-none"
            />
          </div>
        </div>

        {regions.provinces.length > 0 && (
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-[var(--am-text-muted)] block">省份 / 地区</label>
              <select
                value={baseRegion.province}
                onChange={(e) => {
                  const nextProv = Number(e.target.value)
                  const firstCity = regions.provinces.find((p) => p.id === nextProv)?.cities[0]?.id ?? 0
                  setBaseRegion((prev) => ({ ...prev, province: nextProv, city: firstCity }))
                }}
                className="w-full h-8 bg-[var(--am-bg-surface)] border-0 border-b border-[var(--am-border)] focus:border-[var(--am-accent)] rounded-none px-2.5 text-xs text-[var(--am-text-primary)] focus:outline-none"
              >
                <option value={0}>未选择</option>
                {regions.provinces.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--am-text-muted)] block">城市</label>
              <select
                value={baseRegion.city}
                onChange={(e) => setBaseRegion((prev) => ({ ...prev, city: Number(e.target.value) }))}
                className="w-full h-8 bg-[var(--am-bg-surface)] border-0 border-b border-[var(--am-border)] focus:border-[var(--am-accent)] rounded-none px-2.5 text-xs text-[var(--am-text-primary)] focus:outline-none"
              >
                <option value={0}>未选择</option>
                {cities.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="pt-3 border-t border-[var(--am-border-subtle)] space-y-2">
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
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {bindings.map((item) => (
                <span
                  key={item.type}
                  className="text-[11px] inline-flex items-center gap-1.5 text-[var(--am-text-secondary)]"
                >
                  <span>{item.label}</span>
                  <span className={item.expired ? 'text-amber-400' : 'text-[var(--am-accent)] font-medium'}>
                    {item.expired ? '已过期' : '已绑定'}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-[var(--am-border-subtle)] grid grid-cols-2 divide-x divide-[var(--am-border-subtle)]">
        <button
          type="button"
          onClick={onClose}
          className="h-10 rounded-none hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-secondary)] cursor-pointer transition"
        >
          取消
        </button>
        <button
          type="submit"
          disabled={saving}
          className="h-10 rounded-none bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition"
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
        className={`w-full max-w-md am-shell overflow-hidden bg-[var(--am-bg-modal)] relative ${
          closing ? 'am-modal-card-exit' : 'am-modal-card'
        }`}
      >
        <div className="am-shell-header px-5 py-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--am-text-primary)]">个人信息设置</h2>
            <p className="text-xs text-[var(--am-text-muted)] mt-0.5">
              修改基础资料；社交绑定请前往网易云网页端调整
            </p>
          </div>
          <button
            type="button"
            aria-label="关闭个人信息设置"
            onClick={onClose}
            className="w-7 h-7 rounded-none inline-flex items-center justify-center hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] am-press cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <SmoothHeight duration={240}>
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
