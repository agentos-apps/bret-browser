# Bret Browser

<p align="center">
  <img src="public/logo.png" width="128" height="128" alt="Bret Browser">
</p>

<p align="center">
  <strong>Browser by Electron + AgentOS SDK</strong>
</p>

<p align="center">
  English | <a href="./README.zh-CN.md">简体中文</a>
</p>

---

## Overview

Bret Browser is an Electron desktop browser focused on a native multi-view shell plus an integrated browser agent. The current repository packages a production desktop app with:

- Electron main-process managers for the window shell, tabs, layout, internal pages, bookmarks, history, downloads, and agent execution
- React renderer surfaces for the top chrome, side assistant panel, and transient overlay UI
- AgentOS SDK integration for chat sessions, model discovery, streaming responses, and browser tool calls

The app opens regular web pages in the main content area and runs the assistant in a dedicated side surface or full-page internal surface.

## Core Capabilities

- Multi-view shell with `host`, `top`, `side`, and `overlay` renderer surfaces
- Tab strip, omnibox, navigation controls, draggable sidebar, and bookmarks bar
- Internal pages for `bret://newtab`, `bret://agent`, `bret://settings`, `bret://history`, and `bret://downloads`
- Omnibox suggestions that merge URL handling, open tabs, and browsing history
- Bookmark CRUD, bookmark folders, drag-and-drop reordering, and bookmark context menus
- Local history and download tracking with dedicated management pages
- Find-in-page, app menu, bookmark menu, and omnibox overlay system
- AgentOS-backed assistant sessions with streaming output, model selection, and persisted local sessions
- Browser control tools exposed to the agent runtime for active-tab automation

## Architecture

```text
Renderer (React UI)
  HostViewApp / TopViewApp / SideViewApp / OverlayViewApp
  Header / Omnibox / BookmarksBar / AgentSidebarFrame
          |
          v
Electron Preload Bridge
  browserAPI / shellEventAPI / historyAPI / downloadsAPI
          |
          v
Electron Main Process
  AppBootstrap / BrowserModeRuntime / AppWindow
  ShellViewManager / ViewLayoutManager / TabManager
  AgentExecutor / LocalAgentService / AgentOSAppService
          |
          v
Active WebContentsView + Internal `bret://` pages
```

### Runtime Flow

1. `AppBootstrap` starts `BrowserModeRuntime` and creates the main window.
2. `ShellViewManager` mounts the `top`, `side`, and `overlay` renderer surfaces.
3. `TabManager` owns browser tabs, internal pages, settings, bookmarks, history, and downloads.
4. The assistant UI in `bret-agent.html` creates or resumes sessions through `LocalAgentService`.
5. `LocalAgentService` talks to AgentOS, streams model output, and registers Bret browser tools.
6. `AgentExecutor` executes tool calls against the active tab and returns results to the assistant session.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Desktop runtime | Electron 39 |
| Frontend | React 18 + TypeScript |
| Bundler | Vite 5 |
| Styling | Tailwind CSS |
| Agent runtime | AgentOS SDK + local Electron tool bridge |
| Persistence | `better-sqlite3` + JSON files in Electron user data |
| Package manager | pnpm |

## Getting Started

### Prerequisites

- Node.js >= 18
- pnpm >= 8
- macOS for macOS packaging
- AgentOS service reachable at `http://127.0.0.1:8888` by default, or override with `BRET_AGENTOS_BASE_URL`

### Install

```bash
pnpm install
```

### Development

```bash
pnpm dev
```

This starts the Electron development flow with the production shell architecture used by the desktop app.

### Build

```bash
pnpm build:web
```

Useful platform-specific build commands:

- `pnpm build:dir`
- `pnpm build:mac:zip`
- `pnpm build:mac:dmg`
- `pnpm build:win`

For the current macOS release build (`0.2.0`), artifacts are written to:

```text
build/release/0.2.0/
```

## Verification And Tests

Use the commands below instead of `pnpm test`:

```bash
pnpm pretest
pnpm test:electron
```

## Project Structure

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

## License

[MIT](./LICENSE)
