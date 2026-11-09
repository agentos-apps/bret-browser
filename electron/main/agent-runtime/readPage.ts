import type { WebContents } from 'electron'
import type { Tab } from '../managers/TabManager'
import type {
  FrameInfo,
  InteractiveElement,
  ReadPageResult,
  ScrollMetrics,
  ViewportMetrics,
} from './types'
import type { RefStore } from './refStore'

type ReadPageOptions = {
  maxElements?: number
  maxChars?: number
  timeoutMs?: number
}

export type SerializedPageHtml = {
  html: string
  url: string
  title: string
}

type FrameContent = {
  url: string
  title: string
  headings: string[]
  textSnippet: string[]
  viewport: ViewportMetrics
  scroll: ScrollMetrics
  frameRect: { x: number; y: number; width: number; height: number } | null
  activeModal: ReadPageResult['activeModal']
}

type AXValue = {
  type?: string
  value?: any
}

type AXProperty = {
  name: string
  value?: AXValue
}

type AXNode = {
  nodeId?: string
  backendDOMNodeId?: number
  ignored?: boolean
  role?: AXValue
  name?: AXValue
  value?: AXValue
  description?: AXValue
  properties?: AXProperty[]
  childIds?: string[]
  frameId?: string
}

const CLICKABLE_ROLES = new Set([
  'button',
  'link',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'tab',
  'checkbox',
  'radio',
  'switch',
  'treeitem',
  'option',
])

const INPUT_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton', 'slider', 'listbox'])

export async function serializePageHtmlFromTab(
  tab: Tab,
  timeoutMs = 15000,
): Promise<SerializedPageHtml | null> {
  const webContents = tab.view.webContents
  if (webContents.isDestroyed() || webContents.isCrashed()) return null

  if (webContents.isLoading()) {
    await waitForDomReady(webContents, 8000)
  }

  const result = await withTimeout(
    webContents.mainFrame.executeJavaScript(buildSerializePageHtmlScript()),
    timeoutMs,
    'serializePageHtml timed out',
  )
  if (!result || typeof result !== 'object' || Array.isArray(result)) return null

  const serialized = result as Record<string, unknown>
  const html = typeof serialized.html === 'string' ? serialized.html : ''
  if (!html.trim()) return null

  return {
    html,
    url: typeof serialized.url === 'string' && serialized.url.trim()
      ? serialized.url
      : tab.url,
    title: typeof serialized.title === 'string'
      ? serialized.title
      : tab.title,
  }
}

