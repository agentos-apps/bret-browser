# Context
Filename: project-evaluation-and-refactor-plan-2026-03-13.md
Created On: 2026-03-13
Created By: AI
Associated Protocol: Architecture Review

# Task Description
基于当前 Bret Browser 工程实际代码结构进行一次架构评估，判断工程是否需要优化/重构，并输出可执行的分阶段计划。

# Project Overview
Bret Browser 是一个基于 Electron + React + Go Backend 的多进程桌面浏览器壳。当前工程已具备认证、标签页、多视图壳、AI 聊天、浏览器工具桥、脚本录制、脚本管理、MCP 命令映射等正式能力。

---
*The following sections are maintained by the AI during analysis*
---

# Analysis

## 评估范围

本次评估基于以下真实代码入口与核心模块进行：

- `electron/main/index.ts`
- `electron/preload/index.ts`
- `electron/main/managers/*`
- `src/views/*`
- `src/services/AgentService.ts`
- `backend/main.go`
- `backend/api/router.go`
- `backend/api/handlers.go`
- `backend/agent/agent.go`
- `backend/storage/bolt.go`
- `backend/models/user.go`

同时结合仓库体量、测试分布、类型暴露方式和真实调用链进行判断。

## 总体结论

结论分三点：

1. 当前工程**不需要推倒重来**。
2. 当前工程**已经需要做一轮有计划的优化和重构**。
3. 最值得优先处理的不是“代码风格”，而是：
   - 安全问题
   - 边界收口
   - 单体文件拆分
   - 测试补齐

换句话说，这个项目还处于“可以继续演进”的状态，但如果继续在现状上直接堆功能，后续的修改成本、回归风险和排查成本会明显上升。

## 当前工程的正向判断

先说好的部分，避免误判为“全盘不可用”：

- 三层架构方向是对的：Renderer、Electron Main、Go Backend 角色区分基本成立。
- 浏览器执行能力放在 `AgentExecutor` 和 Main 进程，没有直接从 Renderer 越权操作浏览器，这一点是正确的。
- 录制、脚本、MCP、工具桥已经形成完整能力链，不再是 demo 级拼装。
- Electron 本地 bridge 和 backend callback registry 的方向合理，适合当前“本地单机 Agent 浏览器”的产品形态。
- backend 已经具备基础持久化、会话、配置、路由、中间件等骨架，不是无序堆砌。

所以问题不是“架构方向错了”，而是“几个核心部位已经开始过载”。

## 核心问题

### 1. 认证与安全存在高优先级问题

这是本次评估里最明确、最不应该继续拖延的问题。

#### 1.1 密码仍是明文存储和明文校验

从代码看：

- `backend/models/user.go` 中 `User.Password` 直接存在模型里。
- `backend/api/handlers.go` 登录时直接做字符串比较。
- 注册时也直接把明文密码写入用户对象。

这意味着当前认证链路不是“密码哈希 + 比对”，而是“明文存储 + 明文比对”。

风险：

- 数据库泄露时直接暴露用户密码。
- 后续如果接入同步、导出、日志或诊断链路，风险会继续扩散。
- 这会阻碍后续把本地能力扩展到更复杂部署模型。

#### 1.2 默认用户创建时把密码输出到日志

`backend/main.go` 在初始化默认用户时直接记录用户名和密码。

风险：

- 本地日志泄露即泄露真实口令。
- 截图、远程协助、CI 构建日志都可能暴露。

#### 1.3 本地服务边界假设过松

`backend/api/router.go` 当前 CORS 为 `AllowAllOrigins: true`，而 `backend/main.go` 对非 loopback host 只是警告，不是强约束。

这和项目“本地 Electron + 本地 backend”的安全模型不完全一致。

风险：

- 一旦监听地址被改成非回环地址，攻击面会显著扩大。
- 项目包含脚本、MCP、Agent、工具执行等高权限能力，风险高于普通 CRUD 应用。

### 2. 边界收口不足，preload 类型与权限控制偏弱

`electron/preload/index.ts` 当前承担了：

- 页面识别
- API 暴露
- 通用 IPC 转发
- Agent bridge
- Auth bridge
- Browser bridge
- Recording bridge

问题不只在于文件变大，更关键的是两个点：

#### 2.1 暴露了泛化的 `ipcRenderer` 能力

现在 Renderer 可以通过统一桥接发送任意 channel。

这会带来几个后果：

- Main/Renderer 的协议边界开始退化成“字符串 + 任意 payload”。
- 容易出现 renderer 直接依赖内部 IPC 细节。
- 未来做权限收口或协议迁移成本会变高。

