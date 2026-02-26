# Bret Browser - Backend 后端架构流程图

本文档展示 Bret Browser 的 Go 后端服务核心架构和数据流。

## 整体架构图

```mermaid
graph TB
    subgraph "HTTP 服务层"
        Router[Gin Router<br/>路由器]
        
        subgraph "API Handlers"
            Handler[Handler<br/>主处理器]
            AgentHandler[AgentHandler<br/>Agent 处理器]
            ToolRegistry[ToolRegistryHandler<br/>工具注册处理器]
            ChatHandler[ChatHandler<br/>聊天处理器]
        end
        
        subgraph "中间件"
            AuthMW[Auth Middleware<br/>认证中间件]
            CORSMW[CORS Middleware<br/>跨域中间件]
            LogMW[Logger Middleware<br/>日志中间件]
        end
    end
    
    subgraph "核心业务层"
        subgraph "Agent 管理"
            AgentMgr[AgentManager<br/>Agent 管理器]
            AgentLLM[AgentLLM<br/>LLM 客户端封装]
            
            subgraph "Agent 工具集"
                BrowserTools[Browser Tools<br/>浏览器操作工具]
                FileTools[File Tools<br/>文件操作工具]
                GitTools[Git Tools<br/>Git 操作工具]
                WebTools[Web Tools<br/>网络请求工具]
                MCPTools[MCP Tools<br/>MCP 协议工具]
            end
        end
        
        subgraph "浏览器管理"
            BrowserMgr[BrowserManager<br/>浏览器管理器]
            BrowserInstance[BrowserInstance<br/>浏览器实例]
        end
        
        subgraph "LLM 管理"
            LLMMgr[LLMManager<br/>LLM 配置管理器]
            LLMConfig[LLMConfig<br/>LLM 配置]
        end
        
        subgraph "MCP 服务"
            MCPServer[MCPServer<br/>MCP 服务器]
            MCPService[MCPService<br/>MCP 服务配置]
        end
        
        subgraph "工具回调桥接"
            CallbackRegistry[CallbackRegistry<br/>回调注册表]
            BretBrowserTools[BretBrowserTools<br/>Bret 浏览器工具桥]
        end
    end
    
    subgraph "数据存储层"
        BoltDB[(BoltDB<br/>嵌入式数据库)]
        
        subgraph "数据模型"
            User[User<br/>用户]
            AgentSession[AgentSession<br/>Agent 会话]
            BrowserInstanceModel[BrowserInstance<br/>浏览器实例]
            LLMConfigModel[LLMConfig<br/>LLM 配置]
            MCPServiceModel[MCPService<br/>MCP 服务]
            Script[Script<br/>脚本]
        end
    end
    
    subgraph "外部服务"
        LLMProvider[LLM 服务商<br/>OpenAI/Anthropic/etc]
        MCPExternal[外部 MCP 服务<br/>Stdio/SSE]
        ElectronApp[Electron App<br/>前端应用]
    end
    
    %% HTTP 层路由
    Router --> AuthMW
    Router --> CORSMW
    Router --> LogMW
    
    AuthMW --> Handler
    AuthMW --> AgentHandler
    AuthMW --> ToolRegistry
    AuthMW --> ChatHandler
    
    %% Handler 调用业务层
    Handler -->|管理浏览器| BrowserMgr
    Handler -->|管理 LLM| LLMMgr
    Handler -->|管理 MCP| MCPServer
    
    AgentHandler -->|创建/管理会话| AgentMgr
    
    ToolRegistry -->|注册/查询回调| CallbackRegistry
    
    ChatHandler -->|发送消息 SSE| AgentMgr
    
    %% Agent 管理器内部流程
    AgentMgr -->|使用| AgentLLM
    AgentMgr -->|注册工具| BrowserTools
    AgentMgr -->|注册工具| FileTools
    AgentMgr -->|注册工具| GitTools
    AgentMgr -->|注册工具| WebTools
    AgentMgr -->|注册工具| MCPTools
    AgentMgr -->|查询回调| CallbackRegistry
    
    AgentLLM -->|HTTP 请求| LLMProvider
    
    %% 工具调用流程
    BrowserTools -->|回调 Electron| BretBrowserTools
    BretBrowserTools -->|HTTP POST| ElectronApp
    
    MCPTools -->|调用| MCPServer
    MCPServer -->|Stdio/SSE| MCPExternal
    
    %% 浏览器管理
    BrowserMgr -->|创建/切换实例状态| BrowserInstance
    BrowserMgr -->|委托 Electron 工具调用| BretBrowserTools
    
    %% LLM 管理
    LLMMgr -->|加载配置| LLMConfig
    AgentMgr -->|获取配置| LLMMgr
    
    %% 数据持久化
    Handler -.->|读写| BoltDB
    AgentMgr -.->|读写| BoltDB
    BrowserMgr -.->|读写| BoltDB
    LLMMgr -.->|读写| BoltDB
    MCPServer -.->|读写| BoltDB
    
    BoltDB -->|存储| User
    BoltDB -->|存储| AgentSession
    BoltDB -->|存储| BrowserInstanceModel
    BoltDB -->|存储| LLMConfigModel
    BoltDB -->|存储| MCPServiceModel
    BoltDB -->|存储| Script
    
    %% 回调注册
    ElectronApp -->|注册回调地址| ToolRegistry
    CallbackRegistry -->|存储映射| ClientCallbacks[(Client ID → Callback URL)]
    
    style AgentMgr fill:#E94B3C
    style AgentLLM fill:#F39C12
    style CallbackRegistry fill:#50C878
    style BretBrowserTools fill:#50C878
    style MCPServer fill:#9B59B6
    style BoltDB fill:#3498DB
```

