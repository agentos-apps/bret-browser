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
      'browser_script_delete',
      'browser_script_import',
      'browser_file_upload',
    ]);
    if (manualTools.has(toolCall.name)) return false;
    return true;
    // if (toolCall.name === 'browser_snapshot') return true;
    // if (toolCall.name === 'browser_element_action') {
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

    if (normalizedName === 'browser_snapshot') {
      outcome = await this.runReadPage(true);
      return outcome;
    }

    if (normalizedName === 'browser_element_action') {
      outcome = await this.runElementAction(normalizedToolCall);
      return outcome;
    }

    if (
      normalizedName === 'browser_navigate' ||
      normalizedName === 'browser_get_page_info' ||
      normalizedName === 'browser_evaluate' ||
      normalizedName === 'browser_tabs' ||
      normalizedName === 'browser_keyboard' ||
      normalizedName === 'browser_page_action' ||
      normalizedName === 'browser_visual_action' ||
      normalizedName === 'browser_take_screenshot' ||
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
      normalizedName === 'browser_script_list' ||
      normalizedName === 'browser_script_get' ||
      normalizedName === 'browser_script_upsert' ||
      normalizedName === 'browser_script_delete' ||
      normalizedName === 'browser_script_import'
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
    const args = toolCall.args as Record<string, any> | undefined;
    if (args?.selector) {
      return this.fail('policy', '不允许使用选择器执行操作。', { selector: args.selector });
    }

    const rawId = args?.id;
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
      const rawValue = args?.value;
      if (rawValue === undefined || rawValue === null) {
        return this.fail('validation', '缺少输入内容。', { id });
      }
      value = typeof rawValue === 'string' ? rawValue : String(rawValue);
      clear = typeof args?.clear === 'boolean' ? args.clear : undefined;
    }

    if (actionType === 'select') {
      const rawValue = args?.value;
      const rawLabel = args?.label;
      value = rawValue !== undefined && rawValue !== null ? String(rawValue) : undefined;
      label = rawLabel !== undefined && rawLabel !== null ? String(rawLabel) : undefined;
      if (!value && !label) {
        return this.fail('validation', '选择操作需要 value 或 label。', { id });
      }
    }

    if (actionType === 'scrollIntoView') {
      align = typeof args?.align === 'string' ? args.align : undefined;
    }

    if ((actionType === 'click' || actionType === 'input') && this.needsScroll(element)) {
      if (!this.consumeBudget()) {
        return this.fail('budget', '滚动前动作预算已耗尽。');
      }
      const scrollResult = await this.agentAPI.executeTool({
        name: 'browser_element_action',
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
      name: 'browser_element_action',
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
      name: 'browser_element_action',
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
    if (toolCall.name !== 'browser_element_action') return null;
    const action = (toolCall.args as Record<string, any> | undefined)?.action;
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
    const rawArgs = (toolCall.args || {}) as Record<string, any>;
    const args = (rawArgs.args && typeof rawArgs.args === 'object' && !Array.isArray(rawArgs.args))
      ? rawArgs.args
      : rawArgs;
    return { ...toolCall, args };
  }
}
