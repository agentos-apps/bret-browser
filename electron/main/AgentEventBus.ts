import { TabManager } from './TabManager'

export type ActionErrorType = 'validation' | 'execution' | 'policy' | 'timeout'

export type ActionError = {
  type: ActionErrorType
  message: string
  context?: Record<string, unknown>
}

export type ActionResult = {
  success: boolean
  error?: ActionError
  extracted_content?: string
  attachments?: string[]
  metadata?: Record<string, unknown>
}

export type ElementAction = 'click' | 'input' | 'select' | 'focus' | 'blur' | 'hover' | 'scrollIntoView'
export type NavigateAction = 'to' | 'back' | 'forward' | 'refresh'
export type TabsAction = 'list' | 'new' | 'close' | 'switch'
export type KeyboardAction = 'press' | 'type' | 'shortcut'
export type PageAction = 'scroll' | 'wait'

export type AgentEvent =
  | {
      type: 'element'
      payload: {
        action: ElementAction
        id: number
        value?: string
        label?: string
        clear?: boolean
        align?: 'start' | 'center' | 'end' | 'nearest'
      }
      timeoutMs?: number
    }
  | {
      type: 'navigate'
      payload: {
        action: NavigateAction
        url?: string
        newTab?: boolean
      }
      timeoutMs?: number
    }
  | {
      type: 'tabs'
      payload: {
        action: TabsAction
        id?: number
        url?: string
      }
      timeoutMs?: number
    }
  | {
      type: 'keyboard'
      payload: {
        action: KeyboardAction
        key?: string
        text?: string
        modifiers?: string[]
      }
      timeoutMs?: number
    }
  | {
      type: 'page'
      payload: {
        action: PageAction
        direction?: 'up' | 'down' | 'left' | 'right'
        amount?: number
        x?: number
        y?: number
        ms?: number
      }
      timeoutMs?: number
    }

type EventContext = {
  tabManager: TabManager
}

export interface AgentWatchdog {
  name: string
  before?(event: AgentEvent, context: EventContext): Promise<ActionResult | void> | ActionResult | void
  after?(event: AgentEvent, result: ActionResult, context: EventContext): Promise<ActionResult | void> | ActionResult | void
  handle?(event: AgentEvent, context: EventContext): Promise<ActionResult>
}

const DEFAULT_TIMEOUTS: Record<AgentEvent['type'], number> = {
  element: 15000,
  navigate: 30000,
  tabs: 8000,
  keyboard: 8000,
  page: 8000,
}

export class AgentEventBus {
  constructor(private context: EventContext, private watchdogs: AgentWatchdog[]) {}

  async dispatch(event: AgentEvent): Promise<ActionResult> {
    for (const watchdog of this.watchdogs) {
      if (!watchdog.before) continue
      const earlyResult = await watchdog.before(event, this.context)
      if (earlyResult) return earlyResult
    }

    const handler = this.watchdogs.find((watchdog) => watchdog.handle)
    if (!handler || !handler.handle) {
      return {
        success: false,
        error: { type: 'execution', message: `No handler for event: ${event.type}` },
      }
    }

    const timeoutMs = event.timeoutMs ?? this.resolveTimeout(event)
    let result: ActionResult

    try {
      result = await this.withTimeout(handler.handle(event, this.context), timeoutMs, event)
    } catch (error: any) {
      result = {
        success: false,
        error: {
          type: 'execution',
          message: error?.message || 'Unknown execution error',
          context: { event: event.type },
        },
      }
    }

    for (const watchdog of this.watchdogs) {
      if (!watchdog.after) continue
      const afterResult = await watchdog.after(event, result, this.context)
      if (afterResult) result = afterResult
    }

    return result
  }

  private resolveTimeout(event: AgentEvent): number {
    if (event.type === 'element' && event.payload.action === 'input') {
      return 60000
    }
    if (event.type === 'page' && event.payload.action === 'wait') {
      const ms = typeof event.payload.ms === 'number' ? event.payload.ms : DEFAULT_TIMEOUTS.page
      return Math.max(1000, ms)
    }
    return DEFAULT_TIMEOUTS[event.type]
  }

  private async withTimeout(
    promise: Promise<ActionResult>,
    timeoutMs: number,
    event: AgentEvent
  ): Promise<ActionResult> {
    if (!timeoutMs || timeoutMs <= 0) return promise

    let timeoutId: NodeJS.Timeout | null = null
    const timeoutPromise = new Promise<ActionResult>((resolve) => {
      timeoutId = setTimeout(() => {
        resolve({
          success: false,
          error: {
            type: 'timeout',
            message: `${event.type} timed out after ${timeoutMs}ms`,
            context: { timeoutMs, event: event.type },
          },
        })
      }, timeoutMs)
    })

    const result = await Promise.race([promise, timeoutPromise])
    if (timeoutId) clearTimeout(timeoutId)
    return result
  }
}

