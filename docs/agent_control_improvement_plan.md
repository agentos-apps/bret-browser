# Agent Control Improvement Plan: DOM Distillation & Unique IDs

## 1. Problem Statement

The current agent implementation relies on the LLM to hallucinate CSS selectors based on raw `innerText` or partial HTML structure. This leads to a high failure rate because:
*   **Context Loss:** `innerText` strips structural information (buttons vs. text).
*   **Complexity:** Modern web apps have complex, nested DOMs with dynamic class names (e.g., Tailwind, CSS modules) that are impossible to guess reliably.
*   **Ambiguity:** "Login" might appear in the nav, the footer, and a modal. An LLM might guess `button.login` when the actual selector is `a[data-testid="nav-login"]`.

## 2. Core Solution: The "Tag & ID" Strategy

Instead of asking the Agent to **find** the element (by guessing a selector), we **give** the Agent a map of valid targets embedded directly in the content.

We will implement a **DOM Distillation** process that:
1.  Injects a script to identify all interactive elements (links, inputs, buttons).
2.  Assigns a temporary, unique numeric ID (e.g., `data-bret-id="42"`) to each element in the DOM.
3.  Returns a **Tagged Markdown** document to the Agent, where every interactive element is explicitly labeled with its ID (e.g., `[Login] (ID: 42)`).

The Agent then commands actions using these IDs (e.g., `click(42)`) rather than selectors.

### Architecture Diagram

```mermaid
graph TD
    Page[Web Page DOM] -->|Step 1: Inject Script| Tagger[Interactive Element Tagger]
    Tagger -->|Step 2: Assign IDs| TaggedDOM[DOM with data-bret-id]
    TaggedDOM -->|Step 3: Convert to MD| Markdown[Tagged Markdown]
    Markdown -->|Step 4: Context| Agent[LLM Agent]
    Agent -->|Step 5: Command click 42| Executor[AgentExecutor]
    Executor -->|Step 6: Query data-bret-id=42| Action[DOM Event]
```

## 3. Implementation Details

### A. Modified `readPage` (The "Augmented Eye")

The `readPage` function in `AgentExecutor.ts` will be overhauled to generate **Tagged Markdown**. This ensures the Agent sees both the *content* (text, context) and the *controls* (IDs) simultaneously.

1.  **Cleanup:** Remove any existing `data-bret-id` attributes from a previous turn.
2.  **Traversal & ID Assignment:**
    *   Inject a script to traverse the DOM.
    *   Identify interactive elements (`a`, `button`, `input`, `select`, `textarea`).
    *   Assign a unique `data-bret-id` to each.
3.  **Markdown Generation:**
    *   Convert the DOM to Markdown (conceptually similar to `turndown` or `readability`).
    *   **Crucial Step:** When encountering an element with a `data-bret-id`, append the ID to its text representation.
    
    **Formatting Rules:**
    *   **Links/Buttons:** `[Link Text] (ID: 12)`
    *   **Inputs:** `[Input: Label/Placeholder] (Current Value: "abc") (ID: 34)`
    *   **Images:** `![Alt Text] (ID: 56)`

4.  **Output Example:**
    ```markdown
    # Welcome to Dashboard
    
    Your current balance is **$50.00**.
    
    ## Actions
    * [Deposit Funds] (ID: 101)
    * [View History] (ID: 102)
    
    ## Search
    [Input: Search transactions...] (ID: 103) [Go] (ID: 104)
    ```

This allows the Agent to reason: *"I see the balance is $50, so I will click the Deposit button which is ID 101."*

#### Output Guards (P0)

To keep context small and safe, `readPage` should enforce:
*   **Size caps:** return both tagged markdown and a structured `elements` array, but cap `max_elements` and `max_chars`.
*   **Sensitive redaction:** mask password fields and likely secrets (e.g., input type password, OTPs) in both text and `value`.
*   **Stable ordering:** keep a deterministic traversal order so diffing and retries are consistent.

### B. Element Coverage & Accessibility (Critical)

Interactive detection should go beyond simple tag names:
*   **Roles & tabindex:** include `role=button|link|textbox`, `tabindex>=0`.
*   **Editable surfaces:** include `contenteditable`.
*   **Handler-based UI:** include elements with `onclick` or pointer handlers when no semantic tag exists.
*   **Accessible name priority:** use `aria-label`, `label for`, `placeholder`, `alt`, `value` as the primary name instead of raw `innerText`.

