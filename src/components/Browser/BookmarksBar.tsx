import React, { useEffect, useRef, useState } from 'react'
import type { BookmarkItem } from './types'
import type { BookmarkOverlayPayload } from './omniboxTypes'
import { useI18n } from '@/settings/browserPreferences'

type BookmarksBarProps = {
  bookmarks: BookmarkItem[]
  canAddCurrentPage: boolean
  currentPage: {
    title: string
    url: string
    favicon?: string
  } | null
  activeTabId: number | null
  onOpenBookmark: (url: string, newTab?: boolean) => void
}

type DropTarget =
  | { kind: 'before'; itemId: string }
  | { kind: 'after'; itemId: string }
  | { kind: 'into'; itemId: string }
  | { kind: 'end' }

function FolderIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M1.75 3.25C1.75 2.69772 2.19772 2.25 2.75 2.25H5.3C5.53209 2.25 5.757 2.33079 5.93594 2.47853L6.66406 3.07147C6.843 3.21921 7.06791 3.3 7.3 3.3H11.25C11.8023 3.3 12.25 3.74772 12.25 4.3V9.95C12.25 10.7784 11.5784 11.45 10.75 11.45H3.25C2.42157 11.45 1.75 10.7784 1.75 9.95V3.25Z" fill="#d7c27a"/>
      <path d="M1.75 4.85C1.75 4.29772 2.19772 3.85 2.75 3.85H11.25C11.8023 3.85 12.25 4.29772 12.25 4.85V9.95C12.25 10.7784 11.5784 11.45 10.75 11.45H3.25C2.42157 11.45 1.75 10.7784 1.75 9.95V4.85Z" fill="#f2d57b"/>
    </svg>
  )
}

function BookmarkStar({ filled }: { filled: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path
        d="M8 1.5L9.88 5.31L14.08 5.92L11.04 8.88L11.76 13.06L8 11.08L4.24 13.06L4.96 8.88L1.92 5.92L6.12 5.31L8 1.5Z"
        fill={filled ? '#f5b400' : '#98a2b3'}
      />
    </svg>
  )
}

function findBookmarkItem(items: BookmarkItem[], id: string): BookmarkItem | null {
  for (const item of items) {
    if (item.id === id) return item
    if (item.type === 'folder' && item.children?.length) {
      const nested = findBookmarkItem(item.children, id)
      if (nested) return nested
    }
  }
  return null
}

function buildPayload(
  kind: 'context' | 'folder',
  rect: { x: number; y: number; width: number; height: number },
  options: Omit<BookmarkOverlayPayload, 'kind' | 'rect'>,
): BookmarkOverlayPayload {
  return {
    kind,
    rect: {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    },
    ...options,
  }
}