export class CrashWatchdog implements AgentWatchdog {
  name = 'CrashWatchdog'

  before(event: AgentEvent, context: EventContext): ActionResult | void {
    if (event.type === 'tabs') return
    const tab = context.tabManager.getActiveTab()
    if (!tab) {
      return { success: false, error: { type: 'execution', message: 'No active tab' } }
    }
    if (tab.view.webContents.isDestroyed()) {
      return { success: false, error: { type: 'execution', message: 'Active tab is destroyed' } }
    }
    if (tab.view.webContents.isCrashed()) {
      return { success: false, error: { type: 'execution', message: 'Active tab has crashed' } }
    }
  }
}

const parseDomainList = (input?: string): string[] =>
  (input || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)

const allowedDomains = parseDomainList(process.env.BROWSER_ALLOWED_DOMAINS)
const blockedDomains = parseDomainList(process.env.BROWSER_BLOCKED_DOMAINS)
const blockIps = ['1', 'true', 'yes'].includes((process.env.BROWSER_BLOCK_IPS || '').toLowerCase())

const matchesDomain = (hostname: string, list: string[]): boolean => {
  if (!list.length) return false
  return list.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))
}

const isIpHostname = (hostname: string): boolean => {
  if (!hostname) return false
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return true
  return hostname.includes(':')
}

export class SecurityWatchdog implements AgentWatchdog {
  name = 'SecurityWatchdog'

  before(event: AgentEvent): ActionResult | void {
    if (event.type !== 'navigate' || event.payload.action !== 'to') return
    const rawUrl = event.payload.url
    if (!rawUrl) return

    let hostname = ''
    try {
      const urlToCheck = rawUrl.includes('://') ? rawUrl : `https://${rawUrl}`
      hostname = new URL(urlToCheck).hostname.toLowerCase()
    } catch {
      return
    }

    if (blockIps && isIpHostname(hostname)) {
      return {
        success: false,
        error: {
          type: 'policy',
          message: 'Navigation to IP addresses is blocked by policy',
          context: { hostname },
        },
      }
    }

    if (blockedDomains.length && matchesDomain(hostname, blockedDomains)) {
      return {
        success: false,
        error: {
          type: 'policy',
          message: 'Navigation blocked by policy',
          context: { hostname },
        },
      }
    }

    if (allowedDomains.length && !matchesDomain(hostname, allowedDomains)) {
      return {
        success: false,
        error: {
          type: 'policy',
          message: 'Navigation is not allowed by policy',
          context: { hostname },
        },
      }
    }
  }
}

export class DefaultActionWatchdog implements AgentWatchdog {
  name = 'DefaultActionWatchdog'

  async handle(event: AgentEvent, context: EventContext): Promise<ActionResult> {
    switch (event.type) {
      case 'element':
        return this.handleElement(event.payload, context)
      case 'navigate':
        return this.handleNavigate(event.payload, context)
      case 'tabs':
        return this.handleTabs(event.payload, context)
      case 'keyboard':
        return this.handleKeyboard(event.payload, context)
      case 'page':
        return this.handlePage(event.payload, context)
      default:
        return { success: false, error: { type: 'validation', message: `Unsupported event type: ${event.type}` } }
    }
  }

  private error(type: ActionErrorType, message: string, context?: Record<string, unknown>): ActionResult {
    return { success: false, error: { type, message, context } }
  }

