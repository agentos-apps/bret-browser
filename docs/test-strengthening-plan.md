# Bret Browser 测试补强方案

本文档用于约束 Bret Browser 当前阶段的测试补强方向，范围聚焦在 `backend` 与 `electron` 两个模块。

## 当前落地状态

截至当前代码状态，以下内容已经落地：

- 已建立 `backend/tests/` 与 `electron/tests/`。
- 已补齐 `electron/tests/setup/`、`vitest.electron.config.ts` 与统一测试脚本。
- 已完成第一阶段首批测试文件，并额外补充了 `ViewLayoutManager`、`RecordingCoordinator`、`RecordingStatePublisher`、`tabs.ipc`、`navigation.ipc`、`backend bridge` 超时/异常场景。
- 已接入本地统一测试命令：
  - `pnpm test:electron`
  - `pnpm test:backend:go`
  - `pnpm test:backend:integration`
  - `pnpm test:ci`
- 已接入 CI：
  - [ci.yml](/Users/shui/WebstormProjects/bret-browser/.github/workflows/ci.yml)
  - [release.yml](/Users/shui/WebstormProjects/bret-browser/.github/workflows/release.yml) 的 `validate` 阶段已覆盖新增测试入口

当前已落地的集中测试文件包括：

- backend
  - `backend/tests/api/auth_flow_test.go`
  - `backend/tests/api/scripts_crud_test.go`
  - `backend/tests/api/tool_register_test.go`
  - `backend/tests/agent/session_flow_test.go`
  - `backend/tests/bridge/callback_registry_integration_test.go`
  - `backend/tests/bridge/bret_browser_tools_integration_test.go`
- electron
  - `electron/tests/main/BackendBridge.test.ts`
  - `electron/tests/main/AgentExecutor.test.ts`
  - `electron/tests/main/TabManager.test.ts`
  - `electron/tests/main/ViewLayoutManager.test.ts`
  - `electron/tests/main/RecordingCoordinator.test.ts`
  - `electron/tests/main/RecordingStatePublisher.test.ts`
  - `electron/tests/ipc/backend.ipc.test.ts`
  - `electron/tests/ipc/tabs.ipc.test.ts`
  - `electron/tests/ipc/navigation.ipc.test.ts`
  - `electron/tests/bootstrap/BrowserModeRuntime.test.ts`

当前原则：

- UI 渲染层暂不纳入测试范围。
- 优先补强高风险主链路，不追求一次性覆盖所有模块。
- 为 `backend` 和 `electron` 分别建立集中管理的 `tests/` 目录。
- 保留已有贴近实现的包内单测，不做强制迁移。

## 目标

本轮测试补强主要解决以下问题：

1. 后端核心接口缺少系统化回归测试，改动后容易出现接口行为漂移。
2. Electron 主进程关键管理器缺少稳定测试，浏览器壳行为回归难以及时发现。
3. Browser Agent 的后端桥接链路较长，缺少分层测试时，问题定位成本高。
4. 当前测试入口分散，不利于后续统一执行、CI 接入和测试资产维护。

## 范围

本方案纳入以下模块：

- `backend/`
- `electron/main/`
- `electron/ipc/`
- `electron/preload/`

本方案暂不纳入：

- `src/` 下 React UI 组件
- 视觉回归测试
- 真浏览器页面驱动的端到端自动化
- 真 Electron + 真 Backend + 真网页的全链路桌面 E2E

原因是当前项目最主要风险不在 UI 呈现，而在主进程、后端服务和工具桥接链路。

## 总体策略

测试体系分为两层：

### 1. 模块内单测

保留现有贴近实现的单元测试，继续放在原模块附近，适合快速验证纯逻辑与小范围行为。

现有示例：

- `backend/api/auth_handlers_test.go`
- `backend/api/middleware_test.go`
- `backend/agent/context_builder_test.go`
- `electron/preload/pageGuards.test.ts`

这类测试的价值是：

- 改动反馈快
- 依赖少
- 更适合覆盖纯函数、middleware、context builder、解析逻辑

### 2. 集中式系统测试

新增两个统一目录：

