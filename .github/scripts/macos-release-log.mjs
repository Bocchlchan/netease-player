import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const { GH_REPO, SOURCE_TAG, GITHUB_SERVER_URL, GITHUB_RUN_ID } = process.env
const version = /^mac-(?:sync-)?v(\d+\.\d+\.\d+)$/.exec(SOURCE_TAG)?.[1]
if (!version) throw new Error('Invalid macOS tag')

const zhTitle = '### macOS · 更新摘要'
const enTitle = "### macOS · What's changed"
const notesPath = 'release/macos-release-notes.md'
let notes
if (existsSync(notesPath)) {
  notes = readFileSync(notesPath, 'utf8').trim().replaceAll('\r\n', '\n')
  const [zh, en, extra] = notes.split(enTitle)
  const bullet = /^- \S/
  const chinese = /[\p{Script=Han}]/u
  if (!zh.startsWith(zhTitle + '\n') || !en || extra !== undefined ||
    !zh.slice(zhTitle.length).trim().split('\n').every(line => bullet.test(line) && chinese.test(line)) ||
    !en.trim() || !en.trim().split('\n').every(line => bullet.test(line) && /[a-z]/i.test(line) && !chinese.test(line)) ||
    /<!--|-->/.test(notes)) {
    throw new Error('Expected a Chinese section and a separate English section with bullet points')
  }
}

if (process.argv[2] === 'publish') {
  const tag = SOURCE_TAG.replace(/^mac-sync-/, '')
  const args = ['--repo', GH_REPO]
  const release = JSON.parse(execFileSync('gh', ['release', 'view', tag, ...args, '--json', 'body'], { encoding: 'utf8' }))
  const sha = execFileSync('git', ['rev-parse', `refs/tags/${SOURCE_TAG}^{commit}`], { encoding: 'utf8' }).trim()
  const repoUrl = `${GITHUB_SERVER_URL}/${GH_REPO}`
  const direction = SOURCE_TAG.startsWith('mac-sync-') ? '合并到 Windows 同版本 Release' : '独立发布'
  const tagPrefix = SOURCE_TAG.startsWith('mac-sync-') ? 'mac-sync-v' : 'mac-v'
  const previous = execFileSync('git', ['tag', '--merged', sha, '--sort=-version:refname', '--list', `${tagPrefix}*`], { encoding: 'utf8' })
    .trim().split('\n').find(candidate => /^mac-(?:sync-)?v\d+\.\d+\.\d+$/.test(candidate) &&
      candidate.localeCompare(SOURCE_TAG, 'en', { numeric: true }) < 0)
  const history = previous ? `\n- [${previous} → ${SOURCE_TAG}](${repoUrl}/compare/${previous}...${SOURCE_TAG})` : ''
  const sync = `### macOS · 同步日志\n\n- 本地构建双架构 DMG，由 [GitHub Actions](${repoUrl}/actions/runs/${GITHUB_RUN_ID}) 校验并${direction}。\n- 来源：\`${SOURCE_TAG}\` · [\`${sha.slice(0, 12)}\`](${repoUrl}/commit/${sha})${history}`
  const summary = notes ?? `${zhTitle}\n\n- 提供 Apple Silicon 和 Intel 安装包。\n\n${enTitle}\n\n- Apple Silicon and Intel installers are available.`
  let body = release.body ?? ''
  for (const [key, content] of [['release-sync:macos', sync], ['release-summary:macos', summary]]) {
    const start = `<!-- ${key}:start -->`
    const end = `<!-- ${key}:end -->`
    const existing = new RegExp(`${start}[\\s\\S]*?${end}`)
    const block = `${start}\n${content}\n${end}`
    if (existing.test(body)) {
      if (key === 'release-sync:macos' || notes) body = body.replace(existing, () => block)
    } else {
      body = [body.trimEnd(), block].filter(Boolean).join('\n\n')
    }
  }
  if (body !== release.body) {
    execFileSync('gh', ['release', 'edit', tag, ...args, '--notes-file', '-'], { input: body + '\n' })
  }
}
