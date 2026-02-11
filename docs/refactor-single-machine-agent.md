# Bret Browser - 单机模式 Agent/Chat 重构方案

## 1. 背景与目标

当前架构同时存在两套会话/聊天入口：

1. 简化聊天接口：`/api/v1/chat/session`、`/api/v1/chat`（依赖 `client_id`）
2. Agent 接口：`/api/v1/agent/sessions/*`（JWT 保护）

在“后端仅服务本机 Electron 客户端”的前提下，`client_id` 的多客户端路由能力不是必需能力，继续保留会增加链路复杂度和维护成本。

本方案目标：

1. 统一聊天入口到 `/api/v1/agent/*`
2. 前端发送消息只传 `session_id`（URL path）+ `message`
3. 移除 chat 请求体中的 `client_id`
4. 将工具回调从“按 client_id 路由”改为“单机单槽位回调”
5. 强化用户数据隔离（会话、LLM 配置、脚本等按 `user_id` 分区）

## 2. 适用前提（必须满足）

1. 后端服务仅监听本机回环地址（`127.0.0.1`）
2. Electron 仅允许单实例（当前已有 single-instance lock）
3. 不支持同一后端同时服务多台客户端
4. 会话与用户关系以“本机使用记录缓存”为目标，不做多租户分发

如果未来要支持远程访问或多客户端并发，本方案需要回退到“实例标识路由”模型。

## 2.1 单机多用户原则（新增）

单机模式不等于单用户数据模型。  
本项目应采用“运行时单活 + 数据多租户”原则：

1. 运行时单活：同一时刻最多一个登录用户（active user）
2. 数据多租户：本机可存在多个用户历史数据，且必须严格隔离
3. 切换账号时只切换 active user，不得读取/覆盖其他用户资源

## 2.2 资源归属矩阵（新增）

用户级资源（必须带 `user_id`）：

1. AgentSession / AgentMessage
2. LLMConfig
3. Script
4. ToolConfig
5. BrowserConfig
6. 自定义 Prompt
7. ApiKey（当前已有）

全局资源（不按 `user_id` 分区）：

1. 系统内置 Prompt（system prompt）
2. 内置工具元数据与静态 schema
3. 应用级运行常量

## 3. 现状问题

1. 两套聊天 API 并存，语义重叠，调用链分叉
2. `client_id` 在当前单机场景下承担了不必要的复杂路由
3. `/api/v1/chat*` 与 `/api/v1/tools/register` 目前属于独立通道，和 Agent/JWT 体系割裂
4. 多数业务模型仍是全局存储，缺少 `user_id` 维度，账号切换后存在数据串读风险

## 4. 目标架构

### 4.1 API 统一

仅保留以下对话主链路：

1. `POST /api/v1/agent/sessions`：创建会话
2. `GET /api/v1/agent/sessions`：列出当前用户会话
3. `GET /api/v1/agent/sessions/:id`：获取会话详情
4. `DELETE /api/v1/agent/sessions/:id`：删除会话
5. `POST /api/v1/agent/sessions/:id/messages`：发送消息（SSE）

废弃并移除：

1. `POST /api/v1/chat/session`
2. `POST /api/v1/chat`

### 4.2 工具回调模型（单槽位）

从：

1. `client_id -> callback_url/token` 映射

改为：

1. `single callback slot -> callback_url/token`（全局唯一）

说明：

1. Electron 启动后注册当前回调地址，覆盖旧值
2. 后端执行浏览器工具时直接使用该单槽位
3. 不再从 context 提取 `client_id`

### 4.3 会话模型

`AgentSession` 建议以如下语义为准：

1. `id`
2. `user_id`（新增，必填）
3. `llm_config_id`
4. `created_at`
5. `updated_at`

`client_id` 字段进入废弃周期，最终删除。

### 4.4 业务数据模型隔离（新增）

以下模型建议补充 `user_id` 字段并在存储层建立按用户过滤能力：

1. `LLMConfigModel`
2. `Script`
3. `ToolConfig`
4. `BrowserConfig`
5. `Prompt`（仅 `custom` 类型；`system` 类型保持全局）
6. `AgentSession` / `AgentMessage`

