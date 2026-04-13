# Bret Browser

<p align="center">
  <img src="public/logo.png" width="128" height="128" alt="Bret Browser">
</p>

<p align="center">
  <strong>Electron封装浏览器 + AgentOS SDK</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> | 简体中文
</p>

---

## 项目概览

Bret Browser 是一个基于 Electron 的桌面浏览器，核心是原生多视图浏览器壳和内置浏览器助手。当前仓库中的实际实现由以下几部分组成：

- Electron Main：负责窗口壳、标签页、布局、内部页面、书签、历史记录、下载和 Agent 执行
- React Renderer：负责顶部浏览器 UI、侧边助手面板和各类覆盖层
- AgentOS SDK 集成：负责会话、模型列表、流式输出和浏览器工具调用

应用在主内容区打开普通网页，在侧边栏或全页内部页面中承载 Agent 交互。

## 核心能力

- `host`、`top`、`side`、`overlay` 四层视图协同的浏览器壳
- 标签栏、地址栏、导航按钮、可拖拽侧边栏和书签栏
- `bret://newtab`、`bret://agent`、`bret://settings`、`bret://history`、`bret://downloads` 等内部页面
- 融合地址输入、已打开标签页和历史记录的 Omnibox 建议
- 书签新增、编辑、文件夹管理、拖拽排序和右键菜单
- 本地历史记录与下载记录管理页面
- 查找页内内容、应用菜单、书签菜单和 Omnibox 浮层系统
- 基于 AgentOS 的助手会话、模型选择、流式输出和本地会话持久化
- 暴露给 Agent 的浏览器控制工具，用于操作当前活动标签页

## 架构

```text
Renderer（React UI）
  HostViewApp / TopViewApp / SideViewApp / OverlayViewApp
  Header / Omnibox / BookmarksBar / AgentSidebarFrame
          |
          v
Electron Preload Bridge
  browserAPI / shellEventAPI / historyAPI / downloadsAPI
          |
          v
Electron Main
  AppBootstrap / BrowserModeRuntime / AppWindow
  ShellViewManager / ViewLayoutManager / TabManager
  AgentExecutor / LocalAgentService / AgentOSAppService
          |
          v
当前活动 WebContentsView + 内置 `bret://` 页面
```

### 运行链路

1. `AppBootstrap` 启动 `BrowserModeRuntime` 并创建主窗口。
2. `ShellViewManager` 挂载 `top`、`side`、`overlay` 等渲染视图。
3. `TabManager` 管理浏览器标签、内部页面、设置、书签、历史和下载。
4. `bret-agent.html` 中的助手 UI 通过 `LocalAgentService` 创建或恢复会话。
5. `LocalAgentService` 连接 AgentOS，流式接收模型输出，并注册 Bret 浏览器工具。
6. `AgentExecutor` 在当前活动标签页执行工具调用，再把结果回传给助手会话。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 桌面运行时 | Electron 39 |
| 前端 | React 18 + TypeScript |
| 构建 | Vite 5 |
| 样式 | Tailwind CSS |
| Agent 运行时 | AgentOS SDK + 本地 Electron Tool Bridge |
| 本地持久化 | `better-sqlite3` + Electron userData 下的 JSON 文件 |
| 包管理 | pnpm |

## 快速开始

### 环境要求

- Node.js >= 18
- pnpm >= 8
- macOS 环境，用于打包 macOS 安装包
- 默认需要可访问的 AgentOS 服务：`http://127.0.0.1:8888`，也可以通过 `BRET_AGENTOS_BASE_URL` 覆盖

### 安装依赖

```bash
pnpm install
```

### 启动开发环境

```bash
pnpm dev
```

这会启动当前桌面版实际使用的 Electron 开发流程。

### 构建

```bash
pnpm build:web
```

常用平台构建命令：

- `pnpm build:dir`
- `pnpm build:mac:zip`
- `pnpm build:mac:dmg`
- `pnpm build:win`

当前 macOS 发布版本 `0.1.0` 的产物默认输出到：

```text
build/release/0.1.0/
```

## 校验与测试

当前项目没有统一的 `pnpm test` 入口，建议使用：

```bash
pnpm pretest
pnpm test:electron
```

## 目录结构

```text
bret-browser/
├── electron/
│   ├── main/
│   │   ├── bootstrap/
│   │   ├── agent-runtime/
│   │   ├── ipc/
│   │   ├── managers/
│   │   ├── shortcuts/
│   │   └── update.ts
│   └── preload/
├── src/
│   ├── components/
│   │   └── Browser/
│   ├── hooks/
│   ├── settings/
│   └── views/
├── public/
│   ├── bret-agent.html
│   ├── bret-settings.html
│   ├── bret-history.html
│   └── bret-downloads.html
├── shared/
│   └── contracts/
└── docs/
```

## 许可证

[MIT](./LICENSE)