## 核心组件说明

### HTTP 服务层

#### 1. **Gin Router (路由器)**
- 基于 Gin 框架的高性能 HTTP 路由
- 支持 RESTful API 和 SSE 流式响应
- 统一的错误处理和日志记录

#### 2. **API Handlers (处理器)**

##### Handler (主处理器)
- 管理浏览器实例的 CRUD 操作
- 管理 LLM 配置的 CRUD 操作
- 管理 MCP 服务的 CRUD 操作
- 用户认证和授权

##### AgentHandler (Agent 处理器)
- 创建和管理 Agent 会话
- 处理 Agent 消息发送
- 管理会话历史记录

##### ToolRegistryHandler (工具注册处理器)
- 接收 Electron App 的回调地址注册
- 维护 `client_id` 到回调 URL 的映射
- 提供工具列表查询接口

##### ChatHandler (聊天处理器)
- 提供简化的聊天 API
- 支持 SSE 流式响应
- 自动创建或复用会话

#### 3. **中间件 (Middleware)**

- **Auth Middleware**: JWT 认证，保护 API 接口
- **CORS Middleware**: 跨域资源共享配置
- **Logger Middleware**: 请求日志记录和追踪

### 核心业务层

#### 1. **Agent 管理**

##### AgentManager (Agent 管理器)
- **核心职责**: 管理 AI Agent 的生命周期
- 创建和销毁 Agent 会话
- 维护会话状态和历史消息
- 协调工具调用和 LLM 交互
- 支持流式响应 (SSE)

##### AgentLLM (LLM 客户端封装)
- 封装不同 LLM 服务商的 API (OpenAI, Anthropic, etc)
- 统一的接口和错误处理
- 支持流式和非流式响应
- 自动重试和超时控制

##### Agent 工具集

**BrowserTools (浏览器操作工具)**:
- `browser_snapshot`: 读取页面内容
- `browser_element_action`: 元素操作 (点击、输入)
- `browser_navigate`: 页面导航
- `browser_tabs`: 标签页管理
- `browser_keyboard`: 键盘操作
- `browser_take_screenshot`: 截图
- 等 20+ 浏览器操作工具

**FileTools (文件操作工具)**:
- 文件读写
- 目录遍历
- 文件搜索

**GitTools (Git 操作工具)**:
- Git 仓库操作
- 提交历史查询
- 分支管理

**WebTools (网络请求工具)**:
- HTTP 请求
- API 调用

**MCPTools (MCP 协议工具)**:
- 调用外部 MCP 服务
- 支持 Stdio 和 SSE 两种协议

#### 2. **浏览器管理**

##### BrowserManager (浏览器管理器)
- Electron 单引擎门面，统一对外暴露 `/api/v1/browser/*`
- 管理实例状态（兼容语义），不再启动外部 Chrome 进程
- 生命周期控制（启动、停止、状态、录制、回放）

