import recorderScriptTemplate from '../assets/recording/recorder.js?raw'
import iframeRecorderScriptTemplate from '../assets/recording/iframe_recorder.js?raw'
import iframeMessageListenerScript from '../assets/recording/iframe_listener.js?raw'
import type { AgentExecutor } from './AgentExecutor'

type BrowserStatusResponse = {
  is_running?: boolean
  engine?: string
}

type RecordingStatusResponse = {
  is_recording?: boolean
  in_page_stopped?: boolean
  actions?: Array<Record<string, unknown>>
  downloaded_files?: Array<Record<string, unknown>>
  start_url?: string
}

export type RecorderModeSnapshot = {
  extractMode: boolean
  extractType: 'text' | 'html' | 'attribute'
  aiExtractMode: boolean
  aiFormFillMode: boolean
  currentActionText: string
  currentActionTimestamp: number
}

export type OverlayRecordingStateSnapshot = {
  activeTabUrl: string
  browserStatus: BrowserStatusResponse
  recordingStatus: RecordingStatusResponse
  modeState: RecorderModeSnapshot
}

type RecordingCoordinatorDeps = {
  getActiveTabUrl: () => string
  getAgentExecutor: () => AgentExecutor | null
  pollIntervalMs?: number
}

type SetModePayload = {
  extractMode?: boolean
  extractType?: 'text' | 'html' | 'attribute'
  aiExtractMode?: boolean
  aiFormFillMode?: boolean
}

type StopResult = {
  ok: boolean
  actions: Array<Record<string, unknown>>
  downloaded_files: Array<Record<string, unknown>>
  start_url: string
  error?: string
}

const DEFAULT_MODE_STATE: RecorderModeSnapshot = {
  extractMode: false,
  extractType: 'text',
  aiExtractMode: false,
  aiFormFillMode: false,
  currentActionText: '',
  currentActionTimestamp: 0,
}

const DEFAULT_BROWSER_STATUS: BrowserStatusResponse = {
  is_running: false,
  engine: 'electron',
}

const DEFAULT_RECORDING_STATUS: RecordingStatusResponse = {
  is_recording: false,
  in_page_stopped: false,
  actions: [],
  downloaded_files: [],
  start_url: '',
}

const DOWNLOAD_SYNC_EVERY_TICKS = 5
const ENSURE_RECORDER_EVERY_TICKS = 6

