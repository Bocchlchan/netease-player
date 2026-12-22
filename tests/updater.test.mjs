import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())

const {
  buildInstallerFileName,
  formatBytesMb,
  normalizeVersionString,
  shouldAutoDownloadAndInstall,
} = await server.ssrLoadModule('/src/core/updateHelpers.ts')

test('规范化版本号与安装包文件名', () => {
  assert.equal(normalizeVersionString('v2.0.28'), '2.0.28')
  assert.equal(normalizeVersionString(' V2.1.0 '), '2.1.0')
  assert.equal(normalizeVersionString(''), '')
  assert.equal(buildInstallerFileName('v2.0.28'), 'cTunes_2.0.28_x64-setup.exe')
  assert.equal(buildInstallerFileName('2.0.28/evil'), 'cTunes_2.0.28_evil_x64-setup.exe')
  assert.equal(buildInstallerFileName(undefined), 'cTunes_latest_x64-setup.exe')
})

test('格式化下载体积 MB', () => {
  assert.equal(formatBytesMb(0), '0 MB')
  assert.equal(formatBytesMb(-5), '0 MB')
  assert.equal(formatBytesMb(3556103), '3.4 MB')
})

test('自动下载并静默更新门禁判断', () => {
  const validUpdate = {
    ok: true,
    currentVersion: '2.0.27',
    latestVersion: '2.0.28',
    hasUpdate: true,
    downloadUrl: 'https://github.com/Bocchlchan/netease-player/releases/download/v2.0.28/cTunes_2.0.28_x64-setup.exe',
    isDev: false,
  }
  assert.equal(shouldAutoDownloadAndInstall(true, validUpdate, null), true)
  assert.equal(shouldAutoDownloadAndInstall(false, validUpdate, null), false)
  assert.equal(shouldAutoDownloadAndInstall(true, { ...validUpdate, isDev: true }, null), false)
  assert.equal(shouldAutoDownloadAndInstall(true, { ...validUpdate, hasUpdate: false }, null), false)
  assert.equal(shouldAutoDownloadAndInstall(true, { ...validUpdate, downloadUrl: undefined }, null), false)
  assert.equal(shouldAutoDownloadAndInstall(true, validUpdate, 'v2.0.28'), false)
  assert.equal(shouldAutoDownloadAndInstall(true, validUpdate, '2.0.27'), true)
})
