const sourceTag = process.env.SOURCE_TAG || process.env.GITHUB_REF_NAME || '-'
const releaseTag = process.env.RELEASE_TAG || '-'
const sourceCommit = process.env.SOURCE_COMMIT || process.env.GITHUB_SHA || '-'
const transferId = process.env.TRANSFER_ID || '-'
const transferRef = process.env.ASSET_REF || '-'
const runUrl = process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
  ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
  : '-'
const route = sourceTag.startsWith('sync-v') ? 'joint'
  : sourceTag.startsWith('win-sync-v') ? 'windows-append'
    : sourceTag.startsWith('mac-sync-v') ? 'macos-append'
      : sourceTag.startsWith('mac-v') ? 'macos-first'
        : sourceTag.startsWith('v') ? 'windows-first' : 'unknown'
const fields = {
  event: 'release',
  route,
  platform: process.env.PLATFORM || '-',
  source_tag: sourceTag,
  release_tag: releaseTag,
  commit: sourceCommit,
  transfer_id: transferId,
  transfer_ref: transferRef,
  checks: (process.env.CHECKS || '').split(';').map(value => value.trim()).filter(Boolean),
  assets: (process.env.ASSETS || '').split(';').map(value => value.trim()).filter(Boolean),
  result: process.env.RESULT || 'unknown',
  run_url: runUrl,
}
const record = `RELEASE_LOG ${JSON.stringify(fields)}`
process.stdout.write(`${record}\n`)

if (process.env.GITHUB_STEP_SUMMARY) {
  const summary = process.env.GITHUB_STEP_SUMMARY
  const escape = value => String(value).replaceAll('|', '\\|').replaceAll('\n', ' ')
  const heading = '## 发布日志\n\n| 路径 | 平台 | 来源标签 | Release | 提交 | 转存编号 | 转存引用 | 校验步骤 | 安装包 | 结果 | Actions |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n'
  const row = `| ${escape(route)} | ${escape(fields.platform)} | \`${escape(sourceTag)}\` | \`${escape(releaseTag)}\` | \`${escape(sourceCommit)}\` | ${escape(transferId)} | ${escape(transferRef)} | ${escape(fields.checks.join(', ')) || '-'} | ${escape(fields.assets.join(', ')) || '-'} | ${escape(fields.result)} | ${runUrl === '-' ? '-' : `[运行记录](${runUrl})`} |\n`
  const { appendFileSync, existsSync, statSync } = await import('node:fs')
  appendFileSync(summary, `${existsSync(summary) && statSync(summary).size ? '' : heading}${row}`)
}