访问规则：

1. 所有列表查询默认带 `user_id` 过滤
2. 所有单条读取/更新/删除必须校验资源归属
3. `session_id` 相关操作必须满足 `session.user_id == jwt.user_id`

### 4.5 鉴权模型

所有 Agent 与工具注册接口纳入 JWT 体系：

1. `/api/v1/agent/*`：JWT 必需
2. `/api/v1/tools/register`：JWT 必需（或仅允许本机 + 临时 token，推荐 JWT）

## 5. 分阶段迁移方案

## 阶段 A：收敛运行边界（先做）

1. 后端默认监听改为 `127.0.0.1`
2. 明确文档声明“单机模式”
3. 增加启动自检日志：若监听非回环地址，输出警告

验收标准：

1. 本机外部设备无法访问后端端口
2. 本机 Electron 功能不受影响

## 阶段 B：用户数据隔离改造

1. 用户级模型增加 `user_id`（见 4.4）
2. 存储层新增按用户维度的 CRUD 与列表查询
3. API 层对资源做归属校验（JWT 用户与资源 `user_id` 一致）
4. 旧的全局查询逐步下线，避免绕过用户过滤

验收标准：

1. 不同用户 token 无法访问彼此会话与配置资源
2. A/B 用户切换后仅看到各自数据
3. 历史会话读取与消息续聊正常

## 阶段 C：单槽位回调改造

1. CallbackRegistry 改为单条记录结构
2. `/tools/register` 请求体去掉 `client_id`
3. `BretBrowserTools` 调用 Electron 时不再依赖 `ClientIDFromContext`
4. `backend/bridge/context.go` 与 `WithClientID` 链路进入废弃

验收标准：

1. Agent 工具调用稳定成功
2. Electron 重启后重新注册可覆盖旧回调地址

## 阶段 D：前端请求协议简化

1. `AgentService` 只走 `/api/v1/agent/sessions/:id/messages`
2. 删除 `getClientId/ensureClientId` 流程
3. preload 与 IPC 移除 `agent:client-id` 通道
4. BackendBridge 保留“注册回调”职责，不再生成 `client_id`

验收标准：

1. 聊天与工具调用链路全量通过
2. 请求体不再出现 `client_id`

## 阶段 E：下线旧接口

1. `/api/v1/chat*` 标记 deprecated（一个小版本）
2. 发布后移除 `ChatHandler` 与相关路由
3. 清理文档、测试与无用字段

验收标准：

1. 代码库无 `/api/v1/chat` 调用
2. CI 与手工回归通过

## 6. 数据迁移策略

## 6.1 会话数据和其他资源数据

目前处于开发阶段，就数据可以全部删除，我手动删除了数据库；


## 6.3 client_id 字段

1. 第一个版本：保留字段但不再写入
2. 第二个版本：移除字段与所有读取路径

## 7. 风险与应对

1. 风险：后端仍监听 `0.0.0.0` 导致边界失效
2. 应对：默认配置改为回环地址，并加启动告警

1. 风险：Electron 崩溃后回调地址失效
2. 应对：`ensureRegistered` 在发送消息前自动补注册

1. 风险：历史会话缺少 `user_id` 引发读写异常
2. 应对：提供一次性迁移逻辑与可观测日志

## 9. 验收清单

1. 前端发送消息仅使用 `agent/sessions/:id/messages`
2. 请求体与上下文链路不再依赖 `client_id`
3. 会话、LLM 配置、脚本、工具配置等资源严格按 `user_id` 隔离
4. 浏览器工具调用在重启/重登后可自动恢复
5. 文档与代码中无过期架构描述

## 10. 结论

在单机模式下，`client_id` 可以从“请求协议必要字段”降级并最终移除。  
长期正确做法是：

1. 统一到 `/api/v1/agent/*`
2. 以 `session_id` 承载对话上下文
3. 以 `user_id` 保证访问边界
4. 以“单槽位回调注册”完成工具执行回路
