# DOM Distillation Specification

This spec defines how `readPage` should build a stable, low-noise view of the page for the agent. The pipeline is inspired by browser-use DOM serialization.

## Goals
- Provide a reliable map of interactive elements with IDs.
- Reduce DOM noise while preserving semantic structure.
- Support deterministic action replay via a selector map.

## Pipeline
1) **Snapshot**
   - Capture DOM tree, computed styles, and accessibility (AX) tree.
   - Capture viewport size, scroll offsets, and frame hierarchy.

2) **Build Enhanced Nodes**
   - Merge DOM + AX data to form an enhanced node graph.
   - Attach bounding boxes, visibility flags, and role/name attributes.

3) **Interactive Detection**
   - Include elements that are:
     - semantic controls (a, button, input, select, textarea)
     - role-based (role=button|link|textbox|combobox)
     - focusable (tabindex >= 0)
     - contenteditable
     - have pointer handlers (onclick, pointerdown)

4) **Visibility Filtering**
   - Remove elements with display:none, visibility:hidden, opacity:0.
   - Remove disabled or aria-disabled controls.
   - Remove zero-size or tiny hit targets.

5) **Paint Order Filtering**
   - Use paint order to remove elements fully covered by others.
   - Keep top-most elements for interaction.

6) **Bounding Box Filtering**
   - Prune elements that fall outside the current viewport unless they are large containers.
   - Retain scrollable containers for context.

7) **Assign Interactive IDs**
   - Assign ephemeral numeric IDs to interactive elements.
   - IDs are only valid for the current `page_revision`.

8) **Serialize Output**
   - Produce tagged markdown plus a structured elements array.
   - Include a selector map for executor lookup (id -> selector / path).

## Output Shape (Recommended)
```
ReadPageOutput {
  page_revision: number
  url: string
  title: string
  content: string
  elements: Array<{
    id: number
    role: string
    name: string
    value?: string
    visible: boolean
    enabled: boolean
    bbox?: { x: number, y: number, width: number, height: number }
    frame_id?: string
  }>
  selector_map?: Record<number, string>
}
```

## Tagged Markdown Rules
- Links/Buttons: `[Text] (ID: 12)`
- Inputs: `[Input: Placeholder] (Value: "...") (ID: 34)`
- Images: `![Alt] (ID: 56)`

## Limits and Redaction
- Enforce `max_elements` and `max_chars` to cap output size.
- Mask sensitive fields (passwords, OTPs, credit cards) in both text and value.
- Keep ordering deterministic for diffs and retries.

## Frames and Cross-Origin
- Limit max iframe depth and count to avoid excessive extraction overhead.
- If cross-origin frames are blocked, mark them in output with a placeholder entry.