const RECORDER_I18N_ZH_CN: Record<string, string> = {
  RECORDING_STATUS: '脚本录制中',
  STEPS_COUNT: '0 步骤',
  DATA_EXTRACT: '抓取',
  AI_EXTRACT: 'AI提取',
  AI_FORMFILL: 'AI填表',
  EMPTY_STEPS: '还没有录制的步骤',
  STOP_RECORDING: '结束录制',
  STOPPING: '正在停止...',
  EXIT_EXTRACT: '退出抓取',
  EXIT_EXTRACT_TEXT: '退出文本抓取',
  EXIT_EXTRACT_HTML: '退出HTML抓取',
  EXIT_EXTRACT_ATTR: '退出属性抓取',
  EXIT_AI_EXTRACT: '退出提取',
  EXIT_AI_FORMFILL: '退出填充',
  EXTRACT_TEXT_MODE: '文本抓取模式已开启。点击元素抓取文本内容。',
  EXTRACT_HTML_MODE: 'HTML抓取模式已开启。点击元素抓取HTML代码。',
  EXTRACT_ATTRIBUTE_MODE: '属性抓取模式已开启。点击元素后输入要抓取的属性名。',
  AI_GENERATING: 'AI 正在生成提取代码...',
  AI_ANALYZING_FORM: 'AI 正在分析表单结构...',
  AI_ANALYZING_PAGE: 'AI 正在分析页面结构...',
  AI_GENERATING_FILL: 'AI 正在生成填充代码...',
  PLEASE_WAIT: '请稍候，这可能需要几秒钟',
  EXTRACT_TEXT: '抓取文本',
  EXTRACT_HTML: '抓取HTML',
  EXTRACT_ATTRIBUTE: '抓取属性',
  EXTRACT_MODE_ENABLED: '数据抓取模式已开启。点击元素抓取数据，右键选择抓取类型。',
  AI_EXTRACT_MODE_ENABLED: 'AI提取模式已开启。点击要提取数据的容器元素（如列表容器）。',
  AI_FORMFILL_MODE_ENABLED: 'AI填充表单模式已开启。点击要填充的表单容器或表单元素。',
  FORMFILL_PROMPT: '自动填充这个表单，生成合理的测试数据',
  EXTRACT_PROMPT: '提取这个容器中的所有列表项数据，包括标题、链接、图片等字段',
  AI_TIMEOUT: 'AI 请求超时',
  AI_FORMFILL_FAILED: 'AI 生成表单填充代码失败',
  AI_EXTRACT_FAILED: 'AI 生成代码失败',
  NO_CODE_RECEIVED: '未收到生成的代码',
  AI_FORMFILL_DESC: 'AI生成的表单填充代码',
  AI_EXTRACT_DESC: 'AI生成的结构化数据提取',
  AI_FORMFILL_SUCCESS: 'AI 表单填充代码已生成并添加到脚本。使用模型: ',
  AI_EXTRACT_SUCCESS: 'AI 提取代码已生成并添加到脚本。使用模型: ',
  AI_FORMFILL_ERROR: 'AI 表单填充失败: ',
  AI_EXTRACT_ERROR: 'AI 提取失败: ',
  AUTO_WAIT: '自动等待 ',
  FILES_SELECTED: '选择了 ',
  FILES_COUNT: ' 个文件: ',
  UPLOAD_FILE: '上传文件: ',
  PROMPT_ATTRIBUTE: '请输入要抓取的属性名（如 href, src, data-id）:',
  STEPS_UNIT: '步骤',
  SECONDS_UNIT: '秒',
  WAIT_PREFIX: '等待 ',
  SCROLL_TO: '滚动到',
  KEYBOARD_COPY: '复制 (Ctrl+C)',
  KEYBOARD_PASTE: '粘贴 (Ctrl+V)',
  KEYBOARD_ENTER: '回车键 (Enter)',
  KEYBOARD_TAB: 'Tab 键',
  KEYBOARD_BACKSPACE: '退格键 (Backspace)',
  KEYBOARD_SELECT_ALL: '全选 (Ctrl+A)',
  AI_EXTRACT_CONFIRM: '即将使用 AI 提取这个元素的数据',
  AI_FORMFILL_CONFIRM: '即将使用 AI 填充这个表单',
  CLICK_OK_TO_ADD_PROMPT: '点击【确定】添加自定义要求',
  CLICK_CANCEL_FOR_DEFAULT: '点击【取消】使用默认提示',
  AI_EXTRACT_PROMPT_INPUT: '请输入对数据提取的额外要求（例如：只提取前10条，包含价格字段等）',
  AI_FORMFILL_PROMPT_INPUT: '请输入对表单填充的额外要求（例如：使用真实的中国地址，年龄设置为25岁等）',
  USER_REQUIREMENTS: '用户额外要求：',
  DELETE: '删除',
  PREVIEW: '预览',
  CONFIRM_DELETE: '确认删除此步骤？',
  STEP_DELETED: '步骤已删除',
  EXECUTING_CODE: '正在执行代码...',
  EXECUTE_ERROR: '执行出错',
  PREVIEW_TITLE: '数据预览',
  VARIABLE_NAME: '变量名',
  EXECUTION_RESULT: '执行结果',
  DATA_TYPE: '数据类型',
  ITEMS: '项',
  PROPERTIES: '个属性',
  NO_DATA_RETURNED: '代码未返回任何数据',
  CHECK_CODE_HINT: '请检查代码是否正确执行并返回了结果',
  COPY: '复制',
  COPY_RESULT: '复制结果',
  COPIED: '已复制',
  COPY_FAILED: '复制失败',
  NO_DATA_TO_COPY: '没有数据可复制',
}

type InternalState = {
  isRecording: boolean
  inPageStopped: boolean
  startedAt: number
  startUrl: string
  actions: Array<Record<string, unknown>>
  downloadedFiles: Array<Record<string, unknown>>
  modeState: RecorderModeSnapshot
}

const EMPTY_STATE: InternalState = {
  isRecording: false,
  inPageStopped: false,
  startedAt: 0,
  startUrl: '',
  actions: [],
  downloadedFiles: [],
  modeState: { ...DEFAULT_MODE_STATE },
}

function cloneModeState(input: RecorderModeSnapshot): RecorderModeSnapshot {
  return {
    extractMode: Boolean(input.extractMode),
    extractType: input.extractType === 'html' || input.extractType === 'attribute' ? input.extractType : 'text',
    aiExtractMode: Boolean(input.aiExtractMode),
    aiFormFillMode: Boolean(input.aiFormFillMode),
    currentActionText: typeof input.currentActionText === 'string' ? input.currentActionText : '',
    currentActionTimestamp: typeof input.currentActionTimestamp === 'number' ? input.currentActionTimestamp : 0,
  }
}

