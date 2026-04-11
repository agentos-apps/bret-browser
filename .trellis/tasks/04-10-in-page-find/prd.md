# Add In-Page Find Overlay

## Goal
Add Chrome-like find-in-page support to the browser so users can search within the current page from a floating overlay.

## Requirements
- Support opening the find UI with `Cmd/Ctrl+F`.
- Show a floating search bar in the browser window overlay layer.
- Allow entering a query and searching the active tab with Electron `findInPage`.
- Display current match index and total matches.
- Support previous and next match navigation.
- Allow closing the overlay with `Escape` or close button.

## Acceptance Criteria
- [ ] Pressing `Cmd/Ctrl+F` opens a floating search bar.
- [ ] Typing in the search bar searches the active page content.
- [ ] The UI shows `current/total` match counts and updates as results arrive.
- [ ] Previous and next controls move across matches in the active page.
- [ ] Closing the overlay clears the active page selection highlight.

## Technical Notes
- Reuse the existing `overlayView` architecture instead of creating a new window or DOM layer in page content.
- Keep the search state in the main process so it stays aligned with the active tab `webContents`.
- Bridge state changes through preload IPC APIs, consistent with existing omnibox and overlay patterns.