  private async handleElement(
    payload: Extract<AgentEvent, { type: 'element' }>['payload'],
    context: EventContext
  ): Promise<ActionResult> {
    const tab = context.tabManager.getActiveTab()
    if (!tab) return this.error('execution', 'No active tab')

    const selector = `[data-bret-id="${payload.id}"]`
    const action = payload.action
    const align = payload.align || 'center'

    const commonScript = `
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('Element not found: ' + ${JSON.stringify(selector)});
      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: ${JSON.stringify(align)}, inline: 'center' });
      }
      if (typeof el.focus === 'function') {
        el.focus({ preventScroll: true });
      }
    `

    try {
      if (action === 'click') {
        const script = `
          (function() {
            ${commonScript}
            const eventOpts = { bubbles: true, cancelable: true, view: window };
            el.dispatchEvent(new MouseEvent('mouseover', eventOpts));
            el.dispatchEvent(new MouseEvent('mousedown', eventOpts));
            el.dispatchEvent(new MouseEvent('mouseup', eventOpts));
            if (typeof el.click === 'function') {
              el.click();
            } else {
              el.dispatchEvent(new MouseEvent('click', eventOpts));
            }
            return true;
          })();
        `
        await tab.view.webContents.executeJavaScript(script)
      } else if (action === 'input') {
        if (payload.value === undefined) {
          return this.error('validation', 'Value required for input action')
        }
        const clear = payload.clear !== false
        const script = `
          (function() {
            ${commonScript}
            const value = ${JSON.stringify(payload.value)};
            const clear = ${JSON.stringify(clear)};
            const tag = el.tagName ? el.tagName.toLowerCase() : '';
            function setNativeValue(target, nextValue) {
              if (!target) return;
              const proto = Object.getPrototypeOf(target);
              const desc = Object.getOwnPropertyDescriptor(proto, 'value');
              if (desc && typeof desc.set === 'function') {
                desc.set.call(target, nextValue);
              } else {
                target.value = nextValue;
              }
            }
            if (el.isContentEditable) {
              if (clear) el.textContent = '';
              el.textContent = value;
            } else if (tag === 'input') {
              if (clear) setNativeValue(el, '');
              setNativeValue(el, value);
            } else if (tag === 'textarea') {
              const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
              if (setter && typeof setter.set === 'function') {
                if (clear) setter.set.call(el, '');
                setter.set.call(el, value);
              } else {
                if (clear) el.value = '';
                el.value = value;
              }
            } else if (tag === 'select') {
              el.value = value;
            } else {
              if (clear) el.textContent = '';
              el.textContent = value;
            }
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof el.blur === 'function') {
              el.blur();
            }
            return true;
          })();
        `
        await tab.view.webContents.executeJavaScript(script)
      } else if (action === 'select') {
        const value = payload.value || ''
        const label = payload.label || ''
        if (!value && !label) {
          return this.error('validation', 'Select action requires value or label')
        }
        const script = `
          (function() {
            ${commonScript}
            const tag = el.tagName ? el.tagName.toLowerCase() : '';
            if (tag !== 'select') {
              throw new Error('Element is not a select');
            }
            const value = ${JSON.stringify(value)};
            const label = ${JSON.stringify(label)};
            const options = Array.from(el.options || []);
            let target = null;
            if (value) {
              target = options.find(opt => opt.value === value);
            }
            if (!target && label) {
              target = options.find(opt => (opt.label || opt.textContent || '').trim() === label);
            }
            if (!target) {
              throw new Error('Select option not found');
            }
            el.value = target.value;
            target.selected = true;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
          })();
        `
        await tab.view.webContents.executeJavaScript(script)
      } else if (action === 'focus' || action === 'blur' || action === 'hover' || action === 'scrollIntoView') {
        const script = `
          (function() {
            ${commonScript}
            if (${JSON.stringify(action)} === 'blur' && typeof el.blur === 'function') {
              el.blur();
            }
            if (${JSON.stringify(action)} === 'hover') {
              const eventOpts = { bubbles: true, cancelable: true, view: window };
              el.dispatchEvent(new MouseEvent('mouseover', eventOpts));
              el.dispatchEvent(new MouseEvent('mousemove', eventOpts));
            }
            return true;
          })();
        `
        await tab.view.webContents.executeJavaScript(script)
      } else {
        return this.error('validation', `Unsupported element action: ${action}`)
      }

      return {
        success: true,
        metadata: {
          action: {
            type: action,
            id: payload.id,
          },
        },
      }
    } catch (error: any) {
      return this.error('execution', error?.message || 'Element action failed', {
        action: { type: action, id: payload.id },
      })
    }
  }

  private async handleNavigate(
    payload: Extract<AgentEvent, { type: 'navigate' }>['payload'],
    context: EventContext
  ): Promise<ActionResult> {
    const action = payload.action
    const tabManager = context.tabManager

    if (action === 'to') {
      if (!payload.url) return this.error('validation', 'URL required for navigation')
      const normalizedUrl =
        payload.url.startsWith('http://') || payload.url.startsWith('https://') || payload.url.startsWith('file://')
          ? payload.url
          : `https://${payload.url}`

      if (payload.newTab) {
        const tab = tabManager.createTab(normalizedUrl)
        return { success: true, metadata: { tabId: tab.id, url: normalizedUrl, newTab: true } }
      }

      const tab = tabManager.getActiveTab()
      if (!tab) return this.error('execution', 'No active tab')
      await tab.view.webContents.loadURL(normalizedUrl)
      return { success: true, metadata: { url: normalizedUrl } }
    }

    const tab = tabManager.getActiveTab()
    if (!tab) return this.error('execution', 'No active tab')

    if (action === 'back') {
      if (!tab.view.webContents.canGoBack()) {
        return this.error('validation', 'Cannot go back')
      }
      tab.view.webContents.goBack()
      return { success: true, metadata: { action } }
    }

    if (action === 'forward') {
      if (!tab.view.webContents.canGoForward()) {
        return this.error('validation', 'Cannot go forward')
      }
      tab.view.webContents.goForward()
      return { success: true, metadata: { action } }
    }

    if (action === 'refresh') {
      tab.view.webContents.reload()
      return { success: true, metadata: { action } }
    }

    return this.error('validation', `Unsupported navigation action: ${action}`)
  }

