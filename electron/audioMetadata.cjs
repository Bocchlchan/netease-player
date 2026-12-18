const fs = require('node:fs')

function readSyncSafeInt(buf, offset) {
  return (
    ((buf[offset] & 0x7f) << 21) |
    ((buf[offset + 1] & 0x7f) << 14) |
    ((buf[offset + 2] & 0x7f) << 7) |
    (buf[offset + 3] & 0x7f)
  )
}

function decodeId3Text(encoding, slice) {
  if (slice.length === 0) return ''
  let raw = ''
  if (encoding === 0) {
    raw = slice.toString('latin1')
  } else if (encoding === 1 || encoding === 2) {
    const bigEndian = encoding === 2 || (slice[0] === 0xfe && slice[1] === 0xff)
    raw = new TextDecoder(bigEndian ? 'utf-16be' : 'utf-16le').decode(slice)
  } else {
    raw = slice.toString('utf8')
  }
  return raw.replace(/\0+$/g, '').trim()
}

function parseAudioMetadata(filePath) {
  const result = { title: '', artist: '', album: '' }
  let fd = null
  try {
    fd = fs.openSync(filePath, 'r')
    const head = Buffer.alloc(65536)
    const bytesRead = fs.readSync(fd, head, 0, head.length, 0)
    if (bytesRead < 16) return result

    if (head.toString('ascii', 0, 3) === 'ID3') {
      const version = head[3]
      const tagSize = Math.min(bytesRead - 10, readSyncSafeInt(head, 6))
      let pos = 10
      while (pos + 10 <= 10 + tagSize) {
        const frameId = head.toString('ascii', pos, pos + 4)
        if (!/^[A-Z0-9]{4}$/.test(frameId)) break
        const frameSize =
          version === 4 ? readSyncSafeInt(head, pos + 4) : head.readUInt32BE(pos + 4)
        pos += 10
        if (frameSize <= 0 || pos + frameSize > bytesRead) break
        if (frameId === 'TIT2' || frameId === 'TPE1' || frameId === 'TALB') {
          const text = decodeId3Text(head[pos], head.subarray(pos + 1, pos + frameSize))
          if (frameId === 'TIT2' && text) result.title = text
          if (frameId === 'TPE1' && text) result.artist = text
          if (frameId === 'TALB' && text) result.album = text
        }
        pos += frameSize
      }
      return result
    }

    if (head.toString('ascii', 0, 4) === 'fLaC') {
      let pos = 4
      while (pos + 4 <= bytesRead) {
        const headerByte = head[pos]
        const isLast = (headerByte & 0x80) !== 0
        const blockType = headerByte & 0x7f
        const blockLen = (head[pos + 1] << 16) | (head[pos + 2] << 8) | head[pos + 3]
        pos += 4
        if (pos + blockLen > bytesRead) break
        if (blockType === 4) {
          let cursor = pos
          const vendorLen = head.readUInt32LE(cursor)
          cursor += 4 + vendorLen
          if (cursor + 4 <= pos + blockLen) {
            const count = head.readUInt32LE(cursor)
            cursor += 4
            for (let i = 0; i < count && cursor + 4 <= pos + blockLen; i++) {
              const len = head.readUInt32LE(cursor)
              cursor += 4
              if (cursor + len > pos + blockLen) break
              const entry = head.toString('utf8', cursor, cursor + len)
              cursor += len
              const eq = entry.indexOf('=')
              if (eq <= 0) continue
              const key = entry.slice(0, eq).toUpperCase()
              const val = entry.slice(eq + 1).trim()
              if (key === 'TITLE' && val && !result.title) result.title = val
              if (key === 'ARTIST' && val && !result.artist) result.artist = val
              if (key === 'ALBUM' && val && !result.album) result.album = val
            }
          }
          break
        }
        pos += blockLen
        if (isLast) break
      }
    }
  } catch {
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd)
      } catch {
      }
    }
  }
  return result
}

module.exports = { parseAudioMetadata }
