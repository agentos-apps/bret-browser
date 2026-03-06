# 录制脚本功能实现说明（Overlay 版，历史实现）

> 更新时间：2026-03-04  
> 状态：本文主体描述的是“后端 `/api/v1/browser/record/*` 仍存在”时的历史实现，已不再代表当前主链路。
>
> 当前实现（生效中）：
> 1. 录制生命周期（开始/停止/状态同步/步骤编辑/预览/清理）全部在 Electron 主进程本地处理（`RecordingCoordinator` + IPC）。
> 2. 前端录制链路不再调用 `/api/v1/browser/status`、`/api/v1/browser/start`、`/api/v1/browser/record/*`。
> 3. 后端仅在保存时参与：`POST /api/v1/scripts`。
> 4. `/api/v1/browser/record/*` 路由与 handler 已删除。
>
> 后续演进方案（脚本执行本地化）：
> - 参考 [`docs/refactor-script-run-local-electron.md`](./refactor-script-run-local-electron.md)
> - 目标是将 Agent 脚本执行责任下沉到 App（`browser_script_run`），并在 `bret://tools` 增加脚本回放验证能力。

## 1. 范围与结论

本文档说明当前工程中“录制脚本”功能的实际实现（截至当前代码）：

- 录制 UI 入口已在 `src/views/OverlayViewApp.tsx`，由 Overlay 视图统一承载。
- 录制核心后端接口（直接对应录制能力）共 **4 个**。
- 录制全链路涉及接口共 **8 个**（包含浏览器状态/启动、脚本保存、桥接注册）。

## 2. 关键代码位置

### 2.1 前端（Renderer）

- `src/views/OverlayViewApp.tsx`
  - 挂载 `ScriptRecordingOverlay`，并通过 `onDialogVisibleChange` 控制 Overlay 是否可交互。
- `src/components/Browser/ScriptRecordingOverlay.tsx`
  - 录制主流程（开始/停止/状态同步/保存脚本/清理状态）核心实现。
- `src/components/Browser/recording/RecorderFloatPanel.tsx`
  - “开始录制页面”浮层入口按钮。
- `src/components/Browser/recording/RecorderControlPanel.tsx`
  - 录制中控制面板（步骤列表、抓取模式、AI 模式、预览、删除、结束录制）。
- `src/components/Browser/recording/ExecuteResultDialog.tsx`
  - `execute_js` 步骤预览结果弹窗。
- `src/components/Browser/ScriptRecordingSaveDialog.tsx`
  - 录制结束后保存脚本弹窗（名称、描述、标签、起始地址、步骤数）。

### 2.2 Electron 主进程与 IPC

- `electron/preload/index.ts`
  - 暴露 `recordingAPI.start/stop/getState/clearState/deleteActionAt/previewExecuteJSAt/setMode`。
- `electron/main/ipc/overlay.ipc.ts`
  - 注册 `shell:recording:*` 全套 IPC。
- `electron/main/assets/recording/recorder.js`
  - 页面录制脚本（主进程 `?raw` 导入）。
- `electron/main/assets/recording/iframe_recorder.js`
  - iframe 内事件采集并 `postMessage` 回主页面。
- `electron/main/assets/recording/iframe_listener.js`
  - 主页面接收 iframe 录制动作并合并。
- `electron/main/managers/RecordingStatePublisher.ts`
  - 基于 `RecordingCoordinator` 本地状态推送 `overlay:recording:state` 到 Overlay。

### 2.3 后端（API + Service）

- `backend/api/router.go` + `backend/api/handlers.go`
  - 已删除 `/api/v1/browser/record/*` 路由与 handler。
- `backend/services/browser/electron_engine.go`
  - 已删除录制状态机、录制脚本注入、轮询与同步逻辑，仅保留浏览器控制与脚本回放。
- `backend/services/browser/recorder.go` / `backend/services/browser/i18n.go`
  - 已删除（历史遗留，主链路不再使用）。

## 3. 录制 UI 当前形态（Overlay）

### 3.1 UI 挂载关系

1. `OverlayViewApp` 常驻挂载 `ScriptRecordingOverlay`。
2. 用户从用户菜单点击“脚本录入”后，打开录制入口浮层。
3. 录制过程中显示控制面板；停止后显示保存弹窗；预览 `execute_js` 显示结果弹窗。

### 3.2 录制控制面板能力

- 步骤列表实时展示（含时间、selector/xpath 摘要）。
- 支持删除步骤（同步写回页面 `window.__recordedActions__` + `sessionStorage`）。
- 支持 `execute_js` 结果预览。
- 支持模式切换：
  - 抓取模式：`text | html | attribute`
  - AI 提取模式
  - AI 填表模式

上述操作通过 `browser_evaluate` 调用页面桥 `window.__browserwingRecorderBridge__` 完成。

## 4. 实现流程（端到端）

### 4.1 开始录制

