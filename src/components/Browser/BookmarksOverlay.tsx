import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { BookmarkOverlayItem, BookmarkOverlayPayload } from './omniboxTypes'
import { useI18n } from '@/settings/browserPreferences'

export const BOOKMARKS_MENU_WIDTH = 260
export const BOOKMARKS_MENU_MAX_HEIGHT = 360

export function resolveBookmarksOverlayBounds(
  payload: BookmarkOverlayPayload,
  viewport: { width: number; height: number },
) {
  const viewportWidth = Math.max(viewport.width || 0, 1)
  const viewportHeight = Math.max(viewport.height || 0, 1)
  const width = Math.min(payload.rect.width || BOOKMARKS_MENU_WIDTH, BOOKMARKS_MENU_WIDTH)
  const height = Math.min(payload.rect.height || BOOKMARKS_MENU_MAX_HEIGHT, BOOKMARKS_MENU_MAX_HEIGHT)
  const x = Math.min(Math.max(payload.rect.x, 12), Math.max(viewportWidth - width - 12, 12))
  const y = Math.min(Math.max(payload.rect.y, 12), Math.max(viewportHeight - height - 12, 12))
  return { x, y, width, height }
}

type BookmarksOverlayProps = {
  payload: BookmarkOverlayPayload | null
  viewport?: { width: number; height: number }
  onClose: () => void
  contained?: boolean
}

type BookmarkDialogState =
  | {
      mode: 'rename-folder'
      item: BookmarkOverlayItem
      title: string
      folderId?: string | null
    }
  | {
      mode: 'add-bookmark'
      title: string
      url: string
      folderId?: string | null
    }
  | {
      mode: 'edit-bookmark'
      item: BookmarkOverlayItem
      title: string
      url: string
    }
  | {
      mode: 'add-folder'
      item?: BookmarkOverlayItem | null
      title: string
      folderId?: string | null
    }

function FolderIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M1.75 3.25C1.75 2.69772 2.19772 2.25 2.75 2.25H5.3C5.53209 2.25 5.757 2.33079 5.93594 2.47853L6.66406 3.07147C6.843 3.21921 7.06791 3.3 7.3 3.3H11.25C11.8023 3.3 12.25 3.74772 12.25 4.3V9.95C12.25 10.7784 11.5784 11.45 10.75 11.45H3.25C2.42157 11.45 1.75 10.7784 1.75 9.95V3.25Z" fill="#d7c27a"/>
      <path d="M1.75 4.85C1.75 4.29772 2.19772 3.85 2.75 3.85H11.25C11.8023 3.85 12.25 4.29772 12.25 4.85V9.95C12.25 10.7784 11.5784 11.45 10.75 11.45H3.25C2.42157 11.45 1.75 10.7784 1.75 9.95V4.85Z" fill="#f2d57b"/>
    </svg>
  )
}

