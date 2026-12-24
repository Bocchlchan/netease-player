<p align="center">
  <img src="./build/icon.png" width="96" alt="cTunes" />
</p>

<h1 align="center">cTunes</h1>

<p align="center">
  一个参考 iTunes / Apple Music 视觉风格的网易云音乐桌面播放器
</p>

---

## 简介

- **iTunes 风格界面**：统一顶栏播控与居中胶囊导航，支持深浅色与封面自适应主题
- **歌词与视效**：逐字歌词平滑滚动、WebGL 流体背景、实时频谱与桌面歌词
- **桌面能力**：无损音质、AutoMix、MV 硬件解码/小窗、一起听、下载与本地音乐管理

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

## 开发与打包

```bash
npm install

# 启动开发环境（前端）
npm run dev

# 构建并启动桌面客户端
npm run desktop

# 打包 Windows 安装包
npm run dist

# 代码检查 / 类型检查构建
npm run lint
npm run build
```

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

发布 Action 校验标签和版本、来源提交及分支、Release 状态、安装包完整性和 SHA-256。每次发布或失败都会在 Actions 日志和摘要中写入固定结构，包含路径、平台、标签、Release、提交、安装包、校验结果和运行链接。

### 双平台同发

在 `main` 和 `mac` 都已包含的同一个可双平台构建的提交上，本地打 `sync-vX.Y.Z` 标签。Mac 从这个标签本机构建两份 DMG，提交脚本先把它们上传到 `vX.Y.Z` 草稿，再推送 `sync-vX.Y.Z`。Action 校验两个分支都包含该标签指向的提交，从同一提交构建 Windows 安装包，三个安装包都上传并校验后才公开 Release。两个分支还没同步到共同的构建提交时，使用上面的先发和后补流程。

Release 同步日志会按固定字段记录发布路径、来源标签、提交、安装包 SHA-256、校验项和 Actions 运行链接。`mac-v` 与 `mac-sync-v` 提交脚本通过临时 Git 分支传送两份 DMG，Action 验证来源和校验值后发布并清理分支。macOS 发包需在 Apple Silicon Mac 上运行 `.github/scripts/build-macos-local.sh` 和 `.github/scripts/submit-macos-release.sh`，详见 `mac` 分支 README。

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