##### BrowserInstance (浏览器实例)
- 兼容层数据模型，类型固定为 `electron`
- 用于实例切换与状态展示（默认实例 + 标签页语义）
- 不再承载 `local/remote` 外部浏览器配置

#### 3. **LLM 管理**

##### LLMManager (LLM 配置管理器)
- 管理多个 LLM 配置
- 支持热加载和动态切换
- 从配置文件和数据库加载

##### LLMConfig (LLM 配置)
- 模型名称和参数
- API Key 和 Base URL
- 温度、Top-P 等超参数

#### 4. **MCP 服务**

##### MCPServer (MCP 服务器)
- 实现 MCP (Model Context Protocol) 服务器
- 支持 Stdio 和 SSE 两种传输协议
- 管理外部 MCP 服务的连接
- 提供工具列表和资源访问

##### MCPService (MCP 服务配置)
- 外部 MCP 服务的配置
- 连接参数和认证信息

#### 5. **工具回调桥接**

##### CallbackRegistry (回调注册表)
- 维护 `client_id` 到回调 URL 的映射
- 存储认证 token
- 提供线程安全的注册和查询

##### BretBrowserTools (Bret 浏览器工具桥)
- 封装对 Electron App 的回调调用
- 构造 HTTP 请求并发送到 Electron
- 解析返回结果
- 错误处理和重试

### 数据存储层

#### BoltDB (嵌入式数据库)
- 基于 BoltDB 的键值存储
- 无需独立数据库进程
- 支持事务和并发控制
- 数据持久化到本地文件

#### 数据模型

- **User**: 用户账号和认证信息
- **AgentSession**: Agent 会话和历史消息
- **BrowserInstance**: 浏览器实例元数据（Electron 兼容语义）
- **LLMConfig**: LLM 服务配置
- **MCPService**: MCP 服务配置
- **Script**: 可复用的脚本库

### 外部服务

- **LLM 服务商**: OpenAI, Anthropic, 本地模型等
- **外部 MCP 服务**: 通过 Stdio 或 SSE 连接的 MCP 服务
- **Electron App**: 前端应用，提供浏览器操作回调

## 核心数据流

### 1. Electron App 注册回调

```
Electron App 启动
  → POST /api/v1/tools/register
  → ToolRegistryHandler 接收
  → CallbackRegistry 存储映射
    { client_id: "xxx", callback_url: "http://localhost:xxxx", token: "yyy" }
  → 返回成功
```

### 2. 用户发起聊天请求 (SSE)

```
前端发送消息
  → POST /api/v1/chat (SSE)
  → ChatHandler 接收
  → AgentManager.SendMessage()
  → AgentLLM 调用 LLM API
  → LLM 返回流式响应
  → 解析 Tool Call
  → 执行工具调用
  → 流式返回结果到前端
```

### 3. Agent 调用浏览器工具

```
LLM 返回 browser_element_action Tool Call
  → AgentManager 识别工具
  → BrowserTools.ExecuteTool()
  → BretBrowserTools.CallElectron()
  → 查询 CallbackRegistry 获取回调 URL
  → HTTP POST http://localhost:{port}/api/v1/tools/execute
    { name: "browser_element_action", args: {...} }
  → Electron App 执行操作
  → 返回结果到 Backend
  → Backend 继续 LLM 对话
```

### 4. Agent 调用 MCP 工具

```
LLM 返回 MCP Tool Call
  → AgentManager 识别 MCP 工具
  → MCPTools.ExecuteTool()
  → MCPServer.CallTool()
  → 通过 Stdio/SSE 调用外部 MCP 服务
  → 外部服务返回结果
  → Backend 继续 LLM 对话
```

### 5. 启动浏览器与实例切换

```
前端触发浏览器启动/录制
  → POST /api/v1/browser/start
  → Handler.StartBrowser()
  → BrowserManager.Start()
  → ElectronEngine.Start()
  → ensureCallbackReady（确认 Electron 已注册工具回调）
  → 返回运行状态

用户切换实例（兼容接口）
  → POST /api/v1/browser/instances/:id/switch
  → Handler.SwitchBrowserInstance()
  → BrowserManager.SwitchInstance()
  → 更新当前实例 ID（Electron 语义）
```

### 6. 管理 LLM 配置

