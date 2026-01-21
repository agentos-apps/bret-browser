import { TabManager } from './TabManager'
import type { WebContents } from 'electron'
import {
  AgentEventBus,
  CrashWatchdog,
  DefaultActionWatchdog,
  SecurityWatchdog,
  type ActionErrorType,
  type ActionResult,
  type ElementAction,
  type NavigateAction,
  type TabsAction,
  type KeyboardAction,
  type PageAction,
} from './AgentEventBus'

type BBox = { x: number; y: number; width: number; height: number }

type InteractiveElement = {
  id: number
  tagName: string
  role: string
  name: string
  type?: string
  value?: string
  href?: string
  bbox: BBox
  visible: boolean
  enabled: boolean
}

type ReadPageResult = {
  url: string
  title: string
  content: string
  elements: InteractiveElement[]
  pageRevision: number
  activeModal?: { name: string; bbox: BBox } | null
}

export class AgentExecutor {
  private eventBus: AgentEventBus

  constructor(private tabManager: TabManager) {
    this.eventBus = new AgentEventBus(
      { tabManager },
      [new CrashWatchdog(), new SecurityWatchdog(), new DefaultActionWatchdog()]
    )
  }

  async readPage(): Promise<ReadPageResult | null> {
    const tab = this.tabManager.getActiveTab()
    if (!tab) return null
    const webContents = tab.view.webContents

    if (webContents.isDestroyed() || webContents.isCrashed()) {
      return null
    }

    if (webContents.isLoading()) {
      await this.waitForDomReady(webContents, 8000)
    }

    try {
      const result = await this.withTimeout(
        webContents.executeJavaScript(`
          (function() {
            const ID_ATTR = 'data-bret-id';
            const MAX_ELEMENTS = 300;
            const MAX_CHARS = 6000;
            const MAX_LABEL_LEN = 120;
            const MAX_VALUE_LEN = 120;

        function toArray(list) {
          return Array.prototype.slice.call(list);
        }

        function getStyle(el) {
          return window.getComputedStyle(el);
        }

        function isDisabled(el) {
          if (el.hasAttribute('disabled')) return true;
          const ariaDisabled = el.getAttribute('aria-disabled');
          return ariaDisabled === 'true';
        }

        function isHidden(el) {
          if (!el.isConnected) return true;
          const style = getStyle(el);
          if (style.display === 'none') return true;
          if (style.visibility === 'hidden') return true;
          if (parseFloat(style.opacity || '1') <= 0.01) return true;
          if (el.closest('[aria-hidden="true"]')) return true;
          const rect = el.getBoundingClientRect();
          if (rect.width < 4 || rect.height < 4) return true;
          return false;
        }

        function getLabelFromLabelFor(el) {
          if (!el.id) return '';
          if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
            const label = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
            return label ? label.textContent.trim() : '';
          }
          const labels = document.querySelectorAll('label');
          for (let i = 0; i < labels.length; i += 1) {
            const label = labels[i];
            if (label.htmlFor === el.id) return label.textContent.trim();
          }
          return '';
        }

        function getAccessibleName(el) {
          const ariaLabel = el.getAttribute('aria-label');
          if (ariaLabel) return ariaLabel.trim();

          const ariaLabelledBy = el.getAttribute('aria-labelledby');
          if (ariaLabelledBy) {
            const ids = ariaLabelledBy.split(' ').map(function(v) { return v.trim(); }).filter(Boolean);
            const parts = ids.map(function(id) {
              const node = document.getElementById(id);
              return node ? node.textContent.trim() : '';
            }).filter(Boolean);
            if (parts.length) return parts.join(' ');
          }

          if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
            const labelText = getLabelFromLabelFor(el);
            if (labelText) return labelText;
          }

          const alt = el.getAttribute('alt');
          if (alt) return alt.trim();

          const placeholder = el.getAttribute('placeholder');
          if (placeholder) return placeholder.trim();

          const title = el.getAttribute('title');
          if (title) return title.trim();

          const text = el.textContent ? el.textContent.trim() : '';
          if (text) return text;

          return '';
        }

        function getRole(el) {
          const role = el.getAttribute('role');
          if (role) return role.trim();
          const tag = el.tagName.toLowerCase();
          if (tag === 'a') return 'link';
          if (tag === 'button') return 'button';
          if (tag === 'input' || tag === 'textarea') return 'textbox';
          if (tag === 'select') return 'listbox';
          return tag;
        }

        function isInteractive(el) {
          const tag = el.tagName.toLowerCase();
          if (tag === 'a' || tag === 'button' || tag === 'input' || tag === 'select' || tag === 'textarea') {
            if (tag === 'input') {
              const type = (el.getAttribute('type') || '').toLowerCase();
              if (type === 'hidden') return false;
            }
            return true;
          }

          if (el.isContentEditable) return true;

          const role = (el.getAttribute('role') || '').toLowerCase();
          if (role === 'button' || role === 'link' || role === 'textbox') return true;

          if (el.hasAttribute('onclick')) return true;
          if (typeof el.onclick === 'function') return true;

          if (typeof el.tabIndex === 'number' && el.tabIndex >= 0) return true;

          return false;
        }

        function shorten(value, maxLen) {
          if (!value) return '';
          const trimmed = value.trim();
          if (trimmed.length <= maxLen) return trimmed;
          return trimmed.slice(0, maxLen - 3) + '...';
        }

        function sanitizeText(value) {
          if (!value) return '';
          return value.replace(/\\s+/g, ' ').trim();
        }

        function isLikelySensitive(el, name) {
          const type = (el.getAttribute('type') || '').toLowerCase();
          if (type === 'password') return true;
          const hint = [
            name,
            el.getAttribute('name') || '',
            el.getAttribute('autocomplete') || '',
            el.getAttribute('placeholder') || '',
            el.getAttribute('aria-label') || ''
          ].join(' ').toLowerCase();
          return /(password|passcode|otp|one[- ]time|verification|code|pin|secret|token)/.test(hint);
        }

        function maskValue(value, el, name) {
          if (!value) return '';
          if (isLikelySensitive(el, name)) return '[REDACTED]';
          return value;
        }

        function formatTaggedLine(item) {
          const label = shorten(item.name || '', MAX_LABEL_LEN) || item.role || item.tagName;
          if (item.tagName === 'input' || item.tagName === 'textarea' || item.tagName === 'select' || item.role === 'textbox') {
            const valueText = item.value ? ' (Value: "' + shorten(item.value, MAX_VALUE_LEN) + '")' : '';
            return '[Input: ' + label + ']' + valueText + ' (ID: ' + item.id + ')';
          }
          if (item.tagName === 'img') {
            return '![' + label + '] (ID: ' + item.id + ')';
          }
          return '[' + label + '] (ID: ' + item.id + ')';
        }

        function pushLine(lines, state, line) {
          if (state.charCount >= MAX_CHARS) return;
          const next = line + '\\n';
          if (state.charCount + next.length > MAX_CHARS) {
            const remaining = MAX_CHARS - state.charCount;
            if (remaining > 1) {
              lines.push(line.slice(0, remaining - 1));
              state.charCount = MAX_CHARS;
            }
            return;
          }
          lines.push(line);
          state.charCount += next.length;
        }

        // Cleanup existing IDs
        toArray(document.querySelectorAll('[' + ID_ATTR + ']')).forEach(function(el) {
          el.removeAttribute(ID_ATTR);
        });

        const elements = [];
        const candidates = toArray(document.querySelectorAll('a,button,input,select,textarea,[role],[tabindex],[contenteditable]'));
        let idCounter = 1;

        for (let i = 0; i < candidates.length; i += 1) {
          if (elements.length >= MAX_ELEMENTS) break;
          const el = candidates[i];
          if (!(el instanceof HTMLElement)) continue;
          if (!isInteractive(el)) continue;
          const visible = !isHidden(el);
          const enabled = !isDisabled(el);
          if (!visible || !enabled) continue;

          const id = idCounter++;
          el.setAttribute(ID_ATTR, String(id));

          const rect = el.getBoundingClientRect();
          const name = shorten(sanitizeText(getAccessibleName(el)), MAX_LABEL_LEN);
          const role = getRole(el);
          const tagName = el.tagName.toLowerCase();
          const value = (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)
            ? (el.value || '')
            : (el.isContentEditable ? (el.textContent || '') : '');
          const maskedValue = shorten(maskValue(value, el, name), MAX_VALUE_LEN);
          const href = tagName === 'a' && el.getAttribute('href') ? el.getAttribute('href') : '';
          const type = tagName === 'input' && el.getAttribute('type') ? el.getAttribute('type') : '';

          elements.push({
            id,
            tagName,
            role,
            name,
            type,
            value: maskedValue,
            href,
            bbox: {
              x: Math.round(rect.x),
              y: Math.round(rect.y),
              width: Math.round(rect.width),
              height: Math.round(rect.height)
            },
            visible,
            enabled
          });
        }

        const lines = [];
        const contentState = { charCount: 0 };
        const title = document.title || '';
        if (title) pushLine(lines, contentState, '# ' + title);

        const headings = toArray(document.querySelectorAll('h1, h2, h3')).map(function(el) {
          if (!(el instanceof HTMLElement)) return null;
          if (isHidden(el)) return null;
          const text = el.textContent ? sanitizeText(el.textContent) : '';
          if (!text) return null;
          return { tag: el.tagName.toLowerCase(), text: text };
        }).filter(Boolean);

        if (headings.length) {
          pushLine(lines, contentState, '');
          pushLine(lines, contentState, '## Headings');
          headings.forEach(function(heading) {
            if (!heading) return;
            const prefix = heading.tag === 'h1' ? '-' : heading.tag === 'h2' ? '-' : '-';
            pushLine(lines, contentState, prefix + ' ' + heading.text);
          });
        }

        const rawText = document.body && document.body.innerText ? document.body.innerText : '';
        const normalizedText = rawText.replace(/\\n{3,}/g, '\\n\\n').trim();
        const textSnippet = normalizedText.slice(0, 1600);

        if (textSnippet) {
          pushLine(lines, contentState, '');
          pushLine(lines, contentState, '## Page Text (excerpt)');
          textSnippet.split('\\n').forEach(function(line) {
            pushLine(lines, contentState, line);
          });
        }

        pushLine(lines, contentState, '');
        pushLine(lines, contentState, '## Tagged Elements');
        if (!elements.length) {
          pushLine(lines, contentState, '- (none found)');
        } else {
          elements.forEach(function(item) {
            pushLine(lines, contentState, '- ' + formatTaggedLine(item));
          });
        }

        let activeModal = null;
        const modal = document.querySelector('[role="dialog"][aria-modal="true"], [aria-modal="true"]');
        if (modal && modal instanceof HTMLElement && !isHidden(modal)) {
          const rect = modal.getBoundingClientRect();
          activeModal = {
            name: getAccessibleName(modal),
            bbox: {
              x: Math.round(rect.x),
              y: Math.round(rect.y),
              width: Math.round(rect.width),
              height: Math.round(rect.height)
            }
          };
        }

            return {
              url: location.href,
              title: document.title || '',
              content: lines.join('\\n').trim(),
              elements: elements,
              pageRevision: Date.now(),
              activeModal: activeModal
            };
          })();
        `),
        15000,
        'readPage timed out'
      )

      return {
        url: result.url || tab.url,
        title: result.title || tab.title,
        content: result.content,
        elements: result.elements,
        pageRevision: result.pageRevision,
        activeModal: result.activeModal ?? null
      }
    } catch (error) {
      console.error('readPage failed:', error)
      return null
    }
  }