#### 2.2 `any` 使用较多，协议容易漂移

当前 preload、renderer 和 main 之间存在较多 `any` 参数和松散结构。

影响：

- 改接口时缺少编译期保护。
- 出现拼写错误、字段兼容问题时，不容易第一时间暴露。
- 多视图壳 + overlay + tool bridge 的场景下，这类问题会越来越难排查。

### 3. 核心文件开始单体膨胀

几个核心文件已经超出“正常业务文件”的体量：

- `backend/agent/agent.go`: 1957 行
- `backend/api/handlers.go`: 1944 行
- `electron/main/managers/ScriptRunner.ts`: 1816 行
- `electron/main/managers/RecordingCoordinator.ts`: 972 行
- `electron/main/managers/TabManager.ts`: 963 行
- `electron/main/managers/AgentExecutor.ts`: 748 行
- `src/services/AgentService.ts`: 503 行

这类文件的风险不是“阅读体验差”，而是：

- 一个文件承担过多业务语义
- 测试难以覆盖
- 改动容易跨功能回归
- 新成员很难准确判断改动落点

#### 3.1 `backend/api/handlers.go` 职责混杂

该文件同时承担：

- 认证
- 脚本 CRUD
- MCP 管理
- MCP 服务发现
- 执行记录
- Claude Skills 导出

这是典型的“按功能长大后仍然没有拆分”的主 handler 文件。

#### 3.2 `backend/agent/agent.go` 已经成为 Agent 单体核心

该文件同时承担：

- 会话结构
- 工具包装
- Prompt 常量
- Agent 实例管理
- 流式处理
- 复杂度评估
- 上下文/记忆协同

这会导致 Agent 相关任何演进都集中落到同一个文件。

#### 3.3 Electron Main 里的 Manager 也开始过载

特别是：

- `TabManager`
- `RecordingCoordinator`
- `ScriptRunner`
- `AgentExecutor`

这些模块都已经不是单一 manager，而是“领域子系统”。

继续保持当前形态，后面会越来越像“假 manager，真单体”。

### 4. 启动与生命周期编排集中在主进程入口

`electron/main/index.ts` 现在负责：

- 应用启动
- backend process 启动
- auth manager 初始化
- IPC 注册
- window 创建
- browser mode 进入
- browser mode 退出
- 多个 manager 的构造与释放
- 全局异常处理

这说明入口文件已经不只是“入口”，而是在承担应用编排器职责。

风险：

- 认证模式切换、窗口切换、退出清理之间容易出现耦合。
- 任何新增生命周期能力都容易继续堆到入口。
- 很难做集成测试或状态机验证。

### 5. Renderer 服务层出现重复与职责堆叠

`src/services/AgentService.ts` 已经同时承担：

- 会话创建
- 会话查询
- SSE 解析
- 工具调用事件映射
- bridge 确保
- 中断控制
- 错误分发

而且存在重复逻辑，例如：

- `startNewSession()`
- `createAgentSession()`

两者都在做相近的会话创建流程，只是返回结构略有差异。

这意味着 service 层已经出现“传输层”和“会话状态层”没有分开的迹象。

### 6. 测试覆盖明显不足

当前仓库能看到的测试很少，主要集中在 backend 的少数模块：

- `backend/agent/session_memory_test.go`
- `backend/agent/agent_memory_test.go`
- `backend/agent/context_builder_test.go`
- `backend/pkg/downloader/images_test.go`

缺失明显的部分：

- Renderer 组件测试
- Electron main manager 测试
- IPC 协议测试
- preload 边界测试
- Agent SSE 解析测试
- bridge 注册与回调链路测试

对于这种多进程 + 多协议 + 本地 bridge 的工程，这个测试密度偏低。

## 实施进度（2026-03-13）

已完成第一批 P0 落地：

- 认证链改为密码哈希存储与校验，并兼容旧明文用户登录后自动迁移
- 清理默认用户初始化时的明文密码日志
- 非开发环境强制 backend 与 streamable MCP HTTP 监听 loopback
- CORS 从全开放改为本地显式白名单
- `/api/v1/tools/register` 增加本地 loopback callback URL 校验
- preload 删除泛化 `ipcRenderer` 暴露，renderer 改为使用显式 `shellEventAPI`
- 增加认证与工具注册最小回归测试，并通过 `go test ./...` 与 `pnpm pretest`

补充完成的 P0 收口：

- 认证相关请求日志增加敏感字段打码，避免 `password`、`token`、`api_key` 落盘
- `/api/v1/mcp/message` 从 `NoRoute` 特判改为显式 ApiKey 保护路由
- 独立 `server.mcp_port` streamable HTTP 入口增加同一套 ApiKey 包装
- 明确访问模型：Electron 内部管理接口走 JWT；外部 MCP 客户端入口统一走 ApiKey
- 抽离 preload 页面暴露判定函数，并增加最小测试覆盖

