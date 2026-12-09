import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  COPY,
  compactInlineText,
  formatElapsedDuration,
  getProcessElapsedSeconds,
  isInternalAgentText,
  mapHistorySummaries,
  mapSession,
  mergeStreamContent,
  processMessagesToStages,
  readFilesAsAttachments,
  type AgentCopy,
  type AgentMessage,
  type AgentModel,
  type AgentSession,
  type Attachment,
  type HistoryMessage,
  type ProcessStage,
  type ToolCallStage,
  type Surface,
} from './data'
import { renderAgentMarkdown } from './markdown'
import { groupModelsBySource, modelDisplayName, modelGroupTitle } from './modelGroups'
import { buildModelMenuEntries, MODEL_MENU_GAP, MODEL_SUBMENU_MIN_WIDTH, modelMenuSize, modelSubmenuTop, type ModelMenuEntry, type ModelSubmenuCategory } from './modelMenu'
import { buildModelTooltip, modelTrailingMark } from './modelInfo'
import { placeTooltip } from './tooltipPosition'
import { getResolvedTheme, resolveLanguage } from './theme'
import type { AgentPageContext, AgentSidebarResumeIntent } from '../../shared/agentPageContext'

const ACTIVE_VIEW_STORAGE_KEY = 'bret-agent-active-view'
const SCROLL_STORAGE_KEY = 'bret-agent-scroll-map'
const SELECTED_MODEL_STORAGE_KEY = 'bret-agent-selected-model-id'
const FULLPAGE_SIDEBAR_WIDTH_STORAGE_KEY = 'bret-agent-fullpage-sidebar-width'
const NEW_SESSION_KEY = '__new__'
const HISTORY_PAGE_SIZE = 30
const SESSION_ROLLOVER_TOKEN_THRESHOLD = 40_000
const FULLPAGE_SIDEBAR_MIN_WIDTH = 248
const FULLPAGE_SIDEBAR_MAX_WIDTH = 520
const COMPOSER_MIN_ROWS = 2
const COMPOSER_MAX_ROWS = 10
const AGENT_FAVICON_URL = new URL('./logo_pure.png', window.location.href).toString()

export function resizeComposerTextarea(textarea: HTMLTextAreaElement) {
  const view = textarea.ownerDocument.defaultView
  const style = view?.getComputedStyle(textarea)
  const lineHeight = Number.parseFloat(style?.lineHeight || '') || 24
  const padding = Number.parseFloat(style?.paddingTop || '') + Number.parseFloat(style?.paddingBottom || '') || 0
  const border = Number.parseFloat(style?.borderTopWidth || '') + Number.parseFloat(style?.borderBottomWidth || '') || 0
  const minScrollHeight = lineHeight * COMPOSER_MIN_ROWS + padding
  const maxScrollHeight = lineHeight * COMPOSER_MAX_ROWS + padding

  // Measure from the smallest possible box so a previous/sidebar-layout height
  // cannot become part of the next scrollHeight calculation.
  textarea.style.height = '0px'
  const contentHeight = textarea.scrollHeight
  const clampedScrollHeight = Math.min(Math.max(contentHeight, minScrollHeight), maxScrollHeight)
  const cssHeight = style?.boxSizing === 'border-box'
    ? clampedScrollHeight + border
    : clampedScrollHeight - padding

  textarea.style.height = `${cssHeight}px`
  textarea.style.overflowY = contentHeight > maxScrollHeight ? 'auto' : 'hidden'
}

type AgentSettings = {
  theme?: 'light' | 'dark' | 'system'
  resolvedTheme?: 'light' | 'dark'
  language?: 'en' | 'zh-CN' | 'system'
}

type AgentWindow = Window & typeof globalThis & {
  __BRET_SETTINGS__?: AgentSettings
}

type Draft = { text: string; attachments: Attachment[] }
type DialogState = { type: 'rename' | 'delete'; sessionId: string } | null
type TakeScreenshotPromptState = { requestId: string; dataUrl: string } | null
type Preview = { url: string; name: string } | null

const rootWindow = (window.parent && window.parent !== window ? window.parent : window) as AgentWindow
const runtimeWindow = window as AgentWindow
const agentApi = runtimeWindow.agentAPI || rootWindow.agentAPI || null
const browserApi = runtimeWindow.browserAPI || rootWindow.browserAPI || null

function Icon({ name, className = 'h-[22px] w-[22px]' }: { name: string; className?: string }) {
  const common = { className, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
  if (name === 'sidebar') return <svg {...common}><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 4v16"/><path d="M6.5 8.5h.01M6.5 12h.01M6.5 15.5h.01"/></svg>
  if (name === 'compose') return <svg {...common}><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>
  if (name === 'search') return <svg {...common}><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
  if (name === 'plus') return <svg {...common}><path d="M12 5v14M5 12h14"/></svg>
  if (name === 'send') return <svg {...common}><path d="M12 19V5M6 11l6-6 6 6"/></svg>
  if (name === 'stop') return <svg {...common} fill="currentColor" stroke="none"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>
  if (name === 'down') return <svg {...common}><path d="M12 5v14M6 13l6 6 6-6"/></svg>
  if (name === 'close') return <svg {...common}><path d="M18 6L6 18M6 6l12 12"/></svg>
  if (name === 'copy') return <svg {...common}><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
  if (name === 'check') return <svg {...common}><path d="M20 6L9 17l-5-5"/></svg>
  if (name === 'info') return <svg {...common}><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg>
  if (name === 'external') return <svg {...common}><path d="M14 5h5v5M10 14l9-9"/><path d="M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg>
  if (name === 'surface-main') return <svg {...common}><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 10h8M8 14h8"/></svg>
  if (name === 'surface-sidebar') return <svg {...common}><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M15 5v14M7.5 10h4M7.5 14h4"/></svg>
  if (name === 'gift') return <svg {...common}><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/></svg>
  if (name === 'coins') return <svg {...common}><circle cx="8" cy="8" r="5"/><path d="M18.1 10.4A5 5 0 1 1 10.4 18.1"/><path d="M7 6h1v4"/><path d="M16.7 13.9l.3.1v4"/></svg>
  if (name === 'app-window') return <svg {...common}><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18M7 6.5h.01M10.5 6.5h.01"/></svg>
  if (name === 'chevron-right') return <svg {...common}><path d="M9 6l6 6-6 6"/></svg>
  if (name === 'chevron-left') return <svg {...common}><path d="M15 6l-6 6 6 6"/></svg>
  if (name === 'vision') return <svg {...common}><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M20.5 15l-5.2-5.2a1 1 0 0 0-1.4 0L7 17"/></svg>
  return <svg {...common}><path d="M7 3.5h7l4.5 4.5V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5.5 20V5A1.5 1.5 0 0 1 7 3.5z"/><path d="M14 3.5V8h4.5M8.5 12h7M8.5 16h7"/></svg>
}

function SessionFavicon({ src, title, className = 'h-5 w-5' }: { src?: string; title?: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])
  return <img
    src={!failed && src ? src : AGENT_FAVICON_URL}
    className={`${className} shrink-0 rounded-[4px] object-contain`}
    alt=""
    title={title}
    onError={() => setFailed(true)}
  />
}

function mapResumeIntentAttachments(intent: AgentSidebarResumeIntent): Attachment[] {
  return intent.attachments.map((attachment, index) => ({
    id: attachment.id || `resume-attachment-${intent.intentId}-${index}`,
    name: attachment.name || `image-${index + 1}`,
    mimeType: attachment.mimeType || 'image/png',
    dataUrl: attachment.dataUrl,
  }))
}

function readJsonStorage<T>(storage: Storage, key: string, fallback: T): T {
  try {
    const raw = storage.getItem(key)
    return raw ? JSON.parse(raw) as T : fallback
  } catch {
    return fallback
  }
}

function formatCompactCount(value: number | null | undefined) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '--'
  const absolute = Math.abs(value)
  if (absolute < 1000) return Math.round(value).toString()
  const threshold = absolute >= 1_000_000 ? 1_000_000 : 1000
  const suffix = threshold === 1_000_000 ? 'M' : 'K'
  const scaled = value / threshold
  return `${scaled.toFixed(Math.abs(scaled) >= 10 ? 0 : 1).replace(/\.0$/, '')}${suffix}`
}

// A model is shown by one name only: the alias, falling back to the name and then to the id.
function modelLabel(model: AgentModel | null, copy: AgentCopy) {
  if (!model) return copy.auto
  return modelDisplayName(model)
}

function surfaceLabel(surface: Surface, copy: AgentCopy) {
  return surface === 'sidebar' ? copy.sidePanelLabel : copy.mainViewLabel
}

function isNewSessionMarker(message: AgentMessage, copy: AgentCopy) {
  return message.displayType === 'system' && compactInlineText(message.content) === compactInlineText(copy.newSessionLabel)
}

function formatJson(value: unknown, pretty = false) {
  try {
    return JSON.stringify(value, null, pretty ? 2 : undefined)
  } catch {
    return String(value)
  }
}

function parseMaybeJson(value: unknown) {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
}

