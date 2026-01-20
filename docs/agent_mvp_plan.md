# Agent MVP Development Plan

## Objective
Implement the core capabilities for the "Agent" to interact with the active browser tab. This includes reading the page content (DOM), executing actions (Click, Type), and a basic feedback loop.

## Architecture

The Agent architecture follows the "Body" (Main Process) and "Brain" (External/Renderer) model defined in `architecture.md`.

### 1. Main Process (`electron/main/AgentExecutor.ts`)
A new class `AgentExecutor` responsible for executing low-level browser actions on the active `WebContents`.

**Responsibilities:**
- `readPage()`: Returns a simplified representation of the page (Markdown/Text).
- `executeAction(action)`: Performs `click` or `type` on elements.
- `highlightElement(selector)`: (Optional for MVP) Visually indicates target before action.

### 2. IPC Layer
New IPC channels to bridge the Renderer (Chat UI) and the Main Process.

- `agent:read-page` (Renderer -> Main): Request page content.
- `agent:action` (Renderer -> Main): Request an action (click/type).
- `agent:action-result` (Main -> Renderer): Return success/failure of action.

### 3. Renderer (`src/components/AIChat`)
The UI triggers these actions. For the MVP, we might simulate the "Agent" decision-making or allow the user to manually trigger commands via the Chat interface for testing.

## Implementation Steps

### Phase 1: Foundation & DOM Reading
1.  **Create `AgentExecutor` Class:**
    - Initialize with `TabManager` (to access active tab).
    - Implement `readPage()` method using `executeJavaScript` to fetch `document.body.innerText` (or a simplified accessibility tree in the future).
2.  **Register IPC Handlers:**
    - In `electron/main/index.ts`, register `handle('agent:read-page')` and `handle('agent:action')`.
3.  **Frontend Hook:**
    - Create a test button or slash command in Chat (e.g., `/read`) to trigger `agent:read-page` and log the result to the console/chat.

### Phase 2: Action Execution (Click/Type)
1.  **Implement `executeAction`:**
    - Support `type: 'click', selector: string`.
    - Support `type: 'input', selector: string, value: string`.
    - Use `webContents.executeJavaScript` to find and interact with elements.
    - *Constraint:* For MVP, we will assume simple CSS selectors.
2.  **Safety & Confirmation:**
    - Before execution, `AgentExecutor` checks if the element exists.
    - Return specific error codes if element not found.

### Phase 3: Integration
1.  **Connect to Chat UI:**
    - Allow the "Agent" (simulated or real) to call these IPC methods.
    - Display the result of the action in the Chat.

## Data Structures

### Tool Definitions
See `docs/agent_tools_schema.json` for the formal definition of tools available to the Agent.
- `readPage`: Extract content.
- `clickElement`: Click UI controls.
- `inputElement`: Fill forms.

### `AgentAction`
```typescript
type AgentAction = 
  | { type: 'click'; selector: string }
  | { type: 'input'; selector: string; value: string }
  | { type: 'scroll'; direction: 'up' | 'down' };
```

## Agent Workflow & Confirmation
1. **Agent Request:** The Agent (LLM) analyzes the request and decides to call a tool (e.g., `clickElement`).
2. **UI Interception:** Instead of executing immediately, the UI displays a "Pending Action" card in the chat.
   - "Agent wants to click `#submit-btn`. Allow? [Yes/No]"
3. **User Confirmation:**
   - **Allow:** The `AgentExecutor` runs the action. Result is sent back to Agent.
   - **Deny:** The Agent is informed the action was rejected.

### `PageContent`
```typescript
interface PageContent {
  url: string;
  title: string;
  content: string; // InnerText or Markdown
}
```

## Security Considerations
- `executeJavaScript` is powerful. We must ensure that arbitrary code cannot be injected if we expand beyond simple selectors.
- For MVP, the "Brain" is trusted.

## Next Immediate Task
- Scaffold `AgentExecutor.ts` in `electron/main/`.
- Wire it up in `electron/main/index.ts`.
