# Bret Browser - 通信交互流程图

本文档展示 Bret Browser 的 Electron App 和 Backend 之间的通信交互流程。

## 整体交互架构图

```mermaid
graph TB
    subgraph "用户界面层"
        User[👤 用户]
    end
    
    subgraph "Electron App (前端)"
        subgraph "渲染进程"
            ChatUI[AI 聊天界面<br/>SideView]
            BrowserUI[浏览器界面<br/>TopView]
        end
        
        subgraph "主进程"
            AgentExec[AgentExecutor<br/>工具执行器]
            BackendBridge[BackendBridge<br/>后端桥接器]
            LocalServer[Local Express Server<br/>:随机端口]
        end
        
        IPC[IPC 通信]
    end
    
    subgraph "Backend (后端)"
        subgraph "HTTP 服务"
            ChatAPI[Chat API<br/>/api/v1/chat]
            ToolRegAPI[Tool Registry API<br/>/api/v1/tools/register]
            ToolExecCallback[Tool Execution Callback<br/>http://localhost:port/api/v1/tools/execute]
        end
        
        subgraph "业务层"
            AgentMgr[AgentManager<br/>Agent 管理器]
            CallbackReg[CallbackRegistry<br/>回调注册表]
            BretTools[BretBrowserTools<br/>工具桥接器]
        end
        
        LLMProvider[🤖 LLM 服务<br/>OpenAI/Anthropic]
    end
    
    subgraph "浏览器内容"
        WebPage[🌐 用户访问的网页<br/>DOM / JavaScript]
    end
    
    %% 用户交互
    User -->|1. 输入消息| ChatUI
    User -->|操作浏览器| BrowserUI
    
    %% 初始化注册流程
    BackendBridge -->|2. 启动时注册| LocalServer
    LocalServer -->|3. POST /api/v1/tools/register<br/>{client_id, callback_url, token}| ToolRegAPI
    ToolRegAPI -->|4. 存储映射| CallbackReg
    
    %% 聊天请求流程
    ChatUI -->|5. 发送消息| IPC
    IPC -->|6. HTTP POST /api/v1/chat<br/>SSE Stream| ChatAPI
    ChatAPI -->|7. 创建会话| AgentMgr
    AgentMgr -->|8. 调用 LLM API| LLMProvider
    LLMProvider -->|9. 流式返回<br/>Tool Calls| AgentMgr
    
    %% 工具调用流程
    AgentMgr -->|10. 解析 Tool Call| BretTools
    BretTools -->|11. 查询回调地址| CallbackReg
    BretTools -->|12. HTTP POST<br/>http://localhost:port/api/v1/tools/execute<br/>{name, args, token}| LocalServer
    LocalServer -->|13. 验证 token| BackendBridge
    BackendBridge -->|14. 调用工具| AgentExec
    AgentExec -->|15. executeJavaScript| WebPage
    WebPage -->|16. 返回结果| AgentExec
    AgentExec -->|17. 返回结果| LocalServer
    LocalServer -->|18. HTTP Response| BretTools
    BretTools -->|19. 返回给 LLM| AgentMgr
    AgentMgr -->|20. 继续对话| LLMProvider
    LLMProvider -->|21. 最终回复| AgentMgr
    AgentMgr -->|22. SSE Stream| ChatAPI
    ChatAPI -->|23. 流式返回| ChatUI
    ChatUI -->|24. 展示结果| User
    
    %% 样式
    style User fill:#FFD700
    style ChatUI fill:#87CEEB
    style AgentExec fill:#E94B3C
    style BackendBridge fill:#50C878
    style LocalServer fill:#50C878
    style AgentMgr fill:#E94B3C
    style CallbackReg fill:#9B59B6
    style BretTools fill:#9B59B6
    style LLMProvider fill:#F39C12
    style WebPage fill:#3498DB
```

## 核心交互流程详解

### 流程 1: 初始化注册 (Electron → Backend)

**目的**: Electron App 启动时向 Backend 注册回调地址