  private async handleTabs(
    payload: Extract<AgentEvent, { type: 'tabs' }>['payload'],
    context: EventContext
  ): Promise<ActionResult> {
    const action = payload.action
    const tabManager = context.tabManager

    if (action === 'list') {
      return {
        success: true,
        metadata: {
          tabs: tabManager.listTabs(),
          activeTabId: tabManager.getActiveTabId(),
        },
      }
    }

    if (action === 'new') {
      const tab = tabManager.createTab(payload.url)
      return {
        success: true,
        metadata: {
          tabId: tab.id,
          url: tab.url,
        },
      }
    }

    if (action === 'close') {
      if (!payload.id) return this.error('validation', 'Tab id required for close')
      if (!tabManager.getTab(payload.id)) {
        return this.error('validation', 'Tab not found', { id: payload.id })
      }
      tabManager.closeTab(payload.id)
      return { success: true, metadata: { tabId: payload.id } }
    }

    if (action === 'switch') {
      if (!payload.id) return this.error('validation', 'Tab id required for switch')
      if (!tabManager.getTab(payload.id)) {
        return this.error('validation', 'Tab not found', { id: payload.id })
      }
      tabManager.setActiveTab(payload.id)
      return { success: true, metadata: { tabId: payload.id } }
    }

    return this.error('validation', `Unsupported tabs action: ${action}`)
  }

  private async handleKeyboard(
    payload: Extract<AgentEvent, { type: 'keyboard' }>['payload'],
    context: EventContext
  ): Promise<ActionResult> {
    const tab = context.tabManager.getActiveTab()
    if (!tab) return this.error('execution', 'No active tab')

    const action = payload.action
    const modifiers = this.normalizeModifiers(payload.modifiers)

    if (action === 'type') {
      const text = payload.text ?? ''
      if (!text) return this.error('validation', 'Text required for keyboard type')
      tab.view.webContents.insertText(text)
      return { success: true, metadata: { action, length: text.length } }
    }

    if (action === 'press' || action === 'shortcut') {
      const key = payload.key
      if (!key) return this.error('validation', 'Key required for keyboard press')
      tab.view.webContents.sendInputEvent({ type: 'keyDown', keyCode: key, modifiers })
      tab.view.webContents.sendInputEvent({ type: 'keyUp', keyCode: key, modifiers })
      return { success: true, metadata: { action, key, modifiers } }
    }

    return this.error('validation', `Unsupported keyboard action: ${action}`)
  }

  private async handlePage(
    payload: Extract<AgentEvent, { type: 'page' }>['payload'],
    context: EventContext
  ): Promise<ActionResult> {
    const tab = context.tabManager.getActiveTab()
    if (!tab) return this.error('execution', 'No active tab')

    const action = payload.action
    if (action === 'scroll') {
      let x = payload.x ?? 0
      let y = payload.y ?? 0
      if ((payload.direction && payload.amount !== undefined) || payload.direction) {
        const amount = payload.amount ?? 600
        if (payload.direction === 'up') y = -amount
        if (payload.direction === 'down') y = amount
        if (payload.direction === 'left') x = -amount
        if (payload.direction === 'right') x = amount
      }
      const script = `(function() { window.scrollBy(${Math.round(x)}, ${Math.round(y)}); return true; })();`
      await tab.view.webContents.executeJavaScript(script)
      return { success: true, metadata: { action, x, y } }
    }

    if (action === 'wait') {
      const ms = payload.ms
      if (!ms || ms <= 0) return this.error('validation', 'ms required for wait')
      await new Promise((resolve) => setTimeout(resolve, ms))
      return { success: true, metadata: { action, ms } }
    }

    return this.error('validation', `Unsupported page action: ${action}`)
  }

  private normalizeModifiers(modifiers?: string[]): string[] | undefined {
    if (!modifiers || !modifiers.length) return undefined
    const normalized = modifiers.map((mod) => {
      const lowered = mod.toLowerCase()
      if (lowered === 'ctrl') return 'control'
      if (lowered === 'cmd') return 'command'
      return lowered
    })
    return Array.from(new Set(normalized))
  }
}
