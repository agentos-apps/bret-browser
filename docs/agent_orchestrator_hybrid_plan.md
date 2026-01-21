# Hybrid Agent/Orchestrator Production Plan

## 1. Objectives
Build a stable, high-success-rate control loop by combining:
- **Deterministic Orchestrator (in-app)**: enforces rules and executes tools.
- **LLM Planner (third-party)**: interprets intent and selects targets from readPage.

This avoids random tool calls, improves safety, and keeps iteration velocity for prompting.

## 2. Architecture Overview
**Flow:** User request -> Orchestrator -> readPage -> Planner -> Proposed action(s) -> Orchestrator validates -> Execute -> Verify -> Respond.

**Key principle:** The LLM never calls tools directly. It proposes actions and IDs; the Orchestrator decides whether/how to run them.

## 3. Responsibility Split
**Orchestrator (current system):**
- Enforce `readPage` before any action.
- Only allow ID-based actions.
- Apply tool call order and budgets.
- Handle retries, failure recovery, and user confirmation.
- Map internal element IDs to user-facing option numbers during disambiguation.
- Log metrics and results.

**Planner (third-party LLM):**
- Interpret user intent.
- Pick target IDs based on readPage content.
- Suggest pre-actions (scroll/hover/focus) if needed.
- Provide confidence and disambiguation notes.

## 4. Orchestrator State Machine (P0)
1. **Understand**: normalize user intent and constraints.
2. **Observe**: call `readPage`.
3. **Select**: ask Planner for 1-3 candidates with confidence.
4. **Act**: run pre-actions (scroll/hover/focus), then click/input.
5. **Verify**: re-read (or readElement) to confirm change.
6. **Recover**: if failed, re-read and retry once; then ask user.

Hard rules:
- Max 3-5 tool calls per user request.
- If two failures in a row, stop and ask for clarification.

## 5. Tool Policy (P0)
**Always required:** `readPage` before any action.

**When to use:**
- `scrollIntoView` if target is likely off-screen.
- `scrollBy` only as a fallback (max 2 segments) + re-read.
- `waitFor` only after actions that trigger UI updates (300-800ms).
- `hoverElement` before clicking hidden menus.
- `focusElement` -> `inputElement` -> `blurElement` for form fields.
- `readElement` for disambiguation or verification.

**Output constraints:**
- `readPage` should cap `max_elements`/`max_chars` and redact sensitive values (passwords, OTPs).
- `elements` array is the primary source of truth; markdown is supportive context.

## 6. Orchestrator/Planner API Templates

Orchestrator -> Planner request:
```json
{
  "requestId": "req_123",
  "userMessage": "Log in with my account",
  "constraints": {
    "mustUseIds": true,
    "maxActions": 4
  },
  "page": {
    "url": "https://example.com/login",
    "title": "Sign in",
    "pageRevision": 1730000000000,
    "content": "## Headings\\n- Sign in\\n## Interactive Elements\\n- [Email] (ID: 12) ...",
    "elements": [
      { "id": 12, "role": "textbox", "name": "Email", "value": "", "bbox": { "x": 120, "y": 420, "width": 300, "height": 36 }, "visible": true, "enabled": true },
      { "id": 13, "role": "textbox", "name": "Password", "value": "", "bbox": { "x": 120, "y": 470, "width": 300, "height": 36 }, "visible": true, "enabled": true },
      { "id": 14, "role": "button", "name": "Sign in", "bbox": { "x": 120, "y": 520, "width": 120, "height": 36 }, "visible": true, "enabled": true }
    ]
  }
}
```

Planner -> Orchestrator response:
```json
{
  "intent": "login_submit",
  "primaryAction": {
    "type": "input",
    "id": 12,
    "value": "user@example.com",
    "preActions": ["focusElement"]
  },
  "followUpActions": [
    { "type": "input", "id": 13, "value": "********", "preActions": ["focusElement"] },
    { "type": "click", "id": 14 }
  ],
  "needsConfirmation": false,
  "confidence": 0.86,
  "notes": "Login form in main panel"
}
```

When unclear, the Planner should return a question:
```json
{
  "intent": "ask_user",
  "question": "I see two 'Sign in' buttons. Which one should I click?",
  "candidates": [
    { "id": 14, "label": "Sign in", "context": "main form" },
    { "id": 27, "label": "Sign in", "context": "top-right nav" }
  ]
}
```

## 7. Planner Contract (Recommended Output)
Planner should return a structured proposal, not direct tool calls.

Example:
```json
{
  "intent": "click_login",
  "candidates": [
    { "id": 42, "label": "Login", "confidence": 0.82, "preActions": ["hoverElement"] },
    { "id": 77, "label": "Sign In", "confidence": 0.61 }
  ],
  "needsConfirmation": false,
  "notes": "Top-right nav"
}
```

Orchestrator validates:
- ID exists in latest readPage.
- Candidate is visible/enabled.
- Confirmation required when confidence is low or multiple matches.
 - User only sees numbered options; internal IDs remain hidden.

## 8. Safety, UX, and Debuggability
- **User confirmation** for destructive actions (delete, purchase, submit).
- **Action summary** returned to user with reasoning and result.
- **Trace logging**: request -> readPage snapshot -> planned action -> execution -> verification.
- **Metrics**: success rate, retries, average tool calls, top failure reasons.

## 9. Rollout Plan
**Phase 0 (Now):**
- Enforce state machine and tool policy.
- Planner returns candidates; Orchestrator executes.

**Phase 1:**
- Add frame-aware reads and actions.
- Add screenshot overlay for ID debugging.

**Phase 2:**
- Vision fallback for ambiguous UI.
- Selector fallback only as a last resort with strict guards.