export async function readPageFromTab(
  tab: Tab,
  options: ReadPageOptions = {},
  refStore?: RefStore
): Promise<ReadPageResult | null> {
  const webContents = tab.view.webContents
  const mainFrame = webContents.mainFrame

  if (webContents.isDestroyed() || webContents.isCrashed()) {
    return null
  }

  if (webContents.isLoading()) {
    await waitForDomReady(webContents, 8000)
  }

  const pageRevision = Date.now()
  const maxElements = options.maxElements ?? 260
  const maxChars = options.maxChars ?? 6000

  const frames: FrameInfo[] = []
  const mainFrameId = mainFrame.frameTreeNodeId
  const framesById = new Map<number, typeof mainFrame>()

  const addFrame = (frame: typeof mainFrame | undefined) => {
    if (!frame) return
    if (frame.isDestroyed() || frame.detached) return
    const id = frame.frameTreeNodeId
    if (typeof id !== 'number') return
    if (!framesById.has(id)) {
      framesById.set(id, frame)
    }
  }

  addFrame(mainFrame)
  for (const frame of mainFrame.framesInSubtree) {
    addFrame(frame)
  }

  const framesToScan = Array.from(framesById.values())
  const getFrameDepth = (frame: typeof mainFrame) => {
    let depth = 0
    let parent = frame.parent
    while (parent) {
      depth += 1
      parent = parent.parent
    }
    return depth
  }
  const sortedFrames = framesToScan.sort((a, b) => getFrameDepth(a) - getFrameDepth(b))

  let contentData: FrameContent | null = null

  for (const frame of sortedFrames) {
    const frameId = frame.frameTreeNodeId
    const isMainFrame = frame === mainFrame || frameId === mainFrameId
    const frameDepth = getFrameDepth(frame)

    let frameResult: any = null
    try {
      frameResult = await withTimeout(
        frame.executeJavaScript(buildFrameScript({ includeContent: isMainFrame })),
        options.timeoutMs ?? 15000,
        'readPage timed out'
      )
    } catch (error) {
      console.error('readPage frame script failed:', frameId, error)
    }

    if (frameResult) {
      frames.push({
        id: frameId,
        parentId: frame.parent ? frame.parent.frameTreeNodeId : undefined,
        url: frameResult.url || frame.url,
        name: frame.name || undefined,
        origin: frame.origin || undefined,
        depth: frameDepth,
        rect: frameResult.frameRect ?? null,
        viewport: frameResult.viewport || { width: 0, height: 0 },
        scroll: frameResult.scroll || { x: 0, y: 0 },
        readable: true,
      })

      if (isMainFrame) {
        contentData = {
          url: frameResult.url || frame.url || tab.url,
          title: frameResult.title || tab.title || '',
          headings: Array.isArray(frameResult.headings) ? frameResult.headings : [],
          textSnippet: Array.isArray(frameResult.textSnippet) ? frameResult.textSnippet : [],
          viewport: frameResult.viewport || { width: 0, height: 0 },
          scroll: frameResult.scroll || { x: 0, y: 0 },
          frameRect: frameResult.frameRect ?? null,
          activeModal: frameResult.activeModal ?? null,
        }
      }
    } else {
      frames.push({
        id: frameId,
        parentId: frame.parent ? frame.parent.frameTreeNodeId : undefined,
        url: frame.url,
        name: frame.name || undefined,
        origin: frame.origin || undefined,
        depth: frameDepth,
        rect: null,
        viewport: { width: 0, height: 0 },
        scroll: { x: 0, y: 0 },
        readable: false,
      })
    }
  }

  const pageUrl = contentData?.url || tab.url
  const pageTitle = contentData?.title || tab.title
  refStore?.ensureTab(tab.id, pageUrl)

  const frameUrlIndex = new Map<string, number[]>()
  for (const frame of frames) {
    if (!frame.url) continue
    const list = frameUrlIndex.get(frame.url) ?? []
    list.push(frame.id)
    frameUrlIndex.set(frame.url, list)
  }

  let elements: InteractiveElement[] = []
  let viewport: ViewportMetrics = { width: 0, height: 0 }
  let scroll: ScrollMetrics = { x: 0, y: 0 }
  let activeModal: ReadPageResult['activeModal'] | null = null
  try {
    const result = await buildAccessibilityElements(
      webContents,
      maxElements,
      tab.id,
      refStore,
      mainFrameId,
      frameUrlIndex
    )
    elements = result.elements
    viewport = result.viewport
    scroll = result.scroll
    activeModal = result.activeModal
  } catch (error) {
    console.error('readPage accessibility failed:', error)
  }

  const content = buildPageContent({
    title: pageTitle,
    headings: contentData?.headings || [],
    textSnippet: contentData?.textSnippet || [],
    elements,
    maxChars,
  })

  return {
    url: pageUrl,
    title: pageTitle,
    content,
    elements,
    viewport: contentData?.viewport || viewport,
    scroll: contentData?.scroll || scroll,
    frames,
    pageRevision,
    activeModal: contentData?.activeModal ?? activeModal ?? null,
  }
}

