import type { ActionError, ActionResult, AgentAPI, ReadPageResult, ToolCall } from '../type/ai-chat';

type OrchestratorState = {
  step: number;
  remainingBudget: number;
  consecutiveFailures: number;
  lastActionResults: ActionResult[];
  lastPageRevision?: number;
  lastReadPage?: ReadPageResult | null;
};

type ToolOutcome = {
  actionResult: ActionResult;
  summary: string;
};

type ElementActionName = 'click' | 'input' | 'select' | 'focus' | 'blur' | 'hover' | 'scrollIntoView';

const DEFAULT_MAX_ACTIONS = 50;
const DEFAULT_MAX_FAILURES = 2;

export class Orchestrator {
  private state: OrchestratorState;
  private readonly maxActions: number;
  private readonly maxFailures: number;
  private readonly agentAPI: AgentAPI;

  constructor(agentAPI: AgentAPI, options?: { maxActions?: number; maxFailures?: number }) {
    this.agentAPI = agentAPI;
    this.maxActions = options?.maxActions ?? DEFAULT_MAX_ACTIONS;
    this.maxFailures = options?.maxFailures ?? DEFAULT_MAX_FAILURES;
    this.state = this.createInitialState();
  }

  reset(): void {
    this.state = this.createInitialState();
  }

  shouldAutoRun(toolCall: ToolCall): boolean {
    const manualTools = new Set([
      'fileops',
      'git',
      'pyexec',
      'webfetch',
      'bark',
      'scriptDelete',
      'scriptImport',
      'browser_file_upload',
    ]);
    if (manualTools.has(toolCall.name)) return false;
    return true;
    // if (toolCall.name === 'readPage') return true;
    // if (toolCall.name === 'clickElement' || toolCall.name === 'inputElement') return true;
    // if (toolCall.name === 'elementAction') {
    //   const action = toolCall.args?.action;
    //   return action === 'click' || action === 'input';
    // }
    // return false;
  }

  getState(): OrchestratorState {
    return { ...this.state };
  }

  async executeTool(toolCall: ToolCall): Promise<ToolOutcome> {
    const normalizedToolCall = this.normalizeToolCall(toolCall);
    const normalizedName = normalizedToolCall.name;

    if (this.state.consecutiveFailures >= this.maxFailures) {
      return this.fail('policy', '连续失败过多，请用户补充说明。');
    }

    if (!this.consumeBudget()) {
      return this.fail('budget', '动作预算已耗尽。');
    }

    this.state.step += 1;

    let outcome: ToolOutcome;

    if (normalizedName === 'readPage') {
      outcome = await this.runReadPage(true);
      return outcome;
    }

    if (normalizedName === 'clickElement' || normalizedName === 'inputElement' || normalizedName === 'elementAction') {
      outcome = await this.runElementAction(normalizedToolCall);
      return outcome;
    }

    if (
      normalizedName === 'navigate' ||
      normalizedName === 'pageInfo' ||
      normalizedName === 'evaluate' ||
      normalizedName === 'tabsManage' ||
      normalizedName === 'keyboard' ||
      normalizedName === 'pageAction' ||
      normalizedName === 'visualAction' ||
      normalizedName === 'capturePage' ||
      normalizedName === 'browser_drag' ||
      normalizedName === 'browser_file_upload' ||
      normalizedName === 'browser_fill_form' ||
      normalizedName === 'browser_extract' ||
      normalizedName === 'browser_wait_for' ||
      normalizedName === 'browser_resize' ||
      normalizedName === 'browser_close' ||
      normalizedName === 'browser_handle_dialog' ||
      normalizedName === 'browser_console_messages' ||
      normalizedName === 'browser_network_requests' ||
      normalizedName === 'fileops' ||
      normalizedName === 'bark' ||
      normalizedName === 'git' ||
      normalizedName === 'pyexec' ||
      normalizedName === 'webfetch' ||
      normalizedName === 'scriptList' ||
      normalizedName === 'scriptGet' ||
      normalizedName === 'scriptUpsert' ||
      normalizedName === 'scriptDelete' ||
      normalizedName === 'scriptImport'
    ) {
      outcome = await this.runSimpleTool(normalizedToolCall);
      return outcome;
    }

    return this.fail('policy', `不支持的工具：${normalizedName}`);
  }

