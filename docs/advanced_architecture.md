# Advanced Architecture: Multi-Agent & Knowledge Atlas

## Overview
This document extends `architecture.md` to define the architecture for the "Phase 2" features: Multi-Agent orchestration, cross-tab knowledge management (Atlas style), and advanced web page control strategies.

## 1. External Orchestration Model (Core Design)

**Crucial Principle:** The orchestration logic (deciding which agent to use, task decomposition, and sequencing) resides **externally** (e.g., a cloud-based LLM orchestration service). This Electron application acts as the **"Body" (Proxy + Executor)**.

### Responsibilities of this System:
1. **Context Extraction:** Capture and normalize the active page's state (DOM, AXTree, screenshots) to be sent to the external orchestrator.
2. **Tool Execution:** Provide a robust API for the external orchestrator to perform actions on the browser (e.g., `click`, `type`, `navigate`).
3. **UI/UX Bridge:** Render the chat interface and handle user-in-the-loop confirmations for actions requested by the external orchestrator.

### Revised Architecture Flow:
1. **User Input:** User types in the React SidePanel.
2. **Proxy:** Renderer sends message + **Current Page Context** (URL, visible text, etc.) to the External API.
3. **External Orchestrator:** Processes logic, decides on a "Tool Call".
4. **Action Request:** External API returns a "Tool Call" instruction to the Electron app.
5. **Execution:** `AgentTools` module in the Main process executes the action on the `WebContentsView`.
6. **Feedback:** Result of the action (e.g., "Success", "Element not found") is sent back to the External API to decide the next step.

## 2. Standardized Execution API (Toolbox)

MVP stores state per-tab (`AgentState`). The advanced architecture introduces a **Workspace Layer**.

### Data Structures

- **GlobalWorkspace:**
  - `shortTermMemory`: Facts gathered from previous tabs in the current session (e.g., "User is looking for Python tutorials").
  - `scratchpad`: A temporary storage area for the user/agent to pin extracted snippets (The "Atlas").
  - `intentStack`: A stack of goals (e.g., Goal: "Plan trip" -> Sub-goal: "Book hotel" -> Sub-goal: "Find dates").

### UI Implications
- **The Side Panel** evolves from a simple Chat to a Split View:
  - **Chat Stream:** The conversation.
  - **Atlas/Notes:** A persistent area showing gathered info (images, links, summaries) that survives tab switches.

## 3. Advanced DOM Control (The Bridge)

To reliably control "any" website, CSS selectors are insufficient.

### Semantic Targeting
Instead of `#btn-123`, we use a multi-modal approach:
1. **Accessibility Tree (AXTree):** Use system-level accessibility nodes (e.g., `Role: Button, Name: "Submit"`). This is more stable than DOM structure.
2. **Visual Grounding (Set-of-Mark):**
   - Inject overlay numbers on interactive elements.
   - Send screenshot + marked IDs to the Vision Model.
   - "Click element #42".

### The "Shadow" Cursor
- To build trust, the Agent should have a visible "Ghost Cursor" on the web page.
- Before clicking, the cursor moves smoothly to the target, hovering for 500ms, allowing the user to cancel if it looks wrong.

## 4. Technical Implementation Changes

### Message Bus (IPC)
- **New Channel:** `agent:inter-com`
- Allows Agents to talk to each other without blocking the UI thread.
- Example: `Navigator` tells `Reader` "Page Loaded", `Reader` tells `Orchestrator` "Content Parsed".

### Action/Result Protocol
- Tools return a consistent `ActionResult` shape to the orchestrator.
- Errors should be structured (type, message, context) to support automatic retries.
- Maintain per-step history for debug and replay.

### LLM Strategy
- **Router:** Fast routing model (e.g., Gemini Flash / GPT-4o-mini).
- **Reader/Action:** High-reasoning model (e.g., Gemini Pro / GPT-4o).
- **Recommended default for browser automation:** ChatBrowserUse.
- **Context Window Management:**
  - Current Tab HTML: Truncated or summarized before sending.
  - Global Context: Only relevant facts injected via RAG (Retrieval-Augmented Generation).

### Observability
- Add optional trace spans for tool execution and readPage serialization.

## 5. Security Gates
- **Human-in-the-Loop:**
  - The Agent generates a `ProposedActionPlan`.
  - UI renders this as a checklist.
  - User clicks "Approve All" or unchecks specific risky steps.

## 6. Related Specs
- `dom_distillation_spec.md` for extraction and ID assignment details.
- `browser_event_watchdogs.md` for event-driven action handling.
- `agent_runtime.md` for the agent loop and contracts.