function buildFrameScript(options: { includeContent: boolean }): string {
  return String.raw`
    (function() {
      const ID_ATTR = 'data-bret-id';
      document.querySelectorAll('[' + ID_ATTR + ']').forEach(function(el) {
        el.removeAttribute(ID_ATTR);
      });

      const viewport = {
        width: Math.round(window.innerWidth || 0),
        height: Math.round(window.innerHeight || 0)
      };
      const scroll = {
        x: Math.round(window.scrollX || 0),
        y: Math.round(window.scrollY || 0)
      };

      let frameRect = null;
      if (window.frameElement && typeof window.frameElement.getBoundingClientRect === 'function') {
        try {
          const rect = window.frameElement.getBoundingClientRect();
          frameRect = {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.round(rect.width),
            height: Math.round(rect.height)
          };
        } catch (error) {
          frameRect = null;
        }
      } else if (window.top === window) {
        frameRect = {
          x: 0,
          y: 0,
          width: Math.round(window.innerWidth || 0),
          height: Math.round(window.innerHeight || 0)
        };
      }

      let activeModal = null;
      const modal = document.querySelector('[role="dialog"][aria-modal="true"], [aria-modal="true"]');
      if (modal && modal instanceof HTMLElement) {
        const style = window.getComputedStyle(modal);
        if (style.display !== 'none' && style.visibility !== 'hidden') {
          const rect = modal.getBoundingClientRect();
          activeModal = {
            name: modal.getAttribute('aria-label') || modal.textContent?.trim() || '',
            bbox: {
              x: Math.round(rect.x),
              y: Math.round(rect.y),
              width: Math.round(rect.width),
              height: Math.round(rect.height)
            }
          };
        }
      }

      if (!${options.includeContent ? 'true' : 'false'}) {
        return {
          url: location.href,
          title: document.title || '',
          viewport,
          scroll,
          frameRect,
          activeModal
        };
      }

      function sanitizeText(value) {
        return (value || '').replace(/\s+/g, ' ').trim();
      }

      const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
        .map(function(el) {
          if (!(el instanceof HTMLElement)) return '';
          const text = sanitizeText(el.textContent || '');
          return text;
        })
        .filter(Boolean)
        .slice(0, 40);

      const rawText = document.body && document.body.innerText ? document.body.innerText : '';
      const normalizedText = rawText.replace(/\n{3,}/g, '\n\n').trim();
      const snippet = normalizedText.slice(0, 1600);
      const textSnippet = snippet ? snippet.split('\n').map(function(line) { return line.trim(); }).filter(Boolean) : [];

      return {
        url: location.href,
        title: document.title || '',
        headings,
        textSnippet,
        viewport,
        scroll,
        frameRect,
        activeModal
      };
    })();
  `
}

function buildSerializePageHtmlScript(): string {
  return String.raw`
    (function() {
      const clone = document.documentElement.cloneNode(true);

      clone.querySelectorAll([
        'script',
        'style',
        'link[rel="stylesheet"]',
        'link[rel="preload"]',
        'link[rel="prefetch"]',
        'link[rel="modulepreload"]',
        'meta[http-equiv]',
        'iframe',
        'object',
        'embed',
        'input[type="hidden"]',
        'input[type="password"]'
      ].join(',')).forEach(function(element) {
        element.remove();
      });

      clone.querySelectorAll('input, textarea').forEach(function(element) {
        element.removeAttribute('value');
        element.removeAttribute('checked');
        if (element.tagName === 'TEXTAREA') element.textContent = '';
      });
      clone.querySelectorAll('option').forEach(function(element) {
        element.removeAttribute('selected');
      });

      clone.querySelectorAll('*').forEach(function(element) {
        Array.from(element.attributes).forEach(function(attribute) {
          const name = attribute.name.toLowerCase();
          if (name.startsWith('on') || name === 'nonce' || name === 'integrity' || name === 'srcdoc') {
            element.removeAttribute(attribute.name);
          }
        });
      });

      const head = clone.querySelector('head') || clone.insertBefore(document.createElement('head'), clone.firstChild);
      head.querySelectorAll('base').forEach(function(element) { element.remove(); });
      const base = document.createElement('base');
      base.setAttribute('href', location.href);
      head.insertBefore(base, head.firstChild);

      const doctype = document.doctype
        ? '<!DOCTYPE ' + document.doctype.name + '>'
        : '<!DOCTYPE html>';
      return {
        html: doctype + '\n' + clone.outerHTML,
        url: location.href,
        title: document.title || ''
      };
    })();
  `
}

