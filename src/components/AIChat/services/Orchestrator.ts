import type { ActionError, ActionResult, AgentAPI, ReadPageResult, ToolCall, ToolCallName } from '../types';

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

  shouldAutoRun(toolName: ToolCallName): boolean {
    return toolName === 'readPage' || toolName === 'clickElement';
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

    if (toolCall.name === 'clickElement' || toolCall.name === 'inputElement') {
      return this.runElementAction(toolCall);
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
    const rawId = toolCall.args?.id;
    const id = this.normalizeId(rawId);

    if (toolCall.args?.selector) {
      return this.fail('policy', 'Selector-based actions are not allowed.', { selector: toolCall.args.selector });
    }

    if (!id) {
      return this.fail('validation', 'Missing element id.', { tool: toolCall.name });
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

    const actionType = toolCall.name === 'clickElement' ? 'click' : 'input';
    let value: string | undefined;
    if (actionType === 'input') {
      const rawValue = toolCall.args?.value;
      if (rawValue === undefined || rawValue === null) {
        return this.fail('validation', 'Missing input value.', { id });
      }
      value = typeof rawValue === 'string' ? rawValue : String(rawValue);
    }

    const actionResult = await this.agentAPI.executeAction({ type: actionType, id, value });
    if (!actionResult.success && actionResult.error?.type === 'execution') {
      return this.retryAction({ id, actionType, value, firstError: actionResult.error });
    }

    this.recordOutcome(actionResult);
    return {
      actionResult,
      summary: actionResult.success ? 'Success' : `Error: ${actionResult.error?.message || 'Unknown error'}`,
    };
  }

  private async retryAction(params: { id: number; actionType: 'click' | 'input'; value?: string; firstError?: ActionResult['error'] }): Promise<ToolOutcome> {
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

    const retryResult = await this.agentAPI.executeAction({
      type: params.actionType,
      id: params.id,
      value: params.value,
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
}
