<p align="center">
  <img src="./build/icon.png" width="96" alt="cTunes" />
</p>

<h1 align="center">cTunes</h1>

<p align="center">
  一个参考 iTunes / Apple Music 视觉风格的 macOS 网易云音乐播放器
</p>

---

## 简介

- **iTunes 风格界面**：统一顶栏播控与居中胶囊导航，支持深浅色与封面自适应主题
- **歌词与视效**：逐字歌词平滑滚动、WebGL 流体背景、实时频谱与桌面歌词
- **桌面能力**：CoreAudio 原生播放、输出设备选择、均衡器、AutoMix/预加载、MV、小窗、一起听、下载与本地音乐管理
- **macOS**：原生窗口、菜单栏和系统正在播放控制、Retina 字体与图形抗锯齿、开机启动、Finder 和废纸篓、播放防休眠

## 技术栈

`Tauri v2` · `Rust` · `React 19` · `TypeScript` · `Tailwind CSS` · `Zustand` · `Vite`

## 项目结构

| 位置 | 职责 |
| --- | --- |
| `src-tauri/src/` | Tauri v2 / Rust 主进程，提供配置、托盘、桌面歌词、下载、本地曲库、歌词刮削/翻译和网易云请求 |
| `src/tauriBridge.ts`、`src/types/electron.d.ts` | 将 Tauri IPC 与事件适配到界面桌面接口，并声明类型 |
| `src/App.tsx`、`src/lazyComponents.ts` | 组织页面和弹窗，按需加载组件 |
| `src/views/`、`src/components/` | 页面与可复用的界面组件 |
| `src/hooks/` | 导航、账号、歌单、下载、音频引擎和一起听等交互逻辑 |
| `src/store/playerStore.ts`、`src/store/player/` | 管理播放状态，分别处理队列、曲目加载、歌词和本地偏好 |
| `src/store/legacyRoomSync.ts` | 双人一起听的队列、播放指令和进度同步 |
| `src/api/`、`src/core/` | 网易云接口及数据解析，以及歌词、图片与音频处理 |

## macOS 安装

本分支支持 macOS 13.3 及以上的 Apple Silicon 和 Intel Mac。选择与芯片对应的 `aarch64.dmg` 或 `x64.dmg`，打开磁盘映像并将 cTunes 拖入「应用程序」。应用配置和账户数据位于 `~/Library/Application Support/com.bocchichan.neteaseplayer`。

CoreAudio 默认以源采样率的 32 位浮点 PCM 交给系统输出，支持选择扬声器、耳机和外接 DAC、均衡器、响度均衡、频谱和下一首预加载。音质菜单分别显示音源、送入 CoreAudio 的 PCM 和设备采样率。CoreAudio 播放时会自动将所选设备的采样率切到当前音源的采样率，macOS「音频 MIDI 设置」会同步显示。设备不支持该采样率或无法切换时，继续以当前设备格式播放，由系统重采样。采样率是设备的共享设置，会影响使用同一设备的其他应用。切回「标准」时，cTunes 会恢复本次 CoreAudio 播放前的设备采样率；如果设备格式已从系统里改过，则保留该设置。杜比等系统解码音轨使用 WebKit；本地媒体使用仅绑定回环地址并验证访问令牌的服务。标准输出还支持倍速和 AutoMix 交叉淡入淡出。

## 开发与打包

需要 Node.js 22.12+（推荐 24）、Rust stable 和 Xcode Command Line Tools。

```bash
npm install

# 启动开发环境（前端）
npm run dev

# 构建并启动桌面客户端
npm run desktop

# 打包当前芯片的 .app / .dmg
npm run dist

# 指定架构
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run dist -- --target aarch64-apple-darwin
npm run dist -- --target x86_64-apple-darwin

# 代码检查 / 类型检查构建
npm run lint
npm run build
```

## 软件更新与发布

- 在设置中启用启动检查和自动安装，新版本会在下载及 SHA-256 校验完成后倒计时安装，并重新打开 cTunes。
- Mac 客户端检查独立的 `mac-v<版本号>` 和已同步的 `v<版本号>` 发布记录，只接受版本和当前芯片匹配且带校验值的 DMG。旧版客户端只认识独立的 `mac-v`，首次使用共同 Release 时可手动安装，或先通过独立发布升级更新器。自动安装时会检查新应用的 Bundle ID、版本、架构和代码签名。应用目录不可写时可在更新提示中打开 DMG 手动安装。
- 开发模式通过 DMG 手动安装，不会覆盖运行中的开发程序。

## 软件发布

仓库只有一个根目录 `README.md` 路径，`main` 和 `mac` 分支各自维护该文件的内容。

同一版本共用一条可编辑的 `vX.Y.Z` Release。谁先发，就先放谁的安装包，另一平台按同一版本号打 `sync` 标签后补。

