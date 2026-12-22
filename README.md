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
- Mac 构建工作流在 `mac` 分支生成两个架构的安装包供测试；`mac-v<版本号>` 保持独立发布。
- Windows 先发布正式且可编辑的 `v<版本号>` Release。经 Windows 维护者启用发版提示后，发布说明和 Assets 中的提示文件会指向最近一次正式 Mac 更新。
- Mac 验收后给 `mac` 提交打 `mac-sync-v<版本号>` 标签。推送标签后，两份 DMG 会追加到同版本的现有 Release；两份都确认上传后，工作流才移除 Mac 暂未更新的提示。如果最新一次同步和上一次同步之间有仅发布 Windows 的版本，其 Mac 提示会链接到前后两个已同步的版本。Windows 安装包和其他发布说明保留。

GitHub 托管机器排队时，可以在安装了 Xcode、Node 和双架构 Rust 工具链的 Apple Silicon Mac 上处理已推送的同步标签：

```bash
repo_root=$(git rev-parse --show-toplevel)
release_dir=$(mktemp -d)
caffeinate -i bash .github/scripts/build-macos-local.sh mac-sync-v2.0.35 "$release_dir/release" &&
  (cd "$release_dir" && GH_REPO=Bocchlchan/netease-player GITHUB_REF_NAME=mac-sync-v2.0.35 node "$repo_root/.github/scripts/sync-macos-release.mjs") &&
  gh workflow run release-notes.yml --ref mac -f source_tag=mac-sync-v2.0.35
```

本机构建串行执行检查和打包，降低编译优先级并复用 Cargo 缓存。两个 DMG 均通过磁盘镜像、版本、签名和架构校验后才写入输出目录。Intel 版在 Apple Silicon 上交叉编译，运行测试使用本机架构。
- 正式公开分发时可配置 GitHub Actions 的 `APPLE_CERTIFICATE`、`APPLE_CERTIFICATE_PASSWORD`、`APPLE_SIGNING_IDENTITY`、`APPLE_ID`、`APPLE_PASSWORD`、`APPLE_TEAM_ID`，完成 Developer ID 签名和 Apple 公证；没有这些凭据时使用本地测试用签名。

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