  async executeAction(action: { type: 'click' | 'input'; id?: number; selector?: string; value?: string }): Promise<ActionResult> {
    if (action.selector) {
      return { success: false, error: { type: 'policy', message: 'Selector-based actions are not allowed' } }
    }
    if (!action.id) {
      return { success: false, error: { type: 'validation', message: 'Action requires id' } }
    }

    return this.eventBus.dispatch({
      type: 'element',
      payload: {
        action: action.type,
        id: action.id,
        value: action.value,
      },
    })
  }

  async executeTool(toolCall: { name: string; args?: any }): Promise<ActionResult> {
    if (!toolCall?.name) {
      return this.error('validation', 'Tool name is required')
    }

    const args = toolCall.args || {}

    if (toolCall.name === 'elementAction') {
      return this.dispatchElementAction(args)
    }
    if (toolCall.name === 'navigate') {
      return this.dispatchNavigate(args)
    }
    if (toolCall.name === 'tabsManage') {
      return this.dispatchTabs(args)
    }
    if (toolCall.name === 'keyboard') {
      return this.dispatchKeyboard(args)
    }
    if (toolCall.name === 'pageAction') {
      return this.dispatchPage(args)
    }
    if (toolCall.name === 'clickElement') {
      return this.dispatchElementAction({ action: 'click', id: args.id })
    }
    if (toolCall.name === 'inputElement') {
      return this.dispatchElementAction({ action: 'input', id: args.id, value: args.value })
    }

    return this.error('policy', `Unsupported tool: ${toolCall.name}`)
  }