- `backend/tests/`
- `electron/tests/`

这两个目录用于承接更高一层的集成测试、流程回归测试和跨模块场景测试。

这里的“系统测试”不是指跨进程桌面 E2E，而是指在模块边界内，对关键业务链路做可控的系统级验证。

需要特别说明：

- `backend/tests/` 不是 Go 常规单测的替代目录。
- Go 的纯逻辑测试、包内行为测试，仍然优先放在对应包目录的 `_test.go` 文件中。
- `backend/tests/` 只承接跨包场景、HTTP 集成、桥接回归、系统级流程测试。

## 目录约定

### backend

建议结构：

```text
backend/
  tests/
    helpers/
      app_factory_test.go
      auth_test.go
      db_test.go
    api/
      auth_flow_test.go
      scripts_crud_test.go
      llm_configs_test.go
      mcp_services_test.go
      tool_register_test.go
    agent/
      session_flow_test.go
      tool_call_bridge_test.go
    bridge/
      callback_registry_integration_test.go
```

说明：

- `helpers/` 统一放测试工厂、临时数据库、认证 header 构造、假依赖。
- `api/` 放 HTTP 路由和 handler 级集成测试。
- `agent/` 放会话、上下文、工具调用场景测试。
- `bridge/` 放 Electron callback 桥接相关测试。

### electron

建议结构：

```text
electron/
  tests/
    setup/
      vitest.main.setup.ts
      fixtures.ts
      electron-mocks.ts
    main/
      AgentExecutor.test.ts
      BackendBridge.test.ts
      TabManager.test.ts
      ViewLayoutManager.test.ts
      RecordingCoordinator.test.ts
    ipc/
      backend.ipc.test.ts
      navigation.ipc.test.ts
      tabs.ipc.test.ts
    bootstrap/
      BrowserModeRuntime.test.ts
      AuthModeRuntime.test.ts
```

说明：

- `setup/` 统一管理 Vitest 环境初始化和 Electron mock。
- `main/` 测主进程 manager 与 runtime。
- `ipc/` 测 IPC 注册和参数转发边界。
- `bootstrap/` 测应用在认证态与浏览器态之间的初始化流程。

## Electron 测试前置约束

`electron/main` 的测试可行性，取决于是否先解决 Electron runtime 依赖问题。

项目现状下，以下模块都不能被当作“普通 TS 类”直接在 Vitest Node 环境里运行：

- `TabManager`
- `AgentExecutor`
- `AppBootstrap`
- 直接依赖 `BrowserWindow`、`BrowserView`、`webContents`、`app`、`dialog`、`Menu` 的模块

因此第一阶段必须先明确测试策略，而不是直接写测试文件。

### 默认策略

第一阶段采用以下策略：

1. 使用 `vi.mock('electron', ...)` 提供主进程测试所需的全局 mock。
2. 对 `TabManager`、`webContents`、`BrowserWindow`、`BrowserView` 使用 fake 对象。
3. 对 `AgentExecutor`、IPC、bootstrap 相关测试，优先通过依赖注入或适配层隔离 Electron runtime。
4. 不在第一阶段依赖真实 Electron GUI 进程。

### 可测性改造原则

如果某个 manager 无法在不启动真实 Electron 的前提下测试，则允许先做轻量可测性改造，再补测试。

允许的改造包括：

- 抽出接口或 adapter
- 将 Electron 全局访问收口到独立模块
- 将纯逻辑与副作用逻辑拆开
- 将构造函数中的硬依赖改为可传入依赖

不建议在第一阶段做大规模架构重写。

### AgentExecutor 特别说明

[AgentExecutor.ts](/Users/shui/WebstormProjects/bret-browser/electron/main/managers/AgentExecutor.ts) 当前是高复杂度分发器，直接围绕实现细节堆测试，容易得到脆弱测试。

因此第一阶段对 `AgentExecutor` 的策略是：

- 只验证外部契约
- 只关注输入工具名、参数、active tab 状态与输出 `ActionResult`
- 不深入断言内部调用顺序和私有实现细节

如果在测试落地时发现 mock 成本持续升高，应先做轻量拆分，再扩展覆盖范围。

