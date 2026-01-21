import type { ActionError, ActionResult, AgentAPI, ReadPageResult, ToolCall } from '../types';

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

const DEFAULT_MAX_ACTIONS = 4;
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
    if (toolCall.name === 'readPage') return true;
    if (toolCall.name === 'clickElement' || toolCall.name === 'inputElement') return true;
    if (toolCall.name === 'elementAction') {
      const action = toolCall.args?.action;
      return action === 'click' || action === 'input';
    }
    return false;
  }

  getState(): OrchestratorState {
    return { ...this.state };
  }

  async executeTool(toolCall: ToolCall): Promise<ToolOutcome> {
    if (this.state.consecutiveFailures >= this.maxFailures) {
      return this.fail('policy', 'Too many consecutive failures. Ask the user to clarify.');
    }

    if (!this.consumeBudget()) {
      return this.fail('budget', 'Action budget exhausted.');
    }

    this.state.step += 1;

    if (toolCall.name === 'readPage') {
      return this.runReadPage(true);
    }

    if (toolCall.name === 'clickElement' || toolCall.name === 'inputElement' || toolCall.name === 'elementAction') {
      return this.runElementAction(toolCall);
    }

    if (toolCall.name === 'navigate' || toolCall.name === 'tabsManage' || toolCall.name === 'keyboard' || toolCall.name === 'pageAction') {
      return this.runSimpleTool(toolCall);
    }

    return this.fail('policy', `Unsupported tool: ${toolCall.name}`);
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
      const parsed = Number(value);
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
    return { actionResult: result, summary: `Error: ${message}` };
  }

  private async runReadPage(recordResult: boolean): Promise<ToolOutcome> {
    const page = await this.agentAPI.readPage();
    if (!page) {
      const outcome = this.fail('execution', 'Failed to read page.');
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
      summary: `Read ${page.content.length} chars. ${page.elements.length} elements.`,
    };
  }

  private async runElementAction(toolCall: ToolCall): Promise<ToolOutcome> {
    if (toolCall.args?.selector) {
      return this.fail('policy', 'Selector-based actions are not allowed.', { selector: toolCall.args.selector });
    }

    const rawId = toolCall.args?.id;
    const id = this.normalizeId(rawId);
    if (!id) {
      return this.fail('validation', 'Missing element id.', { tool: toolCall.name });
    }

    const actionType = this.resolveElementAction(toolCall);
    if (!actionType) {
      return this.fail('validation', 'Unsupported element action.', { tool: toolCall.name });
    }

    if (!this.state.lastReadPage) {
      return this.fail('validation', 'readPage is required before actions.', { id });
    }

    const element = this.state.lastReadPage.elements.find(item => item.id === id);
    if (!element) {
      return this.fail('validation', 'Element id not found in the latest readPage.', { id });
    }

    if (!element.visible || !element.enabled) {
      return this.fail('validation', 'Element is not actionable.', { id, visible: element.visible, enabled: element.enabled });
    }

    let value: string | undefined;
    let label: string | undefined;
    let clear: boolean | undefined;
    let align: string | undefined;

    if (actionType === 'input') {
      const rawValue = toolCall.args?.value;
      if (rawValue === undefined || rawValue === null) {
        return this.fail('validation', 'Missing input value.', { id });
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
        return this.fail('validation', 'Select action requires value or label.', { id });
      }
    }

    if (actionType === 'scrollIntoView') {
      align = typeof toolCall.args?.align === 'string' ? toolCall.args.align : undefined;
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
      },
    });

    if (!actionResult.success && actionResult.error?.type === 'execution' && (actionType === 'click' || actionType === 'input')) {
      return this.retryAction({ id, actionType, value, label, clear, align, firstError: actionResult.error });
    }

    this.recordOutcome(actionResult);
    return {
      actionResult,
      summary: actionResult.success ? 'Success' : `Error: ${actionResult.error?.message || 'Unknown error'}`,
    };
  }

  private async retryAction(params: {
    id: number;
    actionType: ElementActionName;
    value?: string;
    label?: string;
    clear?: boolean;
    align?: string;
    firstError?: ActionResult['error'];
  }): Promise<ToolOutcome> {
    if (!this.consumeBudget()) {
      return this.fail('budget', 'Action budget exhausted before retry.');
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
      return this.fail('validation', 'Element id not found after refresh.', { id: params.id });
    }

    if (!this.consumeBudget()) {
      return this.fail('budget', 'Action budget exhausted before retry action.');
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

    this.recordOutcome(finalResult);

    return {
      actionResult: finalResult,
      summary: finalResult.success ? 'Success (after retry)' : `Error: ${finalResult.error?.message || 'Unknown error'}`,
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

  private async runSimpleTool(toolCall: ToolCall): Promise<ToolOutcome> {
    const actionResult = await this.agentAPI.executeTool({ name: toolCall.name, args: toolCall.args });
    this.recordOutcome(actionResult);
    return {
      actionResult,
      summary: actionResult.success ? 'Success' : `Error: ${actionResult.error?.message || 'Unknown error'}`,
    };
  }
}
