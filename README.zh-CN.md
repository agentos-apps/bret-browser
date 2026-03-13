# Bret Browser

<p align="center">
  <img src="public/icon.png" width="128" height="128" alt="Bret Browser">
</p>

<p align="center">
  <strong>AI 浏览器壳 + Go Backend + Browser Agent Bridge</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> | 简体中文
</p>

---

## 项目概览

Bret Browser 是一个基于 Electron 的桌面浏览器壳，当前工程已经不是“浏览器 + AI 侧栏”的简单组合，而是由以下三层组成的完整系统：

- Electron Main：负责浏览器壳、多视图、标签页、页面控制、本地工具桥接
- Renderer：负责聊天 UI、认证流程、脚本管理和浏览器交互界面
- Go Backend：负责 Agent 会话、LLM 配置、MCP 服务、脚本持久化和工具注册

Agent 会话由本地 Go Backend 驱动，真正的浏览器操作通过 Electron 工具桥回调到当前活动标签页执行。

## 核心能力

- `host`、`top`、`side`、`overlay` 四层视图协同的浏览器壳
- 侧栏 AI 对话面板，对接本地 Go Agent 服务
- 浏览器控制能力：页面快照、点击、输入、导航、键盘、拖拽、截图、等待、脚本执行、表单填写
- 网页操作录制、脚本保存、导入导出
- 脚本映射为 MCP 命令，作为可调用工具暴露
- 带登录态的应用启动流程，支持登录页与浏览器模式切换
- 本地 Electron Bridge，把 Backend 工具调用转发给当前浏览器实例

## 架构

```text
Renderer（React UI）
  HostViewApp / TopViewApp / SideViewApp / OverlayViewApp
  AgentService / MessageManager / ScriptManagerPanel
          |
          v
Go Backend
  API / AgentManager / LLM Manager / MCP Server / BoltDB
  bridge.CallbackRegistry / Bret Browser tools
          |
          v
Electron Main
  AppWindow / ShellViewManager / ViewLayoutManager
  TabManager / AgentExecutor / BackendBridge
  RecordingCoordinator / AuthManager / BackendProcessManager
          |
          v
当前活动 WebContentsView
```

### 运行链路

1. 用户在 `SideViewApp` 中发起请求。
2. `src/services/AgentService.ts` 调用 Backend 的 `/api/v1/agent/...` 接口。
3. Go Backend 组装上下文、选择模型和工具，并流式返回结果。
4. 如果调用 Bret Browser 工具，Backend 会通过 `backend/bridge/` 找到当前 Electron 注册的 callback。
5. `electron/main/managers/BackendBridge.ts` 接收回调并转交给 `AgentExecutor`。
6. `AgentExecutor` 操作当前标签页，再把结果沿桥接链路返回给 Backend 和前端聊天界面。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 桌面运行时 | Electron 39 |
| 前端 | React 18 + TypeScript |
| 构建 | Vite 5 |
| 样式 | Tailwind CSS |
| 后端 | Go + Gin + BoltDB |
| Agent / Tool | liteagent-sdk、MCP、本地 Electron Tool Bridge |
| 包管理 | pnpm |

## 快速开始

### 环境要求

- Node.js >= 18
- pnpm >= 8
- Go 开发环境，用于 backend 构建和调试

### 安装依赖

```bash
pnpm install
```

### 启动开发环境

```bash
pnpm dev
```

默认情况下，应用使用 `http://127.0.0.1:8080` 作为 backend 地址；如有需要，可通过 `BRET_BROWSER_BACKEND_URL` 覆盖。

如果需要单独启动 Go Backend：

```bash
cd backend
make dev
```

### 构建

```bash
pnpm build:web
pnpm build:backend
pnpm build
```

常用平台构建命令：

- `pnpm build:dir`
- `pnpm build:mac:zip`
- `pnpm build:mac:dmg`
- `pnpm build:win`

## 校验与测试

当前项目没有 `pnpm test` 脚本。

建议使用：

```bash
pnpm pretest
cd backend && go test ./...
```

## 目录结构

```text
bret-browser/
├── electron/
│   ├── main/
│   │   ├── index.ts
│   │   ├── agent-runtime/
│   │   ├── ipc/
│   │   └── managers/
│   │       ├── AppWindow.ts
│   │       ├── AuthManager.ts
│   │       ├── BackendBridge.ts
│   │       ├── BackendProcessManager.ts
│   │       ├── AgentExecutor.ts
│   │       ├── RecordingCoordinator.ts
│   │       ├── ShellViewManager.ts
│   │       ├── TabManager.ts
│   │       └── ViewLayoutManager.ts
│   └── preload/
├── src/
│   ├── components/
│   │   ├── AIChat/
│   │   ├── Auth/
│   │   └── Browser/
│   ├── services/
│   │   ├── AgentService.ts
│   │   ├── MessageManager.ts
│   │   └── backendConfig.ts
│   └── views/
│       ├── HostViewApp.tsx
│       ├── TopViewApp.tsx
│       ├── SideViewApp.tsx
│       └── OverlayViewApp.tsx
├── backend/
│   ├── agent/
│   ├── api/
│   ├── bridge/
│   ├── llm/
│   ├── mcp/
│   ├── models/
│   ├── storage/
│   └── main.go
├── docs/
└── scripts/
```

## 许可证

[MIT](./LICENSE)
