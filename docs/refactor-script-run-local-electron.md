# Bret Browser 脚本执行本地化方案（`browser_script_run` + 工具页回放验证）

> 更新时间：2026-03-06  
> 状态：可执行实施方案（设计 + 分阶段落地计划）

## 1. 背景

当前架构中：

1. 录制已经主要在 Electron App（主进程 + 页面注入）完成。
2. 但 Agent 触发“已录入脚本”时，脚本逐步回放编排仍在后端 `PlayScript`。
3. 这会形成“双实现”：录制语义在 App，回放语义在 Backend，易出现行为漂移。

目标是统一为：

1. **脚本动作执行责任完全下沉到 App**。
2. Agent 侧仍保持“脚本 = 一个工具调用”的语义。
3. `bret://tools` 内置“脚本回放验证”，让用户可直接判断脚本可用性。

## 2. 目标与边界

## 2.1 目标

1. 新增统一工具 `browser_script_run`，由 App 执行整段脚本并返回聚合结果。
2. Agent 调用脚本工具时，不再由后端逐步执行动作，而是转发为一次 `browser_script_run`。
3. `bret://tools` 增加“回放验证”功能（一键执行、步骤日志、成功率展示），直接调用 `browser_script_run`。
4. 后端 `PlayScript` 标记为废弃（Deprecated），不再作为主链路。

## 2.2 非目标

1. 不迁移 LLM 推理与 Agent 会话（仍在后端）。
2. 不改动录制入口（`RecordingCoordinator` 仍是录制主流程）。
3. 不删除现有 `/api/v1/scripts` 管理接口。

## 3. 现状链路（As-Is）

```mermaid
sequenceDiagram
  participant UI as Renderer(聊天)
  participant BE as Backend Agent/MCP
  participant ENG as Backend PlayScript
  participant BR as BackendBridge
  participant APP as Electron AgentExecutor

  UI->>BE: POST /api/v1/agent/sessions/:id/messages
  BE->>BE: MCP 脚本工具命中
  BE->>ENG: browserMgr.PlayScript(script)
  loop 每一步 action
    ENG->>BR: call /api/v1/tools/execute(browser_*)
    BR->>APP: executeTool(browser_*)
    APP-->>BR: ActionResult
    BR-->>ENG: tool result
  end
  ENG-->>BE: PlayResult(__action_logs)
  BE-->>UI: 工具结果
```

问题点：

1. Backend 维护 action 编排和定位策略，App 也维护动作执行策略，职责重叠。
2. 录制产物与回放执行不在同一运行时，诊断成本高。

## 4. 目标链路（To-Be）

```mermaid
sequenceDiagram
  participant UI as Renderer(聊天)
  participant BE as Backend Agent/MCP
  participant BR as BackendBridge
  participant APP as Electron browser_script_run

  UI->>BE: POST /api/v1/agent/sessions/:id/messages
  BE->>BE: 脚本参数替换/鉴权
  BE->>BR: /api/v1/tools/execute(browser_script_run)
  BR->>APP: executeTool(browser_script_run)
  APP->>APP: 本地逐步回放 actions
  APP-->>BR: ActionResult(data.__action_logs)
  BR-->>BE: result
  BE-->>UI: 单次脚本工具调用结果
```

核心变化：

1. 后端不再逐步执行 `click/input/...`。
2. 后端仅做：脚本查找、参数替换、调用 `browser_script_run`、结果透传。

## 5. `browser_script_run` 工具契约

## 5.1 工具名

`browser_script_run`

## 5.2 入参（建议）

```json
{
  "scriptId": "string",
  "scriptName": "string",
  "startUrl": "https://...",
  "actions": [],
  "variables": {},
  "options": {
    "closeOnFinish": false,
    "stopOnError": false,
    "maxStepRetry": 3
  }
}
```

说明：

1. `scriptId/scriptName` 用于日志与结果追踪。
2. `actions` 为已替换变量后的最终动作数组。
3. `options.stopOnError=false` 默认与现有行为一致（不中断后续步骤）。

## 5.3 出参（建议，与现有兼容）

```json
{
  "success": true,
  "message": "Script replay completed",
  "data": {
    "extracted_data": {
      "__action_logs": []
    },
    "stats": {
      "total": 9,
      "success": 5,
      "failed": 4
    },
    "script_id": "xxx",
    "script_name": "xxx"
  }
}
```