  private error(type: ActionErrorType, message: string, context?: Record<string, unknown>): ActionResult {
    return { success: false, error: { type, message, context } }
  }

  private dispatchElementAction(args: any): Promise<ActionResult> {
    const action = args?.action as ElementAction
    if (!this.isElementAction(action)) {
      return Promise.resolve(this.error('validation', 'Unsupported element action', { action }))
    }
    const id = this.parseNumber(args?.id)
    if (!id) {
      return Promise.resolve(this.error('validation', 'Element id required'))
    }

    return this.eventBus.dispatch({
      type: 'element',
      payload: {
        action,
        id,
        value: args?.value,
        label: args?.label,
        clear: args?.clear,
        align: args?.align,
      },
    })
  }

  private dispatchNavigate(args: any): Promise<ActionResult> {
    const action = args?.action as NavigateAction
    if (!this.isNavigateAction(action)) {
      return Promise.resolve(this.error('validation', 'Unsupported navigate action', { action }))
    }

    return this.eventBus.dispatch({
      type: 'navigate',
      payload: {
        action,
        url: args?.url,
        newTab: args?.newTab,
      },
    })
  }

  private dispatchTabs(args: any): Promise<ActionResult> {
    const action = args?.action as TabsAction
    if (!this.isTabsAction(action)) {
      return Promise.resolve(this.error('validation', 'Unsupported tabs action', { action }))
    }

    return this.eventBus.dispatch({
      type: 'tabs',
      payload: {
        action,
        id: this.parseNumber(args?.id) ?? undefined,
        url: args?.url,
      },
    })
  }

