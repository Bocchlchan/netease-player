function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '约 3.4 MB'
  const mb = bytes / (1024 * 1024)
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

fetch('/api/release', { headers: { Accept: 'application/json' } })
  .then((res) => (res.ok ? res.json() : null))
  .then((data) => {
    if (!data || !data.tag) return
    const badge = document.getElementById('version-badge')
    if (badge) badge.textContent = data.tag

    const dlBtn = document.getElementById('download-btn')
    if (dlBtn && typeof data.downloadUrl === 'string' && data.downloadUrl.startsWith('https://')) {
      dlBtn.setAttribute('href', data.downloadUrl)
    }

    const meta = document.getElementById('meta-line')
    if (meta) {
      meta.textContent = `Windows 10 / 11 (x64) · ${formatSize(data.fileSize)} · 支持自动更新`
    }
  })
  .catch(() => {})