  private createInitialState(): OrchestratorState {
    return {
      step: 0,
      remainingBudget: this.maxActions,
      consecutiveFailures: 0,
      lastActionResults: [],
      lastReadPage: null,
    };
  }

  private consumeBudget(): boolean {
    if (this.state.remainingBudget <= 0) {
      return false;
    }
    this.state.remainingBudget -= 1;
    return true;
  }

  private normalizeId(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim()) {
      const trimmed = value.trim();
      const refMatch = trimmed.match(/^@?e(\d+)$/i);
      if (refMatch) {
        const refId = Number(refMatch[1]);
        return Number.isFinite(refId) ? refId : null;
      }
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  }

  private recordOutcome(result: ActionResult): void {
    this.state.lastActionResults.push(result);
    if (result.success) {
      this.state.consecutiveFailures = 0;
    } else {
      this.state.consecutiveFailures += 1;
    }
  }

  private buildError(type: ActionError['type'], message: string, context?: Record<string, unknown>): ActionResult {
    return {
      success: false,
      error: {
        type,
        message,
        context,
      },
    };
  }

  private fail(type: ActionError['type'], message: string, context?: Record<string, unknown>): ToolOutcome {
    const result = this.buildError(type, message, context);
    this.recordOutcome(result);
    return { actionResult: result, summary: `错误：${message}` };
  }

  private async runReadPage(recordResult: boolean): Promise<ToolOutcome> {
    const page = await this.agentAPI.readPage();
    if (!page) {
      const outcome = this.fail('execution', '读取页面失败。');
      return outcome;
    }

    this.state.lastReadPage = page;
    this.state.lastPageRevision = page.pageRevision;

    const result: ActionResult = {
      success: true,
      extracted_content: page.content,
      metadata: {
        page,
        pageStats: {
          contentChars: page.content.length,
          elements: page.elements.length,
        },
      },
    };

    if (recordResult) {
      this.recordOutcome(result);
    }

    return {
      actionResult: result,
      summary: `已读取 ${page.content.length} 个字符，${page.elements.length} 个元素。`,
    };
  }

  private async runElementAction(toolCall: ToolCall): Promise<ToolOutcome> {
    if (toolCall.args?.selector) {
      return this.fail('policy', '不允许使用选择器执行操作。', { selector: toolCall.args.selector });
    }

    const rawId = toolCall.args?.id;
    const id = this.normalizeId(rawId);
    if (!id) {
      return this.fail('validation', '缺少元素 id。', { tool: toolCall.name });
    }

    const actionType = this.resolveElementAction(toolCall);
    if (!actionType) {
      return this.fail('validation', '不支持的元素操作。', { tool: toolCall.name });
    }

    if (!this.state.lastReadPage) {
      return this.fail('validation', '执行操作前必须先读取页面。', { id });
    }

    const element = this.state.lastReadPage.elements.find(item => item.id === id);
    if (!element) {
      return this.fail('validation', '最新读取中未找到该元素 id。', { id });
    }

    if (!element.visible || !element.enabled) {
      return this.fail('validation', '元素当前不可操作。', { id, visible: element.visible, enabled: element.enabled });
    }

    const frameId = element.frameId;
    let value: string | undefined;
    let label: string | undefined;
    let clear: boolean | undefined;
    let align: string | undefined;

    if (actionType === 'input') {
      const rawValue = toolCall.args?.value;
      if (rawValue === undefined || rawValue === null) {
        return this.fail('validation', '缺少输入内容。', { id });
      }
      value = typeof rawValue === 'string' ? rawValue : String(rawValue);
      clear = typeof toolCall.args?.clear === 'boolean' ? toolCall.args.clear : undefined;
    }

    if (actionType === 'select') {
      const rawValue = toolCall.args?.value;
      const rawLabel = toolCall.args?.label;
      value = rawValue !== undefined && rawValue !== null ? String(rawValue) : undefined;
      label = rawLabel !== undefined && rawLabel !== null ? String(rawLabel) : undefined;
      if (!value && !label) {
        return this.fail('validation', '选择操作需要 value 或 label。', { id });
      }
    }

    if (actionType === 'scrollIntoView') {
      align = typeof toolCall.args?.align === 'string' ? toolCall.args.align : undefined;
    }

    if ((actionType === 'click' || actionType === 'input') && this.needsScroll(element)) {
      if (!this.consumeBudget()) {
        return this.fail('budget', '滚动前动作预算已耗尽。');
      }
      const scrollResult = await this.agentAPI.executeTool({
        name: 'elementAction',
        args: {
          action: 'scrollIntoView',
          id,
          align: 'center',
          frameId,
        },
      });
      this.recordOutcome(scrollResult);
      if (!scrollResult.success) {
        return {
          actionResult: scrollResult,
          summary: `错误：${scrollResult.error?.message || '滚动失败'}`,
        };
      }
    }

    const actionResult = await this.agentAPI.executeTool({
      name: 'elementAction',
      args: {
        action: actionType,
        id,
        value,
        label,
        clear,
        align,
        frameId,
      },
    });

    if (
      !actionResult.success &&
      this.isRetryableError(actionResult.error?.type) &&
      (actionType === 'click' || actionType === 'input')
    ) {
      return this.retryAction({ id, actionType, value, label, clear, align, frameId, firstError: actionResult.error });
    }

    if (actionResult.success && actionResult.metadata?.page) {
      this.state.lastReadPage = actionResult.metadata.page as ReadPageResult;
      this.state.lastPageRevision = (actionResult.metadata.page as ReadPageResult).pageRevision;
    }

    this.recordOutcome(actionResult);
    return {
      actionResult,
      summary: actionResult.success ? '成功' : `错误：${actionResult.error?.message || '未知错误'}`,
    };
  }