export class RecordingCoordinator {
  private readonly getActiveTabUrl: () => string
  private readonly getAgentExecutor: () => AgentExecutor | null
  private readonly pollIntervalMs: number

  private state: InternalState = { ...EMPTY_STATE }
  private syncTimer: NodeJS.Timeout | null = null
  private syncBusy = false
  private syncTick = 0
  private stopPromise: Promise<StopResult> | null = null

  constructor(deps: RecordingCoordinatorDeps) {
    this.getActiveTabUrl = deps.getActiveTabUrl
    this.getAgentExecutor = deps.getAgentExecutor
    this.pollIntervalMs = Math.max(deps.pollIntervalMs || 500, 200)
  }

  destroy() {
    this.stopSyncLoop()
  }

  async getStateSnapshot(): Promise<OverlayRecordingStateSnapshot> {
    const activeTabUrl = this.getActiveTabUrl() || ''
    const hasExecutor = Boolean(this.getAgentExecutor())
    return {
      activeTabUrl,
      browserStatus: hasExecutor ? { is_running: true, engine: 'electron' } : { ...DEFAULT_BROWSER_STATUS },
      recordingStatus: {
        is_recording: this.state.isRecording,
        in_page_stopped: this.state.inPageStopped,
        actions: [...this.state.actions],
        downloaded_files: [...this.state.downloadedFiles],
        start_url: this.state.startUrl,
      },
      modeState: cloneModeState(this.state.modeState),
    }
  }

  async refreshNow(): Promise<void> {
    await this.syncOnce({ forceEnsure: false })
  }

  async start(): Promise<{ ok: boolean; error?: string }> {
    if (this.state.isRecording) {
      return { ok: true }
    }

    const executor = this.getAgentExecutor()
    if (!executor) {
      return { ok: false, error: '录制执行器不可用' }
    }

    const startUrl = this.getActiveTabUrl() || (await this.readCurrentPageUrl()) || ''

    const injected = await this.injectRecorderScript('zh-CN')
    if (!injected.ok) {
      return injected
    }

    this.state = {
      isRecording: true,
      inPageStopped: false,
      startedAt: Date.now(),
      startUrl,
      actions: [],
      downloadedFiles: [],
      modeState: { ...DEFAULT_MODE_STATE },
    }

    this.syncTick = 0
    this.startSyncLoop()
    await this.syncOnce({ forceEnsure: true })
    return { ok: true }
  }

  async stop(): Promise<StopResult> {
    return this.stopInternal({ inPageStop: false })
  }

  async clearState(): Promise<{ ok: boolean; error?: string }> {
    if (this.state.isRecording) {
      return { ok: false, error: '录制进行中，无法清理状态' }
    }

    await this.evaluateScript<boolean>(`(() => {
      delete window.__stopRecordingRequest__;
      delete window.__startRecordingRequest__;
      delete window.__browserwingCurrentAction__;
      try { sessionStorage.removeItem('__browserwing_actions__'); } catch (_) {}
      return true;
    })()`)

    this.state = {
      ...this.state,
      inPageStopped: false,
      startedAt: 0,
      startUrl: '',
      actions: [],
      downloadedFiles: [],
      modeState: { ...DEFAULT_MODE_STATE },
    }
    return { ok: true }
  }

  async deleteActionAt(index: number): Promise<{ ok: boolean; error?: string }> {
    const safeIndex = Number.isFinite(index) ? Math.floor(index) : -1
    if (safeIndex < 0) return { ok: false, error: 'invalid_index' }

    const result = await this.evaluateScript<{ ok?: boolean; error?: string }>(`(() => {
      const bridge = window.__browserwingRecorderBridge__;
      if (!bridge || typeof bridge.deleteActionAt !== 'function') {
        return { ok: false, error: 'bridge_missing' };
      }
      return bridge.deleteActionAt(${safeIndex});
    })()`)

    if (!result?.ok) {
      return { ok: false, error: result?.error || '删除步骤失败' }
    }

    if (safeIndex < this.state.actions.length) {
      const nextActions = [...this.state.actions]
      nextActions.splice(safeIndex, 1)
      this.state = { ...this.state, actions: nextActions }
    } else {
      await this.syncOnce({ forceEnsure: false })
    }

    return { ok: true }
  }

