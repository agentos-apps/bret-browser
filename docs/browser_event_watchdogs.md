# Browser Event and Watchdog Design

This document proposes an event-driven action layer inspired by browser-use. Each tool call maps to a typed event and is handled by a watchdog.

## Event Bus
- Central event dispatcher in the main process.
- Events are typed payloads with optional timeouts.
- Each event returns a structured ActionResult.

## Core Events
- NavigateToUrlEvent { url, newTab, waitUntil }
- ClickElementEvent { id, button }
- TypeTextEvent { id, text, clear }
- ScrollEvent { direction, amount }
- ScrollIntoViewEvent { id, align }
- ScreenshotEvent { fullPage, clip }
- WaitEvent { ms }

## Watchdogs
### DefaultActionWatchdog
- Executes click, type, scroll, and wait via webContents.
- Performs basic safety checks (file inputs, print dialogs).

### SecurityWatchdog
- Enforces allowed_domains and prohibited_domains.
- Blocks IP navigation when configured.

### DownloadsWatchdog
- Tracks download paths and file metadata.
- Emits ActionResult attachments for downloaded files.

### CrashWatchdog
- Detects renderer crashes and returns error results.

### PopupsWatchdog
- Closes or redirects unwanted popups to keep control on the main tab.

## Error Semantics
- Validation errors return ActionResult.error with type "validation".
- Execution errors return ActionResult.error with type "execution".
- All errors should include context to help the orchestrator decide retries.

## Timeout Strategy
- Each event type has a default timeout (e.g., click=15s, type=60s).
- Timeouts are configurable via environment variables.
