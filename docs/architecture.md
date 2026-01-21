# Browser Architecture Plan

## Goals
- Build a minimal, Chrome-like browser shell on Electron.
- Provide a right-side AI agent chat panel (ChatGPT Atlas style).
- Allow the agent to control the active web page (query, add, update, delete).
- Keep the UI and browser engine loosely coupled for future growth.

## Non-goals (for now)
- Any extension or plugin system (explicitly out of scope).
- Sync, profiles, or advanced browser settings.
- Multi-window workflows beyond a single primary window.

## Reference
The project at `../electron-browser-shell` serves as the functional prototype.
**Key learnings to apply:**
- **IPC-driven Layout:** Renderer calculates layout (sidebar width, toolbar height); Main process applies it.
- **WebContentsView:** Use the modern `WebContentsView` API (instead of BrowserView) for better composition.
- **Separation of Concerns:** Decouple "Tab Management" (logic) from "View Layout" (pixels).

## High-level Architecture
```
External World
      ^
      | API / WebSocket (Agent Instructions)
      v
Main Process (Electron) - "The Body"
  - AgentExecutor (receives ext. commands -> drives webContents)
  - Window/Tab Managers
  - ViewLayoutManager (positions WebContentsViews)
          |
          v
BrowserWindow (Main Container)
  +-- React UI (Chrome shell + Chat Panel)
  +-- WebContentsView (Active Tab Content)
```

## Process Responsibilities
Main Process:
- **Proxy & Execute:** Receive high-level intents from external API, execute low-level DOM actions.
- **Layout Engine:** Position the `WebContentsView` based on metrics received from React.
- **Session Isolation:** Manage separate sessions/partitions if needed.

Renderer (React):
- **Visual Shell:** Render the frame, tabs, and sidebar.
- **State Driver:** Tell the main process "The sidebar is now 300px wide".
- **User Input:** Capture user chat and forward to the external orchestrator.

## Core Modules (MVP)
Main process:
- **AppWindow:** Wraps `BrowserWindow`, initializes managers.
- **TabManager:** Manages the list of `Tab` objects and selection state.
- **ViewLayoutManager:** Calculates and applies `x, y, w, h` to views based on UI state (sidebar/toolbar).
- **AgentExecutor:** The "hands"; exposes `click`, `type`, `scroll`, `extract` to the external world.

Renderer:
- **ChromeShell UI:** The visual container.
- **LayoutContext:** React Context to broadcast UI metrics (sidebar width) to Main.
- **ChatInterface:** The user-facing agent panel.

## Key Flows
App startup:
1) Main creates `AppWindow` -> loads React.
2) React mounts, measures itself, sends `layout:update` IPC.
3) Main initializes `TabManager`, creates first `Tab` (WebContentsView), fits it into the layout.

Layout Resize (e.g., Dragging Sidebar):
1) User drags sidebar handle in React.
2) React state updates, triggers `layout:update` IPC with new `{ sidebarWidth }`.
3) `ViewLayoutManager` recalculates active Tab's bounds and applies instantly.

AI Action (External Control):
1) User asks: "Search for X" -> sent to External API.
2) External API sends command: `tool:navigate` { url: "google.com" }.
3) `AgentExecutor` receives command, calls `activeTab.webContents.loadURL`.
4) `AgentExecutor` returns execution result to External API.

## Agent Control Design
**Philosophy:** The Electron app is a "Remote Controlled Browser".
**Executor API (Internal):**
- `nav.load(url)`
- `dom.click(selector)`
- `dom.type(selector, text)`
- `dom.read(selector?)` -> returns markdown/text
- `page.screenshot()`

## Browser-Use Inspired Additions
These additions are based on patterns proven in browser-use and should be adopted in Bret Browser.

### Agent Runtime and Tool Contracts
- Standardize tool outputs with an `ActionResult` shape (success, error, extracted_content, attachments).
- Use a fixed loop: read -> plan -> act -> verify -> respond.
- Enforce action budgets and retry limits per user request.
- Keep a structured `AgentHistory` for debugging and replay.

### Event-Driven Action Layer
- Model each browser action as a typed event (navigate, click, type, scroll, screenshot).
- Route events through a small set of watchdogs (security, downloads, crash, action).
- Return structured results to the orchestrator with consistent error semantics.

### DOM Distillation Pipeline
- Build a DOM + accessibility tree snapshot and serialize it into a compact, interactive map.
- Assign ephemeral numeric IDs to interactive elements and return:
  - tagged markdown
  - `elements[]` array with role/name/value/bbox/visible/enabled
  - `page_revision` to invalidate stale IDs
- Filter elements with paint-order and bounding-box rules to reduce noise.

### Tool Schema and Validation
- Keep the tool schema in sync with runtime (see `agent_tools_schema.json`).
- Validate incoming tool calls against a strict schema.
- Only allow ID-based operations; no selector guessing.

## Data Models (Draft)
- **Tab:** `id`, `webContentsView`, `metadata` (title, url, icon).
- **LayoutState:** `bounds` { x, y, width, height }, `sidebarWidth`, `toolbarHeight`.
- **AgentCommand:** `id`, `action`, `params`.
- **ActionResult (recommended):** `success`, `error`, `extracted_content`, `attachments`, `metadata`.

## Security and Privacy
- `contextIsolation: true`, `nodeIntegration: false` for BrowserViews.
- Strict IPC allowlist with schema validation.
- Default deny for permissions, explicit allow list.
- Avoid exposing LLM keys to renderer; keep in main.

## Milestones
1) Browser shell: tabs, omnibox, navigation, basic history.
2) Side panel: chat UI, per-tab session state.
3) Agent MVP: readDom + click/type + confirmations.
4) Agent polish: ID-based DOM distillation, retries, highlights, screenshots.
5) Event-driven action layer with watchdogs and consistent ActionResult output.
6) Optional telemetry and tracing.

## Open Questions
- LLM provider and authentication strategy (recommend ChatBrowserUse for browser automation).
- Where to persist history and agent sessions.
- Multi-window support timing.