  async previewExecuteJSAt(index: number): Promise<{ ok: boolean; result?: unknown; action?: unknown; error?: string }> {
    const safeIndex = Number.isFinite(index) ? Math.floor(index) : -1
    if (safeIndex < 0) return { ok: false, error: 'invalid_index' }

    const result = await this.evaluateScript<{ ok?: boolean; error?: string; result?: unknown; action?: unknown }>(`(() => {
      const bridge = window.__browserwingRecorderBridge__;
      if (!bridge || typeof bridge.previewExecuteJSAt !== 'function') {
        return { ok: false, error: 'bridge_missing' };
      }
      return bridge.previewExecuteJSAt(${safeIndex});
    })()`)

    if (!result?.ok) {
      return { ok: false, error: result?.error || '执行失败' }
    }
    return { ok: true, result: result.result, action: result.action }
  }

  async setMode(payload: SetModePayload): Promise<{ ok: boolean; modeState?: RecorderModeSnapshot; error?: string }> {
    if (!payload || typeof payload !== 'object') {
      return { ok: false, error: '无效参数' }
    }

    const result = await this.evaluateScript<{ ok?: boolean; error?: string; modeState?: unknown }>(`(() => {
      const bridge = window.__browserwingRecorderBridge__;
      if (!bridge || typeof bridge.getOverlayState !== 'function') {
        return { ok: false, error: 'bridge_missing' };
      }

      const payload = ${JSON.stringify(payload)};
      let state = null;

      if (Object.prototype.hasOwnProperty.call(payload, 'extractMode') || Object.prototype.hasOwnProperty.call(payload, 'extractType')) {
        if (typeof bridge.setExtractMode !== 'function') {
          return { ok: false, error: 'extract_mode_unsupported' };
        }
        state = bridge.setExtractMode(payload.extractMode, payload.extractType);
      }

      if (Object.prototype.hasOwnProperty.call(payload, 'aiExtractMode')) {
        if (typeof bridge.setAIExtractMode !== 'function') {
          return { ok: false, error: 'ai_extract_mode_unsupported' };
        }
        state = bridge.setAIExtractMode(payload.aiExtractMode);
      }

      if (Object.prototype.hasOwnProperty.call(payload, 'aiFormFillMode')) {
        if (typeof bridge.setAIFormFillMode !== 'function') {
          return { ok: false, error: 'ai_formfill_mode_unsupported' };
        }
        state = bridge.setAIFormFillMode(payload.aiFormFillMode);
      }

      if (!state) {
        state = bridge.getOverlayState();
      }
      return { ok: true, modeState: state };
    })()`)

    if (!result?.ok) {
      return { ok: false, error: result?.error || '设置模式失败' }
    }

    const modeState = this.normalizeModeState(result.modeState)
    if (modeState) {
      this.state = {
        ...this.state,
        modeState,
      }
    }

    return { ok: true, modeState: modeState || cloneModeState(DEFAULT_MODE_STATE) }
  }

  private async stopInternal(options: { inPageStop: boolean }): Promise<StopResult> {
    if (this.stopPromise) {
      return this.stopPromise
    }

    this.stopPromise = this.stopInternalUnsafe(options).finally(() => {
      this.stopPromise = null
    })
    return this.stopPromise
  }

  private async stopInternalUnsafe(options: { inPageStop: boolean }): Promise<StopResult> {
    if (!this.state.isRecording) {
      return {
        ok: false,
        actions: [...(this.state.actions || [])],
        downloaded_files: [...(this.state.downloadedFiles || [])],
        start_url: this.state.startUrl || '',
        error: '录制未开始',
      }
    }

    this.stopSyncLoop()

    const [actions, downloadedFiles] = await Promise.all([this.fetchRecordedActions(), this.fetchDownloadedFiles()])
    const mergedActions = this.mergeScriptActionsByTimestamp(this.state.actions, actions)
    const mergedDownloads = this.mergeDownloadedFiles(this.state.downloadedFiles, downloadedFiles)

    await this.cleanupRecorderArtifacts()

    const startUrl = this.state.startUrl || ''
    this.state = {
      ...this.state,
      isRecording: false,
      inPageStopped: options.inPageStop,
      actions: mergedActions,
      downloadedFiles: mergedDownloads,
      modeState: { ...DEFAULT_MODE_STATE },
    }

    return {
      ok: true,
      actions: mergedActions,
      downloaded_files: mergedDownloads,
      start_url: startUrl,
    }
  }

  private startSyncLoop() {
    if (this.syncTimer) return
    this.syncTimer = setInterval(() => {
      void this.syncOnce()
    }, this.pollIntervalMs)
  }

  private stopSyncLoop() {
    if (!this.syncTimer) return
    clearInterval(this.syncTimer)
    this.syncTimer = null
    this.syncBusy = false
  }

