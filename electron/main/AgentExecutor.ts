import { TabManager } from './TabManager'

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
  constructor(private tabManager: TabManager) {}

  async readPage(): Promise<ReadPageResult | null> {
    const tab = this.tabManager.getActiveTab()
    if (!tab) return null

    const result = await tab.view.webContents.executeJavaScript(`
      (function() {
        const ID_ATTR = 'data-bret-id';
        const MAX_ELEMENTS = 300;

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
          const name = getAccessibleName(el);
          const role = getRole(el);
          const tagName = el.tagName.toLowerCase();
          const value = (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)
            ? (el.value || '')
            : (el.isContentEditable ? (el.textContent || '') : '');
          const href = tagName === 'a' && el.getAttribute('href') ? el.getAttribute('href') : '';
          const type = tagName === 'input' && el.getAttribute('type') ? el.getAttribute('type') : '';

          elements.push({
            id,
            tagName,
            role,
            name,
            type,
            value,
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
        const title = document.title || '';
        if (title) lines.push('# ' + title);

        const headings = toArray(document.querySelectorAll('h1, h2, h3')).map(function(el) {
          if (!(el instanceof HTMLElement)) return null;
          if (isHidden(el)) return null;
          const text = el.textContent ? el.textContent.trim() : '';
          if (!text) return null;
          return { tag: el.tagName.toLowerCase(), text: text };
        }).filter(Boolean);

        if (headings.length) {
          lines.push('');
          lines.push('## Headings');
          headings.forEach(function(heading) {
            if (!heading) return;
            const prefix = heading.tag === 'h1' ? '-' : heading.tag === 'h2' ? '-' : '-';
            lines.push(prefix + ' ' + heading.text);
          });
        }

        const rawText = document.body && document.body.innerText ? document.body.innerText : '';
        const normalizedText = rawText.replace(/\\n{3,}/g, '\\n\\n').trim();
        const textSnippet = normalizedText.slice(0, 1200);

        if (textSnippet) {
          lines.push('');
          lines.push('## Page Text (excerpt)');
          lines.push(textSnippet);
        }

        lines.push('');
        lines.push('## Interactive Elements');
        if (!elements.length) {
          lines.push('- (none found)');
        } else {
          elements.forEach(function(item) {
            let label = item.name;
            if (!label) {
              if (item.role === 'textbox') label = 'Input';
              else if (item.role) label = item.role;
              else label = item.tagName;
            }
            const meta = [];
            if (item.role && item.role !== item.tagName) meta.push('role=' + item.role);
            if (item.type) meta.push('type=' + item.type);
            if (item.value) meta.push('value="' + shorten(item.value, 80) + '"');
            if (item.href) meta.push('href=' + shorten(item.href, 80));
            meta.push('pos=' + item.bbox.x + ',' + item.bbox.y);
            let line = '- [' + label + '] (ID: ' + item.id + ')';
            if (meta.length) line += ' ' + meta.join(' ');
            lines.push(line);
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
          content: lines.join('\\n'),
          elements: elements,
          pageRevision: Date.now(),
          activeModal: activeModal
        };
      })();
    `)

    return {
      url: result.url || tab.url,
      title: result.title || tab.title,
      content: result.content,
      elements: result.elements,
      pageRevision: result.pageRevision,
      activeModal: result.activeModal ?? null
    }
  }

  async executeAction(action: { type: 'click' | 'input'; id?: number; selector?: string; value?: string }): Promise<{ success: boolean; error?: string }> {
    const tab = this.tabManager.getActiveTab()
    if (!tab) return { success: false, error: 'No active tab' }
    if (!action.id && !action.selector) {
      return { success: false, error: 'Action requires id or selector' }
    }

    try {
      if (action.type === 'click') {
        const selector = action.id ? `[data-bret-id="${action.id}"]` : action.selector
        const script = `
          (function() {
            const el = document.querySelector(${JSON.stringify(selector)});
            if (!el) throw new Error('Element not found: ' + ${JSON.stringify(selector)});
            if (typeof el.scrollIntoView === 'function') {
              el.scrollIntoView({ block: 'center', inline: 'center' });
            }
            if (typeof el.focus === 'function') {
              el.focus({ preventScroll: true });
            }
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
      } else if (action.type === 'input') {
        if (action.value === undefined) return { success: false, error: 'Value required for input action' }
        const selector = action.id ? `[data-bret-id="${action.id}"]` : action.selector
        const script = `
          (function() {
            const el = document.querySelector(${JSON.stringify(selector)});
            if (!el) throw new Error('Element not found: ' + ${JSON.stringify(selector)});
            if (typeof el.scrollIntoView === 'function') {
              el.scrollIntoView({ block: 'center', inline: 'center' });
            }
            if (typeof el.focus === 'function') {
              el.focus({ preventScroll: true });
            }
            const value = ${JSON.stringify(action.value)};
            const tag = el.tagName ? el.tagName.toLowerCase() : '';
            if (el.isContentEditable) {
              el.textContent = value;
            } else if (tag === 'input' || tag === 'textarea' || tag === 'select') {
              el.value = value;
            } else {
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
      } else {
        return { success: false, error: `Unknown action type: ${(action as any).type}` }
      }
      
      return { success: true }
    } catch (error: any) {
      console.error('Agent Execution Error:', error)
      return { success: false, error: error.message || 'Unknown execution error' }
    }
  }
}