  private dispatchKeyboard(args: any): Promise<ActionResult> {
    const action = args?.action as KeyboardAction
    if (!this.isKeyboardAction(action)) {
      return Promise.resolve(this.error('validation', 'Unsupported keyboard action', { action }))
    }

    return this.eventBus.dispatch({
      type: 'keyboard',
      payload: {
        action,
        key: args?.key,
        text: args?.text,
        modifiers: Array.isArray(args?.modifiers) ? args.modifiers : undefined,
      },
    })
  }

  private dispatchPage(args: any): Promise<ActionResult> {
    const action = args?.action as PageAction
    if (!this.isPageAction(action)) {
      return Promise.resolve(this.error('validation', 'Unsupported page action', { action }))
    }

    return this.eventBus.dispatch({
      type: 'page',
      payload: {
        action,
        direction: args?.direction,
        amount: args?.amount,
        x: args?.x,
        y: args?.y,
        ms: args?.ms,
      },
    })
  }

  private parseNumber(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value)
      return Number.isFinite(parsed) ? parsed : null
    }
    return null
  }

  private isElementAction(value: any): value is ElementAction {
    return ['click', 'input', 'select', 'focus', 'blur', 'hover', 'scrollIntoView'].includes(value)
  }

  private isNavigateAction(value: any): value is NavigateAction {
    return ['to', 'back', 'forward', 'refresh'].includes(value)
  }

  private isTabsAction(value: any): value is TabsAction {
    return ['list', 'new', 'close', 'switch'].includes(value)
  }

  private isKeyboardAction(value: any): value is KeyboardAction {
    return ['press', 'type', 'shortcut'].includes(value)
  }

  private isPageAction(value: any): value is PageAction {
    return ['scroll', 'wait'].includes(value)
  }

  private waitForDomReady(webContents: WebContents, timeoutMs: number): Promise<boolean> {
    if (webContents.isDestroyed()) return Promise.resolve(false)
    if (!webContents.isLoading()) return Promise.resolve(true)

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

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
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
}