  private async syncOnce({ forceEnsure = false }: { forceEnsure?: boolean } = {}) {
    if (!this.state.isRecording) return
    if (this.syncBusy) return

    this.syncBusy = true
    try {
      this.syncTick += 1

      const pageState = await this.readPageRecorderSnapshot()
      const stopRequested = pageState.stopRequested
      if (stopRequested) {
        await this.stopInternal({ inPageStop: true })
        return
      }

      const actions = pageState.actions
      const modeState = pageState.modeState

      let mergedDownloads = [...this.state.downloadedFiles]
      const shouldSyncDownloads =
        forceEnsure || this.syncTick % DOWNLOAD_SYNC_EVERY_TICKS === 0 || mergedDownloads.length === 0
      if (shouldSyncDownloads) {
        const downloadedFiles = await this.fetchDownloadedFiles()
        mergedDownloads = this.mergeDownloadedFiles(mergedDownloads, downloadedFiles)
      }

      this.state = {
        ...this.state,
        actions: this.mergeScriptActionsByTimestamp(this.state.actions, actions),
        downloadedFiles: mergedDownloads,
        modeState: modeState || this.state.modeState,
      }

      if (forceEnsure || this.syncTick % ENSURE_RECORDER_EVERY_TICKS === 0) {
        await this.ensureRecorderScriptAlive('zh-CN')
      }
    } finally {
      this.syncBusy = false
    }
  }

  private replaceI18nPlaceholders(script: string): string {
    let result = script
    for (const [key, value] of Object.entries(RECORDER_I18N_ZH_CN)) {
      result = result.replaceAll(`{{${key}}}`, value)
    }
    return result
  }

  private async injectRecorderScript(language: string): Promise<{ ok: boolean; error?: string }> {
    const localizedRecorderScript = this.replaceI18nPlaceholders(recorderScriptTemplate)
    const localizedIframeRecorderScript = this.replaceI18nPlaceholders(iframeRecorderScriptTemplate)

    const script = `(() => {
      window.__browserwingRecordingMode__ = true;
      window.__browserwingUseOverlayRecorderUI__ = true;
      ${localizedRecorderScript}
      ${iframeMessageListenerScript}
      const iframeRecorderSource = ${JSON.stringify(localizedIframeRecorderScript)};
      const injectIframeRecorder = () => {
        const iframes = Array.from(document.querySelectorAll('iframe'));
        iframes.forEach((iframe) => {
          try {
            if (!iframe || !iframe.contentWindow) return;
            iframe.contentWindow.eval(iframeRecorderSource);
          } catch (_) {
            // 跨域 iframe 无法注入
          }
        });
      };

      injectIframeRecorder();
      if (!window.__browserwingIframeObserver__) {
        window.__browserwingIframeObserver__ = new MutationObserver(() => injectIframeRecorder());
        window.__browserwingIframeObserver__.observe(document.documentElement || document.body, { childList: true, subtree: true });
      }

      window.__isRecordingActive__ = true;
      if (typeof createRecorderUI === 'function') createRecorderUI();
      if (typeof createHighlightElement === 'function') createHighlightElement();

      if (window.__browserwingUseOverlayRecorderUI__) {
        const legacyFloatPanel = document.getElementById('__browserwing_float_panel__');
        if (legacyFloatPanel) {
          try { legacyFloatPanel.remove(); } catch (_) {}
        }
        if (window.__recorderUI__ && window.__recorderUI__.panel) {
          window.__recorderUI__.panel.style.display = 'none';
        }
        if (window.__browserwingRecorderBridge__ && typeof window.__browserwingRecorderBridge__.hideInternalRecorderUI === 'function') {
          window.__browserwingRecorderBridge__.hideInternalRecorderUI();
        }
      }
      return true;
    })()`

    const result = await this.evaluateScript<boolean>(script)
    if (!result) {
      return { ok: false, error: `注入录制脚本失败(${language})` }
    }
    return { ok: true }
  }

  private async ensureRecorderScriptAlive(language: string): Promise<void> {
    if (!this.state.isRecording) return

    const installed = await this.evaluateScript<boolean>(`(() => {
      return !!(window.__browserwingRecorder__ && window.__browserwingRecorderBridge__);
    })()`)

    if (installed) return
    const injectResult = await this.injectRecorderScript(language)
    if (!injectResult.ok) {
      console.warn('[RecordingCoordinator] 录制脚本补注入失败:', injectResult.error)
    }
  }