约束：

1. 必须保留 `extracted_data.__action_logs`，避免前端/Agent 适配成本。
2. 每个 action log 至少包含：`index/type/success/error/retry_count/match_strategy/page_revision`。

## 6. App 侧实现设计

## 6.0 能力现状与缺口清单（实施前校验）

当前 `AgentExecutor` 已具备的基础能力：

1. `browser_navigate`
2. `browser_element_action`（click/input/select/focus/blur/hover）
3. `browser_page_action`（scroll/wait）
4. `browser_extract`
5. `browser_tabs`
6. `browser_keyboard`
7. `browser_file_upload`
8. `browser_wait_for`

实施前必须补齐的校验项：

1. 脚本动作类型覆盖率：确认录制动作在 App 端都有等价执行路径。
2. 语义一致性：`sleep/wait`、错误继续策略、重试策略与当前线上一致。
3. 结果结构一致性：`__action_logs` 字段和含义不变。

如发现覆盖缺口，先补能力再切流，不允许“边切流边补核心动作”。

## 6.1 新增脚本运行器

建议新增：`electron/main/managers/ScriptRunner.ts`

职责：

1. 接收 `script + actions + options`，在 App 内串行执行。
2. 维护变量上下文（`${var}` 已在后端替换，App 只处理运行态提取变量）。
3. 统一产出 `__action_logs` 和统计结果。
4. 复用 `AgentExecutor` 现有工具能力：
   - `browser_navigate`
   - `browser_element_action`
   - `browser_page_action`
   - `browser_extract`
   - `browser_tabs`

设计约束：

1. `ScriptRunner` 是“编排器”，不是新的执行器。
2. 不复制 DOM 执行逻辑，统一复用 `AgentExecutor`/dispatchers。
3. 所有单步执行仍走已有工具分发，避免第三套动作语义。

## 6.2 接入 `AgentExecutor`

需要改动：

1. `electron/main/agent-runtime/toolTypes.ts`
   - 新增 `BrowserScriptRunToolArgs`。
   - `ToolCallName` 增加 `browser_script_run`。
2. `electron/main/managers/AgentExecutor.ts`
   - 增加分支：`if (toolName === 'browser_script_run') ...`
   - 调用 `ScriptRunner.run(args)`，返回统一 `ActionResult`。

## 6.3 错误模型

统一映射为：

1. `validation`：入参缺失/格式错误。
2. `execution`：页面脚本异常、元素动作失败。
3. `timeout`：单步或全局超时。

要求：`error.message` 可读，避免只有泛化文案。

## 7. 后端改造设计

## 7.1 MCP 脚本工具（Agent 主链路）

改造点：

1. `backend/mcp/server.go` 的 `createToolHandler` / `CallTool`：
   - 保留脚本查找与参数替换。
   - 将执行从 `browserMgr.PlayScript(...)` 改为调用 App 工具 `browser_script_run`。
2. 返回结构继续维持 `success/message/data`。

## 7.2 `PlayScript` 废弃策略

策略目标：

1. `POST /api/v1/scripts/:id/play` 标记 Deprecated，不再用于主链路。
2. Agent 触发脚本与工具管理回放验证均直接走 `browser_script_run`。
3. 允许短期保留旧接口（返回明确废弃提示），后续由业务侧手动删除。

兼容保留建议：

1. 保留 `PlayScript` 1-2 个版本周期。
2. 发布说明明确“弃用时间点 + 删除版本号”。
3. 兼容期内只做告警与透传，不新增功能。

建议处理：

1. 在接口文档与返回中增加 `deprecated` 提示字段。
2. 代码注释标记：仅兼容历史，不新增能力。
3. 当调用方全部迁移后，删除 `PlayScript` 相关实现与路由。

## 7.3 灰度开关（建议）

新增配置：

1. `script_run_mode = backend | app`
2. 默认 `app`，保留 `backend` 作为紧急回滚路径。

## 8. `bret://tools` 回放验证能力

## 8.1 目标

让用户在工具管理页直接看到“脚本当前是否可用”。

## 8.2 UI 方案（`public/bret-tools.html`）

新增能力：

1. 脚本列表每项增加按钮：`回放验证`。
2. 右侧表单区下方新增“验证结果面板”：
   - 总步骤 / 成功 / 失败
   - 最近一次验证时间
   - 步骤明细（`__action_logs`）
