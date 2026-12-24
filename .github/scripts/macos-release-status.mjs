import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { GH_REPO: repo, RELEASE_TAG: tag } = process.env
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' })
const target = JSON.parse(gh('api', `repos/${repo}/releases/tags/${tag}`))
const notice = 'macos-update-pending.html'
if (target.body?.includes('的 Mac 版暂未公布')) process.exit(0)
const hasMac = (release, version) => ['aarch64', 'x64'].every(arch =>
  release.assets.some(asset => asset.state === 'uploaded' && asset.name === `cTunes_${version}_${arch}.dmg`)
)
if (hasMac(target, tag.slice(1))) process.exit(0)

const releases = JSON.parse(gh('api', `repos/${repo}/releases?per_page=100`, '--paginate', '--slurp')).flat()
const previous = releases.filter(release => {
  const version = /^(?:mac-)?v(\d+\.\d+\.\d+)$/.exec(release.tag_name)?.[1]
  return version && release.tag_name !== tag && !release.draft && !release.prerelease &&
    release.published_at && hasMac(release, version)
}).sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))[0]
const url = previous && `https://github.com/${repo}/releases/tag/${previous.tag_name}`
const title = 'Mac 版暂未更新'
const message = previous
  ? `${title}。请查看[最近一次 Mac 更新（${previous.tag_name.replace(/^mac-/, '')}）](${url})。`
  : `${title}。目前还没有正式发布的 Mac 安装包。`
if (!target.immutable && !target.assets.some(asset => asset.name === notice)) {
  const dir = mkdtempSync(join(tmpdir(), 'ctunes-mac-'))
  try {
    const path = join(dir, notice)
    const link = url ? `<a href="${url}">查看最近一次 Mac 更新</a>` : '目前还没有正式发布的 Mac 安装包。'
    writeFileSync(path, `<!doctype html><html lang="zh"><meta charset="utf-8"><title>${title}</title><h1>${title}</h1><p>${link}</p></html>\n`)
    gh('release', 'upload', tag, `${path}#${title}${url ? ' · 查看最近一次 Mac 更新' : ''}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const block = `<!-- mac-download:start -->\n> ${message}\n<!-- mac-download:end -->`
const managed = /<!-- mac-download:start -->[\s\S]*?<!-- mac-download:end -->/
const oldBody = target.body ?? ''
const newBody = managed.test(oldBody)
  ? oldBody.replace(managed, () => block)
  : [block, oldBody].filter(Boolean).join('\n\n')
if (newBody !== oldBody) {
  execFileSync('gh', ['release', 'edit', tag, '--notes-file', '-'], { input: newBody, stdio: ['pipe', 'inherit', 'inherit'] })
}
