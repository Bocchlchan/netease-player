import fs from 'node:fs'
const version = process.env.GITHUB_REF_NAME.replace(/^(?:mac-(?:sync-)?|sync-)v/, '')
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Invalid macOS release tag')
for (const path of ['package.json', 'src-tauri/tauri.conf.json']) {
  const data = JSON.parse(fs.readFileSync(path, 'utf8'))
  data.version = version
  fs.writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
}
for (const [path, pattern] of [['src-tauri/Cargo.toml', /^(version = ")[^"]+/m], ['src-tauri/Cargo.lock', /(name = "ctunes"\nversion = ")[^"]+/]]) {
  fs.writeFileSync(path, fs.readFileSync(path, 'utf8').replace(pattern, (_, prefix) => prefix + version))
}