async function buildAccessibilityElements(
  webContents: WebContents,
  maxElements: number,
  tabId: number,
  refStore?: RefStore,
  fallbackFrameId?: number,
  frameUrlIndex?: Map<string, number[]>
): Promise<{ elements: InteractiveElement[]; viewport: ViewportMetrics; scroll: ScrollMetrics; activeModal: ReadPageResult['activeModal'] | null }> {
  const elements: InteractiveElement[] = []
  const locators: Array<import('./refStore').RefLocator> = []

  let viewport: ViewportMetrics = { width: 0, height: 0 }
  let scroll: ScrollMetrics = { x: 0, y: 0 }

  await withDebugger(webContents, async (debuggerClient) => {
    await debuggerClient.sendCommand('Accessibility.enable').catch(() => {})
    await debuggerClient.sendCommand('DOM.enable').catch(() => {})
    await debuggerClient.sendCommand('Page.enable').catch(() => {})

    const frameIdUrlMap = new Map<string, string>()
    if (frameUrlIndex && frameUrlIndex.size) {
      const frameTreeResponse = await debuggerClient.sendCommand('Page.getFrameTree').catch(() => null)
      const frameTree = (frameTreeResponse as any)?.frameTree
      if (frameTree) {
        const walk = (node: any) => {
          if (node?.frame?.id && node?.frame?.url) {
            frameIdUrlMap.set(String(node.frame.id), String(node.frame.url))
          }
          const children = Array.isArray(node?.childFrames) ? node.childFrames : []
          children.forEach(walk)
        }
        walk(frameTree)
      }
    }

    const resolveFrameId = (cdpFrameId?: string): number | undefined => {
      if (!cdpFrameId || !frameUrlIndex) return undefined
      const url = frameIdUrlMap.get(cdpFrameId)
      if (!url) return undefined
      const candidates = frameUrlIndex.get(url)
      if (!candidates || !candidates.length) return undefined
      return candidates[0]
    }

    const response = await debuggerClient.sendCommand('Accessibility.getFullAXTree')
    const nodes = Array.isArray((response as any)?.nodes) ? ((response as any).nodes as AXNode[]) : []

    const signatureCounts = new Map<string, number>()

    for (const node of nodes) {
      if (elements.length >= maxElements) break
      if (!node || node.ignored) continue
      const backendNodeId = node.backendDOMNodeId
      if (!backendNodeId) continue

      const role = normalizeRole(getAxValue(node.role))
      if (!role) continue
      if (!CLICKABLE_ROLES.has(role) && !INPUT_ROLES.has(role)) continue

      const name = normalizeText(
        getAxValue(node.name) || getAxValue(node.value) || getAxValue(node.description) || ''
      )

      let tagName = role
      let href = ''
      let type = ''
      let placeholder = ''
      let value = ''
      let frameId: number | undefined = undefined
      let resolvedName = name

      let nodeId: number | undefined = undefined
      try {
        const nodeInfo = await debuggerClient.sendCommand('DOM.describeNode', {
          backendNodeId,
        })
        const domNode = (nodeInfo as any)?.node
        if (domNode) {
          nodeId = domNode.nodeId
          if (domNode.nodeName) {
            tagName = String(domNode.nodeName).toLowerCase()
          }
          if (typeof domNode.frameId === 'string') {
            frameId = resolveFrameId(domNode.frameId)
          }
          const attrs = parseAttributes(domNode.attributes)
          href = attrs.href || ''
          type = (attrs.type || '').toLowerCase()
          placeholder = attrs.placeholder || ''
          const ariaLabel = attrs['aria-label'] || ''
          const alt = attrs.alt || ''
          const title = attrs.title || ''
          if (!resolvedName) {
            const fallback = ariaLabel || placeholder || alt || title || ''
            if (fallback) resolvedName = fallback
          }
          value = attrs.value || ''
        }
      } catch (error) {
        // ignore describe errors
      }

      if (!resolvedName) {
        resolvedName = placeholder || href || ''
      }
      resolvedName = normalizeText(resolvedName)
      if (!frameId && node.frameId) {
        frameId = resolveFrameId(node.frameId)
      }

      const signature = `${frameId ?? fallbackFrameId ?? 0}|${role}|${resolvedName || tagName}`
      const nth = signatureCounts.get(signature) ?? 0
      signatureCounts.set(signature, nth + 1)

      const id = refStore ? refStore.assignId(tabId, signature, nth) : elements.length + 1
      const ref = `@e${id}`

      if (nodeId) {
        try {
          await debuggerClient.sendCommand('DOM.setAttributeValue', {
            nodeId,
            name: 'data-bret-id',
            value: String(id),
          })
        } catch (error) {
          // ignore attribute errors
        }
      }

      let bbox = { x: 0, y: 0, width: 0, height: 0 }
      try {
        const box = await debuggerClient.sendCommand('DOM.getBoxModel', { backendNodeId })
        const model = (box as any)?.model
        const quad = model?.border || model?.content
        if (Array.isArray(quad) && quad.length >= 8) {
          const xs = [quad[0], quad[2], quad[4], quad[6]]
          const ys = [quad[1], quad[3], quad[5], quad[7]]
          const minX = Math.min.apply(null, xs)
          const maxX = Math.max.apply(null, xs)
          const minY = Math.min.apply(null, ys)
          const maxY = Math.max.apply(null, ys)
          bbox = {
            x: Math.round(minX),
            y: Math.round(minY),
            width: Math.round(maxX - minX),
            height: Math.round(maxY - minY),
          }
        }
      } catch (error) {
        // ignore
      }

      const hidden = Boolean(getAxProperty(node, 'hidden')) || Boolean(node.ignored)
      const disabled = Boolean(getAxProperty(node, 'disabled'))
      const visible = !hidden && bbox.width > 1 && bbox.height > 1
      const enabled = !disabled

      const maskedValue = maskValue(value, type, resolvedName)

      elements.push({
        id,
        ref,
        frameId: frameId ?? fallbackFrameId,
        tagName,
        role,
        name: resolvedName,
        type,
        value: maskedValue,
        href,
        bbox,
        visible,
        enabled,
      })

      locators.push({
        id,
        ref,
        role,
        name: resolvedName,
        nth,
        frameId: frameId ?? fallbackFrameId,
        tagName,
        type,
        placeholder,
        href,
      })
    }

    refStore?.setSnapshot(tabId, locators)

    const metrics = await debuggerClient.sendCommand('Page.getLayoutMetrics').catch(() => null)
    const layoutViewport = (metrics as any)?.layoutViewport
    if (layoutViewport) {
      viewport = {
        width: Math.round(layoutViewport.clientWidth || 0),
        height: Math.round(layoutViewport.clientHeight || 0),
      }
      scroll = {
        x: Math.round(layoutViewport.pageX || 0),
        y: Math.round(layoutViewport.pageY || 0),
      }
    }
  })

  return { elements, viewport, scroll, activeModal: null }
}

