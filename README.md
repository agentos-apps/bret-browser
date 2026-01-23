# Bret Browser

<p align="center">
  <img src="public/icon.png" width="128" height="128" alt="Bret Browser">
</p>

<p align="center">
  <strong>An AI-Powered Browser with Agent Control</strong>
</p>

<p align="center">
  <a href="./README.zh-CN.md">简体中文</a> | English
</p>

---

## Overview

Bret Browser is a minimal, Chrome-like browser shell built on Electron, featuring an integrated AI agent chat panel (ChatGPT Atlas style). The agent can directly control the active web page — navigate, click, type, and extract content — transforming your browser into a "Remote Controlled Browser" for AI-driven automation.

## Features

- 🌐 **Chrome-like Shell** — Familiar tab-based browsing experience
- 🤖 **AI Agent Panel** — Right-side chat interface for AI interaction
- 🎯 **Page Control** — Agent can navigate, click, type, scroll, and read DOM
- 📸 **Screenshot Capture** — Visual grounding for AI actions
- 🔒 **Security First** — Context isolation, sandboxed views, strict IPC allowlist
- ⚡ **Modern Stack** — Electron 39 + React 18 + TypeScript + Vite

## Architecture

```
User Interaction (Renderer - SideView)
        ↓
Orchestrator (Renderer Service) - "The Brain"
  ├── Manages Steps, Budget, & Retries
  └── Sends Commands via IPC
        ↓
Main Process (Electron) - "The Body"
  ├── ShellViewManager (Manages Host, Top, Side, Overlay views)
  ├── AgentExecutor (Agent Runtime Facade)
  │     ├── agent-runtime/ (EventBus, Watchdogs, ToolDispatchers)
  │     └── Direct DOM Injection (via executeJavaScript)
  ├── TabManager (Tab lifecycle & state)
  └── ViewLayoutManager (Positions WebContentsViews)
        ↓
WebContentsView (Active Tab Content)
```

**Key Design Principle:** The orchestration logic (steps, budget) resides in the Renderer (`Orchestrator`), acting as a "Remote Control". The Main process provides a robust `agent-runtime` that executes atomic actions safely.

## Getting Started

### Prerequisites

- Node.js >= 18
- pnpm >= 8

### Installation

```bash
# Clone the repository
git clone https://github.com/user/bret-browser.git
cd bret-browser

# Install dependencies
pnpm install
```

### Development

```bash
# Start development server
pnpm dev
```

### Build

```bash
# Build for production
pnpm build
```

## Project Structure

```
bret-browser/
├── electron/
│   ├── main/
│   │   ├── index.ts           # Main process entry
│   │   ├── ShellViewManager.ts # Multi-view architecture manager
│   │   ├── AgentExecutor.ts   # Agent runtime entry point
│   │   ├── agent-runtime/     # Core agent logic (watchdogs, dispatchers)
│   │   ├── TabManager.ts      # Tab lifecycle management
│   │   └── ViewLayoutManager.ts # View positioning
│   └── preload/
│       └── index.ts           # Preload scripts (IPC bridge)
├── src/
│   ├── views/                 # Electron View Entry Points
│   │   ├── HostViewApp.tsx
│   │   ├── TopViewApp.tsx
│   │   ├── SideViewApp.tsx
│   │   └── OverlayViewApp.tsx
│   ├── services/              # Business Logic
│   │   ├── Orchestrator.ts    # Agent execution loop & state
│   │   └── AgentService.ts    # AI Backend Interface
│   ├── components/            # React Components
│   └── App.tsx
├── docs/
│   ├── architecture.md        # System design
└── public/
```

## Agent Executor API

The browser exposes a standardized internal toolset accessed via the `Orchestrator`:

| Tool Name | Description |
|-----------|-------------|
| `elementAction` | Interact with elements (click, input, scroll, focus) |
| `navigate` | Navigation controls (goto, back, forward, reload) |
| `readPage` | Distill page content into structured data (IDs, text, interactables) |
| `tabsManage` | Create, close, and switch tabs |
| `capturePage` | Capture screenshots for visual grounding |

## IPC Protocol

### Renderer → Main

| Channel | Payload | Description |
|---------|---------|-------------|
| `shell:layout:update` | `{ sidebarWidth, toolbarHeight }` | Update layout metrics |
| `shell:tabs:create` | `url?` | Create new tab |
| `shell:tabs:switch` | `{ id }` | Switch active tab |
| `shell:tabs:close` | `{ id }` | Close tab |
| `shell:navigate` | `{ id, url }` | Navigate tab to URL |

### Main → Renderer

| Channel | Payload | Description |
|---------|---------|-------------|
| `shell:tabs:created` | `{ id, title, url }` | Tab created event |
| `shell:tabs:updated` | `{ id, change }` | Tab state changed |

## Language
All text is in Chinese

## Roadmap

- [x] Browser shell: tabs, omnibox, navigation
- [x] Side panel: chat UI, per-tab session state
- [x] Agent MVP: readDom + click/type + confirmations
- [x] Phase 0 (P0): stable execution loop
  - readPage DOM distillation: elements + tagged markdown, ID-only actions
  - Orchestrator state machine: retries/budget/confirmation, structured ActionResult
- [x] Phase 1 (P1): tooling coverage and control
  - Fill in navigation/tabs/keyboard/forms tools
  - Event-driven execution + watchdogs with unified error semantics and timeouts
  - Planner structured output (proposal-only, no direct tool calls)
- [x] Phase 2 (P2): visual aids and complex scenarios
  - Visual assist: screenshots/coordinates/highlights, cross-frame handling
  - Stronger recovery strategies and complex interactions
  - Multi-agent orchestration & Knowledge workspace (Atlas style)

## Security

- `contextIsolation: true` — Renderer cannot access Node.js
- `nodeIntegration: false` — No Node in web content
- `sandbox: true` — WebContentsViews are sandboxed
- Strict IPC allowlist with schema validation
- LLM keys kept in main process only

## Tech Stack

| Layer | Technology |
|-------|------------|
| Framework | Electron 39 |
| UI | React 18 + TypeScript |
| Bundler | Vite 5 |
| Styling | Tailwind CSS |
| Package Manager | pnpm |
| Testing | Vitest + Playwright |

## License

[MIT](./LICENSE)

---

<p align="center">
  Built with ❤️ for the AI-native browsing era
</p>