3. 支持变量输入（沿用已有 `variables` + 临时覆盖参数）。

## 8.3 调用方式

主方案（唯一）：

1. 工具页直接调用 `agentAPI.executeTool({ name: 'browser_script_run', args })`（本地 App 执行）。
2. 脚本数据仍通过 `/api/v1/scripts` 拉取（后端仅做存储层）。
3. `electron/preload/index.ts`：`bret-tools.html` 暴露受限 `agentAPI`（仅 `executeTool`，可按白名单限制）。

## 8.4 可用性展示（建议）

在脚本列表增加“健康状态”字段（可后续落库）：

1. `未验证`
2. `验证通过（时间）`
3. `验证失败（时间）`

数据可先放前端内存，后续再持久化到后端表/字段。

## 9. 文件级改造清单

## 9.1 Electron / App

1. `electron/main/agent-runtime/toolTypes.ts`
2. `electron/main/managers/AgentExecutor.ts`
3. `electron/main/managers/ScriptRunner.ts`（新增）
4. `electron/preload/index.ts`
5. `src/type/ai-chat.ts`（工具类型补充）

## 9.2 Backend

1. `backend/bridge/bret_browser_tools.go`（注册 `browser_script_run` schema）
2. `backend/mcp/server.go`（脚本工具转发到 `browser_script_run`）
3. `backend/services/browser/electron_engine.go`（删除主链路对旧 `PlayScript` 的依赖）
4. `backend/api/handlers.go`（`PlayScript` 打废弃标记，后续可移除）
5. `backend/config/*`（增加 `script_run_mode`）

## 9.3 Tools 页面

1. `public/bret-tools.html`
2. （可选）`src/components/AIChat/ToolTestPanel.tsx` 增加 `browser_script_run` 调试模板

## 10. 测试与验收

## 10.1 核心用例

1. Agent 触发脚本工具：只出现一次工具调用，结果内含 `__action_logs`。
2. `bret://tools` 点击“回放验证”：可看到逐步日志与成功率（调用 `browser_script_run`）。
3. 含变量脚本：`${url}`、`${name}` 替换生效。
4. 失败步骤：错误信息可读，不是统一泛化提示。
5. 模式一致性：`script_run_mode=backend` 与当前线上行为一致。
6. 模式一致性：`script_run_mode=app` 与 `backend` 关键结果一致（同脚本对比）。

## 10.2 性能指标（建议）

1. 单脚本回放耗时相比现状不劣化超过 10%。
2. 失败定位时间（从报错到定位步骤）下降 50% 以上。

## 11. 分阶段实施（建议）

## 阶段 0：基线采样（强制）

1. 选取代表性脚本集（登录、表单、弹窗、iframe、上传、列表提取）。
2. 在当前实现上保存基线：`success/failed/__action_logs/总耗时`。
3. 基线用作后续 `app` 与 `backend` 双模式对比标准。

## 阶段 1：App 工具落地

1. 新增 `browser_script_run` 与 `ScriptRunner`。
2. ToolTestPanel 可直接调试运行。

## 阶段 2：后端转发切换

1. MCP 脚本工具改为调用 `browser_script_run`。
2. 断开 Agent 主链路对旧 `PlayScript` 的依赖。
3. 保留 `script_run_mode=backend` 回滚开关。

## 阶段 3：工具页验证能力

1. `bret://tools` 增加“回放验证”与结果面板。
2. 显示脚本可用性状态。

## 阶段 4：清理与收敛

1. 清理后端旧的逐步回放实现代码（在稳定后）。
2. 清理/删除 `PlayScript`（由业务侧按节奏手动删除）。
3. 更新架构文档，明确“脚本执行单一事实源 = App ScriptRunner”。

## 12. 回滚方案

1. 配置切换 `script_run_mode=backend`，恢复旧后端回放逻辑。
2. `bret://tools` 仍保持调用 `browser_script_run`，避免再次分叉。
3. 回滚验收标准：切回 `backend` 后，脚本集成功率与基线偏差应为 0（或在预设阈值内）。

---

## 结论

该方案可同时满足：

1. Agent 视角：脚本仍是“一个工具调用”。
2. 执行视角：脚本动作执行完全在 App，避免双实现漂移。
3. 用户视角：`bret://tools` 可直接验证脚本可用性，降低录制后不可用的不确定性。
