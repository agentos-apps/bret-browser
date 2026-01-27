# Bret Browser Project Context

## Project Overview

**Bret Browser** is a minimal, Chrome-like browser shell built on **Electron**, featuring an integrated **AI agent chat panel** (ChatGPT Atlas style). The key differentiator is that the AI agent acts as a "remote control" for the browser, capable of navigating, clicking, typing, and reading content on the active page to automate tasks.

## Tech Stack

*   **Runtime:** Electron 39
*   **Frontend:** React 18 + TypeScript
*   **Build Tool:** Vite 5
*   **Styling:** Tailwind CSS
*   **Package Manager:** pnpm

## Architecture

The project follows a strict separation between the **Main Process** (logic, state, execution) and the **Renderer Process** (UI).

### Main Process (`electron/`)
*   **`ShellViewManager` (`electron/main/ShellViewManager.ts`):** Manages the multi-view architecture (`host`, `top`, `side`, `overlay`).
*   **`agent-runtime/` (`electron/main/agent-runtime/`):** The enhanced runtime for agent execution.
    *   **`watchdogs/`:** Monitors stability and security (Crash, Security, DefaultAction).
    *   **`toolDispatchers.ts`:** Handles dispatching of tools.
*   **`AgentExecutor` (`electron/main/AgentExecutor.ts`):** The core "hands" of the agent. It receives high-level commands and executes them on the active `WebContentsView` via `executeJavaScript`. Capabilities include:
    *   `readPage()`: Extracts page content (currently `innerText`).
    *   `executeAction()`: Performs DOM interactions like `click` and `input`.
*   **`TabManager` (`electron/main/TabManager.ts`):** Manages the lifecycle of browser tabs.
*   **`ViewLayoutManager` (`electron/main/ViewLayoutManager.ts`):** Handles the positioning of `WebContentsView`s based on UI metrics received from the renderer.
*   **`index.ts`:** Entry point, initializes the `AppWindow`.

### Renderer Process (`src/`)
*   **Views (`src/views/`):** The application is split into multiple views:
    *   `HostViewApp`: Main container.
    *   `TopViewApp`: Top bar (Omnibox, etc).
    *   `SideViewApp`: Sidebar (Chat, Tools).
    *   `OverlayViewApp`: Overlay UI elements.
*   **Services (`src/services/`):**
    *   **`Orchestrator.ts`:** Manages agent execution steps, budget, retries, and state.
    *   **`MultiAgentCoordinator.ts`:** Coordinates multiple agents (if applicable).
    *   **`AgentService.ts`:** Interface to the AI backend.
*   **Components (`src/components/`):** UI components for Browser and AI Chat.
*   **IPC Communication:** The renderer sends layout updates and commands to the main process via strongly typed IPC.

### Data Flow
1.  **User Input:** User chats in the `SideViewApp` (React).
2.  **Orchestration:** `Orchestrator` (Renderer) processes the request, manages budget and steps.
3.  **Command:** `Orchestrator` sends commands to `AgentExecutor` (Main) via IPC.
4.  **Execution:** `AgentExecutor` injects JS into the active tab to perform the action.
5.  **Feedback:** Result returned to `Orchestrator`, then to the User/Chat UI.

## Development Workflow

### Prerequisites
*   Node.js >= 18
*   pnpm >= 8

### Key Commands
*   **Install Dependencies:** `pnpm install`
*   **Start Dev Server:** `pnpm dev` (Runs Vite and Electron concurrently)
*   **Build for Production:** `pnpm build` (TypeScript check -> Vite build -> Electron Builder)
*   **Run Tests:** `pnpm test` (if configured, currently likely `vitest`)

## Directory Structure

*   `electron/`: Main process source code.
    *   `main/`: Core logic (Agent, Tabs, Layout).
        *   `agent-runtime/`: Advanced agent runtime logic.
    *   `preload/`: IPC bridge scripts.
*   `src/`: Renderer process source code (React app).
    *   `views/`: Entry points for different Electron views.
    *   `services/`: Business logic and state management services.
    *   `components/`: UI components.
    *   `assets/`: Static assets (images, icons).
*   `docs/`: Detailed architectural documentation.
*   `build/` & `public/`: Icons and static files for the Electron build.

## Key Conventions

*   **IPC:** Strictly typed and controlled. Use `preload/index.ts` to expose Main capabilities to Renderer.
*   **Styling:** Utility-first with Tailwind CSS.
*   **State Management:** React state for UI; Main process holds the "source of truth" for Tabs and Window management.
*   **Agent Actions:** Implemented via direct DOM manipulation scripts injected from the Main process.

## 语言
所有文案统一使用中文

## Tools and Prompt
工具如果有增加，应该修改优化 agent_tools_schema.json
agent 控制逻辑发生改变，应该优化 liteagent_symstem_prompt.md

## 备注
agent 使用的是第三方的 LiteAgent， agent 相关内容在第三方编排，使用第三方 ‘liteagent-sdk’去调用。