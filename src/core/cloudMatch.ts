export function parseNeteaseSongId(input: string): number | null {
  const trimmed = input.trim()
  if (!trimmed) return null

  if (/^\d+$/.test(trimmed)) {
    const id = Number(trimmed)
    return Number.isSafeInteger(id) && id > 0 ? id : null
  }

  const queryMatch = trimmed.match(/[?&#]id=(\d+)/i)
  if (queryMatch) {
    const id = Number(queryMatch[1])
    return Number.isSafeInteger(id) && id > 0 ? id : null
  }

  return null
}
