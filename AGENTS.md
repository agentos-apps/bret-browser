# Bret Browser Project Context

## 项目概览

**Bret Browser** 是一个基于 **Electron** 的桌面浏览器壳，核心能力不再只是“浏览器 + AI 侧栏”，而是已经演进为一套 **Electron 前端 + Go Backend + Browser Agent 工具桥** 的完整系统。

当前项目重点能力：

*   **多视图浏览器壳：** Host / Top / Side / Overlay 四层视图协同工作。
*   **AI 侧栏对话：** 用户在右侧聊天面板发起任务，Agent 可调用浏览器工具完成页面操作。
*   **浏览器远程控制：** 支持页面快照、点击、输入、导航、键盘、拖拽、截图、等待、表单填写、脚本执行等。
*   **本地 Backend：** Go 服务负责 Agent 会话、LLM 配置、工具注册、脚本管理、MCP 服务与数据持久化。
*   **录制与脚本体系：** 支持录制网页操作、保存脚本、导入导出、把脚本映射为 MCP 命令。
*   **认证与本地桥接：** Electron 主进程负责登录态协同，并通过本地 HTTP callback bridge 把 Backend 工具调用转发回当前浏览器实例。

## 技术栈

*   **桌面端运行时：** Electron 39
*   **前端：** React 18 + TypeScript
*   **构建：** Vite 5
*   **样式：** Tailwind CSS
*   **后端：** Go + Gin + BoltDB
*   **Agent / Tool：** agent-sdk-go、MCP、本地 Electron Tool Bridge
*   **包管理：** pnpm

## 当前架构

项目现在是明确的三层结构，而不是单纯的 Electron 前后端两层：

### 1. Electron Main Process (`electron/main/`)

负责窗口、视图、标签页、浏览器执行能力和本地 Backend 桥接。

关键模块：

*   **`index.ts`**：应用入口，负责创建窗口、初始化各类 manager，并在登录后进入浏览器模式。
*   **`managers/AppWindow.ts`**：统一管理主窗口生命周期和窗口形态切换。
*   **`managers/ShellViewManager.ts`**：管理 `host`、`top`、`side`、`overlay` 多视图。
*   **`managers/ViewLayoutManager.ts`**：根据 renderer 上报的尺寸同步布局。
*   **`managers/TabManager.ts`**：标签页创建、切换、关闭、导航与持久化。
*   **`managers/AgentExecutor.ts`**：浏览器工具执行入口，驱动 active tab 完成页面快照、元素操作、脚本执行等。
*   **`agent-runtime/`**：底层工具调度、页面读取、事件总线、引用存储和 watchdog。
*   **`managers/BackendBridge.ts`**：启动本地 HTTP 服务，接收 Go Backend 的工具回调，再转发给 `AgentExecutor`。
*   **`managers/BackendProcessManager.ts`**：管理本地 Go Backend 进程。
*   **`managers/AuthManager.ts`**：处理认证状态与 token 协调。
*   **`managers/RecordingCoordinator.ts` / `RecordingStatePublisher.ts`**：录制脚本状态采集与向 overlay 广播。
*   **`ipc/*.ipc.ts`**：按能力拆分的 IPC 处理器，例如 auth、tabs、navigation、agent、backend、layout、overlay。

### 2. Renderer Process (`src/`)

负责 UI、聊天状态、脚本管理、认证页面与用户交互。

关键模块：

*   **`views/HostViewApp.tsx`**：宿主容器，承接登录态与浏览器态切换。
*   **`views/TopViewApp.tsx`**：顶部栏，包括地址栏、导航等。
*   **`views/SideViewApp.tsx`**：右侧 AI 面板，聊天、工具调用展示、历史与脚本入口都在这里。
*   **`views/OverlayViewApp.tsx`**：悬浮层、录制面板、执行结果等覆盖 UI。
*   **`services/AgentService.ts`**：直接对接 Go Backend 的 Agent 会话与流式消息接口，不再是本地假 Orchestrator。
*   **`services/MessageManager.ts`**：管理消息流与展示相关逻辑。
*   **`services/backendConfig.ts`**：统一管理 backend 地址。
*   **`components/AIChat/`**：聊天 UI、工具调用项、脚本管理、附件菜单等。
*   **`components/Browser/`**：Omnibox、侧栏、用户菜单、录制浮层、脚本执行浮层等。
*   **`components/Auth/`**：欢迎页、登录注册、隐私政策、服务条款等认证相关页面。

### 3. Go Backend (`backend/`)

负责 Agent、LLM、脚本、配置、MCP、数据持久化，以及 Electron 工具注册桥。

关键模块：