## backend 补强重点

### API 路由回归

优先覆盖 [router](/Users/shui/WebstormProjects/bret-browser/backend/api/router.go) 暴露的核心业务能力：

- 认证登录与注册
- JWT 保护接口
- 脚本 CRUD
- 脚本执行记录查询与删除
- LLM 配置管理
- MCP 服务管理
- `/api/v1/tools/register`

建议方式：

- 使用 `httptest`
- 使用临时 BoltDB
- 使用测试专用配置
- 对外部依赖使用 fake 或 stub

### Agent 场景测试

重点验证：

- session 创建、查询、删除
- 消息发送入口
- 上下文构建结果
- 工具注册是否按预期注入
- 工具调用失败时的错误回传

这里不测具体模型质量，只测系统行为。

### Bridge 集成测试

重点验证：

- callback registry 注册与查找
- Bret Browser tool 调用 payload 是否正确
- 回调超时、无注册、响应异常时是否稳定失败

这部分是后端与 Electron 协作的关键边界，应作为独立测试组维护。

并且这部分应进入第一阶段首批测试范围，而不是后续再补。

### Storage 与中间件

补充覆盖：

- BoltDB 初始化与读写
- JWT middleware 拒绝/放行行为
- API key middleware 拒绝/放行行为
- 配置开关对认证逻辑的影响

## electron 补强重点

### BackendBridge

优先级最高，对应文件：

- [BackendBridge.ts](/Users/shui/WebstormProjects/bret-browser/electron/main/managers/BackendBridge.ts)

建议覆盖：

- 本地 HTTP server 启动与关闭
- 非法 method / path 的返回
- token 校验
- 空请求体与非法 JSON
- 超大 body 拒绝
- 注册 backend 成功和失败
- 工具请求串行执行
- executor 抛错时的响应行为

### AgentExecutor

对应文件：

- [AgentExecutor.ts](/Users/shui/WebstormProjects/bret-browser/electron/main/managers/AgentExecutor.ts)

建议覆盖：

- 空工具名
- 不支持的工具名
- 无 active tab
- snapshot / screenshot / evaluate 分发
- script run / script get / script upsert / script delete
- 错误类型和错误消息是否稳定

这里不要求真的打开 Electron 窗口，应尽量通过 fake `TabManager` 与 mock dispatcher 完成。

### TabManager / ViewLayoutManager / ShellViewManager

这组模块是浏览器壳状态管理核心，应覆盖：

- 标签页创建、切换、关闭
- active tab 变化
- 导航事件转发
- 视图布局同步
- 布局尺寸更新

### IPC 边界

补强目标：

- `ipcMain.handle` / `ipcMain.on` 是否注册
- 参数是否正确转交给 manager
- 返回值和错误是否被稳定透传

这里不测试 renderer UI，只测试主进程边界。

### Bootstrap 生命周期

补强目标：

- 登录态进入浏览器模式时的初始化顺序
- 未登录时认证模式初始化
- manager 装配关系
- 关键依赖缺失时的降级行为

## 首批落地建议

第一阶段建议先补以下 10 个测试文件：

### backend

1. `backend/tests/api/auth_flow_test.go`
2. `backend/tests/api/scripts_crud_test.go`
3. `backend/tests/api/tool_register_test.go`
4. `backend/tests/bridge/callback_registry_integration_test.go`
5. `backend/tests/agent/session_flow_test.go`

### electron

1. `electron/tests/main/BackendBridge.test.ts`
2. `electron/tests/main/AgentExecutor.test.ts`
3. `electron/tests/main/TabManager.test.ts`
4. `electron/tests/ipc/backend.ipc.test.ts`
5. `electron/tests/bootstrap/BrowserModeRuntime.test.ts`

选择这 10 个文件的原因：

- 覆盖高风险主链路
- 同时覆盖后端和 Electron 主进程
- 可在不引入高成本 E2E 的前提下快速建立回归保护网
- 将 backend callback registry 边界提前纳入首批，优先保护 Electron 与 Go Backend 的工具桥接链路

## 执行方式

建议补充统一脚本：

