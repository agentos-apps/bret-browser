# Bret Browser 重构 TODO

本文档用于跟踪重构进度，内容与 `project-evaluation-and-refactor-plan-2026-03-13.md` 对齐，只保留简洁 checklist。

## 使用方式

- `[ ]` 未开始
- `[~]` 进行中
- `[x]` 已完成

## P0 安全与边界收口

### 认证安全

- [x] 用户密码改为哈希存储
- [x] 登录改为哈希校验
- [x] 清理默认用户密码日志
- [ ] 检查并移除其他明文密码输出路径
- [x] 为认证改造补最小回归测试

### backend 本地边界

- [x] 非开发环境强制监听 loopback
- [x] CORS 从全开放改为显式白名单
- [x] 检查 `/api/v1/tools/register` 认证边界
- [ ] 检查 MCP SSE / streamable HTTP 入口认证边界
- [ ] 明确 Electron 内部入口与外部 MCP 入口的访问模型

### preload / IPC 收口

- [x] 删除 Renderer 侧泛化 `ipcRenderer` 暴露
- [x] 按领域收敛为显式 API
- [x] 为 preload API 增加统一类型声明
- [ ] 清理高频 `any` IPC payload
- [ ] 为关键 IPC 协议补最小测试

## P1 主干拆分

### backend API

- [ ] 拆分 `backend/api/handlers.go`
- [ ] 将认证 handler 独立
- [ ] 将脚本 handler 独立
- [ ] 将 MCP 管理 handler 独立
- [ ] 将 MCP 服务 handler 独立
- [ ] 将执行记录 handler 独立

### Agent 核心

- [ ] 拆分 `backend/agent/agent.go`
- [ ] 抽离 session store
- [ ] 抽离 tool registry / tool assembly
- [ ] 抽离 streaming runtime
- [ ] 抽离 task evaluator
- [ ] 抽离 agent instances 管理

### Electron Main 启动编排

- [ ] 拆分 `electron/main/index.ts`
- [ ] 抽离 AppBootstrap
- [ ] 抽离 BrowserModeRuntime
- [ ] 抽离 AuthModeRuntime
- [ ] 抽离生命周期清理逻辑

## P2 Electron Main 与 Renderer 服务整理

### Electron Main 重型 manager

- [ ] 拆分 `TabManager`
- [ ] 拆分 `RecordingCoordinator`
- [ ] 拆分 `ScriptRunner`
- [ ] 拆分 `AgentExecutor`
- [ ] 梳理 manager 间共享状态和事件边界

### Renderer 服务层

- [ ] 拆分 `src/services/AgentService.ts`
- [ ] 抽离 Agent API client
- [ ] 抽离 session store
- [ ] 抽离 SSE parser
- [ ] 抽离 tool call mapper
- [ ] 清理重复会话创建逻辑

### 共享协议定义

- [ ] 建立共享 contract 层
- [ ] 统一 auth state 类型
- [ ] 统一 session DTO
- [ ] 统一 tool call / tool result 类型
- [ ] 统一 recording state DTO

## P3 测试与稳定化

### 测试补强

- [ ] 补 auth 流程测试
- [ ] 补 Agent SSE 解析测试
- [ ] 补 preload API 测试
- [ ] 补 IPC 协议测试
- [ ] 补 backend bridge 回调测试
- [ ] 补关键 manager 集成测试

### 类型与日志清理

- [ ] 清理高噪音 `console.log`
- [ ] 减少关键链路 `any`
- [ ] 清理临时兜底逻辑
- [ ] 统一错误日志格式

## 里程碑

- [ ] 第一阶段完成：安全与边界收口
- [ ] 第二阶段完成：主干单体拆分
- [ ] 第三阶段完成：Electron Main 与 Renderer 服务整理
- [ ] 第四阶段完成：测试补强与协议稳定化
