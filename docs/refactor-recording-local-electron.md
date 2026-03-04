# Bret Browser - 录制能力本地化重构方案（完整实施版）

## 1. 背景

当前录制链路虽然可用，但存在明显的跨进程/跨服务冗余：

1. 用户录制发生在 Bret 内置浏览器（Electron Tab）。
2. 录制状态却要经过 `Renderer -> Backend API -> Electron 回调桥 -> 页面脚本 -> Backend -> Electron -> Overlay`。
3. `GET /api/v1/browser/status`、`POST /api/v1/browser/start` 对录制入口属于防御性检查，在“Bret 已运行”的产品前提下价值有限。

因此，本方案目标是将**录制生命周期完全收敛到 Electron App（主进程）**，后端只保留“脚本持久化与管理”职责。

## 2. 目标与非目标

## 2.1 目标

1. 录制主流程（开始/停止/状态同步/步骤编辑/预览）不再依赖 `/api/v1/browser/record/*`。
2. 移除录制入口对 `/api/v1/browser/status` 与 `/api/v1/browser/start` 的依赖。
3. 后端仅保留 `POST /api/v1/scripts` 及脚本管理能力。
4. Overlay 录制状态改为纯 IPC + 主进程内存状态源，不再轮询后端。
5. 保持用户体验不变（入口、录制控制面板、保存弹窗、AI 模式、删步骤、预览）。

## 2.2 非目标

1. 不改动脚本回放（`PlayScript`）主链路。
2. 不改动脚本库后端模型（`models.Script`、`storage`）。
3. 不改动登录/鉴权架构，仅调整录制链路。

## 3. 现状（As-Is）与目标（To-Be）

## 3.1 As-Is（当前）

1. 前端调用 `GET /api/v1/browser/status`、`POST /api/v1/browser/start`、`POST /api/v1/browser/record/start`。
2. 后端 `Manager/ElectronEngine` 维护录制状态，`RecordingStatePublisher` 每 500ms 拉后端 `/browser/status` 与 `/browser/record/status` 再推给 Overlay。
3. 停止录制采用“页面桥请求 + 后端 `in_page_stopped` 兼容状态 + clear-state 清理”。

## 3.2 To-Be（目标）

1. Overlay 调用主进程 IPC：`recording:start`、`recording:stop`、`recording:get-state`、`recording:clear`。
2. 主进程新增 `RecordingCoordinator`（或 `LocalRecordingManager`）统一管理录制状态与动作列表。
3. `RecordingStatePublisher` 不再请求后端，只读本地状态并推送。
4. 结束录制后，Renderer 仅调用 `POST /api/v1/scripts` 落库。
5. `/api/v1/browser/record/*` 进入弃用期，最终下线。

## 4. 目标架构

```mermaid
flowchart LR
  U[用户] --> O[Overlay UI]
  O -->|IPC| I[Electron Main]
  I -->|executeTool/browser_evaluate| T[Active Tab]
  T -->|页面桥状态/动作| I
  I -->|IPC push| O
  O -->|仅保存时 HTTP| B[Backend /api/v1/scripts]
```

关键原则：

1. 录制运行态属于本地运行态，不通过后端中转。
2. 后端只处理持久化与跨会话资产。

## 5. 模块设计

## 5.1 新增模块：`electron/main/managers/RecordingCoordinator.ts`

职责：

1. `start()`：注入录制脚本、启动同步循环。
2. `stop()`：停止同步、拉取最终动作、清理注入产物。
3. `getState()`：返回标准化录制状态。
4. `clearState()`：清理本地兼容缓存。
5. `setMode()`、`deleteActionAt()`、`previewExecuteJSAt()`：通过页面桥执行编辑类操作。

状态结构（建议）：

```ts
export type LocalRecordingState = {
  isRecording: boolean
  inPageStopped: boolean
  startUrl: string
  startedAt: number
  actions: Array<Record<string, unknown>>
  downloadedFiles: Array<Record<string, unknown>>
  modeState: {
    extractMode: boolean
    extractType: 'text' | 'html' | 'attribute'
    aiExtractMode: boolean
    aiFormFillMode: boolean
    currentActionText: string
    currentActionTimestamp: number
  }
}
```

