# Browser Event and Watchdog Design

This document proposes an event-driven action layer inspired by browser-use. Each tool call maps to a typed event and is handled by a watchdog.

## Event Bus
- Central event dispatcher in the main process.
- Events are typed payloads with optional timeouts.
- Each event returns a structured ActionResult.

## Core Events
- NavigateEvent { action: to|back|forward|refresh, url?, newTab? }
- ElementActionEvent { action: click|input|select|focus|blur|hover|scrollIntoView, id, value?, label?, clear?, align? }
- TabsEvent { action: list|new|close|switch, id?, url? }
- KeyboardEvent { action: press|type|shortcut, key?, text?, modifiers? }
- PageActionEvent { action: scroll|wait, direction?, amount?, x?, y?, ms? }

## Watchdogs
### DefaultActionWatchdog
- Executes element actions, navigation, keyboard, tab, and page events via webContents/TabManager.
- Centralizes timeouts and returns structured ActionResult.

### SecurityWatchdog
- Enforces allowed and blocked domains.
- Blocks IP navigation when configured.

### DownloadsWatchdog
- (Optional) Tracks download paths and file metadata.
- Emits ActionResult attachments for downloaded files when wired.

### CrashWatchdog
- Detects missing/crashed webContents before executing events.

### PopupsWatchdog
- (Optional) Closes or redirects unwanted popups to keep control on the main tab.

## Error Semantics
- Validation errors return ActionResult.error with type "validation".
- Execution errors return ActionResult.error with type "execution".
- All errors should include context to help the orchestrator decide retries.

## Timeout Strategy
- Each event type has a default timeout (element=15s, input=60s, navigate=30s).
- Page wait uses ms as its timeout floor.
