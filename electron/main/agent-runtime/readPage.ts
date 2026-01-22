import type { WebContents } from 'electron'
import type { Tab } from '../TabManager'
import type {
  FrameInfo,
  InteractiveElement,
  ReadPageResult,
  ScrollMetrics,
  ViewportMetrics,
} from './types'

type ReadPageOptions = {
  maxElements?: number
  maxChars?: number
  timeoutMs?: number
}

export async function readPageFromTab(tab: Tab, options: ReadPageOptions = {}): Promise<ReadPageResult | null> {
  const webContents = tab.view.webContents
  const mainFrame = webContents.mainFrame

  if (webContents.isDestroyed() || webContents.isCrashed()) {
    return null
  }

  if (webContents.isLoading()) {
    await waitForDomReady(webContents, 8000)
  }

  const buildReadScript = (opts: {
    startId: number
    maxElements: number
    maxChars: number
    includeContent: boolean
    frameId: number
    includeModal: boolean
  }) => String.raw`
          (function() {
            const ID_ATTR = 'data-bret-id';
            const MAX_ELEMENTS = ${opts.maxElements};
            const MAX_CHARS = ${opts.maxChars};
            const MAX_LABEL_LEN = 120;
            const MAX_VALUE_LEN = 120;
            const START_ID = ${opts.startId};
            const FRAME_ID = ${opts.frameId};
            const INCLUDE_CONTENT = ${opts.includeContent ? 'true' : 'false'};
            const INCLUDE_MODAL = ${opts.includeModal ? 'true' : 'false'};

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
          return value.replace(/\s+/g, ' ').trim();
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
          const next = line + '\n';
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
        let idCounter = START_ID;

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
            frameId: FRAME_ID,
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
        if (INCLUDE_CONTENT) {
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
          const normalizedText = rawText.replace(/\n{3,}/g, '\n\n').trim();
          const textSnippet = normalizedText.slice(0, 1600);

          if (textSnippet) {
            pushLine(lines, contentState, '');
            pushLine(lines, contentState, '## Page Text (excerpt)');
            textSnippet.split('\n').forEach(function(line) {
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
        }

        let activeModal = null;
        if (INCLUDE_MODAL) {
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
        }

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

        const viewport = {
          width: Math.round(window.innerWidth || 0),
          height: Math.round(window.innerHeight || 0)
        };
        const scroll = {
          x: Math.round(window.scrollX || 0),
          y: Math.round(window.scrollY || 0)
        };

            return {
              url: location.href,
              title: document.title || '',
              content: INCLUDE_CONTENT ? lines.join('\n').trim() : '',
              elements: elements,
              nextId: idCounter,
              frameId: FRAME_ID,
              frameRect: frameRect,
              viewport: viewport,
              scroll: scroll,
              activeModal: activeModal
            };
          })();
        `

  try {
    const pageRevision = Date.now()
    const maxElements = options.maxElements ?? 300
    const maxChars = options.maxChars ?? 6000
    let remainingElements = maxElements
    let nextId = 1
    let content = ''
    let title = ''
    let url = ''
    let viewport: ViewportMetrics = { width: 0, height: 0 }
    let scroll: ScrollMetrics = { x: 0, y: 0 }
    let activeModal: ReadPageResult['activeModal'] = null
    const elements: InteractiveElement[] = []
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

    for (const frame of sortedFrames) {
      const frameId = frame.frameTreeNodeId
      const isMainFrame = frame === mainFrame || frameId === mainFrameId
      const includeContent = isMainFrame
      const includeModal = isMainFrame
      const frameDepth = getFrameDepth(frame)
      const maxElementsForFrame = Math.max(0, remainingElements)
      const maxCharsForFrame = includeContent ? maxChars : 0
      let frameResult: any = null

      try {
        frameResult = await withTimeout(
          frame.executeJavaScript(
            buildReadScript({
              startId: nextId,
              maxElements: maxElementsForFrame,
              maxChars: maxCharsForFrame,
              includeContent,
              frameId,
              includeModal,
            })
          ),
          options.timeoutMs ?? 15000,
          'readPage timed out'
        )
      } catch (error) {
        console.error('readPage failed for frame:', frameId, error)
      }

      if (frameResult) {
        const frameViewport = frameResult.viewport || { width: 0, height: 0 }
        const frameScroll = frameResult.scroll || { x: 0, y: 0 }

        frames.push({
          id: frameId,
          parentId: frame.parent ? frame.parent.frameTreeNodeId : undefined,
          url: frameResult.url || frame.url,
          name: frame.name || undefined,
          origin: frame.origin || undefined,
          depth: frameDepth,
          rect: frameResult.frameRect ?? null,
          viewport: frameViewport,
          scroll: frameScroll,
          readable: true,
        })

        if (includeContent) {
          content = frameResult.content || ''
          title = frameResult.title || ''
          url = frameResult.url || ''
          viewport = frameViewport
          scroll = frameScroll
          activeModal = frameResult.activeModal ?? null
        }

        if (Array.isArray(frameResult.elements) && frameResult.elements.length) {
          const remaining = Math.max(0, remainingElements)
          const slice = remaining ? frameResult.elements.slice(0, remaining) : []
          elements.push(...slice)
          remainingElements -= slice.length
        }

        if (typeof frameResult.nextId === 'number' && Number.isFinite(frameResult.nextId)) {
          nextId = frameResult.nextId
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

    if (!url) url = tab.url
    if (!title) title = tab.title

    return {
      url,
      title,
      content,
      elements,
      viewport,
      scroll,
      frames,
      pageRevision,
      activeModal,
    }
  } catch (error) {
    console.error('readPage failed:', error)
    return null
  }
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