function ToolStageCard({ stage, copy, now }: { stage: ToolCallStage; copy: AgentCopy; now: number }) {
  const [expanded, setExpanded] = useState(false)
  const active = !stage.completed
  const elapsedSeconds = stage.startedAt
    ? Math.max(0, Math.floor(((stage.completedAt || now) - stage.startedAt) / 1000))
    : 0
  const title = stage.delegatedAgent ? `${copy.delegateTo} ${stage.delegatedAgent}` : stage.functionName
  const status = stage.error
    ? copy.failed
    : active
      ? `${copy.runningTool} · ${formatElapsedDuration(elapsedSeconds, copy)}`
      : copy.completed
  return <div className={`overflow-hidden rounded-xl border ${active ? 'border-[var(--line-strong)] bg-[var(--panel-strong)] shadow-[inset_3px_0_0_var(--text-soft)]' : 'border-[var(--line)] bg-[var(--surface-soft)]'}`}>
    <button type="button" disabled={!stage.completed} className="flex w-full items-center gap-4 border-0 bg-transparent px-4 py-3 text-left" onClick={() => setExpanded((value) => !value)}>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <code className="shrink-0 text-xs font-medium">{title}</code>
          {!stage.delegatedAgent && <code className="min-w-0 flex-1 truncate text-[11px] text-[var(--text-faint)]">{formatJson(stage.arguments)}</code>}
        </span>
        <span className={`mt-1 block text-[11px] ${stage.error ? 'font-medium text-[var(--danger)]' : 'text-[var(--text-faint)]'}`}>{status}</span>
      </span>
      <span className="shrink-0 text-[var(--text-faint)]">{active ? <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent"/> : <span className={`inline-block transition-transform ${expanded ? 'rotate-90' : ''}`}>›</span>}</span>
    </button>
    {active && <div className="h-0.5 animate-pulse bg-[var(--text-soft)]"/>}
    {stage.completed && expanded && <pre className="m-0 max-h-72 overflow-auto border-t border-[var(--line)] bg-[var(--panel-strong)] px-4 py-3 text-[10px] leading-5 text-[var(--text-soft)]">{formatJson(stage.result, true)}</pre>}
  </div>
}

function ProcessTimeline({ stages, copy, now, resourceBaseUrl }: { stages: ProcessStage[]; copy: AgentCopy; now: number; resourceBaseUrl?: string }) {
  let delegatedAgent: string | undefined
  return <div className="space-y-4 pt-1">{stages.map((stage) => {
    if (stage.type === 'toolCall' && stage.delegatedAgent) delegatedAgent = stage.delegatedAgent
    const nested = Boolean(delegatedAgent && !(stage.type === 'toolCall' && stage.delegatedAgent))
    const finishesDelegation = nested && stage.type === 'agentResult'
    const content = stage.type === 'toolCall'
      ? <ToolStageCard stage={stage} copy={copy} now={now}/>
      : stage.type === 'agentResult'
        ? <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-4 py-3"><div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-[var(--text-faint)]">{stage.agentName || delegatedAgent ? `${stage.agentName || delegatedAgent} · ${copy.subAgentResult}` : copy.subAgentResult}</div><div className="agent-prose agent-process-prose" dangerouslySetInnerHTML={{ __html: renderAgentMarkdown(stage.text, resourceBaseUrl) }}/></div>
        : <div className="agent-prose agent-process-prose text-[var(--text-soft)]" dangerouslySetInnerHTML={{ __html: renderAgentMarkdown(stage.text, resourceBaseUrl) }}/>
    if (finishesDelegation) delegatedAgent = undefined
    return <div key={stage.id} className={nested ? 'ml-3 border-l border-[var(--line-strong)] pl-4' : ''}>{content}</div>
  })}</div>
}

function processFailureLabel(error: string | undefined, copy: AgentCopy) {
  const normalized = String(error || '').toLowerCase()
  if (normalized.includes('model_first_response_timeout')) return copy.modelResponseTimeout
  if (normalized.includes('task_execution_timeout')) return copy.taskExecutionTimeout
  if (normalized.includes('tool_loop_limit_exceeded')) return copy.toolLoopLimitExceeded
  return copy.failed
}

function ProcessView({ message, copy, now, resourceBaseUrl, onToggle }: { message: AgentMessage; copy: AgentCopy; now: number; resourceBaseUrl?: string; onToggle: (message: AgentMessage) => void }) {
  const process = message.process
  if (!process) return null
  const running = process.status === 'queued' || process.status === 'running'
  const elapsedSeconds = getProcessElapsedSeconds(process, now)
  const toolCount = process.stages.filter((stage) => stage.type === 'toolCall').length
  const subAgentResultCount = process.stages.filter((stage) => stage.type === 'agentResult').length
  const summary = [
    toolCount ? `${toolCount} ${copy.toolsCount}` : '',
    subAgentResultCount ? `${subAgentResultCount} ${copy.subAgentResults}` : '',
  ].filter(Boolean).join(' · ')
  const canToggle = process.loading || process.stages.length > 0 || (message.processMessageCount || 0) > 0
  const label = process.startedAt
    ? `${running ? copy.running : copy.processed} ${formatElapsedDuration(elapsedSeconds, copy)}${summary ? ` · ${summary}` : ''}`
    : copy.preparing
  return <section className="space-y-4 py-1">
    <div className="flex min-w-0 items-center gap-3">
      <button type="button" disabled={!canToggle} aria-expanded={process.expanded} className={`flex shrink-0 items-center gap-2 border-0 bg-transparent p-0 text-sm text-[var(--text-soft)] ${canToggle ? 'hover:text-[var(--text)]' : 'cursor-default'}`} onClick={() => onToggle(message)}>
        {running && <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent"/>}
        <span>{label}</span>
        {process.loading ? <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-r-transparent"/> : canToggle ? <span className={`inline-block transition-transform ${process.expanded ? 'rotate-90' : ''}`}>›</span> : null}
      </button>
      <span className="h-px min-w-0 flex-1 bg-[var(--line-strong)]"/>
    </div>
    {process.expanded && <ProcessTimeline stages={process.stages} copy={copy} now={now} resourceBaseUrl={resourceBaseUrl}/>}
    {process.error && <div className="rounded-xl border border-[var(--line)] bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger)]"><span className="font-medium">{process.status === 'error' ? processFailureLabel(process.error, copy) : copy.processLoadFailed}</span><details className="mt-1 text-xs"><summary className="cursor-pointer">{copy.technicalDetails}</summary><pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap">{process.error}</pre></details></div>}
  </section>
}

function MessageView({ message, copy, resourceBaseUrl, surface, onPreview, onLoadEarlier, onLoadProcess, onOpenLink, now }: {
  message: AgentMessage
  copy: AgentCopy
  resourceBaseUrl?: string
  surface: Surface
  onPreview: (preview: Preview) => void
  onLoadEarlier: () => void
  onLoadProcess: (message: AgentMessage) => void
  onOpenLink: (href: string) => void
  now: number
}) {
  const [copied, setCopied] = useState(false)
  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message.content)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
    } catch {}
  }
  if (message.displayType === 'process') {
    return <ProcessView message={message} copy={copy} now={now} resourceBaseUrl={resourceBaseUrl} onToggle={onLoadProcess}/>
  }
  if (message.displayType === 'history_more' || message.displayType === 'history_process') {
    const label = message.displayType === 'history_process' && message.processMessageCount
      ? `${message.content} (${message.processMessageCount})` : message.content
    return <div className="flex justify-center py-1"><button className="rounded-full border-0 bg-[var(--panel-strong)] px-3 py-2 text-xs text-[var(--text-soft)] hover:text-[var(--text)]" onClick={() => message.displayType === 'history_more' ? onLoadEarlier() : onLoadProcess(message)}>{label}</button></div>
  }
  if (message.displayType === 'reasoning' || message.displayType === 'tool_call') {
    const lines = message.content.split('\n').map((line) => line.trim()).filter(Boolean)
    const text = compactInlineText(message.displayType === 'tool_call' ? lines.at(-1) : message.content)
    if (!text) return null
    return <section className={`group flex items-center gap-2 py-1 text-[13px] text-[var(--text-faint)] ${surface === 'fullpage' ? 'w-full max-w-[1600px]' : 'max-w-[min(780px,100%)]'}`} title={message.content}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-60"/>
      <span className="truncate">{text}</span>
    </section>
  }
  if (message.displayType === 'system') {
    if (isNewSessionMarker(message, copy)) return <div className="my-3 flex items-center gap-3 text-xs text-[var(--text-faint)] before:h-px before:flex-1 before:bg-[var(--line)] after:h-px after:flex-1 after:bg-[var(--line)]">{message.content}</div>
    return <section className="mx-auto max-w-[780px] rounded-xl bg-[var(--surface-soft)] px-4 py-3 text-sm text-[var(--text-soft)]">{message.content}</section>
  }
  const isUser = message.displayType === 'user'
  const messageWidthClass = !isUser && surface === 'fullpage'
    ? 'w-full max-w-[1600px]'
    : 'max-w-[min(780px,92%)]'
  const visibleText = message.content.trim() || (message.hasImageAttachment ? copy.imageTitle : '')
  const html = isUser ? '' : renderAgentMarkdown(message.content, resourceBaseUrl)
  return <section className={`group flex w-full ${isUser ? 'justify-end' : 'justify-start'}`}>
    <div className={`flex items-end gap-1.5 ${messageWidthClass} ${isUser ? 'flex-row-reverse' : ''}`}>
      <div className={isUser ? 'rounded-[20px] rounded-br-md bg-[var(--user-bubble)] px-4 py-2.5 text-[15px]' : 'min-w-0 flex-1 px-1 py-2 text-[15px]'}>
        {isUser ? (visibleText && <p className="m-0 whitespace-pre-wrap break-words">{visibleText}</p>) : (
          <div className="agent-prose" onClick={(event) => {
            const image = (event.target as HTMLElement).closest('img') as HTMLImageElement | null
            if (image) {
              onPreview({ url: image.currentSrc || image.src, name: image.alt || copy.imageTitle })
              return
            }
            const anchor = (event.target as HTMLElement).closest('a[href]') as HTMLAnchorElement | null
            if (!anchor) return
            event.preventDefault()
            onOpenLink(anchor.href)
          }} dangerouslySetInnerHTML={{ __html: html }}/>
        )}
        {!!message.attachments?.length && <div className={`mt-2 grid gap-2 ${message.attachments.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {message.attachments.map((attachment, index) => <button key={attachment.id} className="overflow-hidden rounded-xl border border-[var(--line)] bg-transparent p-0" onClick={() => onPreview({ url: attachment.url, name: attachment.name || `图片 ${index + 1}` })}>
            <img src={attachment.url} alt={attachment.name || `图片 ${index + 1}`} className="max-h-64 w-full object-cover"/>
          </button>)}
        </div>}
      </div>
      {!!message.content.trim() && <button className="mb-1 grid h-7 w-7 shrink-0 place-items-center rounded-lg border-0 bg-transparent p-0 text-[var(--text-faint)] opacity-0 hover:bg-[var(--surface-hover)] hover:text-[var(--text)] group-hover:opacity-100" onClick={copyMessage} aria-label="复制消息"><Icon name={copied ? 'check' : 'copy'} className="h-4 w-4"/></button>}
    </div>
  </section>
}

// Muted mark on the right of a model in the model menu: a gift icon for benefit card models, the app name for
// app models, or the billing type for system models. At most one mark is shown per model.
function ModelTrailingMarkView({ model, copy }: { model: AgentModel; copy: AgentCopy }) {
  const mark = modelTrailingMark(model, copy)
  if (!mark) return null
  if (mark.kind === 'benefitCard') return <span className="shrink-0 text-[var(--text-faint)]" role="img" aria-label={copy.modelInfoBenefitCard}><Icon name="gift" className="h-3.5 w-3.5"/></span>
  return <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--surface-muted)] px-1.5 py-px text-[10px] font-medium leading-[1.3] text-[var(--text-faint)]">{mark.label}</span>
}

// Delay before a model tooltip appears, so moving the pointer across the rows does not flash tooltips.
const MODEL_TOOLTIP_DELAY_MS = 200

type ModelTooltipState = { text: string; rect: DOMRect }

// Tooltip of the model picker. The native `title` tooltip is unreliable in Electron WebContentsView surfaces and a
// CSS pseudo-element would be clipped by the scrolling menu, so it is drawn in a portal with fixed positioning.
// The first line is the title; the other lines are details.
function ModelHoverTooltip({ tip }: { tip: ModelTooltipState | null }) {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  useLayoutEffect(() => {
    const node = ref.current
    if (!tip || !node) {
      setPosition(null)
      return
    }
    const { width, height } = node.getBoundingClientRect()
    setPosition(placeTooltip(tip.rect, { width, height }, { width: window.innerWidth, height: window.innerHeight }))
  }, [tip])
  if (!tip) return null
  const [title, ...details] = tip.text.split('\n')
  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      className="pointer-events-none fixed z-[80] w-max max-w-[min(360px,calc(100vw-16px))] rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-xs leading-relaxed text-[var(--text-soft)] shadow-[var(--shadow-soft)]"
      style={{ top: position?.top ?? 0, left: position?.left ?? 0, visibility: position ? 'visible' : 'hidden' }}
    >
      <div className="break-words font-medium text-[var(--text)]">{title}</div>
      {details.map((line, index) => <div key={index} className="break-words">{line}</div>)}
    </div>,
    document.body,
  )
}

const MODEL_SUBMENU_ICONS: Record<ModelSubmenuCategory, string> = { 'pay-as-you-go': 'coins', 'benefit-card': 'gift', app: 'app-window' }
// Delay before a list opens beside the model menu, so moving the pointer across the rows does not flash it.
const MODEL_SUBMENU_HOVER_DELAY_MS = 120

// The buttons of one menu; the ones of a list that is open beside it belong to that list.
function menuButtons(menu: HTMLElement | null): HTMLButtonElement[] {
  return menu
    ? Array.from(menu.querySelectorAll<HTMLButtonElement>('button[role^="menuitem"]')).filter((button) => button.closest('[role="menu"]') === menu)
    : []
}

// The horizontal room the menus have: that of the nearest ancestor that clips them, or else the viewport.
function menuBounds(anchor: HTMLElement): { left: number; width: number } {
  for (let node = anchor.parentElement; node && node !== document.body; node = node.parentElement) {
    if (getComputedStyle(node).overflowX === 'visible') continue
    const rect = node.getBoundingClientRect()
    return { left: rect.left, width: rect.width }
  }
  return { left: 0, width: window.innerWidth }
}

function submenuButton(menu: HTMLElement | null, id: string) {
  return menuButtons(menu).find((button) => button.dataset.submenuId === id)
}

function moveMenuFocus(event: React.KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  const buttons = menuButtons(event.currentTarget)
  if (!buttons.length) return
  event.preventDefault()
  event.stopPropagation()
  const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
  const last = buttons.length - 1
  const next = event.key === 'Home' ? 0
    : event.key === 'End' ? last
    : event.key === 'ArrowUp' ? (current <= 0 ? last : current - 1)
    : (current + 1) % buttons.length
  buttons[next].focus()
}

const MODEL_MENU_PANEL_CLASS = 'rounded-[26px] border border-[var(--line)] bg-[var(--panel-strong)] shadow-[var(--shadow)]'
const MODEL_MENU_ROW_BASE_CLASS = 'flex h-10 w-full items-center gap-2.5 rounded-lg border-0 text-left outline-none transition'
const MODEL_MENU_ROW_CLASS = `${MODEL_MENU_ROW_BASE_CLASS} px-4`
// Rows of a second-level list are tighter so that the names get the room.
const MODEL_MENU_NESTED_ROW_CLASS = `${MODEL_MENU_ROW_BASE_CLASS} px-3`

function ModelPicker({ models, selectedModelId, actualModelId, totalTokens, alwaysShowUsage, loading, error, copy, onSelect, onReload }: {
  models: AgentModel[]
  selectedModelId: string | null
  actualModelId: string | null
  totalTokens: number | null
  alwaysShowUsage?: boolean
  loading: boolean
  error: string | null
  copy: AgentCopy
  onSelect: (id: string | null) => void
  onReload: () => void | Promise<void>
}) {
  const [open, setOpen] = useState(false)
  // The second-level list that is open; `hover` tells the pointer opened it, which the compact layout ignores.
  const [submenu, setSubmenu] = useState<{ id: string; hover: boolean } | null>(null)
  const [size, setSize] = useState<ReturnType<typeof modelMenuSize>>()
  const [sideTop, setSideTop] = useState<number>()
  const ref = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popupsRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const sideRef = useRef<HTMLDivElement>(null)
  const hoverTimerRef = useRef<number | undefined>(undefined)
  const primaryScrollRef = useRef(0)
  const previousCompactRef = useRef<string | undefined>(undefined)
  const cancelHover = () => {
    window.clearTimeout(hoverTimerRef.current)
    hoverTimerRef.current = undefined
  }
  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (ref.current?.contains(event.target as Node)) return
      cancelHover()
      setSubmenu(null)
      setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      cancelHover()
    }
  }, [])
  const [tip, setTip] = useState<ModelTooltipState | null>(null)
  const tipTimerRef = useRef<number | undefined>(undefined)
  // Identifies what the visible (or pending) tooltip is for, so repeated hover events do not restart it.
  const tipKeyRef = useRef<string | null>(null)
  const hideTip = () => {
    window.clearTimeout(tipTimerRef.current)
    tipKeyRef.current = null
    setTip(null)
  }
  const scheduleTip = (key: string, anchor: HTMLElement, text: string) => {
    if (tipKeyRef.current === key) return
    window.clearTimeout(tipTimerRef.current)
    tipKeyRef.current = key
    setTip(null)
    tipTimerRef.current = window.setTimeout(() => setTip({ text, rect: anchor.getBoundingClientRect() }), MODEL_TOOLTIP_DELAY_MS)
  }
  // The context window size on the right of a row has its own tooltip; everything else on the row shows the model info.
  const showModelTip = (model: AgentModel, row: HTMLElement, target: EventTarget | null) => {
    const contextWindowAnchor = target instanceof Element ? target.closest<HTMLElement>('[data-context-window]') : null
    if (contextWindowAnchor && model.contextWindowSize) {
      scheduleTip(`${model.id}:context-window`, contextWindowAnchor, `${copy.contextWindow}: ${model.contextWindowSize.toLocaleString()}`)
    } else {
      scheduleTip(model.id, row, buildModelTooltip(model, copy))
    }
  }
  useEffect(() => { if (!open) hideTip() }, [open])
  useEffect(() => () => window.clearTimeout(tipTimerRef.current), [])
  const selected = models.find((model) => model.id === selectedModelId) || null
  const actual = models.find((model) => model.id === actualModelId) || null
  const shown = selected || actual
  const contextWindow = shown?.contextWindowSize
  const usage = contextWindow
    ? `${totalTokens === null ? '--' : Math.max(0, Math.min(999, totalTokens / contextWindow * 100)).toFixed(0)}% · ${formatCompactCount(totalTokens)}/${formatCompactCount(contextWindow).toLowerCase()}`
    : '--% · --/--'
  const sections = useMemo(() => groupModelsBySource(models).map((group) => ({
    key: group.key,
    label: modelGroupTitle(group, copy),
    entries: buildModelMenuEntries(group.models, copy),
  })), [models, copy])
  const branches = useMemo(() => sections.flatMap((section) => section.entries.filter((entry) => entry.kind === 'submenu')), [sections])
  const hasSubmenus = branches.length > 0
  const sideWidth = size?.submenuWidth
  const branch = branches.find((entry) => entry.id === submenu?.id)
  // Wide: the list opens beside the menu. Narrow: it takes the place of the menu, behind a back button.
  const side = sideWidth ? branch : undefined
  const compact = !sideWidth && !submenu?.hover ? branch : undefined
  const sideId = side?.id
  const compactId = compact?.id
  const sideMenuId = useId()

  const closeMenu = (restoreFocus = false) => {
    cancelHover()
    setSubmenu(null)
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus()
  }
  const openMenu = (focus?: 'first' | 'last') => {
    if (open) return
    hideTip()
    setOpen(true)
    void onReload()
    if (focus) requestAnimationFrame(() => {
      const buttons = menuButtons(menuRef.current)
      ;(focus === 'last' ? buttons.at(-1) : buttons[0])?.focus()
    })
  }
  const openSubmenu = (id: string, focus: boolean) => {
    cancelHover()
    hideTip()
    primaryScrollRef.current = scrollRef.current?.scrollTop ?? 0
    setSubmenu({ id, hover: false })
    if (sideWidth && focus) requestAnimationFrame(() => {
      const buttons = menuButtons(sideRef.current)
      ;(buttons.find((button) => button.getAttribute('aria-checked') === 'true') ?? buttons[0])?.focus()
    })
  }
  // Without an id the pointer is on a plain row, which closes the list beside the menu.
  const scheduleHover = (id?: string) => {
    cancelHover()
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = undefined
      setSubmenu((current) => !id ? null : current?.id === id ? current : { id, hover: true })
    }, MODEL_SUBMENU_HOVER_DELAY_MS)
  }
  const returnToList = () => {
    cancelHover()
    setSubmenu(null)
    if (sideId) submenuButton(menuRef.current, sideId)?.focus({ preventScroll: true })
  }
  const choose = (id: string | null) => {
    onSelect(id)
    closeMenu(true)
  }
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!open || !['Escape', 'ArrowLeft'].includes(event.key)) return
    const inList = Boolean(compact) || Boolean(sideRef.current?.contains(event.target as Node))
    if (event.key === 'ArrowLeft' && !inList) return
    event.preventDefault()
    event.stopPropagation()
    if (compact || side) returnToList()
    else closeMenu(true)
  }

  // The menus fill the room of the area that clips them, starting at the picker.
  useLayoutEffect(() => {
    const anchor = ref.current
    if (!open || !anchor) return
    const update = () => {
      const bounds = menuBounds(anchor)
      const next = modelMenuSize(anchor.getBoundingClientRect().left - bounds.left, bounds.width, hasSubmenus)
      setSize((current) => current?.width === next.width && current.offset === next.offset && current.submenuWidth === next.submenuWidth ? current : next)
    }
    update()
    window.addEventListener('resize', update)
    const observer = new ResizeObserver(update)
    observer.observe(anchor)
    return () => {
      window.removeEventListener('resize', update)
      observer.disconnect()
    }
  }, [open, hasSubmenus])
  // A list opened by the pointer only exists beside the menu; it is dropped when the layout turns compact.
  useLayoutEffect(() => {
    if (sideWidth) return
    cancelHover()
    setSubmenu((current) => current?.hover ? null : current)
  }, [sideWidth])
  // Entering a list in the compact layout starts at its top; leaving it restores the menu where it was.
  useLayoutEffect(() => {
    const previous = previousCompactRef.current
    previousCompactRef.current = compactId
    const menu = menuRef.current
    const scroll = scrollRef.current
    if (!open || !menu || !scroll) return
    if (compactId) {
      scroll.scrollTop = 0
      menuButtons(menu)[0]?.focus({ preventScroll: true })
    } else if (previous) {
      scroll.scrollTop = primaryScrollRef.current
      ;(submenuButton(menu, previous) ?? menuButtons(menu)[0])?.focus({ preventScroll: true })
    }
  }, [open, compactId])
  // The list beside the menu lines up with its entry and stays above the bottom of the menu.
  useLayoutEffect(() => {
    const popups = popupsRef.current
    const menu = menuRef.current
    const scroll = scrollRef.current
    const secondary = sideRef.current
    const entry = sideId ? submenuButton(menu, sideId) : undefined
    if (!popups || !menu || !scroll || !secondary || !entry) return
    const position = () => {
      const list = menu.getBoundingClientRect()
      const row = entry.getBoundingClientRect()
      if (row.bottom <= list.top || row.top >= list.bottom) {
        setSubmenu(null)
        return
      }
      const top = modelSubmenuTop(row.top, secondary.getBoundingClientRect().height, { top: 0, bottom: list.bottom }) - popups.getBoundingClientRect().top
      setSideTop((current) => current === top ? current : top)
    }
    position()
    scroll.addEventListener('scroll', position)
    window.addEventListener('resize', position)
    const observer = new ResizeObserver(position)
    observer.observe(menu)
    observer.observe(secondary)
    return () => {
      scroll.removeEventListener('scroll', position)
      window.removeEventListener('resize', position)
      observer.disconnect()
    }
  }, [sideId, sideWidth])

  const renderModel = (model: AgentModel, nested = false) => {
    const active = selectedModelId === model.id
    return <button key={model.id} type="button" role="menuitemradio" aria-checked={active} tabIndex={-1} onMouseOver={(event) => showModelTip(model, event.currentTarget, event.target)} onMouseLeave={hideTip} onFocus={(event) => showModelTip(model, event.currentTarget, null)} onBlur={hideTip} onMouseEnter={sideWidth && !nested ? () => scheduleHover() : undefined} className={`${nested ? MODEL_MENU_NESTED_ROW_CLASS : MODEL_MENU_ROW_CLASS} ${active ? 'bg-[var(--surface-muted)]' : 'bg-transparent hover:bg-[var(--surface-hover)] focus-visible:bg-[var(--surface-hover)]'}`} onClick={() => choose(model.id)}>
      <Icon name={model.isVisionLanguage ? 'vision' : 'text'} className="h-[18px] w-[18px] shrink-0 text-[var(--text-faint)]"/><span className="min-w-0 flex-1 truncate text-sm">{modelLabel(model, copy)}</span>{!nested && <ModelTrailingMarkView model={model} copy={copy}/>}<span className="grid h-4 w-4 shrink-0 place-items-center">{active && <Icon name="check" className="h-4 w-4 text-[var(--text-soft)]"/>}</span><span className={`${nested ? 'w-14' : 'w-24'} shrink-0 text-right text-xs tabular-nums text-[var(--text-faint)]`} data-context-window="">{formatCompactCount(model.contextWindowSize)}</span>
    </button>
  }
  const renderAuto = () => {
    const active = selectedModelId === null
    return <button key="__auto__" type="button" role="menuitemradio" aria-checked={active} tabIndex={-1} onMouseEnter={sideWidth ? () => scheduleHover() : undefined} className={`${MODEL_MENU_ROW_CLASS} ${active ? 'bg-[var(--surface-muted)]' : 'bg-transparent hover:bg-[var(--surface-hover)] focus-visible:bg-[var(--surface-hover)]'}`} onClick={() => choose(null)}>
      <Icon name="text" className="h-[18px] w-[18px] shrink-0 text-[var(--text-faint)]"/><span className="min-w-0 flex-1 truncate text-sm">{copy.auto}</span><span className="grid h-4 w-4 shrink-0 place-items-center">{active && <Icon name="check" className="h-4 w-4 text-[var(--text-soft)]"/>}</span><span className="w-24 shrink-0"/>
    </button>
  }
  // The entry label keeps its own room; the current choice only takes what is left, and the chevron slot never moves.
  const renderEntry = (entry: Extract<ModelMenuEntry, { kind: 'submenu' }>) => {
    const current = entry.models.find((model) => model.id === selectedModelId)
    const expanded = sideId === entry.id
    const currentLabel = current && modelLabel(current, copy)
    return <button key={entry.id} type="button" role="menuitem" tabIndex={-1} data-submenu-id={entry.id} aria-haspopup="menu" aria-expanded={expanded} aria-controls={expanded ? sideMenuId : undefined} aria-label={currentLabel ? `${entry.label} · ${currentLabel}` : entry.label} onMouseOver={(event) => { if (entry.title) scheduleTip(`submenu:${entry.id}`, event.currentTarget, entry.title) }} onMouseLeave={hideTip} onMouseEnter={sideWidth ? () => scheduleHover(entry.id) : undefined} className={`${MODEL_MENU_ROW_CLASS} ${expanded ? 'bg-[var(--surface-muted)]' : 'bg-transparent hover:bg-[var(--surface-hover)] focus-visible:bg-[var(--surface-hover)]'}`} onClick={(event) => openSubmenu(entry.id, event.detail === 0)} onKeyDown={(event) => {
      if (event.key !== 'ArrowRight') return
      event.preventDefault()
      openSubmenu(entry.id, true)
    }}>
      <Icon name={MODEL_SUBMENU_ICONS[entry.category]} className="h-[18px] w-[18px] shrink-0 text-[var(--text-faint)]"/><span className={`min-w-0 truncate text-sm ${currentLabel ? '' : 'flex-1'}`}>{entry.label}</span>{currentLabel && <span className="min-w-0 flex-1 truncate text-right text-xs text-[var(--text-faint)]">{currentLabel}</span>}<span className="grid h-4 w-4 shrink-0 place-items-center">{current && <Icon name="check" className="h-4 w-4 text-[var(--text-soft)]"/>}</span><span className="flex w-24 shrink-0 justify-end text-[var(--text-faint)]"><Icon name="chevron-right" className="h-4 w-4"/></span>
    </button>
  }
  return <div ref={ref} className="relative flex min-w-0 items-center gap-2" onKeyDown={handleKeyDown}>
    <button ref={triggerRef} type="button" className="flex h-9 min-w-0 max-w-52 items-center gap-2 rounded-md border-0 bg-transparent px-1.5 py-1 text-left text-[var(--text-soft)] transition hover:bg-[var(--surface-hover)] hover:text-[var(--text)]" aria-haspopup="menu" aria-expanded={open} onMouseEnter={(event) => { if (!open) scheduleTip('selector', event.currentTarget, modelLabel(shown, copy)) }} onMouseLeave={hideTip} onClick={(event) => { hideTip(); if (open) closeMenu(); else openMenu(event.detail === 0 ? 'first' : undefined) }} onKeyDown={(event) => {
      if (open || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
      event.preventDefault()
      openMenu(event.key === 'ArrowUp' ? 'last' : 'first')
    }}>
      <Icon name={shown?.isVisionLanguage ? 'vision' : 'text'} className="h-[18px] w-[18px] shrink-0 text-[var(--text-faint)]"/>
      <span className="min-w-0 flex-1 truncate text-sm">{loading && !models.length ? copy.connectingModels : modelLabel(shown, copy)}</span>
      <span className="shrink-0 text-[10px] text-[var(--text-faint)]">▾</span>
    </button>
    <span className={`${alwaysShowUsage ? 'inline' : 'hidden sm:inline'} shrink-0 whitespace-nowrap text-sm text-[var(--text-faint)]`}>{usage}</span>
    {open && <div ref={popupsRef} className="absolute bottom-[calc(100%+12px)] left-0 z-40" style={{ width: size?.width ?? 'min(660px, calc(100vw - 48px))', left: size?.offset ?? 0 }}>
      <div ref={menuRef} role="menu" aria-label={compact?.label ?? copy.models} className={`flex max-h-[min(620px,70vh)] w-full flex-col overflow-hidden ${MODEL_MENU_PANEL_CLASS}`} onKeyDown={moveMenuFocus}>
        {compact && <div className="flex shrink-0 items-center gap-2 border-b border-[var(--line)] px-4 py-2.5">
          <button type="button" role="menuitem" tabIndex={-1} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border-0 bg-transparent p-0 text-[var(--text-soft)] outline-none transition hover:bg-[var(--surface-hover)] hover:text-[var(--text)] focus-visible:bg-[var(--surface-hover)]" aria-label={copy.modelMenuBack} title={copy.modelMenuBack} onClick={returnToList}><Icon name="chevron-left" className="h-[18px] w-[18px]"/></button>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold" title={compact.label}>{compact.label}</span>
        </div>}
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-4" onScroll={hideTip}>
          {compact ? <div className="space-y-0.5">{compact.models.map((model) => renderModel(model, true))}</div> : <>
            {loading && !models.length && <div className="px-4 py-3 text-sm text-[var(--text-faint)]">{copy.connectingModels}</div>}
            {error && <div className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger)]"><span className="min-w-0 truncate" title={error}>{copy.modelsLoadFailed}</span><button type="button" className="shrink-0 rounded-lg border border-current bg-transparent px-2 py-1 text-xs" onClick={() => void onReload()}>{copy.retry}</button></div>}
            {!loading && !error && !models.length && <div className="px-4 pb-3 text-sm text-[var(--text-faint)]">{copy.noModelsAvailable}</div>}
            <section className="mb-3 last:mb-0"><div className="space-y-0.5">{renderAuto()}</div></section>
            {sections.map((section) => <section key={section.key} className="mb-3 last:mb-0" role="group" aria-label={section.label}>
              <div className="px-4 pb-2 pt-2 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-faint)]">{section.label}</div>
              <div className="space-y-0.5">{section.entries.map((entry) => entry.kind === 'model' ? renderModel(entry.model) : renderEntry(entry))}</div>
            </section>)}
          </>}
        </div>
      </div>
      {side && <div ref={sideRef} id={sideMenuId} role="menu" aria-label={side.label} className={`absolute z-[41] max-h-[min(620px,70vh)] overflow-y-auto px-2 py-3 ${MODEL_MENU_PANEL_CLASS}`} style={{ left: `calc(100% + ${MODEL_MENU_GAP}px)`, top: sideTop, width: 'max-content', minWidth: Math.min(MODEL_SUBMENU_MIN_WIDTH, sideWidth ?? MODEL_SUBMENU_MIN_WIDTH), maxWidth: sideWidth, visibility: sideTop === undefined ? 'hidden' : undefined }} onKeyDown={moveMenuFocus} onMouseEnter={cancelHover} onScroll={hideTip}>
        <div className="truncate px-3 pb-2 pt-2 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-faint)]" title={side.title ?? side.label}>{side.label}</div>
        <div className="space-y-0.5">{side.models.map((model) => renderModel(model, true))}</div>
      </div>}
    </div>}
    <ModelHoverTooltip tip={tip}/>
  </div>
}

export default function AgentApp() {
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  const surface: Surface = params.get('surface') === 'sidebar' ? 'sidebar' : 'fullpage'
  const [settings, setSettings] = useState<AgentSettings>(() => ({ ...(rootWindow.__BRET_SETTINGS__ || runtimeWindow.__BRET_SETTINGS__ || {}) }))
  const [systemDark, setSystemDark] = useState(() => settings.resolvedTheme
    ? settings.resolvedTheme === 'dark'
    : matchMedia('(prefers-color-scheme: dark)').matches)
  const language = resolveLanguage(settings.language)
  const copy = COPY[language]
  const savedView = useMemo(() => readJsonStorage(sessionStorage, ACTIVE_VIEW_STORAGE_KEY, { activeSessionId: null as string | null, isDraftSessionView: false }), [])
  const [sessions, setSessions] = useState<AgentSession[]>([])
  const [activeSessionId, setActiveSessionId] = useState<string | null>(savedView.activeSessionId)
  const [isDraftSessionView, setIsDraftSessionView] = useState(savedView.isDraftSessionView)
  const [messages, setMessages] = useState<AgentMessage[]>([])
  const [models, setModels] = useState<AgentModel[]>([])
  const [modelsLoading, setModelsLoading] = useState(true)
  const [modelsError, setModelsError] = useState<string | null>(null)
  const [selectedModelId, setSelectedModelIdState] = useState<string | null>(() => localStorage.getItem(SELECTED_MODEL_STORAGE_KEY))
  const [actualModelId, setActualModelId] = useState<string | null>(null)
  const [lastUsageTotalTokens, setLastUsageTotalTokens] = useState<number | null>(null)
  const [composer, setComposer] = useState('')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [sessionExpired, setSessionExpired] = useState(false)
  const [historyPage, setHistoryPage] = useState(0)
  const [historyHasMore, setHistoryHasMore] = useState(false)
  const [showScrollButton, setShowScrollButton] = useState(false)
  const [sidebarHidden, setSidebarHidden] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [pageContext, setPageContext] = useState<AgentPageContext | null>(null)
  const [resumeIntent, setResumeIntent] = useState<AgentSidebarResumeIntent | null>(null)
  const [isNarrow, setIsNarrow] = useState(false)
  const [sidebarWidth, setSidebarWidth] = useState(() => Math.max(FULLPAGE_SIDEBAR_MIN_WIDTH, Math.min(FULLPAGE_SIDEBAR_MAX_WIDTH, Number(localStorage.getItem(FULLPAGE_SIDEBAR_WIDTH_STORAGE_KEY)) || 318)))
  const [preview, setPreview] = useState<Preview>(null)
  const [contextMenu, setContextMenu] = useState<{ sessionId: string; x: number; y: number } | null>(null)
  const [dialog, setDialog] = useState<DialogState>(null)
  const [dialogValue, setDialogValue] = useState('')
  const [takeScreenshotPrompt, setTakeScreenshotPrompt] = useState<TakeScreenshotPromptState>(null)
  const mainBodyRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const messagesRef = useRef(messages)
  const sessionsRef = useRef(sessions)
  const activeSessionIdRef = useRef(activeSessionId)
  const lastUsageTotalTokensRef = useRef(lastUsageTotalTokens)
  const isDraftSessionViewRef = useRef(isDraftSessionView)
  const composerRef = useRef(composer)
  const attachmentsRef = useRef(attachments)
  const draftsRef = useRef<Record<string, Draft>>({ [NEW_SESSION_KEY]: { text: '', attachments: [] } })
  const streamCleanupRef = useRef<null | (() => void)>(null)
  const activeRunIdRef = useRef<string | null>(null)
  const historyTokenRef = useRef(0)
  const shouldStickToBottomRef = useRef(true)
  const pageContextRef = useRef<AgentPageContext | null>(pageContext)
  const composingRef = useRef(false)
  const manualDraftRef = useRef(false)
  const manualDraftByTabIdRef = useRef(new Map<number, boolean>())
  const sidebarWasOpenRef = useRef(false)
  const lastResolvedTabIdRef = useRef<number | null>(null)
  const lastPageTabIdRef = useRef<number | null>(null)
  const processingResumeIntentRef = useRef<string | null>(null)
  const consumedResumeIntentIdsRef = useRef(new Set<string>())
  const resumeIntentRef = useRef<AgentSidebarResumeIntent | null>(resumeIntent)
  const takeScreenshotPromptRef = useRef<TakeScreenshotPromptState>(null)
  const skipSidebarHandoffOnceRef = useRef(Boolean(params.get('prompt')?.trim() && params.get('autoSend') !== '0'))

  const updateMessages = (update: AgentMessage[] | ((current: AgentMessage[]) => AgentMessage[])) => {
    setMessages((current) => {
      const next = typeof update === 'function' ? update(current) : update
      messagesRef.current = next
      return next
    })
  }
  const updateSessions = (update: AgentSession[] | ((current: AgentSession[]) => AgentSession[])) => {
    setSessions((current) => {
      const next = typeof update === 'function' ? update(current) : update
      sessionsRef.current = next
      return next
    })
  }
  const updateLastUsageTotalTokens = (totalTokens: number | null) => {
    lastUsageTotalTokensRef.current = totalTokens
    setLastUsageTotalTokens(totalTokens)
  }
  const updateSessionMessageTime = (sessionId: string, timestamp: number) => {
    updateSessions((current) => current.map((session) => session.id === sessionId
      ? { ...session, updatedAt: Math.max(session.updatedAt, timestamp) }
      : session).sort((a, b) => b.updatedAt - a.updatedAt))
  }
  const restoreResumeIntentDraft = (intent: AgentSidebarResumeIntent) => {
    const intentAttachments = mapResumeIntentAttachments(intent)
    setComposer(intent.message)
    composerRef.current = intent.message
    setAttachments(intentAttachments)
    attachmentsRef.current = intentAttachments
    draftsRef.current[intent.sessionId] = { text: intent.message, attachments: intentAttachments }
  }
  const updateDraftSessionView = (value: boolean) => {
    isDraftSessionViewRef.current = value
    setIsDraftSessionView(value)
  }

  useEffect(() => { activeSessionIdRef.current = activeSessionId }, [activeSessionId])
  useEffect(() => { composerRef.current = composer }, [composer])
  useEffect(() => { attachmentsRef.current = attachments }, [attachments])
  useEffect(() => { takeScreenshotPromptRef.current = takeScreenshotPrompt }, [takeScreenshotPrompt])
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const handleChange = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])
  useEffect(() => {
    const theme = getResolvedTheme(settings.theme, localStorage.getItem('bret-resolved-theme'), systemDark)
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
    document.documentElement.lang = language
    localStorage.setItem('bret-resolved-theme', theme)
  }, [settings.theme, systemDark, language])
  useEffect(() => {
    const handleSettings = (event: Event) => {
      const nextSettings = ((event as CustomEvent).detail || {}) as AgentSettings
      setSettings((current) => ({ ...current, ...nextSettings }))
      if (nextSettings.resolvedTheme) setSystemDark(nextSettings.resolvedTheme === 'dark')
    }
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== runtimeWindow.location.origin || !event.data) return
      if (event.data.type === 'bret:sidebar-context:update') {
        if (surface === 'sidebar') {
          const nextPageContext = event.data.pageContext && typeof event.data.pageContext === 'object'
            ? event.data.pageContext as AgentPageContext
            : null
          const previousPageContext = pageContextRef.current
          if (previousPageContext?.tabId !== nextPageContext?.tabId) {
            if (typeof previousPageContext?.tabId === 'number') {
              manualDraftByTabIdRef.current.set(previousPageContext.tabId, manualDraftRef.current)
            }
            const draftKey = activeSessionIdRef.current || `${NEW_SESSION_KEY}:sidebar:${previousPageContext?.tabId ?? 'default'}`
            draftsRef.current[draftKey] = { text: composerRef.current, attachments: attachmentsRef.current.map((item) => ({ ...item })) }
            const node = mainBodyRef.current
            if (node) {
              const scrollMap = readJsonStorage(sessionStorage, SCROLL_STORAGE_KEY, {} as Record<string, number>)
              scrollMap[draftKey] = node.scrollTop
              sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(scrollMap))
            }
            manualDraftRef.current = typeof nextPageContext?.tabId === 'number'
              ? manualDraftByTabIdRef.current.get(nextPageContext.tabId) === true
              : false
          }
          pageContextRef.current = nextPageContext
          setSidebarOpen(Boolean(event.data.open))
          setPageContext(nextPageContext)
        }
        return
      }
      if (event.data.type === 'bret:sidebar-resume') {
        const intent = event.data.intent as AgentSidebarResumeIntent | undefined
        if (surface === 'sidebar' && intent?.intentId && !consumedResumeIntentIdsRef.current.has(intent.intentId) && resumeIntentRef.current?.intentId !== intent.intentId) {
          restoreResumeIntentDraft(intent)
          resumeIntentRef.current = intent
          setResumeIntent(intent)
        }
        return
      }
      if (event.data.type !== 'bret:sidebar-settings:update' && event.data.type !== 'bret:sidebar-theme:update') return
      setSettings((current) => ({ ...current, ...(event.data.theme ? { theme: event.data.theme } : {}), ...(event.data.language ? { language: event.data.language } : {}) }))
    }
    runtimeWindow.addEventListener('bret:settings:update', handleSettings)
    runtimeWindow.addEventListener('message', handleMessage)
    if (rootWindow !== runtimeWindow) rootWindow.addEventListener('bret:settings:update', handleSettings)
    return () => {
      runtimeWindow.removeEventListener('bret:settings:update', handleSettings)
      runtimeWindow.removeEventListener('message', handleMessage)
      if (rootWindow !== runtimeWindow) rootWindow.removeEventListener('bret:settings:update', handleSettings)
    }
  }, [])
  useEffect(() => {
    const resize = () => setIsNarrow(window.innerWidth <= (surface === 'sidebar' ? 760 : 560))
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [surface])
  useEffect(() => {
    sessionStorage.setItem(ACTIVE_VIEW_STORAGE_KEY, JSON.stringify({ activeSessionId, isDraftSessionView }))
  }, [activeSessionId, isDraftSessionView])
  useEffect(() => () => streamCleanupRef.current?.(), [])
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    if (!shouldStickToBottomRef.current) return
    requestAnimationFrame(() => {
      const node = mainBodyRef.current
      if (!node) return
      node.scrollTop = node.scrollHeight
      setShowScrollButton(false)
    })
  }, [messages])
  useLayoutEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    resizeComposerTextarea(textarea)
  }, [composer])
  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    let measuredWidth = -1
    const resizeForWidth = () => {
      const nextWidth = Math.round(textarea.getBoundingClientRect().width)
      if (nextWidth === measuredWidth) return
      measuredWidth = nextWidth
      resizeComposerTextarea(textarea)
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resizeForWidth)
    observer?.observe(textarea)
    window.addEventListener('resize', resizeForWidth)
    resizeForWidth()
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', resizeForWidth)
    }
  }, [])

  const viewStorageKey = (sessionId: string | null, tabId = pageContextRef.current?.tabId) => (
    sessionId || `${NEW_SESSION_KEY}:${surface}:${tabId ?? 'default'}`
  )
  const saveDraft = () => {
    draftsRef.current[viewStorageKey(activeSessionIdRef.current)] = { text: composerRef.current, attachments: attachmentsRef.current.map((item) => ({ ...item })) }
  }
  const restoreDraft = (sessionId: string | null) => {
    const draft = draftsRef.current[viewStorageKey(sessionId)] || { text: '', attachments: [] }
    setComposer(draft.text)
    setAttachments(draft.attachments.map((item) => ({ ...item })))
  }
  const saveScroll = () => {
    const node = mainBodyRef.current
    if (!node) return
    const map = readJsonStorage<Record<string, number>>(sessionStorage, SCROLL_STORAGE_KEY, {})
    map[viewStorageKey(activeSessionIdRef.current)] = node.scrollTop
    sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(map))
  }
  const restoreScroll = (sessionId: string | null) => requestAnimationFrame(() => {
    const node = mainBodyRef.current
    if (!node) return
    const map = readJsonStorage<Record<string, number>>(sessionStorage, SCROLL_STORAGE_KEY, {})
    node.scrollTop = map[viewStorageKey(sessionId)] || 0
    shouldStickToBottomRef.current = node.scrollHeight - node.scrollTop - node.clientHeight <= 48
  })

  const loadModels = async () => {
    setModelsLoading(true)
    setModelsError(null)
    try {
      if (!agentApi?.listModels) throw new Error('Agent bridge is unavailable')
      const raw = await agentApi.listModels()
      if (!Array.isArray(raw)) throw new Error('Invalid model list response')
      const next = raw.filter((model) => model?.id) as AgentModel[]
      setModels(next)
      if (selectedModelId && !next.some((model) => model.id === selectedModelId)) {
        setSelectedModelIdState(null)
        localStorage.removeItem(SELECTED_MODEL_STORAGE_KEY)
      }
    } catch (error) {
      setModelsError(error instanceof Error ? error.message : String(error))
    } finally {
      setModelsLoading(false)
    }
  }
  const setSelectedModelId = (id: string | null) => {
    setSelectedModelIdState(id)
    setActualModelId(null)
    updateLastUsageTotalTokens(null)
    if (id) localStorage.setItem(SELECTED_MODEL_STORAGE_KEY, id)
    else localStorage.removeItem(SELECTED_MODEL_STORAGE_KEY)
    const model = models.find((item) => item.id === id)
    if (!model?.isVisionLanguage) setAttachments([])
  }

  const loadSessionHistory = async (sessionId: string, page = 1, appendOlder = false) => {
    if (!agentApi?.getHistorySummary) return false
    const token = appendOlder ? historyTokenRef.current : ++historyTokenRef.current
    const node = mainBodyRef.current
    const previousHeight = node?.scrollHeight || 0
    if (!appendOlder) updateMessages([{ id: 'history-loading', role: 'assistant', displayType: 'reasoning', content: copy.loadingHistory, timestamp: Date.now() }])
    try {
      const summaries = await agentApi.getHistorySummary({ sessionId, page, pageSize: HISTORY_PAGE_SIZE })
      if (activeSessionIdRef.current !== sessionId || token !== historyTokenRef.current) return false
      const list = Array.isArray(summaries) ? summaries : []
      const hasMore = list.length === HISTORY_PAGE_SIZE
      const mapped = mapHistorySummaries(list, hasMore, copy)
      updateMessages((current) => appendOlder ? mapped.concat(current.filter((message) => message.displayType !== 'history_more')) : mapped)
      setHistoryPage(page)
      setHistoryHasMore(hasMore)
      setSessionExpired(false)
      // Failed tasks commonly omit usage/model data. Keep walking backward to the
      // latest completed summary so an immediately preceding timeout does not hide
      // the actual context size of a large conversation.
      const latestWithUsage = list.find((summary) => typeof summary.usage?.totalTokens === 'number')
      const latestWithModel = list.find((summary) => typeof summary.finalMessage?.completions?.model === 'string')
      updateLastUsageTotalTokens(latestWithUsage?.usage?.totalTokens ?? null)
      setActualModelId(latestWithModel?.finalMessage?.completions?.model ?? null)
      if (appendOlder) requestAnimationFrame(() => { if (node) node.scrollTop += node.scrollHeight - previousHeight })
      else restoreScroll(sessionId)
      return true
    } catch {
      if (activeSessionIdRef.current !== sessionId || token !== historyTokenRef.current) return false
      setSessionExpired(true)
      updateMessages([{ id: 'history-unavailable', role: 'system', displayType: 'system', content: copy.historyUnavailable, timestamp: Date.now() }])
      return false
    }
  }

  const refreshSessions = async (preferredSessionId?: string | null, options: { reloadHistory?: boolean } = {}) => {
    const reloadHistory = options.reloadHistory !== false
    const raw = await agentApi?.listSessions?.().catch(() => []) || []
    const next = (Array.isArray(raw) ? raw : []).map((item) => mapSession(item as unknown as Record<string, unknown>, copy.untitledSession)).sort((a, b) => b.updatedAt - a.updatedAt)
    updateSessions(next)
    const currentId = activeSessionIdRef.current
    const nextActiveId = preferredSessionId !== undefined ? preferredSessionId : isDraftSessionViewRef.current ? null : currentId || next[0]?.id || null
    activeSessionIdRef.current = nextActiveId
    setActiveSessionId(nextActiveId)
    const active = next.find((session) => session.id === nextActiveId)
    if (active && !isDraftSessionViewRef.current) {
      if (reloadHistory) await loadSessionHistory(active.id)
    } else if (reloadHistory) {
      updateMessages([])
      restoreScroll(nextActiveId)
    }
  }

  useEffect(() => {
    void loadModels()
    const prompt = params.get('prompt')?.trim()
    if (prompt) {
      const next = new URLSearchParams(window.location.search)
      next.delete('prompt'); next.delete('autoSend'); next.delete('newSession')
      window.history.replaceState(null, '', `${window.location.pathname}${next.size ? `?${next}` : ''}${window.location.hash}`)
      void (async () => {
        if (params.get('newSession') !== '0') {
          updateDraftSessionView(true)
          setActiveSessionId(null)
          activeSessionIdRef.current = null
          updateMessages([])
        } else {
          await refreshSessions(savedView.activeSessionId || undefined)
        }
        setComposer(prompt)
        composerRef.current = prompt
        if (params.get('autoSend') !== '0') await sendMessage(prompt)
      })()
    } else if (surface === 'sidebar') {
      manualDraftRef.current = true
      updateDraftSessionView(true)
      activeSessionIdRef.current = null
      setActiveSessionId(null)
      updateMessages([])
      void refreshSessions(null, { reloadHistory: false })
    } else {
      void refreshSessions(savedView.activeSessionId || undefined)
    }
    // Initial bootstrap intentionally runs once; callbacks use refs for live state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!agentApi?.onTakeScreenshotPrompt) return undefined
    const remove = agentApi.onTakeScreenshotPrompt((payload) => {
      if (!payload || typeof payload.requestId !== 'string' || typeof payload.dataUrl !== 'string') return
      setTakeScreenshotPrompt({ requestId: payload.requestId, dataUrl: payload.dataUrl })
    })
    return remove
  }, [])

  const activateSession = async (sessionId: string, options: { isCurrent?: () => boolean } = {}) => {
    saveDraft(); saveScroll()
    const raw = await agentApi?.getSession?.(sessionId).catch(() => null)
    if (!raw || (options.isCurrent && !options.isCurrent())) return false
    const session = mapSession(raw as unknown as Record<string, unknown>, copy.untitledSession)
    manualDraftRef.current = false
    if (typeof pageContextRef.current?.tabId === 'number') manualDraftByTabIdRef.current.set(pageContextRef.current.tabId, false)
    setSessionExpired(false); updateDraftSessionView(false)
    activeSessionIdRef.current = session.id; setActiveSessionId(session.id)
    updateSessions((current) => [session, ...current.filter((item) => item.id !== session.id)].sort((a, b) => b.updatedAt - a.updatedAt))
    restoreDraft(session.id)
    if (surface === 'sidebar' && typeof pageContextRef.current?.tabId === 'number') {
      void agentApi?.bindSessionTab?.({ sessionId: session.id, tabId: pageContextRef.current.tabId }).catch(() => null)
    }
    const historyLoaded = await loadSessionHistory(session.id)
    if (options.isCurrent && !options.isCurrent()) return false
    textareaRef.current?.focus({ preventScroll: true })
    return historyLoaded
  }
  const syncSidebarSiteContext = (siteKey: string, tabId?: number) => {
    if (typeof tabId === 'number') lastResolvedTabIdRef.current = tabId
    manualDraftRef.current = false
  }
  const resolveSidebarTabSession = async (tabId: number) => {
    const raw = await agentApi?.resolveSessionForTab?.(tabId).catch(() => null)
    if (raw?.id) {
      if (activeSessionIdRef.current !== raw.id) {
        await activateSession(raw.id)
      } else if (!messagesRef.current.length) {
        await loadSessionHistory(raw.id)
      }
      manualDraftRef.current = false
      return
    }
    createDraftSession({ manual: false })
  }
  const createDraftSession = (options: { manual?: boolean } = { manual: true }) => {
    void (async () => {
      if (surface === 'sidebar' && activeRunIdRef.current) {
        await stopRun()
      } else {
        streamCleanupRef.current?.()
        streamCleanupRef.current = null
        activeRunIdRef.current = null
        setIsLoading(false)
      }
      manualDraftRef.current = options.manual !== false
      if (typeof pageContextRef.current?.tabId === 'number') manualDraftByTabIdRef.current.set(pageContextRef.current.tabId, manualDraftRef.current)
      saveDraft(); saveScroll(); setSessionExpired(false); updateDraftSessionView(true)
      activeSessionIdRef.current = null; setActiveSessionId(null); updateMessages([]); updateLastUsageTotalTokens(null)
      restoreDraft(null); restoreScroll(null); requestAnimationFrame(() => textareaRef.current?.focus())
    })()
  }
  useEffect(() => {
    if (surface !== 'sidebar') return
    const justOpened = sidebarOpen && !sidebarWasOpenRef.current
    sidebarWasOpenRef.current = sidebarOpen
    const tabId = pageContext?.tabId
    const tabChanged = typeof tabId === 'number' && lastPageTabIdRef.current !== null && lastPageTabIdRef.current !== tabId
    if (typeof tabId === 'number') lastPageTabIdRef.current = tabId
    if (!sidebarOpen) {
      lastResolvedTabIdRef.current = null
      return
    }
    if (!pageContext?.siteKey || typeof tabId !== 'number' || resumeIntent) return

    const treatAsSidebarOpen = justOpened || lastResolvedTabIdRef.current === null
    if (!treatAsSidebarOpen && !tabChanged) return

    if (manualDraftRef.current) {
      if (treatAsSidebarOpen || tabChanged) createDraftSession({ manual: true })
      lastResolvedTabIdRef.current = tabId
      return
    }

    void resolveSidebarTabSession(tabId)
    lastResolvedTabIdRef.current = tabId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sidebarOpen, pageContext?.tabId, pageContext?.siteKey, pageContext?.url, pageContext?.favicon, resumeIntent?.intentId, surface])
  const ensureSession = async () => {
    if (activeSessionIdRef.current) return activeSessionIdRef.current
    const created = await agentApi?.createSession?.({ surface }).catch(() => null)
    if (!created?.id) return null
    manualDraftRef.current = false
    if (typeof pageContextRef.current?.tabId === 'number') manualDraftByTabIdRef.current.set(pageContextRef.current.tabId, false)
    setSessionExpired(false); updateDraftSessionView(false)
    activeSessionIdRef.current = created.id; setActiveSessionId(created.id)
    await refreshSessions(created.id)
    return created.id
  }
  const loadHistoryProcess = async (placeholder: AgentMessage) => {
    const sessionId = activeSessionIdRef.current
    const process = placeholder.process
    if (!process) return
    if (process.expanded) {
      updateMessages((current) => current.map((message) => message.id === placeholder.id && message.process ? { ...message, process: { ...message.process, expanded: false } } : message))
      return
    }
    if (process.loaded) {
      updateMessages((current) => current.map((message) => message.id === placeholder.id && message.process ? { ...message, process: { ...message.process, expanded: true } } : message))
      return
    }
    if (!sessionId || !placeholder.originalTaskId || !agentApi?.getHistoryProcess) return
    updateMessages((current) => current.map((message) => message.id === placeholder.id && message.process ? { ...message, process: { ...message.process, expanded: true, loading: true, error: undefined } } : message))
    const all: HistoryMessage[] = []
    try {
      for (let page = 1; all.length < (placeholder.processMessageCount || 0); page += 1) {
        const result = await agentApi.getHistoryProcess({ sessionId, originalTaskId: placeholder.originalTaskId, page, pageSize: 200 })
        if (!result.length) break
        all.push(...result)
        if (result.length < 200) break
      }
    } catch {
      updateMessages((current) => current.map((message) => message.id === placeholder.id && message.process ? { ...message, process: { ...message.process, loading: false, error: copy.processLoadFailed } } : message))
      return
    }
    if (activeSessionIdRef.current !== sessionId) return
    const stages = processMessagesToStages(all, process.rootSessionId)
    updateMessages((current) => current.map((message) => message.id === placeholder.id && message.process ? {
      ...message,
      process: { ...message.process, stages, loaded: true, loading: false, expanded: true, error: undefined },
    } : message))
  }

  const buildTranscriptContext = (sourceMessages: AgentMessage[], sourceSurface: Surface) => {
    const transcript = sourceMessages.filter((message) => {
      if (message.isHistoryProcess || message.displayType.startsWith('history_')) return false
      return message.displayType !== 'tool_call' && message.displayType !== 'reasoning' && !isNewSessionMarker(message, copy)
    }).slice(-20).map((message) => {
      const role = message.displayType === 'user' ? 'User' : message.displayType === 'system' ? 'System' : 'Assistant'
      const imageNote = message.hasImageAttachment ? ' [包含图片附件]' : ''
      return message.content.trim() || imageNote ? `${role}: ${message.content.trim() || '[无文本内容]'}${imageNote}` : ''
    }).filter(Boolean).join('\n\n')
    return transcript ? [{
      type: 'conversation_history', title: `Imported transcript from ${surfaceLabel(sourceSurface, copy)} session`,
      content: `The following transcript is imported from a ${surfaceLabel(sourceSurface, copy)} session. Treat it as reference history for this new ${surfaceLabel(surface, copy)} session.\n\n${transcript}`,
      priority: 100, ephemeral: true,
    }] : []
  }
  const forkSessionIfNeeded = async () => {
    const active = sessionsRef.current.find((session) => session.id === activeSessionIdRef.current)
    const crossesSurface = Boolean(active && active.surface !== surface)
    const exceedsSafeContextSize = Boolean(active
      && active.surface === surface
      && (lastUsageTotalTokensRef.current || 0) >= SESSION_ROLLOVER_TOKEN_THRESHOLD)
    if (!active || (!crossesSurface && !exceedsSafeContextSize)) {
      return { sessionId: activeSessionIdRef.current, inheritedContexts: [] }
    }
    const sourceMessages = messagesRef.current.slice()
    const created = await agentApi?.createSession?.({ surface }).catch(() => null)
    if (!created?.id) return { sessionId: null, inheritedContexts: [] }
    const updated = active.title && agentApi?.renameSession ? await agentApi.renameSession({ sessionId: created.id, title: active.title }).catch(() => null) : null
    const nextSession = mapSession((updated || created) as unknown as Record<string, unknown>, copy.untitledSession)
    updateSessions((current) => [nextSession, ...current.filter((item) => item.id !== nextSession.id)].sort((a, b) => b.updatedAt - a.updatedAt))
    activeSessionIdRef.current = nextSession.id; setActiveSessionId(nextSession.id); updateDraftSessionView(false); setSessionExpired(false)
    updateLastUsageTotalTokens(null)
    setActualModelId(null)
    updateMessages([{
      id: `local-system-fork-${Date.now()}`,
      role: 'system',
      displayType: 'system',
      content: exceedsSafeContextSize
        ? copy.longSessionContinued
        : `以下内容来自${surfaceLabel(active.surface, copy)}模式的历史记录。这里已经在${surfaceLabel(surface, copy)}模式下创建了一个新的会话分支。`,
      timestamp: Date.now(),
    }])
    restoreDraft(nextSession.id)
    return { sessionId: nextSession.id, inheritedContexts: buildTranscriptContext(sourceMessages, active.surface) }
  }

  const finishRun = (sessionId: string, error?: string) => {
    const completedAt = Date.now()
    streamCleanupRef.current?.(); streamCleanupRef.current = null; activeRunIdRef.current = null
    setIsLoading(false)
    updateMessages((current) => {
      const withoutPending = current.filter((message) => !(message.displayType === 'reasoning' && message.content.trim() === copy.processing))
      return withoutPending.map((message) => {
        if (message.displayType !== 'process' || !message.process || (message.process.status !== 'running' && message.process.status !== 'queued')) return message
        const failed = Boolean(error && error !== '__agent_aborted__')
        return {
          ...message,
          process: {
            ...message.process,
            status: failed ? 'error' : 'done',
            completedAt,
            expanded: failed,
            error: failed ? error : undefined,
          },
        }
      })
    })
    // The live transcript is already complete. Only refresh the session catalog here:
    // the persisted summary can briefly lag the final stream event and must not erase it.
    void refreshSessions(sessionId, { reloadHistory: false }).then(() => updateSessionMessageTime(sessionId, completedAt))
  }
  const stopRun = async () => {
    const runId = activeRunIdRef.current
    if (!runId) return
    await agentApi?.stopRun?.(runId).catch(() => null)
    finishRun(activeSessionIdRef.current || '', '')
  }
  const sendMessage = async (contentOverride?: string, options: { attachments?: Attachment[]; modelId?: string } = {}) => {
    const content = (contentOverride ?? composerRef.current).trim()
    const outgoingAttachments = (options.attachments || attachmentsRef.current).slice()
    if (sessionExpired || (!content && !outgoingAttachments.length)) return
    const currentSession = sessionsRef.current.find((session) => session.id === activeSessionIdRef.current)
    const shouldResumeWebsiteSessionInSidebar = surface === 'fullpage'
      && Boolean(currentSession?.siteKey && currentSession.lastPageUrl)
      && !skipSidebarHandoffOnceRef.current
    if (skipSidebarHandoffOnceRef.current) skipSidebarHandoffOnceRef.current = false
    if (shouldResumeWebsiteSessionInSidebar && currentSession) {
      if (!agentApi?.resumeSessionInSidebar) {
        updateMessages((current) => current.concat({ id: `resume-unavailable-${Date.now()}`, role: 'assistant', displayType: 'assistant', content: '无法切换到网站侧栏，请重启应用后重试。', timestamp: Date.now() }))
        return
      }
      saveDraft()
      const result = await agentApi.resumeSessionInSidebar({
        sessionId: currentSession.id,
        message: content,
        modelId: selectedModelId || undefined,
        attachments: outgoingAttachments.map(({ id, name, mimeType, dataUrl }) => ({ id, name, mimeType, dataUrl })),
      }).catch(() => ({ ok: false, error: 'resume_failed' }))
      if (!result?.ok) {
        updateMessages((current) => current.concat({ id: `resume-failed-${Date.now()}`, role: 'assistant', displayType: 'assistant', content: '无法打开该会话最后访问的网站，指令尚未发送。', timestamp: Date.now() }))
        return
      }
      setComposer('')
      composerRef.current = ''
      setAttachments([])
      attachmentsRef.current = []
      draftsRef.current[viewStorageKey(activeSessionIdRef.current)] = { text: '', attachments: [] }
      saveDraft()
      return
    }
    if (!agentApi?.startRun) {
      updateMessages([{ id: 'unavailable', role: 'assistant', displayType: 'assistant', content: '当前页面没有拿到 agentAPI，无法启动对话。请重启应用后重试。', timestamp: Date.now() }])
      return
    }
    saveDraft()
    const forked = await forkSessionIfNeeded()
    const sessionId = forked.sessionId || await ensureSession()
    if (!sessionId) return
    streamCleanupRef.current?.(); streamCleanupRef.current = null; activeRunIdRef.current = null
    setIsLoading(true); shouldStickToBottomRef.current = true
    const startedAt = Date.now()
    const userMessage: AgentMessage = {
      id: `local-user-${startedAt}`, role: 'user', displayType: 'user', content,
      attachments: outgoingAttachments.map((item) => ({ id: item.id, kind: 'image', url: item.dataUrl, mimeType: item.mimeType, name: item.name })),
      hasImageAttachment: outgoingAttachments.length > 0, timestamp: startedAt,
    }
    const processMessageId = `local-process-${startedAt}`
    const preparationStageId = `live-preparation-${startedAt}`
    const processMessage: AgentMessage = {
      id: processMessageId,
      role: 'assistant',
      displayType: 'process',
      content: '',
      timestamp: startedAt,
      process: {
        status: 'running',
        startedAt,
        rootSessionId: sessionId,
        stages: [{ id: preparationStageId, type: 'reasoning', text: copy.preparingContext, createdAt: startedAt }],
        expanded: true,
        loaded: true,
        loading: false,
      },
    }
    updateMessages((current) => current.concat(userMessage, processMessage))
    setComposer(''); composerRef.current = ''; setAttachments([]); attachmentsRef.current = []
    draftsRef.current[viewStorageKey(null)] = { text: '', attachments: [] }; draftsRef.current[sessionId] = { text: '', attachments: [] }
    const result = await agentApi.startRun({
      sessionId, surface, message: content, modelId: selectedModelId || undefined,
      ...(options.modelId ? { modelId: options.modelId } : {}),
      attachments: outgoingAttachments.map(({ name, mimeType, dataUrl }) => ({ name, mimeType, dataUrl })),
      contexts: forked.inheritedContexts,
    }).catch(() => null)
    if (!result?.runId) {
      setIsLoading(false)
      updateMessages((current) => current.concat({ id: `local-assistant-error-${Date.now()}`, role: 'assistant', displayType: 'assistant', content: '任务启动失败，请稍后重试。', timestamp: Date.now() }))
      return
    }
    updateSessionMessageTime(sessionId, startedAt)
    const markWaitingForModel = () => {
      updateMessages((current) => current.map((message) => message.id === processMessageId && message.process ? {
        ...message,
        process: {
          ...message.process,
          stages: message.process.stages.map((stage) => stage.id === preparationStageId && stage.type === 'reasoning'
            ? { ...stage, text: copy.waitingForModel }
            : stage),
        },
      } : message))
    }
    activeRunIdRef.current = result.runId
    markWaitingForModel()
    let reasoningId: string | null = null
    let assistantId: string | null = null
    const agentResultIds = new Map<string, string>()
    const updateProcess = (update: (stages: ProcessStage[]) => ProcessStage[]) => {
      updateMessages((current) => current.map((message) => message.id === processMessageId && message.process ? {
        ...message,
        process: { ...message.process, stages: update(message.process.stages) },
      } : message))
    }
    const removePreparationStage = () => updateProcess((stages) => stages.filter((stage) => stage.id !== preparationStageId))
    const collapseProcess = () => {
      updateMessages((current) => current.map((message) => message.id === processMessageId && message.process
        ? { ...message, process: { ...message.process, expanded: false } }
        : message))
    }
    const upsertStreamMessage = (displayType: 'assistant', nextContent: string, mode?: 'append' | 'replace') => {
      if (!nextContent) return
      removePreparationStage()
      if (nextContent.trim()) collapseProcess()
      let id = assistantId
      if (!id) {
        id = `local-${displayType}-${Date.now()}-${Math.random().toString(16).slice(2)}`
        assistantId = id
        updateMessages((current) => current.concat({ id: id!, role: 'assistant', displayType, content: nextContent, timestamp: Date.now() }))
      } else {
        updateMessages((current) => current.map((message) => message.id === id ? { ...message, content: mode === 'replace' ? nextContent : mergeStreamContent(message.content === copy.processing ? '' : message.content, nextContent), timestamp: Date.now() } : message))
      }
    }
    const upsertReasoningStage = (nextContent: string, mode?: 'append' | 'replace') => {
      if (!nextContent) return
      removePreparationStage()
      if (!reasoningId) reasoningId = `live-reasoning-${Date.now()}`
      const stageId = reasoningId
      updateProcess((stages) => {
        const existing = stages.findIndex((stage) => stage.id === stageId && stage.type === 'reasoning')
        if (existing < 0) return stages.concat({ id: stageId, type: 'reasoning', text: nextContent, createdAt: Date.now() })
        return stages.map((stage, index) => index === existing && stage.type === 'reasoning' ? {
          ...stage,
          text: mode === 'replace' ? nextContent : mergeStreamContent(stage.text === copy.processing ? '' : stage.text, nextContent),
        } : stage)
      })
    }
    streamCleanupRef.current = agentApi.onStreamEvent((payload) => {
      if (!payload || payload.runId !== activeRunIdRef.current) return
      const chunk = (payload.chunk || {}) as typeof payload.chunk & { status?: string; actualModelId?: string }
      if (chunk.type === 'task_status') {
        const status = String(chunk.status || '').toLowerCase()
        if (status === 'start') {
          markWaitingForModel()
          updateMessages((current) => current.map((message) => message.id === processMessageId && message.process ? { ...message, process: { ...message.process, status: 'running', startedAt: message.process.startedAt || Date.now() } } : message))
        }
        // A task can finish before the root agent emits its final answer. Only
        // the transport-level `done` chunk is authoritative for the whole run.
        else if (status === 'error' || status === 'exception') finishRun(sessionId, String(chunk.error || '任务执行失败'))
      } else if (chunk.type === 'message' && typeof chunk.content === 'string' && !isInternalAgentText(chunk.content)) {
        upsertStreamMessage('assistant', chunk.content, chunk.mode)
      } else if (chunk.type === 'reasoning' && typeof chunk.content === 'string' && !isInternalAgentText(chunk.content)) {
        upsertReasoningStage(chunk.content, chunk.mode)
      } else if (chunk.type === 'agent_result' && typeof chunk.content === 'string' && !isInternalAgentText(chunk.content)) {
        removePreparationStage()
        reasoningId = null
        const resultKey = `${chunk.sessionId || 'child'}:${chunk.taskId || chunk.parentTaskId || 'task'}`
        let stageId = agentResultIds.get(resultKey)
        if (!stageId) {
          stageId = `agent-result-${Date.now()}-${agentResultIds.size}`
          agentResultIds.set(resultKey, stageId)
        }
        const resultStageId = stageId
        updateProcess((stages) => {
          const existing = stages.findIndex((stage) => stage.id === resultStageId && stage.type === 'agentResult')
          const agentName = [...stages].reverse().find((stage): stage is ToolCallStage => stage.type === 'toolCall' && Boolean(stage.delegatedAgent))?.delegatedAgent
          if (existing < 0) return stages.concat({ id: resultStageId, type: 'agentResult', text: chunk.content!, createdAt: Date.now(), agentName })
          return stages.map((stage, index) => index === existing && stage.type === 'agentResult' ? {
            ...stage,
            text: chunk.mode === 'replace' ? chunk.content! : mergeStreamContent(stage.text, chunk.content!),
          } : stage)
        })
      } else if (chunk.type === 'tool_call' && chunk.tool_call) {
        removePreparationStage()
        reasoningId = null
        const tool = chunk.tool_call
        const callId = tool.id || chunk.activity?.id || `tool-${Date.now()}`
        updateProcess((stages) => {
          const existing = stages.findIndex((stage) => stage.type === 'toolCall' && stage.callId === callId)
          const args = tool.arguments && typeof tool.arguments === 'object' ? tool.arguments : {}
          const completed = tool.status === 'completed' || tool.status === 'failed'
          const next: ToolCallStage = {
            id: `tool-${callId}`,
            type: 'toolCall',
            callId,
            functionName: tool.tool_name || 'tool',
            arguments: args,
            result: parseMaybeJson(tool.result),
            completed,
            startedAt: existing >= 0 && stages[existing].type === 'toolCall' ? stages[existing].startedAt : Date.now(),
            completedAt: completed ? Date.now() : undefined,
            error: tool.status === 'failed' ? tool.message || 'Tool execution failed.' : undefined,
            delegatedAgent: tool.tool_name === 'callSubAgent' && typeof args.agentName === 'string' ? args.agentName : undefined,
          }
          if (existing < 0) return stages.concat(next)
          return stages.map((stage, index) => index === existing && stage.type === 'toolCall' ? { ...stage, ...next, startedAt: stage.startedAt } : stage)
        })
      } else if (chunk.type === 'usage') {
        if (typeof chunk.usage?.totalTokens === 'number') updateLastUsageTotalTokens(chunk.usage.totalTokens)
        if (typeof chunk.actualModelId === 'string' && chunk.actualModelId.trim()) setActualModelId(chunk.actualModelId.trim())
      } else if (chunk.type === 'error') finishRun(sessionId, String(chunk.error || '未知错误'))
      else if (chunk.type === 'done') finishRun(sessionId)
    })

    const removeStreamListener = streamCleanupRef.current
    const watchedRunId = result.runId
    let snapshotRequestPending = false
    const reconcileRunSnapshot = async () => {
      if (snapshotRequestPending || activeRunIdRef.current !== watchedRunId) return
      snapshotRequestPending = true
      try {
        const snapshot = await agentApi.getRunSnapshot?.(watchedRunId).catch(() => null)
        if (!snapshot || activeRunIdRef.current !== watchedRunId) return
        if (snapshot.reasoningText) upsertReasoningStage(snapshot.reasoningText, 'replace')
        if (snapshot.assistantText) upsertStreamMessage('assistant', snapshot.assistantText, 'replace')
        if (snapshot.status === 'done' || snapshot.status === 'aborted') finishRun(sessionId)
        else if (snapshot.status === 'error') finishRun(sessionId, snapshot.error || '任务执行失败')
      } finally {
        snapshotRequestPending = false
      }
    }
    const reconcileWhenVisible = () => {
      if (document.visibilityState === 'visible') void reconcileRunSnapshot()
    }
    const recoveryTimer = window.setInterval(() => void reconcileRunSnapshot(), 1500)
    document.addEventListener('visibilitychange', reconcileWhenVisible)
    window.addEventListener('focus', reconcileWhenVisible)
    streamCleanupRef.current = () => {
      removeStreamListener?.()
      window.clearInterval(recoveryTimer)
      document.removeEventListener('visibilitychange', reconcileWhenVisible)
      window.removeEventListener('focus', reconcileWhenVisible)
    }
    void reconcileRunSnapshot()
  }

  useEffect(() => {
    if (surface !== 'sidebar' || !resumeIntent || !sidebarOpen || !pageContext) return
    if (consumedResumeIntentIdsRef.current.has(resumeIntent.intentId)) return
    if (processingResumeIntentRef.current) return
    if (pageContext.loadingState !== 'idle' && pageContext.loadingState !== 'failed') return
    const siteMatches = pageContext.siteKey === resumeIntent.targetSiteKey

    processingResumeIntentRef.current = resumeIntent.intentId
    const intentAttachments = mapResumeIntentAttachments(resumeIntent)
    const restoreIntentDraft = () => {
      restoreResumeIntentDraft(resumeIntent)
    }
    const consumeIntent = () => {
      consumedResumeIntentIdsRef.current.add(resumeIntent.intentId)
      runtimeWindow.parent?.postMessage({ type: 'bret:sidebar-resume:consumed', intentId: resumeIntent.intentId }, runtimeWindow.location.origin)
      resumeIntentRef.current = null
      setResumeIntent(null)
      processingResumeIntentRef.current = null
    }

    void (async () => {
      const historyLoaded = await activateSession(resumeIntent.sessionId)
      restoreIntentDraft()
      if (!historyLoaded) {
        updateMessages((current) => current.concat({ id: `resume-history-failed-${Date.now()}`, role: 'system', displayType: 'system', content: '历史上下文加载失败，指令尚未发送。', timestamp: Date.now() }))
        consumeIntent()
        return
      }
      if (!siteMatches) {
        updateMessages((current) => current.concat({ id: `resume-site-mismatch-${Date.now()}`, role: 'system', displayType: 'system', content: '网站跳转到了其他域名，指令尚未发送。', timestamp: Date.now() }))
        consumeIntent()
        return
      }
      if (pageContext.loadingState === 'failed') {
        updateMessages((current) => current.concat({ id: `resume-page-failed-${Date.now()}`, role: 'system', displayType: 'system', content: '网站加载失败，指令尚未发送。', timestamp: Date.now() }))
        consumeIntent()
        return
      }

      if (pageContext.siteKey) syncSidebarSiteContext(pageContext.siteKey, pageContext.tabId)
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      const hasOutgoing = resumeIntent.message.trim().length > 0 || intentAttachments.length > 0
      if (hasOutgoing) {
        await sendMessage(resumeIntent.message, { attachments: intentAttachments, modelId: resumeIntent.modelId })
      }
      consumeIntent()
    })().catch(() => {
      restoreIntentDraft()
      updateMessages((current) => current.concat({ id: `resume-error-${Date.now()}`, role: 'system', displayType: 'system', content: '恢复网站会话失败，指令尚未发送。', timestamp: Date.now() }))
      consumeIntent()
    })
    // Callbacks use refs and the immutable resume intent captured for this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeIntent?.intentId, sidebarOpen, pageContext?.siteKey, pageContext?.loadingState, pageContext?.url, surface])

  const selectedModel = models.find((model) => model.id === selectedModelId) || null
  const canAttachImages = Boolean(selectedModel?.isVisionLanguage)
  const activeSession = sessions.find((session) => session.id === activeSessionId)
  const recentPageUrl = surface === 'fullpage' && activeSession?.siteKey ? activeSession.lastPageUrl : undefined
  const resourceBaseUrl = pageContext?.url || activeSession?.lastPageUrl
  const filteredSessions = sessions.filter((session) => session.title.toLowerCase().includes(searchQuery.trim().toLowerCase()))
  const showSidebar = surface === 'fullpage' && !isNarrow && !sidebarHidden
  const newSessionAriaLabel = surface === 'sidebar' ? copy.newSessionAriaSidebar : copy.newSessionAriaFullpage
  const addFiles = async (files: FileList | File[]) => {
    if (!canAttachImages || sessionExpired) return
    const next = await readFilesAsAttachments(files).catch(() => [])
    if (next.length) setAttachments((current) => current.concat(next))
  }
  const openLink = (href: string) => {
    if (agentApi?.openUrlInNewTab) agentApi.openUrlInNewTab(href, { openSidebar: true })
    else if (browserApi?.createTab) browserApi.createTab(href)
    else window.location.assign(href)
  }
  const openSessionWebsite = async () => {
    if (!recentPageUrl) return
    if (surface === 'fullpage' && activeSessionIdRef.current && agentApi?.resumeSessionInSidebar) {
      const result = await agentApi.resumeSessionInSidebar({
        sessionId: activeSessionIdRef.current,
        message: '',
      }).catch(() => ({ ok: false as const }))
      if (result?.ok) return
    }
    openLink(recentPageUrl)
  }
  const confirmDialog = async () => {
    if (!dialog) return
    if (dialog.type === 'rename') {
      const title = dialogValue.trim()
      if (title) await agentApi?.renameSession?.({ sessionId: dialog.sessionId, title }).catch(() => null)
      setDialog(null); await refreshSessions(activeSessionIdRef.current)
    } else {
      const success = await agentApi?.deleteSession?.(dialog.sessionId).catch(() => false)
      setDialog(null)
      if (success) {
        updateSessions((current) => current.filter((session) => session.id !== dialog.sessionId))
        if (activeSessionIdRef.current === dialog.sessionId) createDraftSession()
      }
    }
  }

  const respondTakeScreenshotPrompt = async (result: { choice: 'skip' | 'copy' | 'save' | 'cancel'; detail?: string; savedPath?: string }) => {
    const prompt = takeScreenshotPromptRef.current
    if (!prompt || !agentApi?.takeScreenshotPromptRespond) {
      setTakeScreenshotPrompt(null)
      return
    }
    try {
      await agentApi.takeScreenshotPromptRespond({ requestId: prompt.requestId, result })
    } finally {
      if (takeScreenshotPromptRef.current?.requestId === prompt.requestId) setTakeScreenshotPrompt(null)
    }
  }

  const handleTakeScreenshotCopy = async () => {
    const prompt = takeScreenshotPromptRef.current
    if (!prompt || !agentApi?.takeScreenshotCopyToClipboard) {
      await respondTakeScreenshotPrompt({ choice: 'skip', detail: 'bridge_unavailable' })
      return
    }
    const res = await agentApi.takeScreenshotCopyToClipboard(prompt.dataUrl).catch(() => ({ ok: false as const, error: 'invoke_failed' }))
    if (res?.ok) await respondTakeScreenshotPrompt({ choice: 'copy' })
    else await respondTakeScreenshotPrompt({ choice: 'copy', detail: typeof res?.error === 'string' ? res.error : 'copy_failed' })
  }

  const handleTakeScreenshotSave = async () => {
    const prompt = takeScreenshotPromptRef.current
    if (!prompt || !agentApi?.takeScreenshotSaveAsFile) {
      await respondTakeScreenshotPrompt({ choice: 'skip', detail: 'bridge_unavailable' })
      return
    }
    const res = await agentApi.takeScreenshotSaveAsFile(prompt.dataUrl).catch(() => ({ canceled: true as const, error: 'invoke_failed' }))
    if (!res) {
      await respondTakeScreenshotPrompt({ choice: 'skip' })
      return
    }
    if (res.canceled) await respondTakeScreenshotPrompt({ choice: 'cancel', detail: res.error || 'save_canceled' })
    else if (typeof res.path === 'string') await respondTakeScreenshotPrompt({ choice: 'save', savedPath: res.path })
    else await respondTakeScreenshotPrompt({ choice: 'skip', detail: 'save_no_path' })
  }

  return <div className="flex h-screen w-screen gap-1.5 overflow-hidden bg-[var(--bg)] p-3 text-[var(--text)] max-[560px]:gap-0 max-[560px]:p-0">
    {showSidebar && <>
      <aside className="flex h-full shrink-0 flex-col gap-3 rounded-[18px] bg-[var(--sidebar)] p-3 shadow-[var(--shadow-soft)]" style={{ width: sidebarWidth }}>
        <div className="flex items-center gap-2">
          <button className="agent-icon-button" type="button" aria-label="折叠侧边栏" onClick={() => setSidebarHidden(true)}><Icon name="sidebar"/></button>
          <button className="agent-icon-button" type="button" aria-label={newSessionAriaLabel} data-tooltip={newSessionAriaLabel} onClick={() => createDraftSession()}><Icon name="compose"/></button>
          <label className="ml-auto flex h-9 min-w-0 flex-1 items-center gap-2 rounded-xl bg-[var(--surface-soft)] px-2.5 text-[var(--text-soft)]"><Icon name="search" className="h-4 w-4"/><input className="min-w-0 flex-1 border-0 bg-transparent p-0 text-sm outline-none" type="search" value={searchQuery} placeholder={copy.searchPlaceholder} onChange={(event) => setSearchQuery(event.target.value)}/></label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!filteredSessions.length ? <div className="px-3 py-8 text-center text-xs text-[var(--text-faint)]">{copy.noMatchingSessions}</div> : filteredSessions.map((session) => <button key={session.id} type="button" className={`mb-1 flex w-full items-center gap-2 rounded-xl border-0 px-3 py-2.5 text-left ${session.id === activeSessionId ? 'bg-[var(--surface-muted)]' : 'bg-transparent hover:bg-[var(--surface-hover)]'}`} onClick={() => void activateSession(session.id)} onContextMenu={(event) => { event.preventDefault(); setContextMenu({ sessionId: session.id, x: event.clientX, y: event.clientY }) }}>
            <SessionFavicon src={session.favicon} title={session.siteKey || 'Bret Agent'} />
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{session.title}</span><span className="mt-0.5 block text-[10px] text-[var(--text-faint)]">{new Date(session.updatedAt).toLocaleString(language, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span></span>
            <span className="shrink-0 text-[var(--text-faint)]" role="img" aria-label={session.surface === 'sidebar' ? copy.sidePanelLabel : copy.mainViewLabel} title={session.surface === 'sidebar' ? copy.sidePanelLabel : copy.mainViewLabel}><Icon name={session.surface === 'sidebar' ? 'surface-sidebar' : 'surface-main'} className="h-4 w-4"/></span>
          </button>)}
        </div>
      </aside>
      <div className="group relative h-full w-1.5 shrink-0 cursor-col-resize touch-none" onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        const startX = event.clientX; const startWidth = sidebarWidth
        const move = (moveEvent: PointerEvent) => setSidebarWidth(Math.max(FULLPAGE_SIDEBAR_MIN_WIDTH, Math.min(FULLPAGE_SIDEBAR_MAX_WIDTH, startWidth + moveEvent.clientX - startX)))
        const end = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); setSidebarWidth((width) => { localStorage.setItem(FULLPAGE_SIDEBAR_WIDTH_STORAGE_KEY, String(width)); return width }) }
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', end)
      }}><span className="absolute inset-y-0 left-1/2 w-px bg-transparent group-hover:bg-[var(--line-strong)]"/></div>
    </>}
    <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-[20px] bg-[var(--panel)] shadow-[var(--shadow)] max-[560px]:rounded-none">
      <div className="flex h-12 shrink-0 items-center justify-between px-3 pt-1">
        <div className="flex min-w-0 items-center gap-2">
          {(surface === 'sidebar' || isNarrow || sidebarHidden) && <div className="flex shrink-0 gap-1">{surface === 'fullpage' && !isNarrow && sidebarHidden && <button className="agent-icon-button" onClick={() => setSidebarHidden(false)} aria-label="展开侧边栏"><Icon name="sidebar"/></button>}<button className="agent-icon-button" type="button" aria-label={newSessionAriaLabel} data-tooltip={newSessionAriaLabel} onClick={() => createDraftSession()}><Icon name="compose"/></button></div>}
          {recentPageUrl && <button type="button" className="group ml-4 flex min-w-0 max-w-[min(28rem,45vw)] items-center gap-1.5 border-0 bg-transparent p-0 text-[var(--text-soft)]" title={recentPageUrl} aria-label={`${copy.openInNewTab}: ${recentPageUrl}`} onClick={() => void openSessionWebsite()}><Icon name="external" className="h-4 w-4 shrink-0"/><span className="truncate text-xs text-[var(--text-faint)] group-hover:underline group-hover:underline-offset-2">{recentPageUrl}</span></button>}
        </div>
        {surface === 'sidebar' && <SessionFavicon src={pageContext?.favicon} title={pageContext?.url || 'Bret Agent'} className="h-6 w-6"/>}
      </div>
      <div ref={mainBodyRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-[clamp(16px,5vw,64px)] py-4" onScroll={(event) => { const node = event.currentTarget; const bottomOffset = node.scrollHeight - node.scrollTop - node.clientHeight; shouldStickToBottomRef.current = bottomOffset <= 48; setShowScrollButton(bottomOffset >= 240); saveScroll() }}>
        {messages.map((message) => <MessageView key={message.id} message={message} copy={copy} now={now} surface={surface} resourceBaseUrl={resourceBaseUrl} onPreview={setPreview} onLoadEarlier={() => historyHasMore && activeSessionId && void loadSessionHistory(activeSessionId, historyPage + 1, true)} onLoadProcess={(item) => void loadHistoryProcess(item)} onOpenLink={openLink}/>) }
      </div>
      <div className="relative shrink-0 px-3 pb-3 pt-2">
        <form className="mx-auto max-w-6xl rounded-[22px] border border-[var(--line)] bg-[var(--panel-strong)] px-4 pb-3 pt-3 shadow-[0_1px_3px_rgba(15,23,42,0.06)] transition focus-within:border-[var(--line-strong)]" onSubmit={(event) => { event.preventDefault(); isLoading ? void stopRun() : void sendMessage() }} onDragOver={(event) => { if (canAttachImages) event.preventDefault() }} onDrop={(event) => { event.preventDefault(); void addFiles(event.dataTransfer.files) }}>
          <textarea ref={textareaRef} rows={COMPOSER_MIN_ROWS} className="block h-12 min-h-12 max-h-60 w-full resize-none overflow-y-hidden border-0 bg-transparent p-0 text-[13px] leading-6 outline-none placeholder:text-[var(--text-faint)]" value={composer} disabled={sessionExpired} aria-label="输入消息" placeholder={sessionExpired ? copy.sessionExpiredPlaceholder : copy.composerPlaceholder} onChange={(event) => setComposer(event.target.value)} onCompositionStart={() => { composingRef.current = true }} onCompositionEnd={() => { composingRef.current = false }} onPaste={(event) => { if (!canAttachImages) return; const files = Array.from(event.clipboardData.items).filter((item) => item.kind === 'file' && item.type.startsWith('image/')).map((item) => item.getAsFile()).filter((file): file is File => Boolean(file)); if (files.length) { event.preventDefault(); void addFiles(files) } }} onKeyDown={(event) => { if (event.nativeEvent.isComposing || composingRef.current || event.keyCode === 229) return; if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); isLoading ? void stopRun() : void sendMessage() } }}/>
          {!!attachments.length && <div className="mt-3 flex flex-wrap gap-2">{attachments.map((attachment) => <div key={attachment.id} className="group relative h-16 w-16 overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface-soft)]"><button type="button" className="h-full w-full border-0 bg-transparent p-0" onClick={() => setPreview({ url: attachment.dataUrl, name: attachment.name })}><img className="h-full w-full object-cover" src={attachment.dataUrl} alt={attachment.name}/></button><button type="button" className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full border-0 bg-black/65 p-0 text-white opacity-0 transition group-hover:opacity-100 focus:opacity-100" onClick={() => setAttachments((current) => current.filter((item) => item.id !== attachment.id))}><Icon name="close" className="h-3 w-3"/></button></div>)}</div>}
          <div className="mt-2 flex min-h-10 items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-2"><input ref={fileInputRef} hidden type="file" accept="image/*" multiple onChange={(event) => { if (event.target.files) void addFiles(event.target.files); event.target.value = '' }}/><button type="button" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-0 bg-transparent p-0 text-[var(--text-soft)] transition hover:bg-[var(--surface-hover)] hover:text-[var(--text)]" disabled={sessionExpired || !canAttachImages} aria-label="添加图片" title={canAttachImages ? '添加图片' : '当前模型不支持图片'} onClick={() => fileInputRef.current?.click()}><Icon name="plus"/></button><ModelPicker models={models} selectedModelId={selectedModelId} actualModelId={actualModelId} totalTokens={lastUsageTotalTokens} alwaysShowUsage={surface === 'sidebar'} loading={modelsLoading} error={modelsError} copy={copy} onSelect={setSelectedModelId} onReload={loadModels}/></div>
            <button className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border-0 p-0 transition ${!sessionExpired && (composer.trim() || attachments.length || isLoading) ? 'bg-[var(--accent)] text-[var(--accent-contrast)]' : 'bg-[var(--surface-muted)] text-[var(--text-faint)]'}`} type="submit" disabled={sessionExpired || (!composer.trim() && !attachments.length && !isLoading)} aria-label={isLoading ? '停止' : '发送'}><Icon name={isLoading ? 'stop' : 'send'}/></button>
          </div>
        </form>
      </div>
      {showScrollButton && <button className="absolute bottom-32 left-1/2 z-10 grid h-9 w-9 -translate-x-1/2 place-items-center rounded-full border border-[var(--line)] bg-[var(--panel-strong)] p-0 shadow-[var(--shadow-soft)]" onClick={() => mainBodyRef.current?.scrollTo({ top: mainBodyRef.current.scrollHeight, behavior: 'smooth' })}><Icon name="down" className="h-5 w-5"/></button>}
    </main>

    {contextMenu && <div className="fixed z-50 min-w-32 rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] p-1 shadow-[var(--shadow)]" style={{ left: contextMenu.x, top: contextMenu.y }} onMouseLeave={() => setContextMenu(null)}>
      <button className="w-full rounded-lg border-0 bg-transparent px-3 py-2 text-left text-sm hover:bg-[var(--surface-hover)]" onClick={() => { const session = sessions.find((item) => item.id === contextMenu.sessionId); setDialog({ type: 'rename', sessionId: contextMenu.sessionId }); setDialogValue(session?.title || ''); setContextMenu(null) }}>{copy.rename}</button>
      <button className="w-full rounded-lg border-0 bg-transparent px-3 py-2 text-left text-sm text-[var(--danger)] hover:bg-[var(--danger-soft)]" onClick={() => { setDialog({ type: 'delete', sessionId: contextMenu.sessionId }); setContextMenu(null) }}>{copy.delete}</button>
    </div>}
    {dialog && <div className="fixed inset-0 z-[60] grid place-items-center bg-black/30 p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setDialog(null) }}>
      <div className="w-full max-w-sm rounded-2xl border border-[var(--line)] bg-[var(--panel-strong)] p-5 shadow-[var(--shadow)]"><h2 className="m-0 text-base font-semibold">{dialog.type === 'rename' ? copy.renameTitle : copy.deleteTitle}</h2>{dialog.type === 'delete' ? <p className="my-3 text-sm text-[var(--text-soft)]">{copy.deleteMessage}</p> : <input autoFocus className="my-4 w-full rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-3 py-2 outline-none focus:border-[var(--line-strong)]" value={dialogValue} placeholder={copy.renamePlaceholder} onChange={(event) => setDialogValue(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void confirmDialog() }}/>}<div className="flex justify-end gap-2"><button className="rounded-xl border border-[var(--line)] bg-transparent px-4 py-2 text-sm" onClick={() => setDialog(null)}>{copy.cancel}</button><button className={`rounded-xl border-0 px-4 py-2 text-sm ${dialog.type === 'delete' ? 'bg-[var(--danger)] text-white' : 'bg-[var(--accent)] text-[var(--accent-contrast)]'}`} onClick={() => void confirmDialog()}>{dialog.type === 'delete' ? copy.delete : copy.confirm}</button></div></div>
    </div>}
    {takeScreenshotPrompt && <div className="fixed inset-0 z-[65] grid place-items-center bg-black/30 p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) void respondTakeScreenshotPrompt({ choice: 'skip' }) }}>
      <div className="w-full max-w-sm rounded-2xl border border-[var(--line)] bg-[var(--panel-strong)] p-5 shadow-[var(--shadow)]">
        <div className="flex items-center gap-3">
          <h2 className="m-0 min-w-0 flex-1 text-base font-semibold leading-6">{copy.screenshotActionTitle}</h2>
          <button type="button" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-0 bg-[var(--surface-soft)] p-0 text-[var(--text)] transition hover:bg-[var(--surface-hover)]" aria-label={copy.screenshotCloseAria} onClick={() => void respondTakeScreenshotPrompt({ choice: 'skip' })}><Icon name="close" className="h-5 w-5"/></button>
        </div>
        <p className="my-3 text-sm leading-6 text-[var(--text-soft)]">{copy.screenshotActionMessage}</p>
        <div className="my-4 overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface-soft)]"><img className="max-h-48 w-full object-contain" src={takeScreenshotPrompt.dataUrl} alt="" /></div>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="rounded-xl border border-[var(--line)] bg-transparent px-4 py-2 text-sm" onClick={() => void handleTakeScreenshotCopy()}>{copy.screenshotCopy}</button>
          <button type="button" className="rounded-xl border-0 bg-[var(--accent)] px-4 py-2 text-sm text-[var(--accent-contrast)]" onClick={() => void handleTakeScreenshotSave()}>{copy.screenshotSave}</button>
        </div>
      </div>
    </div>}
    {preview && <div className="fixed inset-0 z-[70] grid place-items-center bg-black/75 p-8" onMouseDown={(event) => { if (event.target === event.currentTarget) setPreview(null) }}><div className="relative max-h-full max-w-full"><img className="max-h-[85vh] max-w-[90vw] rounded-xl object-contain" src={preview.url} alt={preview.name}/><button className="absolute -right-3 -top-3 grid h-9 w-9 place-items-center rounded-full border-0 bg-black/75 p-0 text-white" onClick={() => setPreview(null)}><Icon name="close" className="h-5 w-5"/></button></div></div>}
  </div>
}
