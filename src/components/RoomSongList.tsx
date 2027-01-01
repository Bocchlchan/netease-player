import { ArrowUp, Music2, Trash2 } from '../icons'
import { normalizeImgUrl, type MultiWaitSongItem } from '../api/netease'
import { SmoothImage } from './SmoothImage'

interface QueueActions {
  syncing: boolean
  topRoomSong: (id: number, bizId: string) => void
  removeRoomSong: (id: number, bizId: string) => void
}

export function RoomSongList({ songs, actions }: { songs: MultiWaitSongItem[]; actions?: QueueActions }) {
  return (
    <div className="border-y border-[var(--am-border-subtle)] bg-[var(--am-bg-surface)] divide-y divide-[var(--am-border-subtle)]">
      {songs.length === 0 && (
        <div className="py-8 px-3 text-center space-y-1.5">
          <p className="text-[12px] font-medium text-[var(--am-text-secondary)]">
            {actions ? '待播列表为空' : '暂无已播歌曲记录'}
          </p>
          {actions && (
            <p className="text-[11px] text-[var(--am-text-faint)] leading-relaxed">
              右键点击任意歌曲选择「推荐到一起听房间」，或点击上方「推当前歌」加入待播
            </p>
          )}
        </div>
      )}
      {songs.map((item, index) => (
        <div
          key={actions ? `${item.bizId}-${item.id}` : `${item.bizId}-${item.id}-${index}`}
          className="flex items-center gap-2.5 px-2.5 py-2 rounded-none hover:bg-[var(--am-bg-surface-hover)] transition"
        >
          {item.cover ? (
            <SmoothImage
              src={normalizeImgUrl(item.cover, '80y80')}
              alt={item.name}
              thumbSize={64}
              wrapperClassName="w-9 h-9 rounded-[4px] overflow-hidden shrink-0"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-9 h-9 rounded-[4px] bg-[var(--am-bg-main)] flex items-center justify-center text-[var(--am-text-faint)] shrink-0">
              <Music2 className="w-3.5 h-3.5" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-medium text-[var(--am-text-primary)] truncate">
              {item.name}
            </div>
            <div className="text-[10.5px] text-[var(--am-text-muted)] truncate">
              {item.artists}
              {item.rcmdNickname ? ` · ${item.rcmdNickname} 推荐` : ''}
            </div>
          </div>
          {actions && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={() => void actions.topRoomSong(item.id, item.bizId)}
                disabled={actions.syncing}
                title="顶歌"
                className={`h-6 px-1.5 rounded-none text-[10.5px] font-medium inline-flex items-center gap-0.5 am-press cursor-pointer transition disabled:opacity-45 ${
                  item.uped
                    ? 'bg-[rgba(var(--am-accent-rgb),0.16)] text-[var(--am-accent)]'
                    : 'bg-[var(--am-bg-main)] text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)]'
                }`}
              >
                <ArrowUp className="w-3 h-3" />
                <span className="tabular-nums">{item.upCnt}</span>
              </button>
              {item.selfRcmd && (
                <button
                  onClick={() => void actions.removeRoomSong(item.id, item.bizId)}
                  disabled={actions.syncing}
                  title="删除推荐"
                  className="w-6 h-6 rounded-none inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-rose-500 hover:bg-[var(--am-bg-main)] am-press cursor-pointer transition disabled:opacity-45"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
