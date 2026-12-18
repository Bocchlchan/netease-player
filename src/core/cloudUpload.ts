import { weapiPost } from '../api/client'

const CLOUD_BUCKET = 'jd-musicrep-privatecloud-audio-public'
const PC_WEAPI_COOKIES = { os: 'pc', appver: '2.10.11.201538' }

interface ApiBaseResp {
  code?: number
  message?: string
  msg?: string
}

interface UploadCheckResp extends ApiBaseResp {
  needUpload?: boolean
  songId?: string | number
}

interface NosTokenResp extends ApiBaseResp {
  result?: {
    resourceId?: string | number
    objectKey?: string
    token?: string
  }
}

interface CloudInfoResp extends ApiBaseResp {
  songId?: string | number
  privateCloud?: { songId?: string | number }
}

export interface CloudUploadBatchResult {
  ok: boolean
  canceled?: boolean
  uploaded: number
  failed: string[]
  error?: string
}

function isOkCode(code?: number): boolean {
  return code === 200 || code === 201
}

function formatStepError(step: string, res: ApiBaseResp | null): string {
  if (!res) return `${step}失败（无响应）`
  const code = res.code ?? 0
  const msg = (res.message || res.msg || '').trim()
  return msg ? `${step} (code=${code}): ${msg}` : `${step} (code=${code})`
}

async function postCloudApi<T extends ApiBaseResp>(
  subPath: string,
  payload: Record<string, unknown>,
): Promise<T> {
  let eapiRes: T | null = null
  if (window.electronAPI?.neteaseEapiPost) {
    for (const host of ['music.163.com', 'interface.music.163.com'] as const) {
      try {
        const res = (await window.electronAPI.neteaseEapiPost(
          host,
          `/eapi${subPath}`,
          payload,
          { os: 'pc', useWatchman: true },
        )) as T
        if (res?.code === 301 || isOkCode(res?.code)) return res
        eapiRes = res
        console.warn(`[cloud] EAPI ${host}${subPath} non-OK:`, res)
      } catch (err) {
        console.warn(`[cloud] EAPI ${host}${subPath} threw:`, err)
      }
    }
  }

  try {
    const weapiRes = await weapiPost<T>(`/weapi${subPath}`, payload, PC_WEAPI_COOKIES)
    if (weapiRes?.code === 301 || isOkCode(weapiRes?.code)) return weapiRes
    console.warn(`[cloud] WEAPI ${subPath} non-OK:`, weapiRes)
    return weapiRes
  } catch (err) {
    console.warn(`[cloud] WEAPI ${subPath} threw:`, err)
    if (eapiRes) return eapiRes
    throw err
  }
}

async function allocNosToken(
  bucket: string,
  file: { ext: string; sanitizedName: string; md5: string },
): Promise<NosTokenResp> {
  const payload = {
    bucket,
    ext: file.ext,
    filename: file.sanitizedName,
    local: false,
    nos_product: 3,
    type: 'audio',
    md5: file.md5,
  }
  let weapiRes: NosTokenResp | null = null
  let weapiErr: unknown = null
  try {
    weapiRes = await weapiPost<NosTokenResp>('/weapi/nos/token/alloc', payload, PC_WEAPI_COOKIES)
    if (weapiRes?.code === 301 || isOkCode(weapiRes?.code)) {
      return weapiRes
    }
    console.warn(`[cloud] WEAPI /nos/token/alloc (bucket="${bucket}") non-OK:`, weapiRes)
  } catch (err) {
    weapiErr = err
    console.warn(`[cloud] WEAPI /nos/token/alloc threw:`, err)
  }
  if (window.electronAPI?.neteaseEapiPost) {
    try {
      const eapiRes = (await window.electronAPI.neteaseEapiPost(
        'music.163.com',
        '/eapi/nos/token/alloc',
        payload,
        { os: 'pc', useWatchman: true },
      )) as NosTokenResp
      if (eapiRes?.code === 301 || isOkCode(eapiRes?.code)) {
        return eapiRes
      }
      console.warn(`[cloud] EAPI /nos/token/alloc (bucket="${bucket}") non-OK:`, eapiRes)
      if (!weapiRes) return eapiRes
    } catch (err) {
      console.warn(`[cloud] EAPI /nos/token/alloc threw:`, err)
    }
  }
  if (weapiRes) return weapiRes
  throw weapiErr instanceof Error ? weapiErr : new Error('申请 NOS 上传凭证失败')
}