export function BookmarksBar({
  bookmarks,
  canAddCurrentPage,
  currentPage,
  activeTabId,
  onOpenBookmark,
}: BookmarksBarProps) {
  const { t } = useI18n()
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  const [dragPreviewPoint, setDragPreviewPoint] = useState<{ x: number; y: number } | null>(null)
  const [externalDragActive, setExternalDragActive] = useState(false)
  const isDraggingRef = useRef(false)
  const barRef = useRef<HTMLDivElement | null>(null)
  const draggedIdRef = useRef<string | null>(null)

  useEffect(() => {
    draggedIdRef.current = draggedId
  }, [draggedId])

  const resolveDropTargetFromPoint = (clientX: number, clientY: number): DropTarget | null => {
    const bar = barRef.current
    if (!bar) return null

    const itemElement = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-bookmark-bar-item-id]')
    if (itemElement) {
      const itemId = itemElement.dataset.bookmarkBarItemId
      const itemType = itemElement.dataset.bookmarkBarItemType
      if (!itemId) return null
      const rect = itemElement.getBoundingClientRect()
      const ratio = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.5
      if (itemType === 'folder' && ratio >= 0.3 && ratio <= 0.7) {
        return { kind: 'into', itemId }
      }
      return ratio < 0.5 ? { kind: 'before', itemId } : { kind: 'after', itemId }
    }

    const rect = bar.getBoundingClientRect()
    const withinBar = clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom
    return withinBar ? { kind: 'end' } : null
  }

  useEffect(() => {
    const removeBookmarkDragState = window.shellEventAPI?.onBookmarkDragState?.((payload) => {
      if (payload?.dragging && payload.id) {
        setExternalDragActive(true)
        setDraggedId(payload.id)
        if (typeof payload.x === 'number' && typeof payload.y === 'number') {
          setDragPreviewPoint({ x: payload.x, y: payload.y })
          setDropTarget(resolveDropTargetFromPoint(payload.x, payload.y))
        }
        return
      }
      if (payload?.phase === 'end' && typeof payload.x === 'number' && typeof payload.y === 'number') {
        const target = resolveDropTargetFromPoint(payload.x, payload.y)
        const movingId = payload.id || draggedIdRef.current
        setExternalDragActive(false)
        if (target && movingId) {
          void handleMoveBookmark(target, movingId)
          return
        }
      }
      setExternalDragActive(false)
      clearDragState()
    })    

    return () => {
      removeBookmarkDragState?.()
    }
  }, [])

  const getDraggedBookmarkId = (event?: React.DragEvent<HTMLElement>) => {
    const transferId = event?.dataTransfer?.getData('text/plain')?.trim()
    return transferId || draggedId
  }

  const clearDragState = () => {
    setDraggedId(null)
    setDropTarget(null)
    setDragPreviewPoint(null)
    isDraggingRef.current = false
  }

  const resolveDropTarget = (event: React.DragEvent<HTMLElement>, item: BookmarkItem): DropTarget => {
    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5

    if (item.type === 'folder' && ratio >= 0.3 && ratio <= 0.7) {
      return { kind: 'into', itemId: item.id }
    }

    return ratio < 0.5
      ? { kind: 'before', itemId: item.id }
      : { kind: 'after', itemId: item.id }
  }

  const openContextMenu = (
    event: React.MouseEvent<HTMLElement>,
    payload: Omit<BookmarkOverlayPayload, 'kind' | 'rect'>,
  ) => {
    event.preventDefault()
    event.stopPropagation()
    window.browserAPI?.showBookmarksMenu(
      buildPayload('context', { x: event.clientX, y: event.clientY, width: 220, height: 240 }, payload),
    )
  }

  const openFolderMenu = (event: React.MouseEvent<HTMLElement>, folder: BookmarkItem) => {
    event.preventDefault()
    event.stopPropagation()
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    window.browserAPI?.showBookmarksMenu(
      buildPayload('folder', { x: rect.left, y: rect.bottom + 6, width: 240, height: 320 }, {
        item: folder,
        bookmarks,
        canAddCurrentPage,
        currentPage,
        activeTabId,
      }),
    )
  }

  const handleMoveBookmark = async (target: DropTarget, movingId?: string | null) => {
    const resolvedMovingId = movingId || draggedId
    const activeDraggedId = resolvedMovingId?.trim() || null
    if (!activeDraggedId) return
    if (target.kind === 'into' && target.itemId === activeDraggedId) {
      clearDragState()
      return
    }

    if (target.kind === 'into') {
      await window.browserAPI?.moveBookmark(activeDraggedId, { folderId: target.itemId })
      clearDragState()
      return
    }

    const sourceIndex = bookmarks.findIndex((item) => item.id === activeDraggedId)
    const rawTargetIndex = target.kind === 'end'
      ? bookmarks.length
      : bookmarks.findIndex((item) => item.id === target.itemId) + (target.kind === 'after' ? 1 : 0)

    if (rawTargetIndex < 0) {
      clearDragState()
      return
    }

    const targetIndex = sourceIndex >= 0 && sourceIndex < rawTargetIndex ? rawTargetIndex - 1 : rawTargetIndex
    if (
      (sourceIndex >= 0 && sourceIndex === targetIndex)
      || (sourceIndex >= 0 && target.kind === 'end' && sourceIndex === bookmarks.length - 1)
    ) {
      clearDragState()
      return
    }

    await window.browserAPI?.moveBookmark(activeDraggedId, {
      folderId: null,
      index: targetIndex,
    })
    clearDragState()
  }

  const renderBookmarkButton = (item: BookmarkItem) => {
    const isDropBefore = dropTarget?.kind === 'before' && dropTarget.itemId === item.id
    const isDropAfter = dropTarget?.kind === 'after' && dropTarget.itemId === item.id
    const isDropInto = dropTarget?.kind === 'into' && dropTarget.itemId === item.id

    return (
      <div
        key={item.id}
        data-bookmark-bar-item-id={item.id}
        data-bookmark-bar-item-type={item.type}
        className="relative flex shrink-0"
        draggable
        onDragStart={(event) => {
          isDraggingRef.current = true
          setDraggedId(item.id)
          setDropTarget(null)
          setDragPreviewPoint({ x: event.clientX, y: event.clientY })
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', item.id)
        }}
        onDragEnd={() => {
          window.setTimeout(() => clearDragState(), 0)
        }}
        onDragOver={(event) => {
          event.preventDefault()
          const movingId = getDraggedBookmarkId(event)
          if (!movingId) return
          if (!draggedId) setDraggedId(movingId)
          setDropTarget(resolveDropTarget(event, item))
        }}
        onDrop={(event) => {
          event.preventDefault()
          event.stopPropagation()
          const movingId = getDraggedBookmarkId(event)
          if (movingId && !draggedId) setDraggedId(movingId)
          void handleMoveBookmark(resolveDropTarget(event, item), movingId)
        }}
      >
        {isDropBefore && <div className="absolute left-[-4px] top-[3px] h-[20px] w-[2px] rounded-full bg-[var(--primary)]" />}
        {isDropAfter && <div className="absolute right-[-4px] top-[3px] h-[20px] w-[2px] rounded-full bg-[var(--primary)]" />}
        {item.type === 'folder' ? (
          <button
            type="button"
            className={`h-[26px] px-[10px] rounded-[8px] flex items-center gap-2 text-[14px] text-[var(--text)] border-none bg-transparent transition-colors ${
              isDropInto ? 'bg-[var(--primary-soft)] ring-1 ring-[var(--primary)]' : 'hover:bg-[var(--primary-soft)]'
            } ${draggedId === item.id ? 'opacity-50' : ''}`}
            onClick={(event) => {
              if (isDraggingRef.current) return
              openFolderMenu(event, item)
            }}
            onContextMenu={(event) => {
              openContextMenu(event, {
                item,
                bookmarks,
                canAddCurrentPage,
                currentPage,
                activeTabId,
              })
            }}
          >
            <FolderIcon />
            <span className="max-w-[140px] truncate">{item.title}</span>
          </button>
        ) : (
          <button
            type="button"
            className={`h-[26px] px-[10px] rounded-[8px] flex items-center gap-2 text-[14px] text-[var(--text)] border-none bg-transparent hover:bg-[var(--primary-soft)] transition-colors ${
              draggedId === item.id ? 'opacity-50' : ''
            }`}
            onClick={() => item.url && onOpenBookmark(item.url, false)}
            onContextMenu={(event) => {
              openContextMenu(event, {
                item,
                bookmarks,
                canAddCurrentPage,
                currentPage,
                activeTabId,
              })
            }}
          >
            {item.favicon ? (
              <img src={item.favicon} className="w-[16px] h-[16px] rounded-[4px]" alt="" />
            ) : (
              <BookmarkStar filled />
            )}
            <span className="max-w-[140px] truncate">{item.title}</span>
          </button>
        )}
      </div>
    )
  }

  const draggedItem = draggedId ? findBookmarkItem(bookmarks, draggedId) : null

  return (
    <div
      ref={barRef}
      className="relative h-[34px] flex items-center px-[12px] gap-1 no-drag"
      style={{
        background: 'color-mix(in srgb, var(--surface) 92%, transparent 8%)',
        borderBottom: '1px solid var(--line)',
      }}
      onContextMenu={(event) => {
        openContextMenu(event, {
          item: null,
          bookmarks,
          canAddCurrentPage,
          currentPage,
          activeTabId,
        })
      }}
      onDragOver={(event) => {
        event.preventDefault()
        const movingId = getDraggedBookmarkId(event)
        if (movingId && !draggedId) setDraggedId(movingId)
        if (event.target === event.currentTarget) {
          setDropTarget({ kind: 'end' })
        }
      }}
      onDrop={(event) => {
        event.preventDefault()
        const movingId = getDraggedBookmarkId(event)
        if (movingId && !draggedId) setDraggedId(movingId)
        if (event.target === event.currentTarget) {
          void handleMoveBookmark({ kind: 'end' }, movingId)
        }
      }}
    >
      {bookmarks.length === 0 ? (
        <div className="px-2 text-[12px] text-[var(--text-soft)]">{t('bookmarkBar.emptyHint')}</div>
      ) : (
        bookmarks.map((item) => renderBookmarkButton(item))
      )}
      {dropTarget?.kind === 'end' && bookmarks.length > 0 ? (
        <div className="h-[20px] w-[2px] rounded-full bg-[var(--primary)]" />
      ) : null}
      {externalDragActive && draggedItem && dragPreviewPoint ? (
        <div
          className="fixed z-[9999] pointer-events-none h-[26px] max-w-[220px] px-[10px] rounded-[8px] flex items-center gap-2 border border-[var(--line)] bg-[color-mix(in_srgb,var(--surface)_94%,white_6%)] text-[14px] text-[var(--text)] shadow-[0_12px_28px_rgba(15,23,42,0.18)]"
          style={{
            left: dragPreviewPoint.x + 14,
            top: dragPreviewPoint.y + 12,
          }}
        >
          {draggedItem.type === 'folder' ? (
            <FolderIcon />
          ) : draggedItem.favicon ? (
            <img src={draggedItem.favicon} className="w-[16px] h-[16px] rounded-[4px]" alt="" />
          ) : (
            <BookmarkStar filled />
          )}
          <span className="truncate">{draggedItem.title}</span>
        </div>
      ) : null}
    </div>
  )
}