  private async retryAction(params: {
    id: number;
    actionType: ElementActionName;
    value?: string;
    label?: string;
    clear?: boolean;
    align?: string;
    frameId?: number;
    firstError?: ActionResult['error'];
  }): Promise<ToolOutcome> {
    if (!this.consumeBudget()) {
      return this.fail('budget', '重试前动作预算已耗尽。');
    }

    const readOutcome = await this.runReadPage(false);
    if (!readOutcome.actionResult.success) {
      return {
        actionResult: readOutcome.actionResult,
        summary: readOutcome.summary,
      };
    }

    const refreshed = this.state.lastReadPage?.elements.find(item => item.id === params.id);
    if (!refreshed) {
      return this.fail('validation', '刷新后未找到元素 id。', { id: params.id });
    }
    const frameId = refreshed.frameId ?? params.frameId;

    if (!this.consumeBudget()) {
      return this.fail('budget', '重试操作前动作预算已耗尽。');
    }

    const retryResult = await this.agentAPI.executeTool({
      name: 'elementAction',
      args: {
        action: params.actionType,
        id: params.id,
        value: params.value,
        label: params.label,
        clear: params.clear,
        align: params.align,
        frameId,
      },
    });

    const finalResult: ActionResult = retryResult.success
      ? retryResult
      : {
          ...retryResult,
          metadata: {
            ...(retryResult.metadata || {}),
            retry: true,
            firstError: params.firstError,
          },
        };

    if (finalResult.success && finalResult.metadata?.page) {
      this.state.lastReadPage = finalResult.metadata.page as ReadPageResult;
      this.state.lastPageRevision = (finalResult.metadata.page as ReadPageResult).pageRevision;
    }

    this.recordOutcome(finalResult);

    return {
      actionResult: finalResult,
      summary: finalResult.success ? '重试后成功' : `错误：${finalResult.error?.message || '未知错误'}`,
    };
  }

  private resolveElementAction(toolCall: ToolCall): ElementActionName | null {
    if (toolCall.name === 'clickElement') return 'click';
    if (toolCall.name === 'inputElement') return 'input';
    if (toolCall.name !== 'elementAction') return null;
    const action = toolCall.args?.action;
    return this.isElementActionName(action) ? action : null;
  }