```
用户创建 LLM 配置
  → POST /api/v1/llm/configs
  → Handler.CreateLLMConfig()
  → LLMManager.Create()
  → 存储到 BoltDB
  → 热加载到 AgentManager
  → 返回配置 ID
```

## 关键设计特性

### 1. **回调机制**
- Electron App 主动注册回调地址
- Backend 通过 HTTP 回调执行浏览器操作
- 支持多个 Electron 客户端同时连接
- 每个客户端独立的认证 token

### 2. **流式响应 (SSE)**
- 实时返回 LLM 生成的内容
- 支持工具调用的中间状态推送
- 低延迟的用户体验

### 3. **工具系统**
- 统一的工具注册和调用接口
- 支持动态添加新工具
- 工具参数自动验证
- 错误处理和重试机制

### 4. **MCP 协议支持**
- 实现完整的 MCP Server
- 支持 Stdio 和 SSE 两种传输
- 可以连接外部 MCP 服务
- 可以被外部 MCP 客户端调用

### 5. **多租户支持**
- 基于 `client_id` 的隔离
- 每个客户端独立的会话和状态
- 支持多用户并发使用

### 6. **配置热加载**
- LLM 配置变更无需重启
- MCP 服务动态添加和移除
- 浏览器实例按需创建和销毁

### 7. **嵌入式存储**
- 无需独立数据库服务
- 简化部署和维护
- 支持事务和并发

## API 端点概览

### Agent 相关
- `POST /api/v1/agent/sessions` - 创建会话
- `POST /api/v1/agent/sessions/:id/messages` - 发送消息 (SSE)
- `GET /api/v1/agent/sessions/:id/history` - 获取历史

### Chat 相关 (简化 API)
- `POST /api/v1/chat/session` - 创建会话 (带 client_id)
- `POST /api/v1/chat` - 发送消息 (SSE, 带 client_id)

### 工具注册
- `POST /api/v1/tools/register` - 注册回调地址
- `GET /api/v1/tools/schema` - 获取工具 Schema

### 浏览器管理
- `POST /api/v1/browser/start` - 启动浏览器（Electron）
- `POST /api/v1/browser/stop` - 停止浏览器
- `GET /api/v1/browser/status` - 浏览器状态
- `POST /api/v1/browser/open` - 打开页面
- `POST /api/v1/browser/record/start` - 开始录制
- `POST /api/v1/browser/record/stop` - 停止录制
- `GET /api/v1/browser/record/status` - 录制状态
- `POST /api/v1/browser/instances` - 创建实例（Electron 兼容）
- `POST /api/v1/browser/instances/:id/switch` - 切换实例

### LLM 管理
- `POST /api/v1/llm/configs` - 创建 LLM 配置
- `GET /api/v1/llm/configs` - 列出 LLM 配置
- `PUT /api/v1/llm/configs/:id` - 更新 LLM 配置
- `DELETE /api/v1/llm/configs/:id` - 删除 LLM 配置

### MCP 管理
- `POST /api/v1/mcp/services` - 创建 MCP 服务
- `GET /api/v1/mcp/services` - 列出 MCP 服务
- `DELETE /api/v1/mcp/services/:id` - 删除 MCP 服务

## 性能优化

1. **连接池**: HTTP 客户端复用连接
2. **并发控制**: 使用 Goroutine 和 Channel 实现高并发
3. **缓存**: LLM 配置和回调地址缓存在内存
4. **流式处理**: SSE 流式返回，减少延迟
5. **超时控制**: 所有外部调用都有超时保护
6. **资源清理**: 自动清理过期会话和浏览器实例

## 安全性

1. **认证**: JWT Token 认证
2. **授权**: 基于用户角色的权限控制
3. **回调验证**: 每个回调都需要验证 token
4. **输入校验**: 所有 API 参数严格校验
5. **日志审计**: 记录所有敏感操作

## 扩展性设计

1. **插件化工具**: 新工具可以轻松注册到 AgentManager
2. **多 LLM 支持**: 统一接口支持不同 LLM 服务商
3. **MCP 生态**: 可以连接任意 MCP 服务
4. **单机优先**: 以本机 Electron 回调链路为核心，实例管理用于兼容而非外部浏览器扩展

---

**相关文档**:
- [Electron App 端架构流程图](./architecture-electron-app.md)
- [通信交互流程图](./architecture-communication.md)