1. 前端校验当前激活页 URL（仅允许普通 `http/https` 页面）。
2. 调用 `window.agentAPI.ensureBackendBridge(token)`，确保 Electron 回调桥已注册到后端。
3. 调用 `GET /api/v1/browser/status`：
   - 若未运行，先 `POST /api/v1/browser/start` 再重查状态。
   - 若引擎不是 `electron`，前端直接阻断。
4. 调用 `GET /api/v1/browser/record/status` 处理遗留状态：
   - 若 `in_page_stopped=true` 且有步骤，直接进入保存弹窗。
5. 调用 `POST /api/v1/browser/record/start`。
6. 后端 `ElectronEngine.StartRecording`：
   - 注入 `recorder.js` + iframe 监听脚本；
   - 初始化录制状态；
   - 启动动作同步循环（500ms）与页面内 start/stop 请求轮询。

### 4.2 录制中状态同步

有两条并行通道：

- 通道 A（主状态）：
  - `RecordingStatePublisher` 每 500ms 拉取：
    - `GET /api/v1/browser/status`
    - `GET /api/v1/browser/record/status`
  - 通过 IPC `overlay:recording:state` 推送到 Overlay UI。
- 通道 B（模式状态）：
  - 当 `is_recording=true` 时，主进程通过 `browser_evaluate` 读取页面桥 `getOverlayState()`（抓取模式、AI 模式、当前动作提示）。

### 4.3 停止录制

前端采用“页面内停止优先，API 停止兜底”：

1. 先通过 `browser_evaluate` 调用 `requestStopRecording()`，设置 `window.__stopRecordingRequest__`。
2. 后端 `startInPagePolling()` 轮询到该标记后执行内部停止：
   - `stopRecordingInternal(..., inPageStop=true)`；
   - 将动作/下载文件写入 `manager` 的兼容缓存：
     - `inPageRecordingStopped=true`
     - `lastRecordedActions`
     - `lastDownloadedFiles`
     - `lastRecordedStartURL`
3. 前端随后 `GET /browser/record/status`，若看到 `in_page_stopped=true`，直接弹保存框。
4. 若页面内停止失败，前端回退调用 `POST /browser/record/stop`。

### 4.4 保存或放弃录制结果

- 保存：
  - 前端组装脚本并调用 `POST /api/v1/scripts`（包含 `actions`、`downloaded_files`、`url`、`tags` 等）。
  - 成功后调用 `POST /api/v1/browser/record/clear-state` 清理兼容缓存。
- 放弃：
  - 直接调用 `POST /api/v1/browser/record/clear-state` 清理状态。

## 5. 后端接口数量与交互关系

### 5.1 录制核心接口（4 个）

位于 `/api/v1/browser/record/*`：

1. `POST /record/start`
2. `POST /record/stop`
3. `GET /record/status`
4. `POST /record/clear-state`

处理链路统一为：`Handler -> browser.Manager -> ElectronEngine`。

### 5.2 录制全链路接口（8 个）

除上面 4 个外，还涉及：

5. `GET /api/v1/browser/status`（状态检查）
6. `POST /api/v1/browser/start`（按需启动）
7. `POST /api/v1/scripts`（保存录制结果）
8. `POST /api/v1/tools/register`（Electron 回调桥注册，供后端调用工具）

### 5.3 交互分层图（文字版）

1. `Overlay UI` 发起 HTTP 到后端（start/stop/status/save）。
2. `Backend Handler` 调 `browser.Manager`。
3. `Manager` 委托 `ElectronEngine`。
4. `ElectronEngine` 通过 `BretBrowserTools` 回调调用 Electron 本地工具端点。
5. Electron 侧 `BackendBridge` 收到工具调用，转给 `AgentExecutor.executeTool()`。
6. `AgentExecutor` 在当前活动标签页执行真实动作（`executeJavaScript` / tab 操作 / DOM 交互）。
7. 结果反向返回 `Backend -> Overlay UI`。

## 6. 页面内录制脚本与 Overlay 的桥接协议

`recorder.js` 在页面暴露 `window.__browserwingRecorderBridge__`，Overlay 主要使用：

- `getOverlayState()`
- `setExtractMode(enabled, type?)`
- `setAIExtractMode(enabled)`
- `setAIFormFillMode(enabled)`
- `requestStopRecording()`
- `deleteActionAt(index)`
- `previewExecuteJSAt(index)`
- `hideInternalRecorderUI()`

这保证了“UI 在 Overlay，动作状态在页面脚本”之间可双向同步。

## 7. 当前实现注意点

1. 当前引擎固定为 Electron（`newBrowserEngine` 直接返回 ElectronEngine）。
2. 录制步骤持久化中间态依赖页面 `sessionStorage`（应对导航后恢复）。
3. `in_page_stopped` 是为“页面内停止录制”设计的兼容状态，必须通过 `clear-state` 手动清理。
4. `GET/PUT /api/v1/recording-config` 已存在，但不在当前 Overlay 录制主流程调用链中。
