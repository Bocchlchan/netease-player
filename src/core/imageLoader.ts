export type ImagePriority = 'high' | 'normal' | 'low'

export function isRemoteHttpUrl(url?: string): boolean {
  return Boolean(url && /^https?:\/\//i.test(url) && !url.startsWith('http://ctunes-asset.localhost/'))
}

interface QueueTask {
  url: string
  priority: ImagePriority
  maxSize: number
  signal: AbortSignal
  resolve: (blobUrl: string) => void
  reject: (err: unknown) => void
}

interface InflightEntry {
  url: string
  promise: Promise<string>
  ctrl: AbortController
  waiters: number
}

interface WorkerResponse {
  id: number
  ok: boolean
  aborted?: boolean
  blob?: Blob
  error?: string
}

const MAX_CONCURRENT = 12
const MAX_LOW_CONCURRENT = 6
const MAX_LOW_QUEUE = 48
const MAX_CACHE = 1500
const MAX_FAILED = 400
const WORKER_COUNT =
  typeof navigator !== 'undefined'
    ? Math.min(6, Math.max(2, navigator.hardwareConcurrency || 4))
    : 4

let workerPool: Worker[] | null = null
let workerCursor = 0
let nextTaskId = 1
const pendingWorkerTasks = new Map<
  number,
  { resolve: (blob: Blob) => void; reject: (err: unknown) => void }
>()

function getWorkerPool(): Worker[] | null {
  if (typeof Worker === 'undefined') return null
  if (workerPool) return workerPool
  try {
    const created: Worker[] = []
    for (let i = 0; i < WORKER_COUNT; i++) {
      const worker = new Worker(new URL('./imageWorker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const res = event.data
        const pending = pendingWorkerTasks.get(res.id)
        if (!pending) return
        pendingWorkerTasks.delete(res.id)
        if (res.ok && res.blob) {
          pending.resolve(res.blob)
        } else if (res.aborted) {
          pending.reject(new DOMException('Aborted', 'AbortError'))
        } else {
          pending.reject(new Error(res.error || 'Worker image error'))
        }
      }
      worker.onerror = () => {
        workerPool = null
        for (const [id, pending] of pendingWorkerTasks) {
          pendingWorkerTasks.delete(id)
          pending.reject(new Error('Image worker failed'))
        }
      }
      created.push(worker)
    }
    workerPool = created
    return workerPool
  } catch {
    return null
  }
}

const blobCache = new Map<string, string>()
const refCounts = new Map<string, number>()
const failedCache = new Set<string>()
const inflightMap = new Map<string, InflightEntry>()

const highQueue: QueueTask[] = []
const normalStack: QueueTask[] = []
const lowStack: QueueTask[] = []
let activeCount = 0
let activeLowCount = 0

function rememberFailed(url: string) {
  if (failedCache.size >= MAX_FAILED) {
    const first = failedCache.values().next().value
    if (first) failedCache.delete(first)
  }
  failedCache.add(url)
}

function setCachedBlob(url: string, blobUrl: string) {
  if (blobCache.has(url)) {
    blobCache.delete(url)
  } else if (blobCache.size >= MAX_CACHE) {
    for (const [k, v] of blobCache) {
      if ((refCounts.get(k) ?? 0) <= 0) {
        blobCache.delete(k)
        URL.revokeObjectURL(v)
        break
      }
    }
  }
  blobCache.set(url, blobUrl)
  failedCache.delete(url)
}

export function getCachedImageUrl(url?: string): string | null {
  if (!url) return null
  const hit = blobCache.get(url)
  if (hit) {
    blobCache.delete(url)
    blobCache.set(url, hit)
    return hit
  }
  return null
}

export function isImageMarkedFailed(url?: string): boolean {
  return Boolean(url && failedCache.has(url))
}

export function markImageFailed(url?: string): void {
  if (url) rememberFailed(url)
}

export function retainImageUrl(url?: string): void {
  if (!url) return
  refCounts.set(url, (refCounts.get(url) ?? 0) + 1)
}

export function releaseImageUrl(url?: string): void {
  if (!url) return
  const next = (refCounts.get(url) ?? 0) - 1
  if (next <= 0) refCounts.delete(url)
  else refCounts.set(url, next)
}

function buildFallbackImageUrl(src: string): string {
  const thumbMatch = src.match(/[?&]thumbnail=([^&]+)/)
  const base = src.split('?')[0]
  if (thumbMatch) {
    return `${base}?param=${thumbMatch[1]}`
  }
  return `${src}${src.includes('?') ? '&' : '?'}retry=1`
}

async function fetchSingleBlob(
  url: string,
  maxSize: number,
  signal: AbortSignal,
): Promise<string> {
  if (signal.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }

  const pool = getWorkerPool()
  if (pool && pool.length > 0) {
    const worker = pool[workerCursor % pool.length]
    workerCursor = (workerCursor + 1) % pool.length
    const id = nextTaskId++

    const blob = await new Promise<Blob>((resolve, reject) => {
      const onAbort = () => {
        pendingWorkerTasks.delete(id)
        worker.postMessage({ type: 'abort', id })
        reject(new DOMException('Aborted', 'AbortError'))
      }
      signal.addEventListener('abort', onAbort, { once: true })
      pendingWorkerTasks.set(id, {
        resolve: (b) => {
          signal.removeEventListener('abort', onAbort)
          resolve(b)
        },
        reject: (err) => {
          signal.removeEventListener('abort', onAbort)
          reject(err)
        },
      })
      worker.postMessage({ type: 'fetch', id, url, maxSize })
    })
    return URL.createObjectURL(blob)
  }

  const timeoutCtrl = new AbortController()
  const onAbort = () => timeoutCtrl.abort()
  signal.addEventListener('abort', onAbort, { once: true })
  const timer = window.setTimeout(() => timeoutCtrl.abort(), 4500)

  try {
    const res = await fetch(url, {
      signal: timeoutCtrl.signal,
      referrerPolicy: 'no-referrer',
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const blob = await res.blob()
    if (!blob || blob.size === 0) throw new Error('Empty image')
    return URL.createObjectURL(blob)
  } finally {
    window.clearTimeout(timer)
    signal.removeEventListener('abort', onAbort)
  }
}

function attachToInflight(entry: InflightEntry, task: QueueTask) {
  entry.waiters += 1
  let settled = false

  const releaseWaiter = () => {
    if (settled) return
    settled = true
    entry.waiters -= 1
    if (entry.waiters <= 0) {
      if (inflightMap.get(entry.url) === entry) {
        inflightMap.delete(entry.url)
      }
      entry.ctrl.abort()
    }
  }

  const onAbort = () => {
    releaseWaiter()
    task.reject(new DOMException('Aborted', 'AbortError'))
  }
  task.signal.addEventListener('abort', onAbort, { once: true })

  entry.promise
    .then((blobUrl) => {
      if (!settled) {
        settled = true
        task.signal.removeEventListener('abort', onAbort)
        task.resolve(blobUrl)
      }
    })
    .catch((err) => {
      if (!settled) {
        settled = true
        task.signal.removeEventListener('abort', onAbort)
        task.reject(err)
      }
    })
}

function nextQueuedTask(): QueueTask | undefined {
  while (highQueue.length > 0) {
    const t = highQueue.shift()!
    if (!t.signal.aborted) return t
  }
  while (normalStack.length > 0) {
    const t = normalStack.pop()!
    if (!t.signal.aborted) return t
  }
  if (activeLowCount < MAX_LOW_CONCURRENT) {
    while (lowStack.length > 0) {
      const t = lowStack.pop()!
      if (!t.signal.aborted) return t
    }
  }
  return undefined
}

function trimLowStack() {
  if (lowStack.length > MAX_LOW_QUEUE) {
    lowStack.splice(0, lowStack.length - MAX_LOW_QUEUE)
  }
}

function pumpQueue() {
  while (activeCount < MAX_CONCURRENT) {
    const task = nextQueuedTask()
    if (!task) break

    const existing = getCachedImageUrl(task.url)
    if (existing) {
      task.resolve(existing)
      continue
    }

    const inflight = inflightMap.get(task.url)
    if (inflight && !inflight.ctrl.signal.aborted) {
      attachToInflight(inflight, task)
      continue
    }

    const isLow = task.priority === 'low'
    activeCount += 1
    if (isLow) activeLowCount += 1
    const ctrl = new AbortController()
    const entry: InflightEntry = {
      url: task.url,
      ctrl,
      waiters: 0,
      promise: (async () => {
        try {
          const objectUrl = await fetchSingleBlob(task.url, task.maxSize, ctrl.signal)
          if (ctrl.signal.aborted) {
            URL.revokeObjectURL(objectUrl)
            throw new DOMException('Aborted', 'AbortError')
          }
          setCachedBlob(task.url, objectUrl)
          return objectUrl
        } catch (err) {
          if (ctrl.signal.aborted) throw err
          const fallback = buildFallbackImageUrl(task.url)
          if (fallback !== task.url) {
            const objectUrl = await fetchSingleBlob(fallback, task.maxSize, ctrl.signal)
            if (ctrl.signal.aborted) {
              URL.revokeObjectURL(objectUrl)
              throw new DOMException('Aborted', 'AbortError')
            }
            setCachedBlob(task.url, objectUrl)
            return objectUrl
          }
          throw err
        }
      })().finally(() => {
        if (inflightMap.get(task.url) === entry) {
          inflightMap.delete(task.url)
        }
        activeCount -= 1
        if (isLow) activeLowCount -= 1
        pumpQueue()
      }),
    }

    inflightMap.set(task.url, entry)
    attachToInflight(entry, task)
  }
}

export function loadPrioritizedImage(
  url: string,
  priority: ImagePriority,
  signal: AbortSignal,
  maxSize = 320,
): Promise<string> {
  const cached = getCachedImageUrl(url)
  if (cached) return Promise.resolve(cached)
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'))

  const existingInflight = inflightMap.get(url)
  if (existingInflight && !existingInflight.ctrl.signal.aborted) {
    return new Promise<string>((resolve, reject) => {
      attachToInflight(existingInflight, { url, priority, maxSize, signal, resolve, reject })
    })
  }

  return new Promise<string>((resolve, reject) => {
    let done = false
    const onAbort = () => {
      if (done) return
      done = true
      reject(new DOMException('Aborted', 'AbortError'))
    }
    const task: QueueTask = {
      url,
      priority,
      maxSize,
      signal,
      resolve: (blobUrl) => {
        if (done) return
        done = true
        signal.removeEventListener('abort', onAbort)
        resolve(blobUrl)
      },
      reject: (err) => {
        if (done) return
        done = true
        signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    }
    signal.addEventListener('abort', onAbort, { once: true })

    if (priority === 'high') highQueue.push(task)
    else if (priority === 'normal') normalStack.push(task)
    else {
      lowStack.push(task)
      trimLowStack()
    }

    pumpQueue()
  })
}

function prefetchImageUrls(
  entries: Array<{ url: string; maxSize?: number }>,
  signal: AbortSignal,
): void {
  if (signal.aborted || entries.length === 0) return

  const unique: Array<{ url: string; maxSize: number }> = []
  const seen = new Set<string>()
  for (const item of entries) {
    if (!item.url || seen.has(item.url)) continue
    seen.add(item.url)
    const pending = inflightMap.get(item.url)
    if (
      blobCache.has(item.url) ||
      failedCache.has(item.url) ||
      (pending && !pending.ctrl.signal.aborted)
    ) {
      continue
    }
    unique.push({ url: item.url, maxSize: item.maxSize ?? 240 })
  }
  if (unique.length === 0) return

  for (let i = unique.length - 1; i >= 0; i--) {
    const item = unique[i]
    lowStack.push({
      url: item.url,
      priority: 'low',
      maxSize: item.maxSize,
      signal,
      resolve: () => {},
      reject: () => {},
    })
  }
  trimLowStack()
  pumpQueue()
}

export function scheduleLookaheadPrefetch(
  total: number,
  startIdx: number,
  endIdx: number,
  getUrl: (index: number) => string,
  maxSize = 96,
  lookAheadCount = 18,
  lookBehindCount = 6,
  delayMs = 100,
): () => void {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => {
    if (ctrl.signal.aborted) return
    const entries: Array<{ url: string; maxSize: number }> = []
    const aheadEnd = Math.min(total, endIdx + lookAheadCount)
    for (let i = endIdx; i < aheadEnd; i++) {
      const url = getUrl(i)
      if (url) entries.push({ url, maxSize })
    }
    const behindStart = Math.max(0, startIdx - lookBehindCount)
    for (let i = startIdx - 1; i >= behindStart; i--) {
      const url = getUrl(i)
      if (url) entries.push({ url, maxSize })
    }
    prefetchImageUrls(entries, ctrl.signal)
  }, delayMs)

  return () => {
    window.clearTimeout(timer)
    ctrl.abort()
  }
}