  private async cleanupRecorderArtifacts() {
    await this.evaluateScript<boolean>(`(() => {
      if (window.__recorderUI__ && window.__recorderUI__.panel) {
        try { window.__recorderUI__.panel.remove(); } catch (_) {}
      }
      if (window.__highlightElement__) {
        try { window.__highlightElement__.remove(); } catch (_) {}
      }
      delete window.__browserwingRecorder__;
      delete window.__recordedActions__;
      delete window.__recorderUI__;
      delete window.__highlightElement__;
      delete window.__highlightLabel__;
      delete window.__selectedElement__;
      delete window.__extractMode__;
      delete window.__aiExtractMode__;
      delete window.__lastInputTime__;
      delete window.__inputTimers__;
      delete window.__isRecordingActive__;
      delete window.__startRecordingRequest__;
      delete window.__stopRecordingRequest__;
      delete window.__browserwingCurrentAction__;
      delete window.__browserwingRecorderBridge__;
      delete window.__browserwingUseOverlayRecorderUI__;
      if (window.__browserwingIframeObserver__) {
        try { window.__browserwingIframeObserver__.disconnect(); } catch (_) {}
        delete window.__browserwingIframeObserver__;
      }
      try { sessionStorage.removeItem('__browserwing_actions__'); } catch (_) {}
      try { sessionStorage.removeItem('__browserwing_recording_state__'); } catch (_) {}
      return true;
    })()`)
  }

  private async readCurrentPageUrl(): Promise<string> {
    const pageInfo = await this.executeTool('browser_get_page_info', {})
    if (!pageInfo?.success) return ''
    const raw = pageInfo.metadata?.pageInfo as Record<string, unknown> | undefined
    return typeof raw?.url === 'string' ? raw.url : ''
  }

  private async readPageRecorderSnapshot(): Promise<{
    stopRequested: boolean
    actions: Array<Record<string, unknown>>
    modeState: RecorderModeSnapshot | null
  }> {
    const payload = await this.evaluateScript<Record<string, unknown> | null>(`(() => {
      const stopRequested = !!window.__stopRecordingRequest__;
      if (stopRequested) delete window.__stopRecordingRequest__;

      let actions = [];
      try {
        const saved = sessionStorage.getItem('__browserwing_actions__');
        if (saved) {
          actions = JSON.parse(saved) || [];
        } else {
          actions = window.__recordedActions__ || [];
        }
      } catch (_) {
        actions = window.__recordedActions__ || [];
      }

      let modeState = null;
      const bridge = window.__browserwingRecorderBridge__;
      if (bridge) {
        if (typeof bridge.hideInternalRecorderUI === 'function') {
          try { bridge.hideInternalRecorderUI(); } catch (_) {}
        }
        if (typeof bridge.getOverlayState === 'function') {
          modeState = bridge.getOverlayState();
        }
      }

      return { stopRequested, actions, modeState };
    })()`)

    if (!payload || typeof payload !== 'object') {
      const [actions, modeState] = await Promise.all([
        this.fetchRecordedActions(),
        this.readFallbackModeState(),
      ])
      return {
        stopRequested: false,
        actions,
        modeState,
      }
    }

    return {
      stopRequested: Boolean((payload as Record<string, unknown>).stopRequested),
      actions: this.normalizeActions((payload as Record<string, unknown>).actions),
      modeState: this.normalizeModeState((payload as Record<string, unknown>).modeState),
    }
  }

  private async readFallbackModeState(): Promise<RecorderModeSnapshot | null> {
    const payload = await this.evaluateScript<Record<string, unknown> | null>(`(() => {
      const bridge = window.__browserwingRecorderBridge__;
      if (!bridge) return null;
      if (typeof bridge.hideInternalRecorderUI === 'function') {
        try { bridge.hideInternalRecorderUI(); } catch (_) {}
      }
      if (typeof bridge.getOverlayState !== 'function') return null;
      return bridge.getOverlayState();
    })()`)
    return this.normalizeModeState(payload)
  }

  private normalizeModeState(payload: unknown): RecorderModeSnapshot | null {
    if (!payload || typeof payload !== 'object') return null
    const value = payload as Record<string, any>
    const directActionText = typeof value.currentActionText === 'string' ? value.currentActionText : ''
    const nestedActionText = typeof value.currentAction?.text === 'string' ? value.currentAction.text : ''
    const directActionTimestamp = typeof value.currentActionTimestamp === 'number' ? value.currentActionTimestamp : 0
    const nestedActionTimestamp = value.currentAction && typeof value.currentAction.timestamp === 'number' ? value.currentAction.timestamp : 0

    return {
      extractMode: Boolean(value.extractMode),
      extractType: value.extractType === 'html' || value.extractType === 'attribute' ? value.extractType : 'text',
      aiExtractMode: Boolean(value.aiExtractMode),
      aiFormFillMode: Boolean(value.aiFormFillMode),
      currentActionText: directActionText || nestedActionText,
      currentActionTimestamp: directActionTimestamp || nestedActionTimestamp,
    }
  }

