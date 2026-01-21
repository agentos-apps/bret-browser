# Agent 提升总计划（统筹版）

> 目标：解决自动化不足、工具不足、控制不足的问题，形成统一路线图与分步骤执行计划。

## 0. 关键目标与原则
- 稳定性优先：高成功率点击/输入/导航，失败可控可回滚。
- 可控性：编排器（Orchestrator）是唯一执行者；第三方 LLM 只做“方案提议”。
- 可观测性：全链路日志、ActionResult 结构化、可复盘。
- 上下文最小化：遵循 agent-context-ref 思路，控制 prompt 大小与信息密度。

## 1. 现有基础对齐（已完成/已有文档）
- DOM 蒸馏与 ID 控制：`docs/dom_distillation_spec.md`
- Orchestrator/Planner 协作：`docs/agent_orchestrator_hybrid_plan.md`
- 运行时与工具契约：`docs/agent_runtime.md`
- 事件与 watchdog：`docs/browser_event_watchdogs.md`
- 提示词草案：`docs/agent_symstem_promt.md`

## 2. 总体路线图（阶段目标）
### Phase 0：稳定执行闭环（P0）
- readPage 产出标准化 elements + tagged markdown。
- ID-only 的 click/input 可在复杂页面稳定工作。
- Orchestrator 状态机与重试/预算规则落地。

### Phase 1：工具补齐与控制增强（P1）
- 补齐导航/标签/快捷键等工具，覆盖 80% 常用网页任务。
- 事件驱动执行 + watchdog 统一错误语义与超时。

### Phase 2：可视化与复杂场景（P2）
- 视觉辅助（截图/坐标/高亮）与跨 frame 处理。
- 更强恢复策略（低置信度/多候选/回滚）。

## 3. 分步骤执行计划（S1 - S8）
### S1. 统一术语与契约（P0）
- 目标：固定 Orchestrator/Planner 职责边界与数据契约。
- 输出：工具 schema + ActionResult + Planner 输出格式统一。
- 验收：readPage + click/input 全流程可通，日志结构化。

### S2. readPage DOM 蒸馏落地（P0）
- 目标：完成 Tagged Markdown + elements 数组输出。
- 关键点：可交互元素覆盖、可见性过滤、ID 稳定性。
- 验收：典型登录页元素定位准确率显著提升。

### S3. 执行动作可靠性（P0）
- 目标：click/input 兼容 React/Vue 受控输入与复杂按钮。
- 关键点：focus/dispatch input/change/blur、scrollIntoView 前置。
- 验收：输入/点击成功率与回放一致性。

### S4. Orchestrator 状态机与预算（P0）
- 目标：强制 readPage 前置、失败重试、动作预算。
- 关键点：最大工具调用数、失败阈值、确认机制。
- 验收：连续失败能自动止损并请求用户确认。

### S5. 工具补齐与扩展（P1）
- 目标：补齐导航/标签/键盘/表单等缺失工具。
- 关键点：工具命名统一、参数最小化、错误语义一致。
- 验收：覆盖日常网页任务的主要操作路径。

### S6. 事件驱动与 Watchdogs（P1）
- 目标：工具调用统一事件层，集中处理超时/安全/下载。
- 关键点：统一 ActionResult、默认超时与安全拦截。
- 验收：错误与超时可被 Orchestrator 稳定识别。

### S7. 第三方 Planner 提示词优化（P1）
- 目标：LLM 只输出提议，避免随机工具调用。
- 关键点：输出结构、置信度、候选/确认策略、禁止 selector。
- 验收：Planner 输出可直接被 Orchestrator 校验执行。

### S8. 评估与回归（P1/P2）
- 目标：构建最小任务集（登录/搜索/购买/下载）回归。
- 关键点：成功率、平均工具调用数、失败原因分布。
- 验收：关键任务成功率可量化提升。

## 4. Tools 补充清单（建议）
### P0 必要补齐
- `navigateToUrl(url, newTab?)`：没有导航就无法起步。
- `goBack()` / `goForward()` / `reload()`：失败恢复与流程返回。
- `listTabs()` / `switchTab(id)` / `closeTab(id)` / `newTab(url?)`：多任务与弹窗处理。
- `pressKey(key, modifiers?)`：Enter/Escape/快捷键必须支持。
- `selectOption(id, value|label)`：支持原生 select 与自定义下拉的最小化接口。

### P1 强化补齐
- `screenshot({ fullPage|clip })`：提供视觉校验与调试。
- `waitForSelector({ id|text|role })`：替代盲目 waitFor。
- `scrollTo({ x, y })`：跳转到页面顶部/底部更稳定。
- `setInputValue({ id, value, clear })`：显式清空和输入策略。

### 可选（按业务需求）
- `uploadFile({ id, path })`：需用户确认与安全策略。
- `getDownloadInfo()`：配合 DownloadsWatchdog 输出附件。

## 5. 第三方 Planner 提示词优化要点
**1. 角色定位**
- Planner 只输出“建议动作方案”，不直接调用工具。
- 必须基于 `readPage` 的 ID，不猜 selector。

**2. 输出格式（建议 JSON）**
```json
{
  "intent": "search",
  "candidates": [
    { "id": 12, "label": "Search", "confidence": 0.78, "preActions": ["focusElement"] }
  ],
  "followUp": [
    { "type": "input", "id": 13, "value": "hello" },
    { "type": "click", "id": 12 }
  ],
  "needsConfirmation": false,
  "question": "",
  "notes": "Search bar in top nav"
}
```

**3. 约束**
- `needsConfirmation=true` 当候选 >1 或置信度低于阈值。
- 禁止输出 CSS selector、XPath 或直接工具调用。
- 建议 preActions：`scrollIntoView` / `hoverElement` / `focusElement`。
- 不输出推理过程，仅输出结构化结果。

## 6. 统一上下文组织（参考 agent-context-ref）
- 输入最小化：URL、标题、关键统计（元素总数、可见数）。
- 结构化优先：elements 数组是主信息源，markdown 作为补充。
- 差分优先：仅在页面变化时增量更新（避免重复上下文）。

## 7. 交付物清单
- `docs/agent_improvement_master_plan.md`（本文件）
- 更新 `docs/README.md` 索引
- 按阶段逐步更新各子文档与 schema

## 8. 风险与未决问题
- 跨域 iframe 读取限制需要降级策略。
- 自定义组件与 shadow DOM 兼容性需要专项评估。
- 强交互站点（拖拽/画布）需要后续扩展工具。
