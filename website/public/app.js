function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '约 3.4 MB'
  const mb = bytes / (1024 * 1024)
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

let toastTimer = null
function showToast(msg) {
  const el = document.getElementById('toast')
  if (!el) return
  el.textContent = msg
  el.classList.add('show')
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200)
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

const macToggle = document.getElementById('mac-toggle')
const macPanel = document.getElementById('mac-panel')
if (macToggle && macPanel) {
  macToggle.addEventListener('click', () => {
    const expanded = macToggle.getAttribute('aria-expanded') === 'true'
    macToggle.setAttribute('aria-expanded', String(!expanded))
    macPanel.hidden = expanded
  })
}

document.querySelectorAll('[data-stub]').forEach((node) => {
  node.addEventListener('click', (e) => {
    e.preventDefault()
    const label = node.getAttribute('data-stub') || '该栏目'
    showToast(`「${label}」仅作导航演示，点击下载按钮即可获取 cTunes`)
  })
})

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
    setHref('nav-download-icon', data.downloadUrl)
    setHref('win-link', data.downloadUrl)
    setHref('ft-win-dl', data.downloadUrl)

    if (data.macArmUrl) {
      setHref('mac-arm-link', data.macArmUrl)
      setHref('ft-mac-arm', data.macArmUrl)
    }
    if (data.macX64Url) {
      setHref('mac-x64-link', data.macX64Url)
      setHref('ft-mac-x64', data.macX64Url)
    }
  })
  .catch(() => {})