export async function uploadCloudAudioFiles(): Promise<CloudUploadBatchResult> {
  if (!window.electronAPI?.pickCloudAudioFiles || !window.electronAPI?.uploadNosFile) {
    return { ok: false, uploaded: 0, failed: [], error: '当前环境不支持本地音频上传' }
  }
  const files = await window.electronAPI.pickCloudAudioFiles()
  if (files.length === 0) {
    return { ok: false, canceled: true, uploaded: 0, failed: [] }
  }

  let uploaded = 0
  const failed: string[] = []
  for (const file of files) {
    try {
      const checkRes = await postCloudApi<UploadCheckResp>('/cloud/upload/check', {
        bitrate: '999000',
        ext: '',
        length: String(file.size),
        md5: file.md5,
        songId: '0',
        version: '1',
      })
      if (checkRes?.code === 301) {
        return { ok: false, uploaded, failed, error: 'NEED_LOGIN' }
      }
      if (!isOkCode(checkRes?.code)) {
        throw new Error(formatStepError('云盘预检', checkRes))
      }

      const needUpload = Boolean(checkRes.needUpload)
      let songId = checkRes.songId != null ? String(checkRes.songId) : '0'

      const resourceTokenRes = await allocNosToken('', file)
      if (resourceTokenRes?.code === 301) {
        return { ok: false, uploaded, failed, error: 'NEED_LOGIN' }
      }
      if (!isOkCode(resourceTokenRes?.code)) {
        throw new Error(formatStepError('申请资源凭证', resourceTokenRes))
      }
      const resourceId =
        resourceTokenRes.result?.resourceId != null
          ? String(resourceTokenRes.result.resourceId)
          : ''
      if (!resourceId) {
        throw new Error('申请资源凭证失败：响应缺少 resourceId')
      }

      if (needUpload) {
        const uploadTokenRes = await allocNosToken(CLOUD_BUCKET, file)
        if (uploadTokenRes?.code === 301) {
          return { ok: false, uploaded, failed, error: 'NEED_LOGIN' }
        }
        if (!isOkCode(uploadTokenRes?.code)) {
          throw new Error(formatStepError('申请上传凭证', uploadTokenRes))
        }
        const objectKey = (uploadTokenRes.result?.objectKey ?? '').trim()
        const nosToken = (uploadTokenRes.result?.token ?? '').trim()
        if (!objectKey || !nosToken) {
          throw new Error('申请上传凭证失败：objectKey 或 token 为空')
        }
        await window.electronAPI.uploadNosFile({
          filePath: file.filePath,
          bucket: CLOUD_BUCKET,
          objectKey,
          token: nosToken,
          md5Hex: file.md5,
          contentType: file.mimeType,
        })
      }

      const infoRes = await postCloudApi<CloudInfoResp>('/upload/cloud/info/v2', {
        md5: file.md5,
        songid: songId,
        filename: file.fileName,
        song: file.title || file.sanitizedName,
        album: file.album || '未知专辑',
        artist: file.artist || '未知艺术家',
        bitrate: '999000',
        resourceId,
      })
      if (infoRes?.code === 301) {
        return { ok: false, uploaded, failed, error: 'NEED_LOGIN' }
      }
      if (!isOkCode(infoRes?.code)) {
        throw new Error(formatStepError('提交歌曲信息', infoRes))
      }
      const returnedSongId = infoRes.songId ?? infoRes.privateCloud?.songId
      if (returnedSongId != null && String(returnedSongId) !== '0') {
        songId = String(returnedSongId)
      }

      const pubRes = await postCloudApi<ApiBaseResp>('/cloud/pub/v2', { songid: songId })
      if (pubRes?.code === 301) {
        return { ok: false, uploaded, failed, error: 'NEED_LOGIN' }
      }
      if (!isOkCode(pubRes?.code)) {
        throw new Error(formatStepError('云盘入库发布', pubRes))
      }

      uploaded += 1
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      failed.push(`${file.fileName}（${msg}）`)
    }
  }

  return { ok: uploaded > 0, uploaded, failed }
}