```json
{
  "scripts": {
    "test:electron": "vitest run electron/tests",
    "test:electron:watch": "vitest electron/tests",
    "test:backend:go": "cd backend && go test ./...",
    "test:backend:integration": "cd backend && go test ./tests/...",
    "test:ci": "pnpm test:electron && pnpm test:backend:go"
  }
}
```

说明：

- `test:backend:go` 保留现有包内单测和集中目录测试一起执行。
- `test:backend:integration` 用于只跑集中式后端测试。
- `test:electron` 只跑 Electron 主进程测试，不覆盖 UI 层。

### Vitest 配置要求

第一阶段在补 `electron/tests/` 之前，应先补齐以下配置能力：

1. 单独的主进程测试 setup 文件，例如 `electron/tests/setup/vitest.main.setup.ts`
2. `electron` 模块的统一 mock 入口，例如 `electron/tests/setup/electron-mocks.ts`
3. 适配当前工程路径别名和 TS 编译配置的 Vitest 配置
4. 允许在 Node 环境下运行，不依赖浏览器 DOM

建议要求：

- `environment` 使用 Node
- 在 setup 中统一注入 `electron` mock
- 对主进程测试需要的公共 fake 对象集中复用，避免每个测试文件各写一套

如果这部分基础设施未先完成，`electron/tests/` 很可能在第一批测试中就卡住。

## 测试实现约束

为了避免测试体系失控，新增测试时应遵循以下约束：

1. 不以 UI 组件快照测试替代主流程测试。
2. 不在第一阶段引入真实桌面端 E2E。
3. 优先 mock 外部依赖，不直接依赖真实 LLM、真实远程 MCP 服务。
4. 对文件系统与数据库操作，统一使用临时目录和测试数据。
5. 新增系统测试优先放到 `tests/`，纯逻辑单测继续贴近模块。
6. 测试命名要体现业务场景，不使用无语义命名。
7. `AgentExecutor` 这类高复杂模块，第一阶段只测公开契约，不做实现细节快照式断言。
8. Electron 主进程测试必须优先复用统一 mock 基础设施，避免在测试文件内重复拼装 runtime。

## 分阶段推进建议

### 第一阶段

目标：建立最小可用回归保护网。

已完成：

- 已建立 `backend/tests/` 与 `electron/tests/` 基础目录
- 已补齐测试 setup、helper 和 mock 基础设施
- 已完成首批 10 个高价值测试文件
- 已接入本地统一执行命令

第一阶段完成标准：

- 已满足：首批 10 个测试文件已落地并可稳定执行
- 已满足：`pnpm test:electron` 可运行 `electron/tests/`
- 已满足：`cd backend && go test ./tests/...` 可运行后端集中测试
- 已满足：新增测试不依赖真实 LLM、真实远程 MCP 服务、真实 Electron GUI
- 已满足：已覆盖三类高风险链路：后端桥接边界、主进程工具分发、核心 API 回归

### 第二阶段

目标：覆盖剩余核心管理器和关键异常路径。

已完成：

- 已扩充 `AgentExecutor` 工具分支覆盖
- 已扩充 `BackendBridge` 错误路径与并发行为测试
- 已扩充 backend bridge 超时、异常响应场景
- 已覆盖更多 `recording`、`layout`、`ipc` 相关模块
- 已将关键测试纳入 CI

未完成 / 可继续推进：

- `BackendBridge` 重复注册与更复杂恢复路径
- 更多 `script run` / `recording` 深层异常场景
- `ShellViewManager`、`AuthModeRuntime` 等剩余核心模块

### 第三阶段

目标：在必要时补少量跨进程烟囱测试。

- 只选择 1 到 2 条关键链路
- 避免把测试重心转向高维护成本的桌面 E2E

## 结论

当前阶段最合理的方案不是全面铺开 UI 自动化，而是优先建立以下结构：

- `backend/tests/` 负责后端系统测试
- `electron/tests/` 负责 Electron 主进程系统测试
- 原有包内单测继续保留

这样可以在不显著增加维护成本的前提下，先把最容易回归、最难排查的问题纳入测试保护范围。
