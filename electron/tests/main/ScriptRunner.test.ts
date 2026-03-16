import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { ScriptRunner } from '../../main/managers/ScriptRunner'
import type { ActionResult } from '../../main/agent-runtime'

describe('ScriptRunner', () => {
  const runTool = vi.fn<(toolName: string, args: Record<string, unknown>) => Promise<ActionResult>>()
  const emitOverlayState = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    runTool.mockImplementation(async (toolName) => {
      if (toolName === 'browser_tabs') {
        return {
          success: true,
          metadata: {
            activeTabId: 7,
            tabs: [{ id: 7 }],
          },
        }
      }
      throw new Error(`unexpected tool ${toolName}`)
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('在 actions 为空时返回校验错误', async () => {
    const runner = new ScriptRunner(runTool as never, emitOverlayState)

    const result = await runner.run({ actions: [] })

    expect(result).toMatchObject({
      success: false,
      error: {
        type: 'validation',
        message: 'actions 不能为空',
      },
    })
    expect(runTool).not.toHaveBeenCalled()
  })

  it('会解析模板变量、记录提取结果并继续执行后续步骤', async () => {
    runTool.mockImplementation(async (toolName, args) => {
      if (toolName === 'browser_tabs') {
        return {
          success: true,
          metadata: {
            activeTabId: 7,
            tabs: [{ id: 7 }],
          },
        }
      }
      if (toolName === 'browser_evaluate') {
        return {
          success: true,
          metadata: {
            result: 'token-42',
          },
        }
      }
      if (toolName === 'browser_navigate') {
        return {
          success: true,
          metadata: {
            echoedUrl: args.url,
          },
        }
      }
      throw new Error(`unexpected tool ${toolName}`)
    })

    const runner = new ScriptRunner(runTool as never, emitOverlayState)
    const result = await runner.run({
      scriptId: 'script-1',
      scriptName: '变量脚本',
      variables: {
        user: 'alice',
      },
      actions: [
        {
          type: 'execute_js',
          js_code: 'return "token-42"',
          variable_name: 'token',
        },
        {
          type: 'navigate',
          url: 'https://example.com/${user}/${token}',
        },
      ],
      options: {
        waitForPageReady: false,
        stepDelayMs: 0,
      },
    })

    expect(runTool).toHaveBeenNthCalledWith(1, 'browser_tabs', { action: 'list' })
    expect(runTool).toHaveBeenNthCalledWith(2, 'browser_evaluate', { script: 'return "token-42"' })
    expect(runTool).toHaveBeenNthCalledWith(3, 'browser_navigate', {
      action: 'to',
      url: 'https://example.com/alice/token-42',
      newTab: false,
    })
    expect(result).toMatchObject({
      success: true,
      metadata: {
        extracted_data: {
          token: 'token-42',
        },
        stats: {
          total: 2,
          success: 2,
          failed: 0,
        },
      },
    })
  })

  it('在 stopOnError=true 时会中断后续步骤并更新 overlay 状态', async () => {
    const runner = new ScriptRunner(runTool as never, emitOverlayState)
    const result = await runner.run({
      scriptId: 'script-stop',
      scriptName: '失败即停止',
      actions: [
        { type: 'navigate' },
        { type: 'execute_js', js_code: 'return 1' },
      ],
      options: {
        stopOnError: true,
        showOverlayPanel: true,
        waitForPageReady: false,
        stepDelayMs: 0,
      },
    })

    expect(runTool).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({
      success: false,
      error: {
        type: 'execution',
        message: '所有步骤均失败',
      },
      metadata: {
        stats: {
          total: 2,
          success: 0,
          failed: 1,
        },
      },
    })
    expect(emitOverlayState).toHaveBeenCalled()
    const finalSnapshot = emitOverlayState.mock.calls.at(-1)?.[0]
    expect(finalSnapshot).toMatchObject({
      status: 'failed',
      failedCount: 1,
      successCount: 0,
    })
  })

  it('stop 会中断正在运行的脚本并清空 overlay', async () => {
    vi.useFakeTimers()
    const runner = new ScriptRunner(runTool as never, emitOverlayState)

    const runPromise = runner.run({
      scriptId: 'script-abort',
      actions: [{ type: 'wait', duration: 300 }],
      options: {
        showOverlayPanel: true,
        stepDelayMs: 0,
        waitForPageReady: false,
      },
    })

    await Promise.resolve()
    expect(runner.stop().stopped).toBe(true)
    await vi.advanceTimersByTimeAsync(500)

    await expect(runPromise).resolves.toMatchObject({
      success: false,
      error: {
        type: 'execution',
        message: '脚本回放已停止',
      },
      metadata: {
        stopped: true,
      },
    })
    expect(emitOverlayState).toHaveBeenCalledWith(null)
  })
})