function buildPageContent(params: {
  title: string
  headings: string[]
  textSnippet: string[]
  elements: InteractiveElement[]
  maxChars: number
}): string {
  const { title, headings, textSnippet, elements, maxChars } = params
  const lines: string[] = []
  const state = { charCount: 0 }

  const pushLine = (line: string) => {
    if (state.charCount >= maxChars) return
    const next = line + '\n'
    if (state.charCount + next.length > maxChars) {
      const remaining = maxChars - state.charCount
      if (remaining > 1) {
        lines.push(line.slice(0, remaining - 1))
        state.charCount = maxChars
      }
      return
    }
    lines.push(line)
    state.charCount += next.length
  }

  pushLine('=== 交互元素 ===')
  pushLine('必须使用元素 ID 执行动作（格式：@e12 或 12），不要使用文本标签。')
  pushLine('用户附图指定目标时：先调用 snapshot，用当前列表中与截图标题最一致的一项 ID，再立刻 elementAction；勿复用陈旧 @e 编号。')

  const clickable = elements.filter((el) => CLICKABLE_ROLES.has(el.role))
  const inputs = elements.filter((el) => INPUT_ROLES.has(el.role) || el.tagName === 'input' || el.tagName === 'textarea' || el.tagName === 'select')

  if (clickable.length) {
    pushLine('')
  pushLine('可点击:')
    clickable.forEach((item) => {
      const label = shorten(item.name || item.role || item.tagName, 80)
      const roleLabel = item.role && item.role !== item.tagName ? ` (${item.role})` : ''
      pushLine(`  ${item.ref || `@e${item.id}`} - ${label}${roleLabel}`)
    })
  }

  if (inputs.length) {
    pushLine('')
  pushLine('输入:')
    inputs.forEach((item) => {
      const label = shorten(item.name || item.role || item.tagName, 80)
      const roleLabel = item.role && item.role !== item.tagName ? ` (${item.role})` : ''
      const valueText = item.value ? ` [值: ${shorten(item.value, 80)}]` : ''
      pushLine(`  ${item.ref || `@e${item.id}`} - ${label}${roleLabel}${valueText}`)
    })
  }

  pushLine('')
  pushLine('用法:')
  pushLine('  点击: {"id":"@e12"} 或 {"id":12}')
  pushLine('  输入: {"id":"@e5","value":"..."}')
  pushLine('  选择: {"id":"@e7","value":"..."}')

  if (title) {
    pushLine('')
    pushLine('=== 页面摘要 ===')
    pushLine(`# ${title}`)
  }

  if (headings.length) {
    pushLine('')
    pushLine('## 页面标题')
    headings.slice(0, 20).forEach((heading) => {
      pushLine(`- ${heading}`)
    })
  }

  if (textSnippet.length) {
    pushLine('')
    pushLine('## 文本节选')
    textSnippet.slice(0, 80).forEach((line) => {
      pushLine(line)
    })
  }

  return lines.join('\n').trim()
}