*   **`main.go`**：Backend 入口，初始化配置、数据库、LLM、MCP、AgentManager 和 HTTP 路由。
*   **`api/`**：REST API、鉴权中间件、工具注册接口、脚本与配置管理接口。
*   **`agent/`**：AgentManager、会话管理、上下文构建、消息处理、工具装配。
*   **`bridge/`**：Electron callback registry 和 Bret Browser tools 桥。
*   **`tools/`**：预设工具，如 `fileops`、`git`、`pyexec`、`webfetch`、`bark`。
*   **`mcp/`**：MCP server 与接口定义。
*   **`llm/`**：不同模型服务商适配与统一接入。
*   **`storage/bolt.go`**：BoltDB 持久化。
*   **`models/`**：用户、脚本、LLM 配置、工具配置、会话等数据模型。

## 实际数据流

### 聊天与工具调用

1.  用户在 `SideViewApp` 发起请求。
2.  `src/services/AgentService.ts` 调用 Backend 的 `/api/v1/agent/...` 接口。
3.  Go `AgentManager` 组装上下文、选择 LLM、注册工具并驱动推理。
4.  若调用的是 Bret Browser 工具，Backend 会通过 `CallbackRegistry` 找到当前 Electron 注册的 callback URL。
5.  Electron `BackendBridge` 收到工具调用后，把请求转交给 `AgentExecutor`。
6.  `AgentExecutor` 在当前活动标签页执行页面读取、DOM 操作、截图、脚本或录制相关动作。
7.  结果经 `BackendBridge` 返回给 Backend，再流式回传到 renderer 聊天 UI。

### 登录与浏览器模式切换

1.  应用启动后先加载 host 页面。
2.  Main 进程通过 `AuthManager` 判断登录态。
3.  已登录时初始化多视图、标签页、录制、BackendBridge 等完整浏览器能力。
4.  未登录时只展示认证相关界面，登录成功后再进入浏览器模式。

## 开发工作流

### 前置要求

*   Node.js >= 18
*   pnpm >= 8
*   Go 开发环境（用于本地 backend 构建与调试）

### 常用命令

*   **安装依赖：** `pnpm install`
*   **启动 Electron 开发环境：** `pnpm dev`
*   **构建桌面应用：** `pnpm build`
*   **仅构建 backend：** `pnpm build:backend`
*   **启动 backend 开发服务：** `cd backend && make dev`
*   **调试 backend：** `cd backend && make debug`
*   **后端单测示例：** `cd backend && go test ./...`
*   **前端预检查：** `pnpm pretest`

注意：

*   当前 `package.json` 没有正式定义 `pnpm test`，不要想当然执行不存在的脚本。
*   Electron 开发态和本地 backend 存在桥接关系，涉及 Agent/工具问题时通常要同时检查前后端。

## 目录结构

*   `electron/`
    *   `main/`：主进程逻辑、manager、IPC、agent runtime、录制脚本资源
    *   `preload/`：预加载脚本与安全桥
*   `src/`
    *   `views/`：各个 Electron 视图入口
    *   `components/`：聊天、浏览器、认证相关组件
    *   `services/`：AgentService、消息管理、backend 配置
    *   `hooks/` / `utils/` / `constants/` / `config/`
*   `backend/`
    *   `api/`：HTTP 路由与 handler
    *   `agent/`：Agent 核心逻辑
    *   `bridge/`：Electron 工具桥
    *   `mcp/`：MCP 能力
    *   `llm/`：模型接入
    *   `storage/`：BoltDB 持久化
    *   `models/`：数据模型
    *   `pkg/`：日志、下载器等公共库
    *   `data/`：本地数据库与工具 schema
*   `docs/`：架构、重构与录制能力相关文档
*   `scripts/`：构建辅助脚本
*   `public/` / `build/`：静态资源与打包资源

## 关键约定

*   **所有文案统一使用中文。**
*   **优先基于真实目录结构判断，不要沿用旧版双层架构假设。**
*   **涉及 Agent 问题时，要区分调用链发生在哪一层：renderer、electron main、backend。**
*   **Renderer 不直接执行浏览器控制，真正执行在 `electron/main/managers/AgentExecutor.ts`。**
*   **Backend 的 Bret Browser 工具不是直接操作浏览器，而是通过 `backend/bridge/` -> `electron/main/managers/BackendBridge.ts` 回调到当前 Electron 实例。**
*   **脚本录制、脚本管理、MCP 命令映射已经是正式能力，不要忽略 `ScriptManagerPanel`、`RecordingCoordinator`、`browser_script_*` 相关代码。**
*   **认证流已接入项目主路径，修改应用初始化、页面切换或 backend API 时要评估登录态影响。**
*   **IPC 需保持严格边界，优先通过 `electron/preload/index.ts` 暴露能力。**
*   **如果命令、端口、接口与 README/旧文档不一致，应以当前代码实现为准。**

## 语言

所有文案统一使用中文