补充完成的 P3 非测试项（2026-03-16）：

- Main 侧新增统一日志助手，收敛 `AppBootstrap`、`AuthModeRuntime`、`lifecycle`、`AuthManager`、`BackendBridge`、`AgentExecutor` 的错误日志格式
- 删除主链路中的高噪音调试输出，去掉认证请求与聊天面板里的临时 `console.log`
- 收紧 `electron/preload/index.ts` 中 `browserAPI`、`agentAPI`、`authAPI` 的关键 payload 类型，减少 `any` 在 Main / Preload / Renderer 边界上的扩散
- 通过 `pnpm pretest`，确认本轮类型与日志清理未引入构建回归

## 是否需要优化

结论：**需要，而且建议尽快开始。**

但优化应区分两类：

### 必须立即做

- 安全整改
- 本地服务边界收口
- preload 权限和类型收口

### 应尽快做

- 单体文件拆分
- 生命周期编排抽离
- service / handler / agent manager 分层
- 补关键链路测试

## 推荐重构原则

为了避免“越改越乱”，建议这轮优化遵守以下原则：

1. 不做全量重写，只做分层拆分和边界收口。
2. 先处理安全，再处理可维护性。
3. 先拆协议边界，再拆业务实现。
4. 优先抽公共 contract，而不是复制类型。
5. 优先给高风险链路补测试，再拆大文件。

# Proposed Refactor Direction

## 优先级排序

### P0：立即执行

#### 1. 认证安全整改

目标：

- 密码改为哈希存储（推荐 `bcrypt` 或 `argon2id`）
- 登录改为哈希校验
- 删除密码日志
- 增加旧数据迁移或兼容逻辑

交付结果：

- 数据库中不再保存明文密码
- 日志中不再出现真实密码
- 登录/注册接口行为保持兼容

#### 2. backend 本地边界收口

目标：

- 非开发环境强制监听 loopback 地址
- CORS 从 `AllowAllOrigins` 改为显式白名单
- 区分“Electron 内部使用”和“外部 MCP 调用”两类入口

交付结果：

- 本地服务不再默认对任意来源开放
- 本地单机模式假设与实现一致

#### 3. preload 与 IPC 收口

目标：

- 取消 Renderer 侧泛化 `ipcRenderer` 暴露
- 只暴露按领域划分的强类型 API
- 统一定义 IPC payload 类型

交付结果：

- Main/Renderer 边界回到“显式协议”
- renderer 不直接依赖内部 channel 命名

### P1：近期执行

#### 4. 拆分 backend handler

建议拆分为：

- `backend/api/auth_handlers.go`
- `backend/api/script_handlers.go`
- `backend/api/mcp_handlers.go`
- `backend/api/mcp_service_handlers.go`
- `backend/api/script_execution_handlers.go`

目标：

- 一个文件只负责一个领域
- handler 仅保留 HTTP 适配逻辑
- 复杂业务沉到 service 或 domain 层

#### 5. 拆分 AgentManager 单体核心

建议拆分为：

- `session_store.go`
- `tool_registry.go`
- `stream_runtime.go`
- `task_evaluator.go`
- `agent_instances.go`

目标：

- 把“会话、工具、流式、评估、实例管理”拆开
- 降低 Agent 功能修改时的耦合面

当前进展（2026-03-13）：

- 已新增 `backend/agent/session_store.go`
- 已新增 `backend/agent/tool_registry.go`
- 已新增 `backend/agent/streaming_runtime.go`
- 已新增 `backend/agent/task_evaluator.go`
- 已新增 `backend/agent/agent_instances.go`
- `backend/agent/agent.go` 已收敛为共享类型、`AgentManager` 骨架、LLM 配置与公共入口
- 已通过 `cd backend && go test ./...`

#### 6. 拆分主进程编排器

建议从 `electron/main/index.ts` 中抽出：

- `AppBootstrap`
- `BrowserModeRuntime`
- `AuthModeRuntime`
- `LifecycleCoordinator`

目标：

- 把入口文件从“实现文件”变回“启动入口”
- 把进入浏览器模式 / 退出浏览器模式变成显式生命周期对象

### P2：中期执行

#### 7. 拆分 Electron Main 重型 manager

优先顺序建议：

1. `TabManager`
2. `RecordingCoordinator`
3. `ScriptRunner`
4. `AgentExecutor`

可拆分方向：

