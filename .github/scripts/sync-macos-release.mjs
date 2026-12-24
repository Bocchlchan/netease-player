import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { GH_REPO: repo, SOURCE_TAG, GITHUB_REF_NAME } = process.env
const syncTag = SOURCE_TAG ?? GITHUB_REF_NAME
const version = /^mac-sync-v(\d+\.\d+\.\d+)$/.exec(syncTag)?.[1]
if (!version) throw new Error('Invalid macOS sync tag')
const tag = `v${version}`
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' })
const readRelease = () => JSON.parse(gh('api', `repos/${repo}/releases/tags/${tag}`))
const release = readRelease()
if (release.tag_name !== tag) throw new Error(`Unexpected target release: ${release.tag_name}`)
const windowsInstallers = release.assets.filter(asset =>
  asset.state === 'uploaded' && asset.name.endsWith('.exe') && asset.size > 0 &&
  /^sha256:[0-9a-f]{64}$/.test(asset.digest ?? '')
)
if (windowsInstallers.length !== 1) {
  throw new Error('The target must contain one valid Windows installer')
}
if (release.draft || release.prerelease || release.immutable) {
  throw new Error('The target must be a published, mutable release')
}

const files = ['aarch64', 'x64'].map(arch => `cTunes_${version}_${arch}.dmg`)
for (const name of files) {
  if (!statSync(`release/${name}`).size) throw new Error(`Empty installer: ${name}`)
}
const uploaded = (assets, name) => assets.some(asset => asset.state === 'uploaded' && asset.name === name)
gh('release', 'upload', tag, ...files.map(name => `release/${name}`), '--clobber')

const updated = readRelease()
for (const name of files) {
  const asset = updated.assets.find(asset => asset.name === name && asset.state === 'uploaded')
  if (!asset || !asset.size || !/^sha256:[0-9a-f]{64}$/.test(asset.digest ?? '')) {
    throw new Error(`Invalid uploaded installer: ${name}`)
  }
  const digest = execFileSync('sha256sum', [`release/${name}`], { encoding: 'utf8' }).split(' ')[0]
  if (asset.digest !== `sha256:${digest}`) throw new Error(`Installer checksum mismatch: ${name}`)
}
process.stdout.write('RELEASE_CHECK staged_installers=success windows_installer=success\n')
const notice = 'macos-update-pending.html'
if (updated.assets.some(asset => asset.name === notice)) gh('release', 'delete-asset', tag, notice, '--yes')

const managed = /<!-- mac-download:start -->[\s\S]*?<!-- mac-download:end -->\r?\n?(?:\r?\n)?/
const editNotes = (tag, body) =>
  execFileSync('gh', ['release', 'edit', tag, '--notes-file', '-'], { input: body, stdio: ['pipe', 'inherit', 'inherit'] })
const body = updated.body ?? ''
const cleaned = body.replace(managed, '')
if (cleaned !== body) editNotes(tag, cleaned)

const compare = (a, b) => {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2]
}
const releases = JSON.parse(gh('api', `repos/${repo}/releases?per_page=100`, '--paginate', '--slurp')).flat()
  .flatMap(release => {
    const version = /^v(\d+\.\d+\.\d+)$/.exec(release.tag_name)?.[1]
    return version && release.published_at && !release.draft && !release.prerelease
      ? [{ ...release, version, hasMac: ['aarch64', 'x64'].every(arch =>
          uploaded(release.assets, `cTunes_${version}_${arch}.dmg`)) }]
      : []
  })
const earlier = releases.filter(release => release.hasMac && compare(release.version, version) < 0)
  .sort((a, b) => compare(b.version, a.version))[0]
if (!earlier) process.exit(0)

const url = tag => `https://github.com/${repo}/releases/tag/${tag}`
for (const gap of releases.filter(release => !release.hasMac &&
  compare(release.version, earlier.version) > 0 && compare(release.version, version) < 0)) {
  const title = `v${gap.version} 的 Mac 版暂未公布`
  const label = `${title} · 查看 ${tag} 或 ${earlier.tag_name}`
  const message = `${title}，请跳转到 [${tag} 的 Mac 版](${url(tag)})或 [${earlier.tag_name} 的 Mac 版](${url(earlier.tag_name)})。`
  const block = `<!-- mac-download:start -->\n> ${message}\n<!-- mac-download:end -->\n\n`
  const oldBody = gap.body ?? ''
  const newBody = managed.test(oldBody) ? oldBody.replace(managed, () => block) : block + oldBody
  if (newBody !== oldBody) editNotes(gap.tag_name, newBody)

  if (!gap.immutable && !gap.assets.some(asset => asset.name === notice && asset.label === label && asset.state === 'uploaded')) {
    const dir = mkdtempSync(join(tmpdir(), 'ctunes-mac-'))
    try {
      const file = join(dir, notice)
      writeFileSync(file, `<!doctype html><html lang="zh"><meta charset="utf-8"><title>${title}</title><h1>${title}</h1><p>请跳转到 <a href="${url(tag)}">${tag} 的 Mac 版</a>或 <a href="${url(earlier.tag_name)}">${earlier.tag_name} 的 Mac 版</a>。</p></html>\n`)
      gh('release', 'upload', gap.tag_name, `${file}#${label}`, '--clobber')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}