```mermaid
sequenceDiagram
    participant Electron as Electron App
    participant LocalServer as Local Express Server
    participant Backend as Backend API
    participant Registry as CallbackRegistry
    
    Note over Electron: 应用启动
    Electron->>LocalServer: 1. 启动本地服务器<br/>监听随机端口
    LocalServer-->>Electron: 返回端口号 (e.g., 54321)
    
    Electron->>Electron: 2. 生成 client_id 和 token
    
    Electron->>Backend: 3. POST /api/v1/tools/register<br/>{<br/>  client_id: "uuid-xxx",<br/>  callback_url: "http://localhost:54321",<br/>  token: "uuid-yyy"<br/>}
    
    Backend->>Registry: 4. 存储映射
    Note over Registry: client_id → {<br/>  callback_url,<br/>  token<br/>}
    
    Backend-->>Electron: 5. 返回成功
    
    Note over Electron: 注册完成，等待回调
```

**关键点**:
- Electron 启动本地 Express 服务器监听随机端口
- 生成唯一的 `client_id` 和 `token`
- 向 Backend 注册回调地址和认证信息
- Backend 存储映射关系供后续回调使用

### 流程 2: 用户发起聊天 (User → Electron → Backend → LLM)

**目的**: 用户在 AI 聊天界面输入消息，Backend 调用 LLM 处理

```mermaid
sequenceDiagram
    participant User as 用户
    participant ChatUI as AI 聊天界面
    participant Backend as Backend API
    participant AgentMgr as AgentManager
    participant LLM as LLM 服务
    
    User->>ChatUI: 1. 输入消息<br/>"帮我在百度搜索 Electron"
    
    ChatUI->>Backend: 2. POST /api/v1/chat (SSE)<br/>{<br/>  client_id: "uuid-xxx",<br/>  message: "帮我在百度搜索 Electron"<br/>}
    
    Backend->>AgentMgr: 3. 创建/获取会话
    Note over AgentMgr: 绑定 client_id 到会话
    
    AgentMgr->>LLM: 4. 调用 LLM API<br/>System: 你是浏览器助手<br/>User: 帮我在百度搜索 Electron<br/>Tools: [browser_snapshot, browser_element_action, ...]
    
    Note over LLM: 流式生成响应
    
    LLM-->>AgentMgr: 5. 流式返回 (Chunk 1)<br/>Tool Call: browser_navigate<br/>args: {url: "https://www.baidu.com"}
    
    AgentMgr-->>Backend: 6. SSE Event<br/>data: {"type": "tool_call", "name": "browser_navigate"}
    
    Backend-->>ChatUI: 7. SSE Stream
    
    ChatUI-->>User: 8. 实时展示<br/>"正在打开百度..."
```

**关键点**:
- 使用 SSE (Server-Sent Events) 实现流式响应
- `client_id` 用于关联会话和回调地址
- LLM 返回的 Tool Call 会触发后续的工具执行流程

### 流程 3: 工具调用回调 (Backend → Electron → Browser)

**目的**: Backend 通过回调机制让 Electron 执行浏览器操作

```mermaid
sequenceDiagram
    participant LLM as LLM 服务
    participant AgentMgr as AgentManager
    participant BretTools as BretBrowserTools
    participant Registry as CallbackRegistry
    participant LocalServer as Local Express Server
    participant AgentExec as AgentExecutor
    participant Browser as 浏览器页面
    
    LLM->>AgentMgr: 1. 返回 Tool Call<br/>browser_element_action<br/>{action: "click", id: 123}
    
    AgentMgr->>BretTools: 2. 执行工具
    
    BretTools->>Registry: 3. 查询回调地址<br/>client_id: "uuid-xxx"
    
    Registry-->>BretTools: 4. 返回<br/>{<br/>  callback_url: "http://localhost:54321",<br/>  token: "uuid-yyy"<br/>}
    
    BretTools->>LocalServer: 5. HTTP POST<br/>/api/v1/tools/execute<br/>Headers: Authorization: Bearer uuid-yyy<br/>Body: {<br/>  name: "browser_element_action",<br/>  args: {action: "click", id: 123}<br/>}
    
    LocalServer->>LocalServer: 6. 验证 token
    
    LocalServer->>AgentExec: 7. 调用 executeTool()
    
    AgentExec->>AgentExec: 8. 解析工具和参数
    
    AgentExec->>Browser: 9. executeJavaScript<br/>document.querySelector('[data-bret-id="123"]').click()
    
    Browser-->>AgentExec: 10. 返回执行结果<br/>{success: true}
    
    AgentExec-->>LocalServer: 11. 返回结果
    
    LocalServer-->>BretTools: 12. HTTP Response<br/>{<br/>  success: true,<br/>  data: {success: true}<br/>}
    
    BretTools-->>AgentMgr: 13. 返回工具结果
    
    AgentMgr->>LLM: 14. 继续对话<br/>Tool Result: 点击成功
    
    LLM-->>AgentMgr: 15. 最终回复<br/>"已成功点击该元素"
    
    AgentMgr-->>LocalServer: 16. SSE Stream
    LocalServer-->>AgentExec: 17. 展示结果
```