- 状态存储
- 事件监听器注册
- UI 同步
- 持久化
- 工具执行器
- 领域 helper

#### 8. 重构 Renderer 的 AgentService

建议拆成：

- `AgentApiClient`
- `AgentSessionStore`
- `AgentSSEParser`
- `ToolCallMapper`

目标：

- 会话管理与传输层分离
- SSE 解析可单测
- tool call 映射逻辑可单测

#### 9. 建立共享 contract 层

建议增加一层共享定义，用于统一：

- IPC payload 类型
- backend DTO
- tool call / tool result 类型
- auth state 类型

目标：

- 减少 preload / renderer / main / backend 四处重复定义
- 提高接口变更时的编译期发现能力

# Implementation Plan

## 第一阶段：安全与边界收口（建议 1 周）

### 目标

先解决最不该继续拖的风险点，不碰大规模业务重构。

### 工作项

1. 认证改造
   - 用户密码改为哈希存储
   - 登录改为哈希校验
   - 移除默认用户密码日志
   - 检查是否还有密码回传、明文写盘、日志打印

2. backend 边界调整
   - 生产态强制 loopback
   - 收紧 CORS
   - 检查 `/api/v1/tools/register`、MCP 入口、SSE 入口认证策略

3. preload 收口
   - 删除通用 `ipcRenderer` 暴露
   - 按 `authAPI` / `browserAPI` / `recordingAPI` / `agentAPI` 输出显式接口
   - 补一份统一的 TS 类型声明

### 阶段验收标准

- 数据库与日志中不再存在明文密码路径
- renderer 无法通过泛化 IPC 直接发任意 channel
- backend 默认仅在本机可访问

## 第二阶段：拆主干单体文件（建议 1-2 周）

### 目标

把最影响维护成本的几个核心单体拆开，但不改变产品行为。

### 工作项

1. 拆 `backend/api/handlers.go`
2. 拆 `backend/agent/agent.go`
3. 拆 `electron/main/index.ts`
4. 为拆分后的边界补最小测试

### 阶段验收标准

- `handlers.go` 不再承担跨领域职责
- `agent.go` 不再承担会话、工具、流式、评估所有逻辑
- 主进程入口文件只保留启动编排

## 第三阶段：整理 Electron Main 与 Renderer 服务层（建议 2 周）

### 目标

降低浏览器壳和 Agent UI 的联动复杂度。

### 工作项

1. 拆 `TabManager`
2. 拆 `RecordingCoordinator`
3. 拆 `ScriptRunner`
4. 拆 `AgentExecutor`
5. 重构 `src/services/AgentService.ts`

### 阶段验收标准

- 每个 manager 只保留一个主职责
- `AgentService` 中的传输、解析、会话状态不再混在一起
- 关键链路能通过单测或集成测试覆盖

## 第四阶段：测试补强与协议稳定化（建议持续进行）

### 目标

把架构优化变成长期可维持状态，而不是一次性整理。

### 工作项

1. 补测试
   - auth 流程测试
   - Agent SSE 解析测试
   - preload 接口测试
   - IPC 协议测试
   - backend bridge 回调测试

2. 建共享协议定义
   - tool call schema
   - auth state
   - session DTO
   - recording state DTO

3. 清理调试日志和弱类型
   - 清理 `console.log`
   - 减少 `any`
   - 减少临时兜底逻辑

### 阶段验收标准

- 核心链路有测试保护
- 接口变更能由编译或测试及时暴露
- 线上/开发日志清晰可控

# Recommended Execution Order

建议实际推进顺序如下：

1. 先改安全
2. 再收边界
3. 再拆 backend handler / agent
4. 再拆 Electron Main 重型 manager
5. 最后补充 shared contract 和测试体系

这样做的原因：

- 安全问题不宜拖延
- 边界不先收口，后续拆分容易继续扩散
- 先拆 backend 主单体，收益最大
- Electron 和 Renderer 的拆分更适合在协议稳定后进行

# Non-Goals

本轮不建议做以下事情：

- 不建议全面重写 Electron 壳
- 不建议替换现有 Go backend 技术栈
- 不建议同时改 UI 设计和架构
- 不建议在没有测试保护前大改录制/脚本执行行为

# Final Recommendation

最后结论可以概括为一句话：

**Bret Browser 当前架构方向正确，但核心模块已进入“需要治理”的阶段。应立即处理安全与边界问题，并在接下来 3 到 5 周内完成一轮分阶段重构。**

如果这轮治理做得好，后续继续扩展 Agent、脚本、录制和 MCP 能力仍然是可持续的；如果继续在现状上直接叠功能，维护成本和故障率会明显上升。
