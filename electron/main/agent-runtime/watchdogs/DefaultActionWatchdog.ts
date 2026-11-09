import type { WebContents, WebFrameMain } from 'electron'
import type { ActionErrorType, ActionResult, AgentEvent, AgentWatchdog, EventContext, VisualTarget } from '../types'
import { readPageFromTab } from '../readPage'

const raw = String.raw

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
      case 'visual':
        return this.handleVisual(event.payload, context)
      default:
        return { success: false, error: { type: 'validation', message: `Unsupported event type: ${(event as any).type}` } }
    }
  }

  private error(type: ActionErrorType, message: string, context?: Record<string, unknown>): ActionResult {
    return { success: false, error: { type, message, context } }
  }

  private resolveToolTab(context: EventContext) {
    if (typeof context.targetTabId === 'number') {
      const bound = context.tabManager.getTab(context.targetTabId)
      if (bound) return bound
    }
    return context.tabManager.getActiveTab()
  }

  private async handleElement(
    payload: Extract<AgentEvent, { type: 'element' }>['payload'],
    context: EventContext,
    resnapshotRetried = false,
  ): Promise<ActionResult> {
    const tab = this.resolveToolTab(context)
    if (!tab) return this.error('execution', 'No active tab')

    const targetFrame = this.resolveFrame(tab.view.webContents, payload.frameId)
    if (!targetFrame) {
      return this.error('validation', 'Target frame not found', { frameId: payload.frameId })
    }
    if (targetFrame.isDestroyed() || targetFrame.detached) {
      return this.error('execution', 'Target frame is not available', { frameId: payload.frameId })
    }

    // 检查 frame 是否可访问（跨域 frame 无法执行脚本）
    const frameAccessible = await this.checkFrameAccessible(targetFrame)
    if (!frameAccessible.accessible) {
      return this.error('execution', frameAccessible.reason || 'Frame is not accessible', {
        frameId: payload.frameId,
        frameUrl: frameAccessible.url,
      })
    }

    const selector = `[data-bret-id="${payload.id}"]`
    const locator = context.refStore?.getLocator(tab.id, payload.id)
    const action = payload.action
    const align = payload.align || 'center'

    if (action === 'input' && payload.value === undefined) {
      return this.error('validation', 'Value required for input action')
    }
    if (action === 'select') {
      const hasValue = payload.value !== undefined && payload.value !== null && String(payload.value) !== ''
      const hasLabel = payload.label !== undefined && payload.label !== null && String(payload.label) !== ''
      if (!hasValue && !hasLabel) {
        return this.error('validation', 'Select action requires value or label')
      }
    }

    const commonScript = raw`
      const ACTION = ${JSON.stringify(action)};
      const TARGET_ID = ${JSON.stringify(payload.id)};
      const LOCATOR = ${JSON.stringify(locator ?? null)};
      const ID_ATTR = 'data-bret-id';

      function normalizeText(value) {
        return (value || '').replace(/\\s+/g, ' ').trim();
      }

      function getLabelFromLabelFor(el) {
        if (!el || !el.id) return '';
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
        if (!el) return '';
        const ariaLabel = el.getAttribute('aria-label');
        if (ariaLabel) return ariaLabel.trim();
        const labelledBy = el.getAttribute('aria-labelledby');
        if (labelledBy) {
          const ids = labelledBy.split(' ').map((v) => v.trim()).filter(Boolean);
          const parts = ids.map((id) => {
            const node = document.getElementById(id);
            return node ? node.textContent.trim() : '';
          }).filter(Boolean);
          if (parts.length) return parts.join(' ');
        }
        const labelText = getLabelFromLabelFor(el);
        if (labelText) return labelText;
        const alt = el.getAttribute('alt');
        if (alt) return alt.trim();
        const placeholder = el.getAttribute('placeholder');
        if (placeholder) return placeholder.trim();
        const title = el.getAttribute('title');
        if (title) return title.trim();
        const text = el.textContent ? el.textContent.trim() : '';
        return text;
      }

      function isHidden(el) {
        if (!el || !el.isConnected) return true;
        const style = window.getComputedStyle(el);
        if (style.display === 'none') return true;
        if (style.visibility === 'hidden') return true;
        if (parseFloat(style.opacity || '1') <= 0.01) return true;
        const rect = el.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) return true;
        return false;
      }

      function namesMatch(expected, actual) {
        if (!expected) return true;
        if (!actual) return false;
        if (expected === actual) return true;
        if (actual.includes(expected) || expected.includes(actual)) return true;
        const prefix = 10;
        if (expected.length >= prefix && actual.length >= prefix && expected.slice(0, prefix) === actual.slice(0, prefix)) {
          return true;
        }
        return false;
      }

      function hrefMatches(expectedHref, actualHref) {
        if (!expectedHref) return true;
        if (!actualHref) return false;
        if (expectedHref === actualHref) return true;
        return actualHref.endsWith(expectedHref) || expectedHref.endsWith(actualHref);
      }

      function matchByRole(locator) {
        if (!locator) return null;
        const role = (locator.role || '').toLowerCase();
        const name = normalizeText(locator.name || '');
        let candidates = [];
        if (role === 'link') {
          candidates = Array.from(document.querySelectorAll('a, [role="link"]'));
        } else if (role === 'button') {
          candidates = Array.from(document.querySelectorAll('button, input[type="button"], input[type="submit"], [role="button"]'));
        } else if (role === 'textbox' || role === 'searchbox') {
          candidates = Array.from(document.querySelectorAll('input:not([type="hidden"]), textarea, [role="textbox"], [contenteditable="true"]'));
        } else if (role === 'checkbox') {
          candidates = Array.from(document.querySelectorAll('input[type="checkbox"], [role="checkbox"]'));
        } else if (role === 'radio') {
          candidates = Array.from(document.querySelectorAll('input[type="radio"], [role="radio"]'));
        } else if (role === 'combobox' || role === 'listbox') {
          candidates = Array.from(document.querySelectorAll('select, [role="combobox"], [role="listbox"]'));
        } else {
          candidates = Array.from(document.querySelectorAll('[role]'));
        }
        const filtered = candidates.filter((el) => el instanceof HTMLElement);
        function filterMatches(requireExactName) {
          return filtered.filter((el) => {
            const accessible = normalizeText(getAccessibleName(el));
            if (name) {
              const ok = requireExactName ? accessible === name : namesMatch(name, accessible);
              if (!ok) return false;
            }
            if (locator.tagName && el.tagName.toLowerCase() !== locator.tagName) return false;
            if (locator.href) {
              const href = el.getAttribute('href') || '';
              if (!hrefMatches(locator.href, href)) return false;
            }
            if (locator.type) {
              const type = (el.getAttribute('type') || '').toLowerCase();
              if (type && type !== locator.type) return false;
            }
            if (locator.placeholder) {
              const placeholder = el.getAttribute('placeholder') || '';
              if (placeholder && placeholder !== locator.placeholder) return false;
            }
            return true;
          });
        }
        let matched = filterMatches(true);
        if (!matched.length) matched = filterMatches(false);
        matched = matched.filter((el) => !isHidden(el));
        const index = typeof locator.nth === 'number' ? locator.nth : 0;
        if (matched[index]) return matched[index];
        if (!name) return null;
        const textCandidates = Array.from(document.querySelectorAll('a, button, [role="button"], [role="link"], li, div, span, p'));
        const textMatched = textCandidates.filter((el) => el instanceof HTMLElement && !isHidden(el) && namesMatch(name, normalizeText(getAccessibleName(el))));
        return textMatched[index] || textMatched[0] || null;
      }

      let el = document.querySelector(${JSON.stringify(selector)});
      if (!el && LOCATOR) {
        el = matchByRole(LOCATOR);
        if (el) {
          try { el.setAttribute(ID_ATTR, String(TARGET_ID)); } catch (e) {}
        }
      }
      function bretError(type, message) {
        const error = new Error('BretError:' + type + ':' + message);
        throw error;
      }
      if (!el) bretError('not_found', 'Element not found');
      const computed = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const elIsHidden =
        computed.display === 'none' ||
        computed.visibility === 'hidden' ||
        parseFloat(computed.opacity || '1') <= 0.01 ||
        rect.width < 2 ||
        rect.height < 2;
      if ((ACTION === 'click' || ACTION === 'input' || ACTION === 'select' || ACTION === 'hover' || ACTION === 'focus') && elIsHidden) {
        bretError('not_visible', 'Element is not visible');
      }
      const ariaDisabled = el.getAttribute('aria-disabled');
      if ((ACTION === 'click' || ACTION === 'input' || ACTION === 'select') && (el.hasAttribute('disabled') || ariaDisabled === 'true')) {
        bretError('blocked', 'Element is disabled');
      }
      if ((ACTION === 'click' || ACTION === 'input') && rect.width > 0 && rect.height > 0) {
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const topEl = document.elementFromPoint(centerX, centerY);
        if (topEl && !el.contains(topEl)) {
          bretError('blocked', 'Element is covered');
        }
      }
      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: ${JSON.stringify(align)}, inline: 'center' });
      }
      if (typeof el.focus === 'function') {
        el.focus({ preventScroll: true });
      }
    `

    try {
      let cueError: ActionResult['error'] | undefined
      if (action === 'click' || action === 'input' || action === 'select' || action === 'focus' || action === 'blur') {
        const cueResult = await this.showActionCue(targetFrame, {
          id: payload.id,
          label: payload.label,
          align,
          locator: locator ?? null,
        })
        if (cueResult.success) {
          await new Promise((resolve) => setTimeout(resolve, 450))
        } else {
          cueError = cueResult.error
        }
      }

      if (action === 'click') {
        const script = raw`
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
        await targetFrame.executeJavaScript(script)
      } else if (action === 'input') {
        const clear = payload.clear !== false
        const script = raw`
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
        await targetFrame.executeJavaScript(script)
      } else if (action === 'select') {
        const value = payload.value || ''
        const label = payload.label || ''
        const script = raw`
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
        await targetFrame.executeJavaScript(script)
      } else if (action === 'focus' || action === 'blur' || action === 'hover' || action === 'scrollIntoView') {
        const script = raw`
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
        await targetFrame.executeJavaScript(script)
      } else {
        return this.error('validation', `Unsupported element action: ${action}`)
      }

      const result: ActionResult = {
        success: true,
        metadata: {
          action: {
            type: action,
            id: payload.id,
          },
        },
      }
      if (cueError) {
        result.metadata = { ...(result.metadata || {}), cueError }
      }
      if (action === 'click' || action === 'input' || action === 'select') {
        const snapshot = await readPageFromTab(tab, {}, context.refStore)
        if (snapshot) {
          result.metadata = {
            ...(result.metadata || {}),
            page: {
              url: snapshot.url,
              title: snapshot.title,
              contentPreview: snapshot.content.slice(0, 800),
              elementCount: snapshot.elements.length,
              frameCount: snapshot.frames.length,
              viewport: snapshot.viewport,
              scroll: snapshot.scroll,
            },
          }
          result.extracted_content = `Page updated after ${action}: ${snapshot.title || snapshot.url}`
        }
      }
      return result
    } catch (error: any) {
      const errorMessage = this.extractErrorMessage(error)
      const parsed = this.parseScriptError(errorMessage)
      if (!resnapshotRetried && parsed?.type === 'not_found' && context.refStore) {
        await readPageFromTab(tab, {}, context.refStore)
        return this.handleElement(payload, context, true)
      }
      if (parsed) {
        return this.error(parsed.type, parsed.message, {
          action: { type: action, id: payload.id },
        })
      }
      // 提供更详细的错误上下文
      const errorContext: Record<string, unknown> = {
        action: { type: action, id: payload.id },
        frameId: payload.frameId,
      }
      if (error?.name) errorContext.errorName = error.name
      if (error?.code) errorContext.errorCode = error.code

      return this.error('execution', errorMessage || 'Element action failed', errorContext)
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
      if (!tab.view.webContents.navigationHistory.canGoBack()) {
        return this.error('validation', 'Cannot go back')
      }
      tab.view.webContents.navigationHistory.goBack()
      return { success: true, metadata: { action } }
    }

    if (action === 'forward') {
      if (!tab.view.webContents.navigationHistory.canGoForward()) {
        return this.error('validation', 'Cannot go forward')
      }
      tab.view.webContents.navigationHistory.goForward()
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
    const tab = this.resolveToolTab(context)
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
      tab.view.webContents.sendInputEvent({ type: 'keyDown', keyCode: key, modifiers: modifiers as any })
      tab.view.webContents.sendInputEvent({ type: 'keyUp', keyCode: key, modifiers: modifiers as any })
      return { success: true, metadata: { action, key, modifiers } }
    }

    return this.error('validation', `Unsupported keyboard action: ${action}`)
  }

  private async handlePage(
    payload: Extract<AgentEvent, { type: 'page' }>['payload'],
    context: EventContext
  ): Promise<ActionResult> {
    const tab = this.resolveToolTab(context)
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
      const script = raw`(function() { window.scrollBy(${Math.round(x)}, ${Math.round(y)}); return true; })();`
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

  private async handleVisual(
    payload: Extract<AgentEvent, { type: 'visual' }>['payload'],
    context: EventContext
  ): Promise<ActionResult> {
    const tab = this.resolveToolTab(context)
    if (!tab) return this.error('execution', 'No active tab')

    const webContents = tab.view.webContents
    const frames = webContents.mainFrame.framesInSubtree.length
      ? webContents.mainFrame.framesInSubtree
      : [webContents.mainFrame]

    if (payload.action === 'clear') {
      const script = raw`
        (function() {
          const highlight = document.getElementById('__bret-highlight-layer');
          if (highlight) highlight.remove();
          const cursor = document.getElementById('__bret-ghost-cursor');
          if (cursor) cursor.remove();
          return true;
        })();
      `
      for (const frame of frames) {
        if (frame.isDestroyed() || frame.detached) continue
        try {
          await frame.executeJavaScript(script)
        } catch {
        }
      }
      return { success: true, metadata: { action: payload.action } }
    }

    if (payload.action === 'ghostCursor') {
      const target = Array.isArray(payload.targets) ? payload.targets[0] : undefined
      if (!target) {
        return this.error('validation', 'ghostCursor requires a target')
      }
      const frame = this.resolveFrame(webContents, target.frameId)
      if (!frame) return this.error('validation', 'Target frame not found', { frameId: target.frameId })
      const script = raw`
        (function() {
          const TARGET_ID = ${JSON.stringify(target.id)};
          const el = document.querySelector('[data-bret-id="' + TARGET_ID + '"]');
          if (!el) throw new Error('BretError:not_found:Element not found');
          const rect = el.getBoundingClientRect();
          const size = 12;
          const cursorId = '__bret-ghost-cursor';
          let cursor = document.getElementById(cursorId);
          if (!cursor) {
            cursor = document.createElement('div');
            cursor.id = cursorId;
            cursor.style.position = 'fixed';
            cursor.style.width = size + 'px';
            cursor.style.height = size + 'px';
            cursor.style.border = '2px solid #5b7cfa';
            cursor.style.borderRadius = '50%';
            cursor.style.background = 'rgba(91, 124, 250, 0.18)';
            cursor.style.boxShadow = '0 0 12px rgba(91, 124, 250, 0.45)';
            cursor.style.pointerEvents = 'none';
            cursor.style.zIndex = '2147483647';
            cursor.style.transition = 'transform 220ms ease, opacity 160ms ease';
            cursor.style.opacity = '0';
            document.documentElement.appendChild(cursor);
          }
          const x = rect.left + rect.width / 2 - size / 2;
          const y = rect.top + rect.height / 2 - size / 2;
          cursor.style.transform = 'translate(' + Math.round(x) + 'px, ' + Math.round(y) + 'px)';
          cursor.style.opacity = '1';
          const hoverMs = ${JSON.stringify(payload.hoverMs || 500)};
          if (hoverMs > 0) {
            setTimeout(() => {
              if (cursor) cursor.style.opacity = '0';
            }, hoverMs);
          }
          return true;
        })();
      `
      try {
        await frame.executeJavaScript(script)
        return { success: true, metadata: { action: payload.action, id: target.id } }
      } catch (error: any) {
        const parsed = this.parseScriptError(error?.message)
        if (parsed) {
          return this.error(parsed.type, parsed.message, { action: payload.action, id: target.id })
        }
        return this.error('execution', error?.message || 'ghostCursor failed', { action: payload.action, id: target.id })
      }
    }

    if (payload.action === 'highlight') {
      const targets = Array.isArray(payload.targets) ? payload.targets : []
      if (!targets.length) {
        return this.error('validation', 'highlight requires targets')
      }
      const grouped = new Map<number, VisualTarget[]>()
      const fallbackFrameId = webContents.mainFrame.frameTreeNodeId
      for (const target of targets) {
        const frameId = target.frameId ?? fallbackFrameId
        const list = grouped.get(frameId) || []
        list.push(target)
        grouped.set(frameId, list)
      }

      const durationMs = payload.durationMs ?? 0
      for (const [frameId, frameTargets] of grouped) {
        const frame = this.resolveFrame(webContents, frameId)
        if (!frame) continue
        const script = raw`
          (function() {
            const targets = ${JSON.stringify(frameTargets)};
            const layerId = '__bret-highlight-layer';
            let layer = document.getElementById(layerId);
            if (!layer) {
              layer = document.createElement('div');
              layer.id = layerId;
              layer.style.position = 'fixed';
              layer.style.top = '0';
              layer.style.left = '0';
              layer.style.width = '100%';
              layer.style.height = '100%';
              layer.style.pointerEvents = 'none';
              layer.style.zIndex = '2147483646';
              document.documentElement.appendChild(layer);
            }
            layer.innerHTML = '';
            targets.forEach((target) => {
              const el = document.querySelector('[data-bret-id="' + target.id + '"]');
              if (!el) return;
              const rect = el.getBoundingClientRect();
              if (rect.width < 2 || rect.height < 2) return;
              const box = document.createElement('div');
              const color = target.color || '#5b7cfa';
              box.style.position = 'fixed';
              box.style.left = Math.round(rect.left) + 'px';
              box.style.top = Math.round(rect.top) + 'px';
              box.style.width = Math.round(rect.width) + 'px';
              box.style.height = Math.round(rect.height) + 'px';
              box.style.border = '2px solid ' + color;
              box.style.borderRadius = '6px';
              box.style.boxShadow = '0 0 0 2px rgba(255,255,255,0.6) inset';
              box.style.background = 'rgba(91, 124, 250, 0.1)';
              box.style.boxSizing = 'border-box';
              const label = document.createElement('div');
              label.textContent = target.label || String(target.id);
              label.style.position = 'fixed';
              label.style.left = Math.round(rect.left) + 'px';
              label.style.top = Math.max(0, Math.round(rect.top) - 20) + 'px';
              label.style.padding = '2px 6px';
              label.style.background = color;
              label.style.color = '#fff';
              label.style.fontSize = '11px';
              label.style.fontFamily = 'system-ui, sans-serif';
              label.style.borderRadius = '999px';
              label.style.boxShadow = '0 4px 12px rgba(0,0,0,0.18)';
              label.style.pointerEvents = 'none';
              layer.appendChild(box);
              layer.appendChild(label);
            });
            const durationMs = ${JSON.stringify(durationMs)};
            if (durationMs > 0) {
              setTimeout(() => {
                if (layer) layer.remove();
              }, durationMs);
            }
            return true;
          })();
        `
        try {
          await frame.executeJavaScript(script)
        } catch {
        }
      }

      return { success: true, metadata: { action: payload.action, count: targets.length } }
    }

    return this.error('validation', `Unsupported visual action: ${payload.action}`)
  }

  private async showActionCue(
    frame: WebFrameMain,
    payload: { id: number; label?: string; align?: string; locator?: Record<string, unknown> | null }
  ): Promise<ActionResult> {
    const durationMs = 500
    const hoverMs = 320
    const label = payload.label || String(payload.id)
    const align = payload.align || 'center'
    const script = raw`
      (function() {
        const TARGET_ID = ${JSON.stringify(payload.id)};
        const LOCATOR = ${JSON.stringify(payload.locator ?? null)};
        const label = ${JSON.stringify(label)};
        const align = ${JSON.stringify(align)};
        const durationMs = ${JSON.stringify(durationMs)};
        const hoverMs = ${JSON.stringify(hoverMs)};
        const ID_ATTR = 'data-bret-id';
        function normalizeText(value) {
          return (value || '').replace(/\\s+/g, ' ').trim();
        }
        function getAccessibleName(el) {
          if (!el) return '';
          const text = el.textContent ? el.textContent.trim() : '';
          return text;
        }
        function namesMatch(expected, actual) {
          if (!expected) return true;
          if (!actual) return false;
          if (expected === actual) return true;
          return actual.includes(expected) || expected.includes(actual);
        }
        function matchByRole(locator) {
          if (!locator) return null;
          const role = (locator.role || '').toLowerCase();
          const name = normalizeText(locator.name || '');
          const candidates = role === 'link'
            ? Array.from(document.querySelectorAll('a, [role="link"]'))
            : Array.from(document.querySelectorAll('a, button, [role="button"], [role="link"]'));
          let matched = candidates.filter((node) => node instanceof HTMLElement && (!name || namesMatch(name, normalizeText(getAccessibleName(node)))));
          const index = typeof locator.nth === 'number' ? locator.nth : 0;
          return matched[index] || null;
        }
        let el = document.querySelector('[' + ID_ATTR + '="' + TARGET_ID + '"]');
        if (!el && LOCATOR) {
          el = matchByRole(LOCATOR);
          if (el) {
            try { el.setAttribute(ID_ATTR, String(TARGET_ID)); } catch (e) {}
          }
        }
        if (!el) throw new Error('BretError:not_found:Element not found');
        if (typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ block: align, inline: 'center' });
        }
        const rect = el.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) {
          throw new Error('BretError:not_visible:Element is not visible');
        }
        const layerId = '__bret-highlight-layer';
        let layer = document.getElementById(layerId);
        if (!layer) {
          layer = document.createElement('div');
          layer.id = layerId;
          layer.style.position = 'fixed';
          layer.style.top = '0';
          layer.style.left = '0';
          layer.style.width = '100%';
          layer.style.height = '100%';
          layer.style.pointerEvents = 'none';
          layer.style.zIndex = '2147483646';
          document.documentElement.appendChild(layer);
        }
        layer.innerHTML = '';
        const box = document.createElement('div');
        const color = '#5b7cfa';
        box.style.position = 'fixed';
        box.style.left = Math.round(rect.left) + 'px';
        box.style.top = Math.round(rect.top) + 'px';
        box.style.width = Math.round(rect.width) + 'px';
        box.style.height = Math.round(rect.height) + 'px';
        box.style.border = '2px solid ' + color;
        box.style.borderRadius = '6px';
        box.style.boxShadow = '0 0 0 2px rgba(255,255,255,0.6) inset';
        box.style.background = 'rgba(91, 124, 250, 0.1)';
        box.style.boxSizing = 'border-box';
        const labelEl = document.createElement('div');
        labelEl.textContent = label;
        labelEl.style.position = 'fixed';
        labelEl.style.left = Math.round(rect.left) + 'px';
        labelEl.style.top = Math.max(0, Math.round(rect.top) - 20) + 'px';
        labelEl.style.padding = '2px 6px';
        labelEl.style.background = color;
        labelEl.style.color = '#fff';
        labelEl.style.fontSize = '11px';
        labelEl.style.fontFamily = 'system-ui, sans-serif';
        labelEl.style.borderRadius = '999px';
        labelEl.style.boxShadow = '0 4px 12px rgba(0,0,0,0.18)';
        labelEl.style.pointerEvents = 'none';
        layer.appendChild(box);
        layer.appendChild(labelEl);

        const cursorId = '__bret-ghost-cursor';
        let cursor = document.getElementById(cursorId);
        if (!cursor) {
          cursor = document.createElement('div');
          cursor.id = cursorId;
          cursor.style.position = 'fixed';
          cursor.style.width = '12px';
          cursor.style.height = '12px';
          cursor.style.border = '2px solid #5b7cfa';
          cursor.style.borderRadius = '50%';
          cursor.style.background = 'rgba(91, 124, 250, 0.18)';
          cursor.style.boxShadow = '0 0 12px rgba(91, 124, 250, 0.45)';
          cursor.style.pointerEvents = 'none';
          cursor.style.zIndex = '2147483647';
          cursor.style.transition = 'transform 220ms ease, opacity 160ms ease';
          cursor.style.opacity = '0';
          document.documentElement.appendChild(cursor);
        }
        const size = 12;
        const x = rect.left + rect.width / 2 - size / 2;
        const y = rect.top + rect.height / 2 - size / 2;
        cursor.style.transform = 'translate(' + Math.round(x) + 'px, ' + Math.round(y) + 'px)';
        cursor.style.opacity = '1';
        if (hoverMs > 0) {
          setTimeout(() => {
            if (cursor) cursor.style.opacity = '0';
          }, hoverMs);
        }
        if (durationMs > 0) {
          setTimeout(() => {
            if (layer) layer.remove();
          }, durationMs);
        }
        return true;
      })();
    `

    try {
      await frame.executeJavaScript(script)
      return { success: true, metadata: { action: 'cue', id: payload.id } }
    } catch (error: any) {
      const parsed = this.parseScriptError(error?.message)
      if (parsed) {
        return this.error(parsed.type, parsed.message, { action: 'cue', id: payload.id })
      }
      return this.error('execution', error?.message || 'action cue failed', { action: 'cue', id: payload.id })
    }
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

  private resolveFrame(webContents: WebContents, frameId?: number): WebFrameMain | null {
    if (!frameId) return webContents.mainFrame
    const match = webContents.mainFrame.framesInSubtree.find((frame) => frame.frameTreeNodeId === frameId)
    return match ?? null
  }

  private async checkFrameAccessible(frame: WebFrameMain): Promise<{ accessible: boolean; reason?: string; url?: string }> {
    try {
      const url = frame.url
      // 执行简单的测试脚本检查 frame 是否可访问
      await frame.executeJavaScript('1')
      return { accessible: true, url }
    } catch (error: any) {
      const errorMessage = this.extractErrorMessage(error)
      // 常见的跨域或访问被拒绝的错误
      if (errorMessage.includes('cross-origin') || errorMessage.includes('blocked')) {
        return { accessible: false, reason: 'Cross-origin frame cannot be accessed', url: frame.url }
      }
      if (errorMessage.includes('destroyed') || errorMessage.includes('detached')) {
        return { accessible: false, reason: 'Frame has been destroyed or detached', url: frame.url }
      }
      return { accessible: false, reason: errorMessage || 'Frame execution failed', url: frame.url }
    }
  }

  private extractErrorMessage(error: unknown): string {
    if (!error) return ''
    if (typeof error === 'string') return error
    if (error instanceof Error) return error.message || error.toString()
    if (typeof error === 'object') {
      const obj = error as Record<string, unknown>
      if (typeof obj.message === 'string') return obj.message
      if (typeof obj.reason === 'string') return obj.reason
      if (typeof obj.error === 'string') return obj.error
      try {
        return JSON.stringify(error)
      } catch {
        return String(error)
      }
    }
    return String(error)
  }

  private parseScriptError(message?: string): { type: ActionErrorType; message: string } | null {
    if (!message) return null
    // 查找 BretError: 的位置（可能在 "Error: BretError:" 中）
    const marker = 'BretError:'
    const markerIndex = message.indexOf(marker)
    if (markerIndex === -1) return null
    // 提取 BretError 之后的内容，去掉堆栈信息
    let payload = message.slice(markerIndex + marker.length)
    const newlineIndex = payload.indexOf('\n')
    if (newlineIndex !== -1) {
      payload = payload.slice(0, newlineIndex)
    }
    const [rawType, ...rest] = payload.split(':')
    if (!rawType) return null
    const type = rawType as ActionErrorType
    if (!this.isScriptErrorType(type)) return null
    const parsedMessage = rest.join(':') || 'Action failed'
    return { type, message: parsedMessage }
  }

  private isScriptErrorType(value: ActionErrorType): boolean {
    return value === 'not_found' || value === 'not_visible' || value === 'blocked' || value === 'stale_id'
  }
}