function normalizeRole(role: string): string {
  return (role || '').toLowerCase().trim()
}

function getAxValue(value: AXValue | undefined): string {
  if (!value) return ''
  if (typeof value.value === 'string') return value.value
  if (typeof value.value === 'number' || typeof value.value === 'boolean') return String(value.value)
  return ''
}

function getAxProperty(node: AXNode, name: string): any {
  const props = node.properties || []
  const match = props.find((prop) => prop.name?.toLowerCase() === name.toLowerCase())
  return match?.value?.value
}

function parseAttributes(attrs?: string[]): Record<string, string> {
  const map: Record<string, string> = {}
  if (!Array.isArray(attrs)) return map
  for (let i = 0; i < attrs.length; i += 2) {
    const key = attrs[i]
    const value = attrs[i + 1]
    if (typeof key === 'string') {
      map[key] = typeof value === 'string' ? value : String(value ?? '')
    }
  }
  return map
}

function normalizeText(value: string): string {
  return (value || '').replace(/\s+/g, ' ').trim()
}

function shorten(value: string, maxLen: number): string {
  const trimmed = normalizeText(value)
  if (!trimmed) return ''
  if (trimmed.length <= maxLen) return trimmed
  return trimmed.slice(0, maxLen - 3) + '...'
}

function maskValue(value: string, inputType: string, name: string): string {
  if (!value) return ''
  const hint = `${name} ${inputType}`.toLowerCase()
  if (inputType === 'password' || /(password|passcode|otp|verification|code|pin|secret|token)/.test(hint)) {
    return '[REDACTED]'
  }
  return value
}

async function waitForDomReady(webContents: WebContents, timeoutMs: number): Promise<boolean> {
  if (webContents.isDestroyed()) return false
  if (!webContents.isLoading()) return true

  return new Promise((resolve) => {
    let settled = false
    const done = (result: boolean) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(result)
    }

    const cleanup = () => {
      clearTimeout(timer)
      webContents.removeListener('dom-ready', onReady)
      webContents.removeListener('did-finish-load', onReady)
      webContents.removeListener('did-fail-load', onFail)
      webContents.removeListener('destroyed', onFail)
    }

    const onReady = () => done(true)
    const onFail = () => done(false)
    const timer = setTimeout(() => done(false), timeoutMs)

    webContents.once('dom-ready', onReady)
    webContents.once('did-finish-load', onReady)
    webContents.once('did-fail-load', onFail)
    webContents.once('destroyed', onFail)
  })
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeoutId: NodeJS.Timeout | null = null
  const timeoutPromise = new Promise<T>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(message))
    }, timeoutMs)
  })

  try {
    return await Promise.race([promise, timeoutPromise])
  } finally {
    if (timeoutId) clearTimeout(timeoutId)
  }
}

async function withDebugger<T>(webContents: WebContents, handler: (debuggerClient: any) => Promise<T>): Promise<T> {
  const debuggerClient = webContents.debugger
  let attachedByUs = false
  if (!debuggerClient.isAttached()) {
    try {
      debuggerClient.attach('1.3')
      attachedByUs = true
    } catch (error) {
      throw error
    }
  }

  try {
    return await handler(debuggerClient)
  } finally {
    if (attachedByUs && debuggerClient.isAttached()) {
      try {
        debuggerClient.detach()
      } catch (error) {
        // ignore
      }
    }
  }
}
