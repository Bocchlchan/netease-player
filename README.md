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

`Electron` · `React 19` · `TypeScript` · `Tailwind CSS` · `Zustand` · `Vite`

## 项目结构

| 位置 | 职责 |
| --- | --- |
| `electron/main.cjs` | 启动应用、管理主窗口，注册配置、桌面控制、曲库、歌词和网易云服务 |
| `electron/preload.cjs`、`src/types/electron.d.ts` | 向界面提供桌面功能，并声明参数和返回值 |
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

## 离线测试

```bash
# 播放队列、AutoMix、歌词、旧设置兼容和一起听同步
npm test

# 构建后在隐藏的 Electron 窗口中验证主要操作
npm run test:desktop
```

桌面测试需要可运行 Electron 的图形环境。它使用临时配置目录、模拟接口和静音音频，不调用真实账号或个人曲库。真实账号权限、跨设备同步和显卡解码效果需另行验证。

## 作者

**Bocchichan** — [GitHub](https://github.com/Bocchlchan/netease-player)