## 5.2 现有模块调整

1. `RecordingStatePublisher`
   - 从“后端轮询器”改为“本地状态发布器”。
   - 不再 `fetch /api/v1/browser/status`、`fetch /api/v1/browser/record/status`。
2. `overlay.ipc.ts`
   - 增加录制控制 IPC handler。
3. `ScriptRecordingOverlay.tsx`
   - 录制开始/停止/状态读取改为 `browserAPI` IPC 接口。
   - 删除录制流程中的 `/browser/status`、`/browser/start`、`/browser/record/*` 请求。
4. `backend/api/router.go` + `handlers.go`
   - `/browser/record/*` 标记 deprecated，后续删除。

## 6. IPC 契约（新增）

建议新增 IPC：

1. `shell:recording:start`（invoke）
2. `shell:recording:stop`（invoke）
3. `shell:recording:state:get`（invoke）
4. `shell:recording:state:clear`（invoke）
5. `shell:recording:action:delete`（invoke）
6. `shell:recording:action:preview-js`（invoke）
7. `shell:recording:mode:set`（invoke）

preload 暴露建议：

```ts
recordingAPI: {
  start: () => Promise<{ ok: boolean; error?: string }>
  stop: () => Promise<{ ok: boolean; actions: any[]; downloaded_files: any[]; start_url: string; error?: string }>
  getState: () => Promise<OverlayRecordingStateSnapshot>
  clearState: () => Promise<{ ok: boolean }>
  deleteActionAt: (index: number) => Promise<{ ok: boolean; error?: string }>
  previewExecuteJSAt: (index: number) => Promise<{ ok: boolean; result?: unknown; action?: any; error?: string }>
  setMode: (payload: {
    extractMode?: boolean
    extractType?: 'text' | 'html' | 'attribute'
    aiExtractMode?: boolean
    aiFormFillMode?: boolean
  }) => Promise<{ ok: boolean; modeState?: any; error?: string }>
}
```

## 7. 后端边界重定义

## 7.1 保留

1. `POST /api/v1/scripts`（保存录制结果）
2. 脚本管理全套接口（list/get/update/delete/import/export/mcp）
3. 脚本回放与执行记录接口

## 7.2 弃用并删除

1. `POST /api/v1/browser/record/start`
2. `POST /api/v1/browser/record/stop`
3. `GET /api/v1/browser/record/status`
4. `POST /api/v1/browser/record/clear-state`

## 7.3 兼容期策略

1. 版本 N：标记 deprecated，仍可调用。
2. 版本 N+1：默认前端不再调用，仅保留内部兼容。
3. 版本 N+2：删除路由与 handler，清理服务代码。

## 8. 文件级改造清单（实施任务）

## 8.1 Electron

1. 新增：`electron/main/managers/RecordingCoordinator.ts`
2. 修改：`electron/main/types.ts`
   - 新增 `recordingCoordinator` 上下文字段。
3. 修改：`electron/main/index.ts`
   - 初始化/释放 `recordingCoordinator`。
4. 修改：`electron/main/ipc/overlay.ipc.ts`
   - 注册新录制 IPC。
5. 修改：`electron/preload/index.ts`
   - 暴露 `recordingAPI`。
6. 修改：`electron/main/managers/RecordingStatePublisher.ts`
   - 改为读取 `recordingCoordinator` 状态源。

## 8.2 Renderer

1. 修改：`src/vite-env.d.ts`
   - 新增 `window.recordingAPI` 类型定义。
2. 修改：`src/components/Browser/ScriptRecordingOverlay.tsx`
   - 录制相关请求从 HTTP 改为 IPC。
   - 仅保留保存步骤时 `POST /api/v1/scripts`。
3. 可选：`src/components/Browser/recording/*`
   - 仅少量交互回调签名调整。

## 8.3 Backend

1. 修改：`backend/api/router.go`
   - `record/*` 路由加 deprecated 注释（阶段 1），阶段 3 删除。
2. 修改：`backend/api/handlers.go`
   - `StartRecording/StopRecording/GetRecordingStatus/ClearInPageRecordingState` 标记弃用（阶段 1），阶段 3 删除。