| 顺序 | 首发 | 后补 |
| --- | --- | --- |
| Windows 先发 | 在 `main` 的目标提交推送 `vX.Y.Z`，Action 构建 Windows 安装包 | 在 `mac` 的目标提交推送 `mac-sync-vX.Y.Z`，本机构建两份 DMG 后提交 |
| macOS 先发 | 在 `mac` 的目标提交推送 `mac-vX.Y.Z`，本机构建两份 DMG 后提交，Action 创建 `vX.Y.Z` Release | 在 `main` 的目标提交推送 `win-sync-vX.Y.Z`，Action 构建 Windows 安装包并追加到同一条 Release |

Windows 只在推送 `vX.Y.Z`、`win-sync-vX.Y.Z` 或 `sync-vX.Y.Z` 时触发构建，版本号从标签读取。请在提交消息未包含 `[skip ci]` 的 `main` 提交上打 Windows 发版标签。Mac 先发时保留当前 Windows 更新，等 Windows 安装包后补后，该版本才可成为 Windows 的最新更新。

| 标签 | 触发方式 | 发布内容 |
| --- | --- | --- |
| `vX.Y.Z` | 推送到 `main` | Windows 首发 |
| `mac-vX.Y.Z` | 推送到 `mac`，本机提交脚本派发 Action | macOS 首发 |
| `sync-vX.Y.Z` | 本机先上传两份 DMG 草稿，再推送标签 | Windows Action 构建并公开双平台 Release |
| `win-sync-vX.Y.Z` | 推送到 `main` | Windows 追加到 macOS 首发的 Release |
| `mac-sync-vX.Y.Z` | 推送到 `mac`，本机提交脚本派发 Action | macOS 追加到 Windows 首发的 Release |

Windows 和 macOS 发布 Action 会校验标签版本、来源提交、Release 状态和安装包。发布成功或失败都会写入同一结构的 `RELEASE_LOG` JSON 行与 Actions 摘要表，记录发布路径、平台、来源标签、Release、提交、转存编号、校验步骤、安装包和运行结果。所有发布路由统一由 `release.yml` 处理。

### 双平台同发

在 `main` 和 `mac` 都已包含的同一个可双平台构建的提交上，本地打 `sync-vX.Y.Z` 标签。Mac 从这个标签本机构建两份 DMG，提交脚本先把它们上传到 `vX.Y.Z` 草稿，再推送 `sync-vX.Y.Z`。Action 校验两个分支都包含该标签指向的提交，从同一提交构建 Windows 安装包，三个安装包都上传并校验后才公开 Release。两个分支还没同步到共同的构建提交时，使用上面的先发和后补流程。

Mac 标签推送到 GitHub 后，在安装了 Xcode、Node、GitHub CLI 和双架构 Rust 工具链的 Apple Silicon Mac 上执行：

```bash
tag=mac-sync-v2.0.37
output=$(mktemp -d)
caffeinate -i bash .github/scripts/build-macos-local.sh "$tag" "$output" &&
  bash .github/scripts/submit-macos-release.sh "$tag" "$output"
```

双平台同发时，先在本地执行 `git tag sync-vX.Y.Z <共同提交 SHA>`，再把上面命令里的 `tag` 换成该标签。提交脚本会在上传完成后推送标签。

本机构建串行执行检查和打包，降低编译优先级并复用 Cargo 缓存。两个 DMG 均通过镜像、版本、签名和架构校验后才提交。Intel 包使用交叉编译，运行测试使用本机架构。正式签名和公证所需的 Apple 凭据在构建前通过本机环境提供。

`mac-v` 和 `mac-sync-v` 提交脚本把两份 DMG 放入临时 Git 分支，再触发统一的 `release.yml`。Linux Runner 核对来源提交、分支提交、两个文件和 SHA-256 后发布，并在成功后清理临时分支。`sync-v` 仍先上传 DMG 草稿，再推送共同标签触发双平台发布。Mac 后补时保留 Windows 安装包，两份 DMG 上传成功后移除待更新提示，并为中间未同步的版本更新下载指引。Action 失败时可重跑，临时分支或草稿会留作重试。

Release 的平台同步日志会按固定字段记录发布路径、来源标签、提交、安装包 SHA-256、校验项和 Actions 运行链接。中英更新摘要由工作流生成。

```markdown
### macOS · 更新摘要

- 新增原生全局快捷键。

### macOS · What's changed

- Added native global shortcuts.
```

将 Mac 上的通用改动同步回 Windows 时，在 `main` 手动运行 **Sync Mac changes to Windows**，按从旧到新的顺序填写需要同步的完整提交 SHA。工作流会从 `main` 创建评审分支，保留 Mac 来源提交，并在运行摘要中提供 PR 链接。涉及原生代码、依赖或发版配置的提交需要单独适配。

## 离线测试

```bash
# 前端逻辑单元测试（播放队列、AutoMix、歌词、字体、图片加载和一起听同步）
npm test

# Rust 后端单元测试
npm run test:rust
```

## 作者

**Bocchichan** — [GitHub](https://github.com/Bocchlchan/netease-player)

## 开源协议

[MIT License](./LICENSE)
