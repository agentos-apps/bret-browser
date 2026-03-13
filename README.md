# Bret Browser

<p align="center">
  <img src="public/icon.png" width="128" height="128" alt="Bret Browser">
</p>

<p align="center">
  <strong>AI Browser Shell + Go Backend + Browser Agent Bridge</strong>
</p>

<p align="center">
  English | <a href="./README.zh-CN.md">简体中文</a>
</p>

---

## Overview

Bret Browser is an Electron desktop browser shell built around an AI agent workflow. It is no longer just a browser with a chat sidebar. The current project is a three-layer system composed of:

- Electron main process for browser shell, tabs, multi-view layout, page control, and local bridge callbacks
- React renderer for chat UI, auth flow, script management, and browser interaction
- Go backend for agent sessions, LLM configuration, MCP services, script persistence, and tool registration

The agent can operate the active tab through the Electron tool bridge, while the backend manages sessions, tools, and model access.

## Core Capabilities

- Multi-view browser shell with `host`, `top`, `side`, and `overlay` views
- AI chat panel in the side view, backed by the local Go agent service
- Browser control tools: snapshot, click, input, navigation, keyboard, drag, screenshot, wait, script execution, and form filling
- Recording workflow for browser actions, plus script save/import/export
- Script to MCP command mapping for exposing saved flows as callable tools
- Auth-aware app boot flow that switches between login mode and browser mode
- Local Electron bridge that forwards backend tool callbacks to the active browser instance

## Architecture

```text
Renderer (React UI)
  HostViewApp / TopViewApp / SideViewApp / OverlayViewApp
  AgentService / MessageManager / ScriptManagerPanel
          |
          v
Go Backend
  API / AgentManager / LLM Manager / MCP Server / BoltDB
  bridge.CallbackRegistry / Bret Browser tool definitions
          |
          v
Electron Main Process
  AppWindow / ShellViewManager / ViewLayoutManager
  TabManager / AgentExecutor / BackendBridge
  RecordingCoordinator / AuthManager / BackendProcessManager
          |
          v
Active WebContentsView (current tab)
```

### Runtime Flow

1. The user sends a request from `SideViewApp`.
2. `src/services/AgentService.ts` calls backend agent APIs under `/api/v1/agent/...`.
3. The Go backend builds context, selects tools and models, and streams responses.
4. When a Bret Browser tool is invoked, the backend resolves the current Electron callback through `backend/bridge/`.
5. `electron/main/managers/BackendBridge.ts` receives the callback and forwards it to `AgentExecutor`.
6. `AgentExecutor` operates the active tab and returns the result back through the bridge.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Desktop runtime | Electron 39 |
| Frontend | React 18 + TypeScript |
| Bundler | Vite 5 |
| Styling | Tailwind CSS |
| Backend | Go + Gin + BoltDB |
| Agent / Tools | liteagent-sdk, MCP, local Electron tool bridge |
| Package manager | pnpm |

## Getting Started

### Prerequisites

- Node.js >= 18
- pnpm >= 8
- Go toolchain for backend build and debugging

### Install

```bash
pnpm install
```

### Development

```bash
pnpm dev
```

This starts the Electron development flow. The app backend defaults to `http://127.0.0.1:8080` unless overridden by `BRET_BROWSER_BACKEND_URL`.

If you need to run the Go backend manually:

```bash
cd backend
make dev
```

### Build

```bash
pnpm build:web
pnpm build:backend
pnpm build
```

Useful platform-specific build commands:

- `pnpm build:dir`
- `pnpm build:mac:zip`
- `pnpm build:mac:dmg`
- `pnpm build:win`

## Verification And Tests

There is no `pnpm test` script in the current project.

Use the commands below instead:

```bash
pnpm pretest
cd backend && go test ./...
```

## Project Structure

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

## License

[MIT](./LICENSE)
