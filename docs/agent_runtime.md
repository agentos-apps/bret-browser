# Agent Runtime and Tool Contracts

This document specifies the runtime loop, state, and action result contracts for the in-app orchestrator. The structure borrows from browser-use to keep tool output consistent and debuggable.

## Core Loop (per user request)
1) **Observe**: call `readPage` and capture `page_revision`, `elements`, and `content`.
2) **Plan**: ask the Planner/LLM for a proposed action list (ID-based only).
3) **Validate**: check IDs exist, are visible/enabled, and respect policy.
4) **Act**: execute tool calls with a strict action budget.
5) **Verify**: re-read or `readElement` to confirm expected changes.
6) **Respond**: summarize outcome to the user.

## Hard Rules
- `readPage` is required before any action.
- Only ID-based tools are allowed. No selector guessing.
- If page changes or action fails, re-read before retry.
- Max 3-5 tool calls per user request.
- After 2 consecutive failures, stop and ask the user.

## Data Contracts
### ActionResult
Action results should be structured and consistent across all tools.
```
ActionResult {
  success: boolean
  error?: {
    type: string
    message: string
    context?: object
  }
  extracted_content?: string
  attachments?: string[]
  metadata?: object
}
```

### AgentState
```
AgentState {
  step: number
  consecutiveFailures: number
  lastActionResults: ActionResult[]
  lastPageRevision?: number
}
```

### AgentHistory
Keep a rolling history for debug and replay:
```
AgentHistoryItem {
  step: number
  tool: string
  params: object
  result: ActionResult
  timestamp: string
}
```

## Tool Inventory (P1)
- `readPage()` for DOM distillation and tagged content.
- `elementAction({ action, id, value?, label?, clear?, align? })` for click/input/select/focus/blur/hover/scrollIntoView.
- `navigate({ action: to|back|forward|refresh, url?, newTab? })` for navigation.
- `tabsManage({ action: list|new|close|switch, id?, url? })` for tab control.
- `keyboard({ action: press|type|shortcut, key?, text?, modifiers? })` for key input.
- `pageAction({ action: scroll|wait, direction?, amount?, x?, y?, ms? })` for scroll and waits.

## Prompt Assembly Notes
- Use a fixed system prompt that enforces ID-only actions.
- Provide a compact state message that includes:
  - page URL and title
  - key page statistics (counts of interactive elements)
  - `elements[]` and tagged markdown (trimmed to budget)
- Maintain short-term read state separately from long-term memory to avoid prompt bloat.

## Error Handling and Recovery
- If a click fails, retry once after a re-read.
- If a tool returns a validation error, do not retry; ask for clarification.
- For navigation or modal actions, insert a short `waitFor` (300-800ms) before verify.

## Action Budgeting
- Default budget: 4 actions per user request.
- Allow pre-actions (scrollIntoView, hoverElement) only if needed.
- Do not chain more than 2 pre-actions for a single target.
