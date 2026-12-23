function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '3.4 MB'
  const mb = bytes / (1024 * 1024)
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

const reqToggle = document.getElementById('req-toggle')
const reqPanel = document.getElementById('req-panel')
if (reqToggle && reqPanel) {
  reqToggle.addEventListener('click', () => {
    const expanded = reqToggle.getAttribute('aria-expanded') === 'true'
    reqToggle.setAttribute('aria-expanded', String(!expanded))
    reqPanel.hidden = expanded
  })
}

function setHref(id, url) {
  const el = document.getElementById(id)
  if (el && typeof url === 'string' && url.startsWith('https://')) {
    el.setAttribute('href', url)
  }
}

fetch('/api/release', { headers: { Accept: 'application/json' } })
  .then((res) => (res.ok ? res.json() : null))
  .then((data) => {
    if (!data || !data.tag) return
    const sizeText = formatSize(data.fileSize)

    const verMeta = document.getElementById('version-meta')
    if (verMeta) verMeta.textContent = `· ${data.tag} · ${sizeText}`

    const reqFile = document.getElementById('req-file')
    if (reqFile && data.fileName) reqFile.textContent = data.fileName

    const reqSize = document.getElementById('req-size')
    if (reqSize) reqSize.textContent = sizeText

    setHref('download-btn', data.downloadUrl)
    setHref('win-link', data.downloadUrl)
    if (data.macArmUrl) setHref('mac-arm-link', data.macArmUrl)
    if (data.macX64Url) setHref('mac-x64-link', data.macX64Url)
  })
  .catch(() => {})