### C. Clickability & Visibility Filters

Before returning elements, filter out items that are not actionable:
*   `display:none`, `visibility:hidden`, `opacity:0`, `disabled`, `aria-disabled=true`.
*   Zero-size or tiny hit areas (avoid accidental clicks).
*   Elements obscured by overlays or modals.

### D. Disambiguation & Confirmation Flow

If multiple elements match the same intent (e.g., multiple "Login"):
*   Return Top N candidates to the Orchestrator with `id + name + nearby heading + position`.
*   **User-facing confirmation uses option numbers** (1..N) only; internal IDs remain hidden.
*   Ask for confirmation instead of guessing.

### E. Page Revision & ID Expiry

IDs are only valid for the current read:
*   Add a `page_revision` or `turn_id` to the read output.
*   If actions fail or the page changes (navigation/scroll), force a re-read.

### B. Modified `executeAction` (The "Hand")

The `executeAction` function will be simplified to trust IDs.

*   **Input:** `{ action: "click", id: 2 }` or `{ action: "input", id: 2, value: "hello" }`
*   **Logic:**
    ```javascript
    const el = document.querySelector(`[data-bret-id="${id}"]`);
    if (el) {
       // Dispatch trusted events (focus, pointer, click, input, change)
       el.focus();
       el.click();
    }
    ```
*   **Input reliability (P0):** use the native value setter for inputs/textarea and dispatch `input`/`change` so React/Vue controlled components update correctly.

### C. System Prompt Updates

The system prompt needs to be updated to reflect this new capability.

**Draft Prompt:**
> You are a browser automation agent.
> 
> **Workflow:**
> 1. ALWAYS call `readPage()` first to see the current screen.
> 2. `readPage` returns a list of "Interactive Elements", each with a unique numeric **ID**.
> 3. To interact, use the ID. NEVER guess CSS selectors.
> 
> **Tools:**
> - `clickElement(id)`: Click the element with the matching numeric ID.
> - `inputElement(id, text)`: Type text into the input field with the matching ID.

## 4. Technical Specifications

### New `InteractiveElement` Interface
```typescript
interface InteractiveElement {
  id: number;
  tagName: string;
  type: 'button' | 'link' | 'input' | 'text';
  content: string; // innerText or aria-label or placeholder
  attributes?: Record<string, string>;
}
```

### Safety & Cleanup
*   IDs are ephemeral. They are only valid for the current "turn".
*   If the page reloads or navigates, IDs are lost. The Agent must know that if an action triggers navigation, it must call `readPage` again to get new IDs.

### Execution Reliability Notes
*   Clicks should focus elements first and dispatch pointer/mouse events if needed.
*   Input should trigger `input/change/blur`, and handle `contenteditable` separately.
*   When a modal is active, prefer elements within it over background elements.

## 5. Priority Tooling Roadmap (P0)

These tools unblock the most common failures (offscreen elements, timing issues, and hover-driven UI):

*   **scrollBy({ x?, y })**: Relative scroll; use positive `y` to scroll down.
*   **scrollIntoView({ id, align?, behavior? })**: Ensure a target is visible before clicking or typing.
*   **waitFor({ ms })**: Simple delay for animations, hydration, or network-driven UI updates.
*   **hoverElement({ id })**: Reveal hover-triggered menus or tooltips.
*   **focusElement({ id })**: Move focus before typing or keyboard actions.
*   **blurElement({ id })**: Close a focused field to trigger validation or change events.
*   **readElement({ id })**: Fetch a single element's details for confirmation or disambiguation.

## 6. Orchestrator Integration

This plan assumes a deterministic Orchestrator controls tool usage and the LLM only proposes actions/IDs.
See `docs/agent_orchestrator_hybrid_plan.md` for the production-grade orchestration flow and API templates.

## 7. Future Optimizations (Phase 2)
*   **Visual location:** Include `(x, y)` coordinates in the map to help the Agent understand layout (e.g., "Top Right").
*   **Screenshot Overlay:** Draw numbers on the screenshot so a Vision Model can see "Button #42".

## 8. Reference: DOM Distillation Spec
See `dom_distillation_spec.md` for the full extraction pipeline, including paint-order filtering, bounding-box pruning, and selector-map output inspired by browser-use.
