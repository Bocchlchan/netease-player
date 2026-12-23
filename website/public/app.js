function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '3.4 MB'
  const mb = bytes / (1024 * 1024)
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function setHref(id, url) {
  const el = document.getElementById(id)
  if (el && typeof url === 'string' && url.startsWith('https://')) {
    el.setAttribute('href', url)
  }
}

// 3-screenshot sliding carousel
const carousel = document.getElementById('carousel')
const track = document.getElementById('carousel-track')
const dots = Array.from(document.querySelectorAll('.carousel-dot'))
const slideCount = dots.length
let activeSlide = 0
let slideTimer = null

function goToSlide(index) {
  if (!track || slideCount === 0) return
  activeSlide = ((index % slideCount) + slideCount) % slideCount
  track.style.transform = `translateX(-${activeSlide * 100}%)`
  dots.forEach((dot, i) => {
    const isActive = i === activeSlide
    dot.classList.toggle('active', isActive)
    dot.setAttribute('aria-selected', String(isActive))
  })
}

function stopAutoSlide() {
  if (slideTimer) {
    clearInterval(slideTimer)
    slideTimer = null
  }
}

function startAutoSlide() {
  if (slideCount <= 1 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  stopAutoSlide()
  slideTimer = setInterval(() => goToSlide(activeSlide + 1), 3800)
}

if (track && slideCount > 1) {
  dots.forEach((dot, i) => {
    dot.addEventListener('click', () => {
      goToSlide(i)
      startAutoSlide()
    })
  })
  if (carousel) {
    carousel.addEventListener('mouseenter', stopAutoSlide)
    carousel.addEventListener('mouseleave', startAutoSlide)
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopAutoSlide()
    else startAutoSlide()
  })
  startAutoSlide()
}

// Sync latest GitHub Release download URLs
fetch('/api/release', { headers: { Accept: 'application/json' } })
  .then((res) => (res.ok ? res.json() : null))
  .then((data) => {
    if (!data || !data.tag) return
    const sizeText = formatSize(data.fileSize)

    const verMeta = document.getElementById('version-meta')
    if (verMeta) verMeta.textContent = `· ${data.tag} · ${sizeText}`

    setHref('download-btn', data.downloadUrl)
    setHref('win-link', data.downloadUrl)
    if (data.macArmUrl) setHref('mac-arm-link', data.macArmUrl)
    if (data.macX64Url) setHref('mac-x64-link', data.macX64Url)
  })
  .catch(() => {})