  private isElementActionName(value: unknown): value is ElementActionName {
    return (
      value === 'click' ||
      value === 'input' ||
      value === 'select' ||
      value === 'focus' ||
      value === 'blur' ||
      value === 'hover' ||
      value === 'scrollIntoView'
    );
  }

  private needsScroll(element: ReadPageResult['elements'][number]): boolean {
    const page = this.state.lastReadPage
    if (!page) return false
    const frameViewport = page.frames.find(frame => frame.id === element.frameId)?.viewport ?? page.viewport
    const padding = 8
    const { bbox } = element
    if (bbox.width <= 0 || bbox.height <= 0) return false
    return (
      bbox.x < -padding ||
      bbox.y < -padding ||
      bbox.x + bbox.width > frameViewport.width + padding ||
      bbox.y + bbox.height > frameViewport.height + padding
    )
  }

  private isRetryableError(type?: ActionError['type']): boolean {
    return type === 'execution' || type === 'not_found' || type === 'not_visible' || type === 'blocked' || type === 'stale_id'
  }

  private async runSimpleTool(toolCall: ToolCall): Promise<ToolOutcome> {
    const actionResult = await this.agentAPI.executeTool({ name: toolCall.name, args: toolCall.args });
    this.recordOutcome(actionResult);
    return {
      actionResult,
      summary: actionResult.success ? '成功' : `错误：${actionResult.error?.message || '未知错误'}`,
    };
  }

  private normalizeToolCall(toolCall: ToolCall): ToolCall {
    // 解包 LiteAgent SDK 按 OpenTool 规范传入的 args.args 嵌套
    const rawArgs = toolCall.args || {};
    const args = (rawArgs.args && typeof rawArgs.args === 'object' && !Array.isArray(rawArgs.args))
      ? rawArgs.args
      : rawArgs;
    toolCall = { ...toolCall, args };
    const id = args.id ?? args.identifier;
    if (toolCall.name === 'browser_click') {
      return { ...toolCall, name: 'elementAction', args: { action: 'click', id, frameId: args.frameId } };
    }
    if (toolCall.name === 'browser_type') {
      return { ...toolCall, name: 'elementAction', args: { action: 'input', id, value: args.text ?? args.value, clear: args.clear, frameId: args.frameId } };
    }
    if (toolCall.name === 'browser_select' || toolCall.name === 'browser_select_option') {
      return { ...toolCall, name: 'elementAction', args: { action: 'select', id, value: args.value, label: args.label, frameId: args.frameId } };
    }
    if (toolCall.name === 'browser_navigate') {
      return { ...toolCall, name: 'navigate', args: { action: 'to', url: args.url ?? args.href, newTab: args.newTab } };
    }
    if (toolCall.name === 'browser_navigate_back') {
      return { ...toolCall, name: 'navigate', args: { action: 'back' } };
    }
    if (toolCall.name === 'browser_navigate_forward') {
      return { ...toolCall, name: 'navigate', args: { action: 'forward' } };
    }
    if (toolCall.name === 'browser_scroll') {
      return { ...toolCall, name: 'pageAction', args: { action: 'scroll', direction: args.direction, amount: args.amount, x: args.x, y: args.y } };
    }
    if (toolCall.name === 'browser_press_key') {
      return { ...toolCall, name: 'keyboard', args: { action: 'press', key: args.key, modifiers: args.modifiers } };
    }
    if (toolCall.name === 'browser_tabs') {
      return { ...toolCall, name: 'tabsManage', args: { action: args.action, id: args.id, url: args.url } };
    }
    if (toolCall.name === 'browser_take_screenshot') {
      return { ...toolCall, name: 'capturePage', args: { rect: args.rect } };
    }
    if (toolCall.name === 'browser_get_page_info') {
      return { ...toolCall, name: 'pageInfo', args: {} };
    }
    if (toolCall.name === 'browser_evaluate') {
      return { ...toolCall, name: 'evaluate', args: { script: args.script, scriptId: args.scriptId } };
    }
    if (toolCall.name === 'browser_snapshot') {
      return { ...toolCall, name: 'readPage', args: {} };
    }
    return toolCall;
  }
}
