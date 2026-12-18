import { weapiPost } from './client'
import type {
  DynamicEventItem,
  PrivateMsgConversation,
  PrivateMsgItem,
  ReceivedCommentNotice,
  UserProfile,
} from './types'

export async function getFollowingEvents(
  pagesize = 25,
  lasttime = -1,
): Promise<{ events: DynamicEventItem[]; lasttime: number; more: boolean }> {
  const data = await weapiPost<{
    code: number
    event?: DynamicEventItem[]
    lasttime?: number
    more?: boolean
  }>('/weapi/v1/event/get', {
    pagesize,
    lasttime,
  })
  return {
    events: data.event ?? [],
    lasttime: data.lasttime ?? -1,
    more: Boolean(data.more),
  }
}

export async function toggleLikeDynamic(threadId: string, like: boolean): Promise<boolean> {
  const data = await weapiPost<{ code: number }>(
    like ? '/weapi/resource/like' : '/weapi/resource/unlike',
    { threadId },
  )
  if (data.code === 301) throw new Error('NEED_LOGIN')
  return data.code === 200
}

export async function getPrivateMsgConversations(
  limit = 30,
  offset = 0,
): Promise<PrivateMsgConversation[]> {
  const data = await weapiPost<{ code: number; msgs?: PrivateMsgConversation[] }>(
    '/weapi/msg/private/users',
    { limit, offset, total: true },
  )
  return data.msgs ?? []
}

export async function getPrivateMsgHistory(
  uid: number,
  limit = 30,
  before = 0,
): Promise<PrivateMsgItem[]> {
  const data = await weapiPost<{ code: number; msgs?: PrivateMsgItem[] }>(
    '/weapi/msg/private/history',
    { userId: uid, limit, time: before, total: true },
  )
  return (data.msgs ?? []).slice().reverse()
}

export async function sendPrivateMsg(uid: number, msg: string): Promise<boolean> {
  const data = await weapiPost<{ code: number; message?: string }>('/weapi/msg/private/send', {
    userIds: `[${uid}]`,
    msg,
    type: 'text',
  })
  if (data.code === 301) throw new Error('NEED_LOGIN')
  if (data.code !== 200) throw new Error(data.message || '发送私信失败')
  return true
}

export async function getReceivedComments(
  uid: number,
  limit = 30,
): Promise<ReceivedCommentNotice[]> {
  const data = await weapiPost<{
    code: number
    comments?: Array<{
      commentId: number
      content: string
      time: number
      user: UserProfile
      beRepliedContent?: string
      resourceInfo?: string
    }>
  }>(`/weapi/v1/user/comments/${uid}`, {
    uid,
    beforeTime: -1,
    limit,
    total: true,
  })
  return (data.comments ?? []).map((item) => {
    let resourceName = ''
    if (item.resourceInfo) {
      try {
        const parsed = JSON.parse(item.resourceInfo) as { name?: string }
        resourceName = parsed.name ?? ''
      } catch {
      }
    }
    return {
      commentId: item.commentId,
      content: item.content,
      time: item.time,
      user: item.user,
      beRepliedContent: item.beRepliedContent,
      resourceName,
    }
  })
}

export async function getAtMeNotices(limit = 30): Promise<DynamicEventItem[]> {
  const data = await weapiPost<{ code: number; forwards?: DynamicEventItem[] }>(
    '/weapi/forwards/get',
    { offset: 0, limit, total: true },
  )
  return data.forwards ?? []
}