  private async fetchRecordedActions(): Promise<Array<Record<string, unknown>>> {
    const value = await this.evaluateScript<unknown>(`(() => {
      try {
        const saved = sessionStorage.getItem('__browserwing_actions__');
        if (saved) return JSON.parse(saved);
      } catch (_) {}
      return window.__recordedActions__ || [];
    })()`)

    return this.normalizeActions(value)
  }

  private normalizeActions(value: unknown): Array<Record<string, unknown>> {
    if (!Array.isArray(value)) return []
    return value.filter((item) => item && typeof item === 'object') as Array<Record<string, unknown>>
  }

  private async fetchDownloadedFiles(): Promise<Array<Record<string, unknown>>> {
    const result = await this.executeTool('browser_download_records', { limit: 200 })
    if (!result?.success) return []

    const rawRecords = result.metadata?.records
    if (!Array.isArray(rawRecords)) return []

    const files = rawRecords
      .map((raw) => (raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null))
      .filter((record): record is Record<string, unknown> => Boolean(record))
      .filter((record) => String(record.state || '') === 'completed')
      .map((record) => {
        const completedAt = this.parseNumber(record.completedAt, Date.now())
        return {
          file_name: this.parseString(record.filename),
          file_path: this.parseString(record.savePath),
          url: this.parseString(record.url),
          size: this.parseNumber(record.totalBytes, 0),
          download_time: new Date(completedAt).toISOString(),
        }
      })

    files.sort((a, b) => this.parseDateMs(a.download_time) - this.parseDateMs(b.download_time))
    return files
  }

  private mergeScriptActionsByTimestamp(
    existing: Array<Record<string, unknown>>,
    incoming: Array<Record<string, unknown>>,
  ): Array<Record<string, unknown>> {
    if (!existing.length && !incoming.length) return []

    const normalized: Array<Record<string, unknown>> = [...existing, ...incoming]
      .map((action, index) => {
        const ts = this.parseNumber(action.timestamp, 0)
        const normalizedTimestamp = ts > 0 ? ts : Date.now() + index
        return {
          ...action,
          timestamp: normalizedTimestamp,
        } as Record<string, unknown>
      })
      .sort((a, b) => this.parseNumber(a.timestamp, 0) - this.parseNumber(b.timestamp, 0))

    const deduped: Array<Record<string, unknown>> = []
    for (const action of normalized) {
      const last = deduped[deduped.length - 1]
      if (!last) {
        deduped.push(action)
        continue
      }

      if (this.shouldCoalesceInputAction(last, action)) {
        last.value = action.value
        last.timestamp = action.timestamp
        continue
      }

      if (this.isNearDuplicateAction(last, action)) {
        continue
      }

      deduped.push(action)
    }

    return this.compactRecordedActions(deduped)
  }

  private shouldCoalesceInputAction(prev: Record<string, unknown>, next: Record<string, unknown>): boolean {
    if (this.parseString(prev.type) !== 'input' || this.parseString(next.type) !== 'input') return false
    if (!this.sameActionSelector(prev, next)) return false
    const prevValue = this.parseString(prev.value)
    const nextValue = this.parseString(next.value)
    if (prevValue === nextValue) return false
    const timeDiff = this.parseNumber(next.timestamp, 0) - this.parseNumber(prev.timestamp, 0)
    return timeDiff >= 0 && timeDiff <= 3000
  }

  private isNearDuplicateAction(prev: Record<string, unknown>, next: Record<string, unknown>): boolean {
    const prevType = this.parseString(prev.type)
    const nextType = this.parseString(next.type)
    if (!prevType || prevType !== nextType) return false

    const timeDiff = this.parseNumber(next.timestamp, 0) - this.parseNumber(prev.timestamp, 0)
    if (timeDiff < 0) return false

    if (nextType === 'click') {
      if (!this.sameActionSelector(prev, next)) return false
      if (this.parseString(prev.text) !== this.parseString(next.text)) return false
      if (this.parseNumber(prev.x, 0) !== this.parseNumber(next.x, 0)) return false
      if (this.parseNumber(prev.y, 0) !== this.parseNumber(next.y, 0)) return false
      return timeDiff <= 120
    }

    if (nextType === 'keyboard') {
      if (this.parseString(prev.key) !== this.parseString(next.key)) return false
      if (!this.sameActionSelector(prev, next)) return false
      return timeDiff <= 120
    }

    if (nextType === 'input') {
      if (!this.sameActionSelector(prev, next)) return false
      if (this.parseString(prev.value) !== this.parseString(next.value)) return false
      return timeDiff <= 3000
    }

    if (nextType === 'select') {
      if (!this.sameActionSelector(prev, next)) return false
      if (this.parseString(prev.value) !== this.parseString(next.value)) return false
      return timeDiff <= 250
    }

    if (nextType === 'sleep') {
      if (this.parseNumber(prev.duration, 0) !== this.parseNumber(next.duration, 0)) return false
      return timeDiff <= 50
    }

    return false
  }