**关键点**:
- Backend 不直接控制浏览器，而是通过 HTTP 回调 Electron
- 使用 token 验证回调请求的合法性
- AgentExecutor 通过 `executeJavaScript` 注入脚本到页面
- 执行结果回传到 Backend，继续 LLM 对话

### 流程 4: 完整的用户任务执行 (端到端)

**场景**: 用户要求 "帮我在百度搜索 Electron"

```mermaid
sequenceDiagram
    participant User as 用户
    participant ChatUI as AI 聊天界面
    participant Backend as Backend
    participant LLM as LLM
    participant Electron as Electron App
    participant Browser as 浏览器
    
    User->>ChatUI: 输入: "帮我在百度搜索 Electron"
    ChatUI->>Backend: POST /api/v1/chat (SSE)
    Backend->>LLM: 调用 LLM API
    
    Note over LLM: 第 1 轮: 导航到百度
    LLM-->>Backend: Tool Call: browser_navigate<br/>{url: "https://www.baidu.com"}
    Backend->>Electron: 回调执行工具
    Electron->>Browser: 导航到百度
    Browser-->>Electron: 页面加载完成
    Electron-->>Backend: 返回结果
    Backend->>LLM: Tool Result: 导航成功
    
    Note over LLM: 第 2 轮: 读取页面
    LLM-->>Backend: Tool Call: browser_snapshot
    Backend->>Electron: 回调执行工具
    Electron->>Browser: 读取页面内容
    Browser-->>Electron: 返回页面 HTML
    Electron-->>Backend: 返回页面内容
    Backend->>LLM: Tool Result: 页面内容
    
    Note over LLM: 第 3 轮: 输入搜索词
    LLM-->>Backend: Tool Call: browser_element_action<br/>{action: "input", id: 42, value: "Electron"}
    Backend->>Electron: 回调执行工具
    Electron->>Browser: 在搜索框输入 "Electron"
    Browser-->>Electron: 输入成功
    Electron-->>Backend: 返回结果
    Backend->>LLM: Tool Result: 输入成功
    
    Note over LLM: 第 4 轮: 点击搜索按钮
    LLM-->>Backend: Tool Call: browser_element_action<br/>{action: "click", id: 43}
    Backend->>Electron: 回调执行工具
    Electron->>Browser: 点击搜索按钮
    Browser-->>Electron: 跳转到搜索结果页
    Electron-->>Backend: 返回结果
    Backend->>LLM: Tool Result: 点击成功
    
    Note over LLM: 第 5 轮: 最终回复
    LLM-->>Backend: Text: "已成功在百度搜索 Electron"
    Backend-->>ChatUI: SSE Stream
    ChatUI-->>User: 展示: "已成功在百度搜索 Electron"
```

**关键点**:
- 一个用户任务可能需要多轮 LLM 调用
- 每轮 LLM 可能返回多个 Tool Call
- 所有工具调用都通过回调机制执行
- 整个过程通过 SSE 流式返回给用户

## 通信协议详解

### 1. IPC 通信 (Electron 内部)

**方向**: 渲染进程 ↔ 主进程

**协议**: Electron IPC (Inter-Process Communication)

**关键事件**:

```typescript
// 渲染进程 → 主进程
ipcRenderer.send('shell:tabs:create', url)
ipcRenderer.send('shell:navigate', { id, url })

// 主进程 → 渲染进程
webContents.send('tab:sync', { tabs, activeTabId })
webContents.send('shell:window:metrics', { width, height })

// 双向调用 (handle/invoke)
ipcRenderer.invoke('agent:read-page')
ipcRenderer.invoke('agent:tool', toolCall)
```