3. 修改：`backend/services/browser/manager.go`、`manager_engine_delegate.go`、`electron_engine.go`
   - 删除录制相关导出能力（阶段 3）。

## 9. 分阶段计划（推荐）

## 阶段 0：准备

1. 加配置开关：`recording.local_mode=true`（默认开启）。
2. 保持老接口可回退。

完成标准：

1. 新旧链路可切换。

## 阶段 1：主进程本地录制闭环

1. 完成 `RecordingCoordinator`。
2. Overlay 录制流程切换到 IPC。
3. `RecordingStatePublisher` 改本地状态源。

完成标准：

1. 不调用 `/browser/status`、`/browser/start`、`/browser/record/*` 也可完整录制与保存。

## 阶段 2：灰度与稳定

1. 记录关键指标：开始成功率、停止成功率、动作丢失率、保存成功率。
2. 保留后端 record API 仅供应急。

完成标准：

1. 线上 1-2 个迭代无 P1/P2 录制故障。

## 阶段 3：下线后端录制接口

1. 删除 `/browser/record/*` 路由与 handler。
2. 删除 backend browser service 录制状态缓存字段与逻辑。
3. 文档与测试全部迁移到本地录制模型。

完成标准：

1. 仓库中不再有对 `/browser/record/*` 的调用与测试依赖。

## 10. 数据与状态迁移

本重构不涉及持久化 schema 变更，主要是运行时状态迁移：

1. `in_page_stopped`、`lastRecordedActions` 等后端内存状态迁移到主进程 `RecordingCoordinator`。
2. 页面侧 `sessionStorage(__browserwing_actions__)` 保持不变，确保跨导航恢复能力。
3. 已保存脚本数据结构不变，无需 DB migration。

## 11. 测试策略

## 11.1 单元测试

1. `RecordingCoordinator`：
   - start/stop 状态转换
   - 动作合并去重
   - mode state 同步
2. `ScriptRecordingOverlay`：
   - IPC 调用成功/失败路径
   - 保存校验（name/url/actions）

## 11.2 集成测试

1. IPC：`shell:recording:*` 全套 handler。
2. preload：`window.recordingAPI` 可用性。

## 11.3 端到端测试

1. 从用户菜单进入录制。
2. 录制 click/input/select/scroll。
3. 删除一步并预览 execute_js。
4. 停止录制并保存，校验 `/api/v1/scripts` 入库。

## 11.4 回归重点

1. 页面跳转后的录制连续性（补注入）。
2. iframe 行为采集完整性。
3. AI 提取/AI 填表模式的请求-响应闭环。

## 12. 风险与应对

1. 风险：主进程状态丢失导致录制中断。  
   应对：保持页面 `sessionStorage` 作为恢复源，stop 时做 final sync。

2. 风险：IPC 契约变更引起前端编译/运行错误。  
   应对：先扩展后替换，保留旧 API 一版。

3. 风险：回滚路径不可用。  
   应对：阶段 0-2 保留旧后端录制接口 + feature flag。

## 13. 回滚方案

1. 打开 `recording.local_mode=false`，前端恢复旧 HTTP 流程。
2. `RecordingStatePublisher` 切回后端轮询模式。
3. 保留 deprecated 的 `/browser/record/*` 至稳定周期结束。

回滚触发条件（任一）：

1. 录制成功率下降超过 5%。
2. 停止录制后动作丢失率超过 1%。
3. 保存成功率连续 24h 低于 99%。

## 14. 验收标准（最终）

1. 录制链路中不再调用：
   - `/api/v1/browser/status`
   - `/api/v1/browser/start`
   - `/api/v1/browser/record/*`
2. 保留且正常调用 `POST /api/v1/scripts`。
3. 录制 UI 交互与现有行为一致：
   - 开始/停止
   - 抓取模式与 AI 模式切换
   - 删除步骤
   - execute_js 预览
   - 保存/放弃
4. 主进程成为录制状态单一事实源（single source of truth）。

## 15. 建议实施顺序（可直接执行）

1. 先做 Electron `RecordingCoordinator` + IPC 契约。
2. 再改 `ScriptRecordingOverlay` 到纯 IPC 录制链路。
3. 跑完整 E2E + 回归后，再进入后端 record API 下线阶段。