  private sameActionSelector(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
    const aSelector = this.parseString(a.selector)
    const bSelector = this.parseString(b.selector)
    if (aSelector && bSelector) return aSelector === bSelector

    const aXpath = this.parseString(a.xpath)
    const bXpath = this.parseString(b.xpath)
    if (aXpath && bXpath) return aXpath === bXpath

    return false
  }

  private compactRecordedActions(actions: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
    const compacted: Array<Record<string, unknown>> = []

    for (const action of actions) {
      if (this.isEditableBackspaceAction(action)) continue
      if (this.isShortSleepAction(action)) continue

      if (this.parseString(action.type) === 'input') {
        this.trimTrailingIgnorableActions(compacted)
        const last = compacted[compacted.length - 1]
        if (last && this.parseString(last.type) === 'input' && this.sameActionSelector(last, action)) {
          const timeDiff = this.parseNumber(action.timestamp, 0) - this.parseNumber(last.timestamp, 0)
          if (timeDiff >= 0 && timeDiff <= 3000) {
            const lastValue = this.parseString(last.value)
            const nextValue = this.parseString(action.value)
            if (lastValue === nextValue) {
              continue
            }
            last.value = action.value
            last.timestamp = action.timestamp
            continue
          }
        }
      }

      compacted.push(action)
    }

    return compacted
  }

  private trimTrailingIgnorableActions(actions: Array<Record<string, unknown>>): void {
    while (actions.length > 0) {
      const last = actions[actions.length - 1]
      if (this.isIgnorableForInputCompaction(last)) {
        actions.pop()
        continue
      }
      break
    }
  }

  private isIgnorableForInputCompaction(action: Record<string, unknown>): boolean {
    return this.isShortSleepAction(action) || this.isEditableBackspaceAction(action)
  }

  private isShortSleepAction(action: Record<string, unknown>): boolean {
    if (this.parseString(action.type) !== 'sleep') return false
    return this.parseNumber(action.duration, 0) < 1000
  }

  private isEditableBackspaceAction(action: Record<string, unknown>): boolean {
    if (this.parseString(action.type) !== 'keyboard') return false
    if (this.parseString(action.key) !== 'backspace') return false
    return Boolean(this.parseString(action.selector) || this.parseString(action.xpath))
  }

  private mergeDownloadedFiles(
    existing: Array<Record<string, unknown>>,
    incoming: Array<Record<string, unknown>>,
  ): Array<Record<string, unknown>> {
    if (!incoming.length) return [...existing]

    const unique = new Map<string, Record<string, unknown>>()
    for (const file of [...existing, ...incoming]) {
      const filePath = this.parseString(file.file_path)
      const fileUrl = this.parseString(file.url)
      const fileName = this.parseString(file.file_name)
      const key = `${filePath}|${fileUrl}|${fileName}`
      if (!filePath && !fileUrl && !fileName) continue
      unique.set(key, file)
    }

    return Array.from(unique.values()).sort((a, b) => this.parseDateMs(a.download_time) - this.parseDateMs(b.download_time))
  }

  private async executeTool(name: string, args: Record<string, unknown>): Promise<any> {
    const executor = this.getAgentExecutor()
    if (!executor) return null
    try {
      return await executor.executeTool({ name: name as any, args })
    } catch {
      return null
    }
  }

  private async evaluateScript<T>(script: string): Promise<T | null> {
    const result = await this.executeTool('browser_evaluate', { script })
    if (!result?.success) return null
    return ((result.metadata?.result as T | undefined) ?? null)
  }

  private parseString(value: unknown): string {
    return typeof value === 'string' ? value : ''
  }

  private parseNumber(value: unknown, fallback: number): number {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim() !== '') {
      const n = Number(value)
      if (Number.isFinite(n)) return n
    }
    return fallback
  }

  private parseDateMs(value: unknown): number {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Date.parse(value)
      if (!Number.isNaN(parsed)) return parsed
      const n = Number(value)
      if (Number.isFinite(n)) return n
    }
    return 0
  }
}