### 2. HTTP 通信 (Electron ↔ Backend)

**方向**: Electron ↔ Backend (双向)

**协议**: HTTP/1.1, SSE (Server-Sent Events)

#### Electron → Backend

```http
POST /api/v1/chat HTTP/1.1
Host: 127.0.0.1:8080
Content-Type: application/json

{
  "client_id": "uuid-xxx",
  "message": "帮我搜索 Electron"
}
```

**响应** (SSE):
```
HTTP/1.1 200 OK
Content-Type: text/event-stream
X-Session-ID: session-123

data: {"type":"text","content":"正在"}

data: {"type":"text","content":"打开"}

data: {"type":"tool_call","name":"browser_navigate"}

data: {"type":"text","content":"百度"}
```

#### Backend → Electron (回调)

```http
POST /api/v1/tools/execute HTTP/1.1
Host: 127.0.0.1:54321
Authorization: Bearer uuid-yyy
Content-Type: application/json

{
  "name": "browser_element_action",
  "args": {
    "action": "click",
    "id": 123
  }
}
```

**响应**:
```json
{
  "success": true,
  "data": {
    "success": true,
    "metadata": {
      "elementId": 123
    }
  }
}
```

### 3. CDP 通信 (Electron → Browser)

**方向**: Electron 主进程 → 浏览器页面

**协议**: Chrome DevTools Protocol (CDP)

**方法**:
- `webContents.executeJavaScript(script)`: 注入 JavaScript 执行
- `webContents.debugger.sendCommand()`: 发送 CDP 命令

**示例**:
```typescript
// 注入脚本点击元素
await webContents.executeJavaScript(`
  document.querySelector('[data-bret-id="123"]').click();
`)

// 使用 CDP 设置文件上传
await debugger.sendCommand('DOM.setFileInputFiles', {
  nodeId: 456,
  files: ['/path/to/file.pdf']
})
```

### 4. LLM API 通信 (Backend → LLM)

**方向**: Backend → LLM 服务商

**协议**: HTTP/1.1, SSE

**示例** (OpenAI):
```http
POST /v1/chat/completions HTTP/1.1
Host: api.openai.com
Authorization: Bearer sk-xxx
Content-Type: application/json

{
  "model": "gpt-4o",
  "messages": [...],
  "tools": [...],
  "stream": true
}
```

**响应** (流式):
```
data: {"choices":[{"delta":{"content":"正在"}}]}

data: {"choices":[{"delta":{"tool_calls":[{"function":{"name":"browser_navigate"}}]}}]}

data: [DONE]
```

## 数据流向图

```mermaid
graph LR
    subgraph "用户输入"
        A[用户输入消息]
    end
    
    subgraph "Electron 渲染进程"
        B[AI 聊天界面]
    end
    
    subgraph "Electron 主进程"
        C[IPC Bridge]
        D[AgentExecutor]
        E[Local Server]
    end
    
    subgraph "Backend"
        F[Chat API]
        G[AgentManager]
        H[CallbackRegistry]
        I[BretBrowserTools]
    end
    
    subgraph "外部服务"
        J[LLM API]
    end
    
    subgraph "浏览器"
        K[网页 DOM]
    end
    
    A -->|1. 输入| B
    B -->|2. IPC| C
    C -->|3. HTTP POST<br/>SSE| F
    F -->|4. 创建会话| G
    G -->|5. 调用 LLM| J
    J -->|6. 返回 Tool Call| G
    G -->|7. 执行工具| I
    I -->|8. 查询回调| H
    I -->|9. HTTP POST| E
    E -->|10. 调用工具| D
    D -->|11. executeJS| K
    K -->|12. 返回结果| D
    D -->|13. 返回| E
    E -->|14. HTTP Response| I
    I -->|15. 返回| G
    G -->|16. 继续对话| J
    J -->|17. 最终回复| G
    G -->|18. SSE Stream| F
    F -->|19. 流式返回| C
    C -->|20. IPC| B
    B -->|21. 展示| A
    
    style A fill:#FFD700
    style B fill:#87CEEB
    style D fill:#E94B3C
    style G fill:#E94B3C
    style J fill:#F39C12
    style K fill:#3498DB
```

