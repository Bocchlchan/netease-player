interface WorkerFetchRequest {
  type: 'fetch'
  id: number
  url: string
  maxSize: number
}

interface WorkerAbortRequest {
  type: 'abort'
  id: number
}

type WorkerInbound = WorkerFetchRequest | WorkerAbortRequest

const controllers = new Map<number, AbortController>()

async function downscaleIfNeeded(blob: Blob, maxSize: number): Promise<Blob> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
    return blob
  }
  const bitmap = await createImageBitmap(blob)
  try {
    const { width, height } = bitmap
    if (width <= maxSize && height <= maxSize) {
      return blob
    }
    const scale = Math.min(maxSize / width, maxSize / height)
    const targetW = Math.max(1, Math.round(width * scale))
    const targetH = Math.max(1, Math.round(height * scale))
    const canvas = new OffscreenCanvas(targetW, targetH)
    const ctx = canvas.getContext('2d')
    if (!ctx) return blob
    ctx.drawImage(bitmap, 0, 0, targetW, targetH)
    return await canvas.convertToBlob({ type: 'image/webp', quality: 0.82 })
  } finally {
    bitmap.close()
  }
}

self.onmessage = async (event: MessageEvent<WorkerInbound>) => {
  const msg = event.data
  if (msg.type === 'abort') {
    const ctrl = controllers.get(msg.id)
    if (ctrl) {
      ctrl.abort()
      controllers.delete(msg.id)
    }
    return
  }

  const ctrl = new AbortController()
  controllers.set(msg.id, ctrl)
  const timeoutId = self.setTimeout(() => ctrl.abort(), 4500)

  try {
    const res = await fetch(msg.url, {
      signal: ctrl.signal,
      referrerPolicy: 'no-referrer',
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const rawBlob = await res.blob()
    if (!rawBlob || rawBlob.size === 0) throw new Error('Empty image')

    const finalBlob = await downscaleIfNeeded(rawBlob, msg.maxSize).catch(() => rawBlob)
    if (ctrl.signal.aborted) {
      self.postMessage({ id: msg.id, ok: false, aborted: true })
      return
    }
    self.postMessage({ id: msg.id, ok: true, blob: finalBlob })
  } catch (err) {
    const isAbort =
      ctrl.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')
    self.postMessage({
      id: msg.id,
      ok: false,
      aborted: isAbort,
      error: err instanceof Error ? err.message : 'Image load failed',
    })
  } finally {
    self.clearTimeout(timeoutId)
    controllers.delete(msg.id)
  }
}
