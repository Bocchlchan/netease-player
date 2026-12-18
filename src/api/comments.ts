import { weapiPost } from './client'

export type CommentResourceType = 'song' | 'playlist' | 'album' | 'mv' | 'event'

export interface CommentUser {
  userId: number
  nickname: string
  avatarUrl?: string
  vipType?: number
}

export interface CommentReplyQuote {
  beRepliedCommentId: number
  content?: string | null
  status?: number
  user?: CommentUser
}

export interface MusicComment {
  commentId: number
  content: string
  time: number
  timeStr?: string
  likedCount: number
  liked: boolean
  user: CommentUser
  beReplied?: CommentReplyQuote[]
  ipLocation?: {
    location?: string
  }
}

export interface CommentPageData {
  total: number
  more: boolean
  hotComments: MusicComment[]
  comments: MusicComment[]
}

function getCommentThreadId(type: CommentResourceType, id: number | string): string {
  if (type === 'event') return String(id)
  if (type === 'mv') return `R_MV_5_${id}`
  if (type === 'playlist') return `R_PL_6_${id}`
  if (type === 'album') return `R_AL_3_${id}`
  return `R_SO_4_${id}`
}

function getCommentTypeCode(type: CommentResourceType): number {
  if (type === 'mv') return 1
  if (type === 'playlist') return 2
  if (type === 'album') return 3
  if (type === 'event') return 6
  return 0
}

export async function getResourceComments(
  type: CommentResourceType,
  id: number | string,
  limit = 20,
  offset = 0,
  beforeTime = 0,
): Promise<CommentPageData> {
  const threadId = getCommentThreadId(type, id)
  const data = await weapiPost<{
    code: number
    total?: number
    more?: boolean
    hotComments?: MusicComment[]
    comments?: MusicComment[]
  }>(`/weapi/v1/resource/comments/${threadId}`, {
    rid: id,
    limit,
    offset,
    beforeTime,
  })
  return {
    total: data.total ?? 0,
    more: Boolean(data.more),
    hotComments: data.hotComments ?? [],
    comments: data.comments ?? [],
  }
}

export async function getFloorComments(
  type: CommentResourceType,
  id: number | string,
  parentCommentId: number,
  limit = 20,
  time = -1,
): Promise<{ comments: MusicComment[]; totalCount: number; hasMore: boolean }> {
  const data = await weapiPost<{
    code: number
    data?: {
      comments?: MusicComment[]
      totalCount?: number
      hasMore?: boolean
    }
  }>('/weapi/resource/comment/floor/get', {
    parentCommentId,
    threadId: getCommentThreadId(type, id),
    type: getCommentTypeCode(type),
    time,
    limit,
  })
  return {
    comments: data.data?.comments ?? [],
    totalCount: data.data?.totalCount ?? 0,
    hasMore: Boolean(data.data?.hasMore),
  }
}

export async function toggleLikeComment(
  type: CommentResourceType,
  id: number | string,
  commentId: number,
  like: boolean,
): Promise<boolean> {
  const threadId = getCommentThreadId(type, id)
  const data = await weapiPost<{ code: number; msg?: string }>(
    `/weapi/v1/comment/${like ? 'like' : 'unlike'}`,
    { threadId, commentId },
  )
  if (data.code === 301) throw new Error('NEED_LOGIN')
  return data.code === 200
}

export async function postComment(
  type: CommentResourceType,
  id: number | string,
  content: string,
  replyCommentId?: number,
): Promise<MusicComment | null> {
  const threadId = getCommentThreadId(type, id)
  const path = replyCommentId ? '/weapi/resource/comments/reply' : '/weapi/resource/comments/add'
  const payload = replyCommentId
    ? { threadId, commentId: replyCommentId, content }
    : { threadId, content }
  const data = await weapiPost<{
    code: number
    msg?: string
    message?: string
    comment?: MusicComment
  }>(path, payload)
  if (data.code === 301) throw new Error('NEED_LOGIN')
  if (data.code !== 200) {
    throw new Error(data.msg || data.message || `发送评论失败 (${data.code})`)
  }
  return data.comment ?? null
}

export async function deleteComment(
  type: CommentResourceType,
  id: number | string,
  commentId: number,
): Promise<boolean> {
  const threadId = getCommentThreadId(type, id)
  const data = await weapiPost<{ code: number; msg?: string }>(
    '/weapi/resource/comments/delete',
    { threadId, commentId },
  )
  if (data.code === 301) throw new Error('NEED_LOGIN')
  return data.code === 200
}