## 关键设计决策

### 1. 为什么使用回调机制而不是直接控制?

**原因**:
- **安全性**: Electron 不需要暴露浏览器控制权给外部
- **灵活性**: 支持多个 Electron 客户端同时连接
- **解耦**: Backend 和 Electron 可以独立部署和更新
- **防火墙友好**: Electron 主动连接 Backend，无需开放端口

### 2. 为什么使用 SSE 而不是 WebSocket?

**原因**:
- **简单性**: SSE 是单向流，实现更简单
- **兼容性**: 基于 HTTP，更容易穿透代理和防火墙
- **自动重连**: 浏览器原生支持自动重连
- **足够用**: 聊天场景主要是服务器推送，不需要双向实时通信

### 3. 为什么 Electron 启动本地服务器?

**原因**:
- **接收回调**: Backend 需要一个 HTTP 端点来回调
- **认证**: 通过 token 验证回调请求的合法性
- **异步执行**: 工具执行可能耗时较长，需要异步处理
- **队列化**: 通过队列保证工具调用的顺序性

### 4. 为什么使用 client_id 而不是 session_id?

**原因**:
- **持久性**: `client_id` 在应用生命周期内不变
- **多会话**: 一个客户端可以有多个会话
- **回调映射**: `client_id` 用于查找回调地址
- **隔离**: 不同客户端的操作完全隔离

## 错误处理和重试

### 1. 回调失败处理

```mermaid
graph TD
    A[Backend 调用回调] --> B{HTTP 请求成功?}
    B -->|是| C{返回 success: true?}
    B -->|否| D[记录错误]
    C -->|是| E[返回结果给 LLM]
    C -->|否| D
    D --> F{可重试?}
    F -->|是| G[等待 1s 后重试]
    F -->|否| H[返回错误给 LLM]
    G --> A
    
    style D fill:#E94B3C
    style H fill:#E94B3C
    style E fill:#50C878
```

### 2. LLM 调用失败处理

```mermaid
graph TD
    A[调用 LLM API] --> B{请求成功?}
    B -->|是| C[返回结果]
    B -->|否| D{错误类型?}
    D -->|Rate Limit| E[等待后重试]
    D -->|Timeout| F[重试 3 次]
    D -->|Other| G[返回错误给用户]
    E --> A
    F --> A
    
    style G fill:#E94B3C
    style C fill:#50C878
```

### 3. 工具执行超时处理

```mermaid
graph TD
    A[开始执行工具] --> B[设置 30s 超时]
    B --> C{执行完成?}
    C -->|是| D[返回结果]
    C -->|超时| E[取消执行]
    E --> F[返回超时错误]
    
    style F fill:#E94B3C
    style D fill:#50C878
```

## 性能优化策略

### 1. 连接复用
- HTTP 客户端使用连接池
- 避免频繁建立和断开连接

### 2. 并发控制
- 工具调用通过队列串行执行
- 避免竞态条件和状态冲突

### 3. 流式响应
- SSE 实时推送 LLM 生成内容
- 降低首字延迟，提升用户体验

### 4. 缓存机制
- 回调地址缓存在内存
- 避免频繁查询数据库

### 5. 超时保护
- 所有网络请求都有超时限制
- 防止长时间阻塞

## 安全性保障

### 1. 认证机制
```
Electron → Backend: JWT Token (用户认证)
Backend → Electron: Bearer Token (回调认证)
```

### 2. 授权检查
- 每个 API 请求验证用户权限
- 回调请求验证 token 和 client_id

### 3. 输入校验
- 所有参数严格类型检查
- 防止 SQL 注入和 XSS 攻击

### 4. 日志审计
- 记录所有工具调用和回调
- 便于追踪和排查问题

## 故障恢复

### 1. Electron 崩溃
- Backend 检测回调失败
- 标记客户端为离线状态
- 等待客户端重新注册

### 2. Backend 崩溃
- Electron 检测连接断开
- 自动重新注册回调地址
- 恢复会话状态

### 3. 网络中断
- SSE 自动重连机制
- 回调请求自动重试
- 保存未完成的任务

---

**相关文档**:
- [Electron App 端架构流程图](./architecture-electron-app.md)
- [Backend 后端架构流程图](./architecture-backend.md)