export function BookmarksOverlay({ payload, viewport, onClose, contained = false }: BookmarksOverlayProps) {
  const { t } = useI18n()
  const [dialogState, setDialogState] = useState<BookmarkDialogState | null>(null)
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set())
  const [contextTarget, setContextTarget] = useState<{ item: BookmarkOverlayItem; x: number; y: number } | null>(null)
  const titleInputRef = useRef<HTMLInputElement | null>(null)
  const lastDialogKeyRef = useRef<string | null>(null)
  const isDialogComposingRef = useRef(false)
  const dialogCompositionEndTimeoutRef = useRef<number | null>(null)
  const dragInProgressRef = useRef(false)
  const pendingDragRef = useRef<{ id: string; startX: number; startY: number } | null>(null)

  useEffect(() => {
    setExpandedFolders(new Set())
  }, [payload])

  const contextTargetRef = useRef<typeof contextTarget>(contextTarget)
  contextTargetRef.current = contextTarget

  const toggleFolder = (folderId: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev)
      if (next.has(folderId)) {
        next.delete(folderId)
      } else {
        next.add(folderId)
      }
      return next
    })
  }

  useEffect(() => {
    if (!payload) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (contextTargetRef.current) {
          setContextTarget(null)
          return
        }
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose, payload])

  useEffect(() => {
    const handleMouseMove = (event: MouseEvent) => {
      const pending = pendingDragRef.current
      if (!pending || dragInProgressRef.current) return
      const deltaX = Math.abs(event.clientX - pending.startX)
      const deltaY = Math.abs(event.clientY - pending.startY)
      if (deltaX < 4 && deltaY < 4) return
      dragInProgressRef.current = true
      pendingDragRef.current = null
      window.browserAPI?.startBookmarkDrag(pending.id, { x: event.clientX, y: event.clientY })
      setDialogState(null)
      onClose()
    }

    const handleMouseUp = () => {
      pendingDragRef.current = null
    }

    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [onClose])

  useEffect(() => {
    if (!dialogState) return
    const dialogKey = `${dialogState.mode}:${
      dialogState.mode === 'add-folder' || dialogState.mode === 'add-bookmark'
        ? dialogState.folderId ?? 'root'
        : dialogState.item.id
    }`
    if (lastDialogKeyRef.current === dialogKey) return
    lastDialogKeyRef.current = dialogKey
    const timer = window.setTimeout(() => {
      titleInputRef.current?.focus()
      titleInputRef.current?.select()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [dialogState])

  useEffect(() => {
    if (!dialogState) {
      lastDialogKeyRef.current = null
    }
  }, [dialogState])

  useEffect(() => {
    return () => {
      if (dialogCompositionEndTimeoutRef.current !== null) {
        window.clearTimeout(dialogCompositionEndTimeoutRef.current)
      }
    }
  }, [])

  const menuStyle = useMemo<React.CSSProperties | undefined>(() => {
    if (!payload) return undefined
    const bounds = resolveBookmarksOverlayBounds(payload, {
      width: Math.max(Math.round(viewport?.width || 0), Math.round(window.innerWidth || 0), 1),
      height: Math.max(Math.round(viewport?.height || 0), Math.round(window.innerHeight || 0), 1),
    })
    return {
      position: 'absolute',
      left: contained ? bounds.x : bounds.x,
      top: contained ? bounds.y : bounds.y,
      width: bounds.width,
      maxHeight: bounds.height,
    }
  }, [contained, payload, viewport?.height, viewport?.width])

  if (!payload) return null

  const currentPage = payload.currentPage
  const canAddCurrentPage = Boolean(payload.canAddCurrentPage && currentPage?.url)
  const folderItems = payload.kind === 'folder' && payload.item?.type === 'folder' ? (payload.item.children ?? []) : []

  const openBookmark = (item: BookmarkOverlayItem, newTab = false) => {
    if (!item.url) return
    if (newTab) {
      window.browserAPI?.createTab(item.url)
    } else if (payload.activeTabId !== null && payload.activeTabId !== undefined) {
      window.browserAPI?.navigate(payload.activeTabId, item.url)
    } else {
      window.browserAPI?.createTab(item.url)
    }
    onClose()
  }

  const promptRenameFolder = (item: BookmarkOverlayItem) => {
    setDialogState({
      mode: 'rename-folder',
      item,
      title: item.title,
    })
  }

  const promptEditBookmark = (item: BookmarkOverlayItem) => {
    setDialogState({
      mode: 'edit-bookmark',
      item,
      title: item.title,
      url: item.url || '',
    })
  }

  const deleteItem = async (item: BookmarkOverlayItem) => {
    const confirmed = window.confirm(
      item.type === 'folder'
        ? t('bookmarksMenu.deleteConfirmFolder', { title: item.title })
        : t('bookmarksMenu.deleteConfirmBookmark', { title: item.title }),
    )
    if (!confirmed) return
    await window.browserAPI?.deleteBookmark(item.id)
    onClose()
  }

  const addCurrentPage = async (folderId: string | null = null) => {
    if (!currentPage?.url) return
    await window.browserAPI?.addBookmark({
      title: currentPage.title || currentPage.url,
      url: currentPage.url,
      favicon: currentPage.favicon,
      folderId,
    })
    onClose()
  }

  const addBookmark = (folderId: string | null = null) => {
    setDialogState({
      mode: 'add-bookmark',
      title: '',
      url: '',
      folderId,
    })
  }

  const addFolder = (folderId: string | null = null, item?: BookmarkOverlayItem | null) => {
    setDialogState({
      mode: 'add-folder',
      item: item ?? null,
      title: t('bookmarksMenu.newFolder'),
      folderId,
    })
  }

  const submitDialog = async () => {
    if (!dialogState) return
    const title = dialogState.title.trim()
    if (!title) return

    if (dialogState.mode === 'rename-folder') {
      if (title !== dialogState.item.title) {
        await window.browserAPI?.updateBookmark(dialogState.item.id, { title })
      }
      setDialogState(null)
      onClose()
      return
    }

    if (dialogState.mode === 'edit-bookmark') {
      const url = dialogState.url.trim()
      if (!url) return
      if (title !== dialogState.item.title || url !== (dialogState.item.url || '')) {
        await window.browserAPI?.updateBookmark(dialogState.item.id, { title, url })
      }
      setDialogState(null)
      onClose()
      return
    }

    if (dialogState.mode === 'add-bookmark') {
      const url = dialogState.url.trim()
      if (!url) return
      await window.browserAPI?.addBookmark({
        title,
        url,
        folderId: dialogState.folderId ?? null,
      })
      setDialogState(null)
      onClose()
      return
    }

    await window.browserAPI?.addBookmarkFolder({ title, folderId: dialogState.folderId ?? null })
    setDialogState(null)
    onClose()
  }

  const handleDialogCompositionStart = () => {
    if (dialogCompositionEndTimeoutRef.current !== null) {
      window.clearTimeout(dialogCompositionEndTimeoutRef.current)
      dialogCompositionEndTimeoutRef.current = null
    }
    isDialogComposingRef.current = true
  }

  const handleDialogCompositionEnd = () => {
    dialogCompositionEndTimeoutRef.current = window.setTimeout(() => {
      isDialogComposingRef.current = false
      dialogCompositionEndTimeoutRef.current = null
    }, 0)
  }

  const handleDialogInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || isDialogComposingRef.current || event.nativeEvent.keyCode === 229) {
      return
    }

    if (event.key === 'Enter') {
      event.preventDefault()
      void submitDialog()
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      setDialogState(null)
      onClose()
    }
  }

  const getContextActions = (targetItem: BookmarkOverlayItem | null | undefined) => {
    if (!targetItem) {
      return [
        { label: t('bookmarksMenu.addPage'), disabled: false, action: () => addBookmark(null) },
        { label: t('bookmarksMenu.addFolder'), disabled: false, action: () => addFolder(null, null) },
      ]
    }
    if (targetItem.type === 'folder') {
      return [
        {
          label: t('bookmarksMenu.openAll'),
          disabled: (targetItem.children ?? []).length === 0,
          action: () => {
            ;(targetItem.children ?? []).forEach((child) => {
              if (child.type === 'bookmark') openBookmark(child, true)
            })
          },
        },
        { label: t('bookmarksMenu.addCurrentPageToFolder'), disabled: !canAddCurrentPage, action: () => void addCurrentPage(targetItem.id) },
        { label: t('bookmarksMenu.addFolderToFolder'), disabled: false, action: () => addFolder(targetItem.id, targetItem) },
        { label: t('bookmarksMenu.renameFolder'), disabled: false, action: () => promptRenameFolder(targetItem) },
        { label: t('bookmarksMenu.deleteFolder'), disabled: false, action: () => void deleteItem(targetItem) },
      ]
    }
    return [
      { label: t('bookmarksMenu.open'), disabled: !targetItem.url, action: () => openBookmark(targetItem, false) },
      { label: t('bookmarksMenu.openInNewTab'), disabled: !targetItem.url, action: () => openBookmark(targetItem, true) },
      { label: t('bookmarksMenu.edit'), disabled: false, action: () => promptEditBookmark(targetItem) },
      { label: t('bookmarksMenu.delete'), disabled: false, action: () => void deleteItem(targetItem) },
    ]
  }

  const contextActions = payload.kind === 'folder'
    ? (contextTarget ? getContextActions(contextTarget.item) : [])
    : getContextActions(payload.item)

  const renderTreeItems = (items: BookmarkOverlayItem[], depth: number): React.ReactNode => {
    return items.map((item) => {
      const isExpanded = item.type === 'folder' && expandedFolders.has(item.id)
      const indent = depth * 16
      return (
        <React.Fragment key={item.id}>
          <button
            type="button"
            className="w-full h-[34px] rounded-[10px] flex items-center gap-2 text-left border-none bg-transparent transition-colors hover:bg-[var(--surface-soft)]"
            style={{ paddingLeft: 12 + indent, paddingRight: 12 }}
            onMouseDown={(event) => {
              if (event.button !== 0) return
              dragInProgressRef.current = false
              pendingDragRef.current = {
                id: item.id,
                startX: event.clientX,
                startY: event.clientY,
              }
            }}
            onClick={() => {
              if (dragInProgressRef.current) return
              if (item.type === 'folder') {
                toggleFolder(item.id)
                return
              }
              openBookmark(item)
            }}
            onContextMenu={(event) => {
              event.preventDefault()
              event.stopPropagation()
              setContextTarget({ item, x: event.clientX, y: event.clientY })
            }}
          >
            {item.type === 'folder' ? (
              <>
                <svg
                  className="shrink-0 text-[var(--text-soft)] transition-transform"
                  style={{ transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)' }}
                  width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"
                >
                  <path d="M3.5 1.5L7 5L3.5 8.5" />
                </svg>
                <FolderIcon />
              </>
            ) : item.favicon ? (
              <img src={item.favicon} className="w-[14px] h-[14px] rounded-[4px]" alt="" />
            ) : (
              <span className="w-[14px] h-[14px] rounded-[4px] bg-[rgba(245,180,0,0.18)]" />
            )}
            <span className="truncate text-[13px] text-[var(--text)]">{item.title}</span>
          </button>
          {isExpanded && item.children && item.children.length > 0 && renderTreeItems(item.children, depth + 1)}
          {isExpanded && item.children && item.children.length === 0 && (
            <div className="text-[12px] text-[var(--text-soft)]" style={{ paddingLeft: 12 + (depth + 1) * 16, paddingRight: 12, height: 30, display: 'flex', alignItems: 'center' }}>
              {t('bookmarksMenu.emptyFolder')}
            </div>
          )}
        </React.Fragment>
      )
    })
  }

  return (
    <div
      className={contained ? 'absolute inset-0 z-50' : 'fixed inset-0 z-50'}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          if (contextTarget) {
            setContextTarget(null)
            return
          }
          setDialogState(null)
          onClose()
        }
      }}
    >
      {!dialogState && (
        <>
          <div
            className="absolute isolate rounded-[16px] animate-zoom-in overflow-hidden border border-[color-mix(in_srgb,var(--surface-strong)_72%,white_10%)] bg-[color-mix(in_srgb,var(--surface)_94%,transparent_6%)] shadow-[0_18px_40px_rgba(15,23,42,0.18)] backdrop-blur-[22px]"
            style={menuStyle}
            onMouseDown={(event) => event.stopPropagation()}
          >
            {payload.kind === 'folder' ? (
              <div className="p-1 overflow-y-auto" style={{ maxHeight: BOOKMARKS_MENU_MAX_HEIGHT - 8 }}>
                {folderItems.length === 0 ? (
                  <div className="px-3 py-2 text-[12px] text-[var(--text-soft)]">{t('bookmarksMenu.emptyFolder')}</div>
                ) : (
                  renderTreeItems(folderItems, 0)
                )}
              </div>
            ) : (
              <div className="p-1">
                {contextActions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    disabled={action.disabled}
                    className="w-full h-[36px] px-3 rounded-[10px] text-left text-[13px] text-[var(--text)] border-none bg-transparent transition-colors hover:bg-[var(--surface-soft)] disabled:text-[var(--text-faint)] disabled:hover:bg-transparent"
                    onClick={() => action.action()}
                  >
                    {action.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {contextTarget && (
            <div
              className="fixed inset-0 z-[55]"
              onMouseDown={(event) => {
                event.stopPropagation()
                setContextTarget(null)
              }}
              onContextMenu={(event) => {
                event.preventDefault()
                setContextTarget(null)
              }}
            >
              <div
                className="absolute rounded-[12px] border border-[color-mix(in_srgb,var(--surface-strong)_72%,white_10%)] bg-[color-mix(in_srgb,var(--surface)_96%,transparent_4%)] shadow-[0_12px_32px_rgba(15,23,42,0.22)] backdrop-blur-[22px] p-1 min-w-[180px]"
                style={{ left: contextTarget.x, top: contextTarget.y }}
                onMouseDown={(event) => event.stopPropagation()}
              >
                {contextActions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    disabled={action.disabled}
                    className="w-full h-[34px] px-3 rounded-[8px] text-left text-[13px] text-[var(--text)] border-none bg-transparent transition-colors hover:bg-[var(--surface-soft)] disabled:text-[var(--text-faint)] disabled:hover:bg-transparent"
                    onClick={() => {
                      setContextTarget(null)
                      action.action()
                    }}
                  >
                    {action.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {dialogState && (
        <div
          className="absolute inset-0 z-[60] flex items-center justify-center"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setDialogState(null)
              onClose()
            }
          }}
        >
          <div
            className="w-[320px] rounded-[18px] border border-[color-mix(in_srgb,var(--surface-strong)_72%,white_10%)] bg-[var(--surface)] shadow-[0_20px_48px_rgba(15,23,42,0.18)] p-4"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="text-[15px] font-semibold text-[var(--text)]">
              {dialogState.mode === 'add-bookmark'
                ? t('bookmarksMenu.addDialog')
                : dialogState.mode === 'edit-bookmark'
                ? t('bookmarksMenu.editDialog')
                : dialogState.mode === 'rename-folder'
                  ? t('bookmarksMenu.renameDialog')
                  : t('bookmarksMenu.addFolderDialog')}
            </div>
            <div className="mt-3">
              <label className="mb-2 block text-[12px] font-medium text-[var(--text-soft)]">
                {t('bookmarksMenu.nameField')}
              </label>
              <input
                ref={titleInputRef}
                value={dialogState.title}
                spellCheck={false}
                onChange={(event) => {
                  const nextTitle = event.target.value
                  setDialogState((current) => current ? { ...current, title: nextTitle } : current)
                }}
                onCompositionStart={handleDialogCompositionStart}
                onCompositionEnd={handleDialogCompositionEnd}
                onKeyDown={handleDialogInputKeyDown}
                className="w-full h-[40px] px-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface-alt)] text-[14px] text-[var(--text)] outline-none focus:border-[rgba(32,93,234,0.5)]"
              />
            </div>
            {(dialogState.mode === 'edit-bookmark' || dialogState.mode === 'add-bookmark') && (
              <div className="mt-3">
                <label className="mb-2 block text-[12px] font-medium text-[var(--text-soft)]">
                  {t('bookmarksMenu.urlField')}
                </label>
                <input
                  value={dialogState.url}
                  spellCheck={false}
                  onChange={(event) => {
                    const nextUrl = event.target.value
                    setDialogState((current) => current && (current.mode === 'edit-bookmark' || current.mode === 'add-bookmark')
                      ? { ...current, url: nextUrl }
                      : current)
                  }}
                  onCompositionStart={handleDialogCompositionStart}
                  onCompositionEnd={handleDialogCompositionEnd}
                  onKeyDown={handleDialogInputKeyDown}
                  className="w-full h-[40px] px-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface-alt)] text-[14px] text-[var(--text)] outline-none focus:border-[rgba(32,93,234,0.5)]"
                />
              </div>
            )}
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                className="h-[36px] px-4 rounded-[10px] text-[13px] text-[var(--text-soft)] hover:bg-[rgba(15,23,42,0.06)]"
                onClick={() => {
                  setDialogState(null)
                  onClose()
                }}
              >
                {t('bookmarksMenu.cancel')}
              </button>
              <button
                type="button"
                className="h-[36px] px-4 rounded-[10px] bg-[rgba(32,93,234,0.12)] text-[13px] text-[rgba(32,93,234,1)] hover:bg-[rgba(32,93,234,0.18)]"
                onClick={() => void submitDialog()}
              >
                {t('bookmarksMenu.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
