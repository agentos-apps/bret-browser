# Bret Browser - Electron App 端架构流程图

本文档展示 Bret Browser 的 Electron 应用端核心架构和数据流。

## 整体架构图

```mermaid
graph TB
    subgraph "Electron 主进程 (Main Process)"
        Main[主入口 index.ts]
        AppWindow[BrowserWindow<br/>应用主窗口]
        
        subgraph "核心管理器"
            ShellViewMgr[ShellViewManager<br/>视图层管理器]
            TabMgr[TabManager<br/>标签页管理器]
            LayoutMgr[ViewLayoutManager<br/>布局管理器]
            AgentExec[AgentExecutor<br/>Agent 执行器]
            BackendBridge[BackendBridge<br/>后端桥接器]
        end
        
        subgraph "Agent Runtime 运行时"
            EventBus[AgentEventBus<br/>事件总线]
            Dispatchers[ToolDispatchers<br/>工具分发器]
            RefStore[RefStore<br/>元素引用存储]
            ScriptLib[ScriptLibrary<br/>脚本库]
            
            subgraph "看门狗监控"
                CrashWD[CrashWatchdog<br/>崩溃监控]
                SecurityWD[SecurityWatchdog<br/>安全监控]
                DefaultWD[DefaultActionWatchdog<br/>默认行为监控]
            end
        end
        
        TabViews[(WebContentsView<br/>标签页视图集合)]
    end
    
    subgraph "Electron 渲染进程 (Renderer Process)"
        subgraph "多视图架构"
            HostView[HostView<br/>主容器视图]
            TopView[TopView<br/>顶栏视图<br/>Omnibox/工具栏]
            SideView[SideView<br/>侧边栏视图<br/>AI 聊天面板]
            OverlayView[OverlayView<br/>悬浮层视图<br/>提示/弹窗]
        end
        
        subgraph "React 组件层"
            Browser[Browser Components<br/>浏览器UI组件]
            AIChat[AIChat Components<br/>AI聊天UI组件]
        end
        
        subgraph "业务服务层"
            Orchestrator[Orchestrator<br/>编排器<br/>管理执行步骤/预算/重试]
            AgentService[AgentService<br/>Agent 服务<br/>AI后端接口]
            MessageMgr[MessageManager<br/>消息管理器]
            WorkspaceMgr[WorkspaceManager<br/>工作区管理器]
        end
    end
    
    subgraph "Preload Bridge"
        IPC[IPC 通信桥<br/>contextBridge API]
    end
    
    subgraph "浏览器标签页内容"
        WebContent[用户访问的网页<br/>DOM / JavaScript]
    end
    
    %% 主进程内部流程
    Main -->|初始化| AppWindow
    AppWindow -->|创建| ShellViewMgr
    AppWindow -->|创建| TabMgr
    AppWindow -->|创建| LayoutMgr
    AppWindow -->|创建| AgentExec
    AppWindow -->|创建| BackendBridge
    
    ShellViewMgr -->|管理| HostView
    ShellViewMgr -->|管理| TopView
    ShellViewMgr -->|管理| SideView
    ShellViewMgr -->|管理| OverlayView
    
    TabMgr -->|创建/销毁| TabViews
    TabMgr -->|使用| LayoutMgr
    
    AgentExec -->|持有| TabMgr
    AgentExec -->|初始化| EventBus
    AgentExec -->|初始化| Dispatchers
    AgentExec -->|初始化| RefStore
    AgentExec -->|初始化| ScriptLib
    
    EventBus -->|注册| CrashWD
    EventBus -->|注册| SecurityWD
    EventBus -->|注册| DefaultWD
    
    Dispatchers -->|使用| EventBus
    Dispatchers -->|操作| TabViews
    
    BackendBridge -->|调用| AgentExec
    BackendBridge -->|HTTP 连接| Backend[(Backend<br/>Go 后端服务)]
    
    %% 渲染进程内部流程
    HostView -.->|包含| TopView
    HostView -.->|包含| SideView
    HostView -.->|包含| OverlayView
    
    TopView -->|渲染| Browser
    SideView -->|渲染| AIChat
    OverlayView -->|渲染| Browser
    
    AIChat -->|使用| Orchestrator
    AIChat -->|使用| AgentService
    AIChat -->|使用| MessageMgr
    AIChat -->|使用| WorkspaceMgr
    
    Orchestrator -->|通过 IPC| AgentExec
    AgentService -->|HTTP 请求| Backend
    
    %% 跨进程通信
    Browser <-->|IPC 事件| IPC
    AIChat <-->|IPC 事件| IPC
    IPC <-->|Electron IPC| Main
    
    Main -->|IPC 监听| ShellViewMgr
    Main -->|IPC 监听| TabMgr
    Main -->|IPC 监听| AgentExec
    
    %% Agent 执行流程
    AgentExec -.->|executeJavaScript| WebContent
    TabViews -.->|展示| WebContent
    
    style Main fill:#4A90E2
    style AgentExec fill:#E94B3C
    style BackendBridge fill:#50C878
    style Orchestrator fill:#E94B3C
    style AgentService fill:#50C878
    style EventBus fill:#F39C12
    style IPC fill:#9B59B6
```

## 核心组件说明

### 主进程 (Main Process)

#### 1. **入口与窗口管理**
- **index.ts**: 应用主入口，负责初始化所有管理器
- **BrowserWindow**: Electron 主窗口，采用 hidden titlebar 设计

#### 2. **核心管理器**

##### ShellViewManager (视图层管理器)
- 管理多视图架构 (host, top, side, overlay)
- 负责视图的创建、布局和通信
- 广播窗口事件到各个视图

##### TabManager (标签页管理器)
- 管理浏览器标签页的生命周期
- 处理标签页的创建、切换、关闭
- 管理标签页的导航 (前进/后退/刷新)
- 收集控制台消息和网络请求日志

##### ViewLayoutManager (布局管理器)
- 维护UI布局的度量数据 (顶栏高度、侧边栏宽度等)
- 响应窗口大小变化
- 计算各个视图的位置和尺寸

##### AgentExecutor (Agent 执行器)
- **核心职责**: 执行 AI Agent 的工具调用
- 读取页面内容 (`readPage`)
- 执行浏览器操作 (点击、输入、导航等)
- 管理脚本库和元素引用

##### BackendBridge (后端桥接器)
- 启动本地 Express 服务器接收后端回调
- 向后端注册客户端和回调地址
- 代理后端的工具调用请求到 AgentExecutor
- 维护认证 token 和客户端 ID

#### 3. **Agent Runtime (运行时)**

##### AgentEventBus (事件总线)
- 协调工具调用的执行流程
- 触发看门狗监控
- 管理执行上下文和状态

##### ToolDispatchers (工具分发器)
- 分发各类浏览器工具调用:
  - 元素操作 (点击、输入、选择)
  - 导航操作 (前进、后退、跳转)
  - 键盘操作
  - 页面操作 (滚动、截图)
  - 标签页操作
- 注入 JavaScript 到页面执行操作

##### RefStore (元素引用存储)
- 维护页面元素的 `data-bret-id` 映射
- 提供元素查找和引用管理

##### ScriptLibrary (脚本库)
- 管理可复用的 JavaScript 脚本
- 支持脚本的增删改查和导入

##### 看门狗 (Watchdogs)
- **CrashWatchdog**: 检测页面崩溃
- **SecurityWatchdog**: 检测安全风险
- **DefaultActionWatchdog**: 检测默认行为冲突

### 渲染进程 (Renderer Process)

#### 1. **多视图架构**

采用多 `WebContentsView` 架构，实现模块化的 UI:

- **HostView**: 主容器，不可见，仅用于协调
- **TopView**: 顶部工具栏，包含 Omnibox (地址栏) 和浏览器控制按钮
- **SideView**: 侧边栏，展示 AI 聊天面板
- **OverlayView**: 悬浮层，展示 Tooltip 和弹窗

#### 2. **React 组件层**

- **Browser Components**: 浏览器 UI (标签页、地址栏、工具栏)
- **AIChat Components**: AI 聊天界面 (消息列表、输入框、工具状态)

#### 3. **业务服务层**

##### Orchestrator (编排器)
- **核心职责**: 管理 Agent 执行的生命周期
- 步骤控制和预算管理 (防止无限循环)
- 失败重试机制
- 自动滚动到元素可视区域
- 维护页面状态和元素引用

##### AgentService (Agent 服务)
- 与后端 API 通信
- 处理 SSE 流式响应
- 管理会话状态

##### MessageManager (消息管理器)
- 管理聊天消息的存储和展示
- 处理消息的创建、更新、删除

##### WorkspaceManager (工作区管理器)
- 管理多个 Agent 工作区
- 保存和恢复工作区状态

### Preload Bridge

- **IPC 通信桥**: 使用 Electron 的 `contextBridge` API 暴露安全的 IPC 接口
- 严格的类型定义和安全控制
- 隔离渲染进程和主进程的执行环境

## 核心数据流

### 1. 用户发起 AI 聊天请求

```
用户输入 → SideView (AIChat)
  → AgentService.chat()
  → HTTP POST /api/v1/chat (SSE)
  → Backend 处理并流式返回
  → MessageManager 更新消息
  → UI 更新展示
```

### 2. AI 调用浏览器工具

```
Backend 返回 Tool Call
  → Orchestrator.executeTool()
  → IPC 调用 'agent:tool'
  → AgentExecutor.executeTool()
  → ToolDispatchers 分发
  → executeJavaScript 注入脚本到页面
  → 返回执行结果
  → 结果回传到 Backend
```

### 3. 用户操作标签页

```
用户点击标签 → TopView (Browser)
  → IPC 'shell:tabs:switch'
  → TabManager.setActiveTab()
  → 切换 WebContentsView 显示
  → 广播 'tab:changed' 事件
  → 各视图更新 UI
```

### 4. 后端回调执行工具

```
Backend 需要执行工具
  → HTTP POST http://localhost:{port}/api/v1/tools/execute
  → BackendBridge 接收请求
  → 验证 token
  → 调用 AgentExecutor.executeTool()
  → 返回结果到 Backend
```

## 关键设计特性

### 1. **多视图架构**
- 解耦不同功能模块的 UI
- 独立的渲染进程，互不影响
- 灵活的布局控制

### 2. **严格的预算控制**
- Orchestrator 限制最大操作步数 (默认 50)
- 防止 Agent 陷入无限循环
- 连续失败自动熔断

### 3. **智能重试机制**
- 自动检测可重试的错误类型
- 操作前自动读取最新页面状态
- 自动滚动元素到可视区域

### 4. **安全沙箱隔离**
- 渲染进程无 Node.js 权限
- 通过 Preload Bridge 限制 API 暴露
- 所有危险操作在主进程执行

### 5. **双向通信机制**
- 前端通过 IPC 调用后端工具
- 后端通过 HTTP 回调执行工具
- 支持同步和异步两种模式

### 6. **事件驱动架构**
- EventBus 协调各组件通信
- 看门狗监控异常情况
- 解耦业务逻辑和执行细节

## 性能优化

1. **懒加载**: BackendBridge 延迟到真正需要时才注册
2. **队列化执行**: 工具调用通过队列串行执行，避免竞态条件
3. **视图复用**: WebContentsView 复用而非重建
4. **增量更新**: 只更新变化的 UI 部分
5. **超时控制**: 所有异步操作都有超时保护

## 扩展性设计

1. **插件化工具**: 新工具可以轻松添加到 ToolDispatchers
2. **自定义脚本**: ScriptLibrary 支持用户自定义脚本
3. **多 Agent 支持**: WorkspaceManager 支持多个独立的 Agent 会话
4. **可配置看门狗**: 可以动态添加新的监控规则

---

**相关文档**:
- [Backend 后端架构流程图](./architecture-backend.md)
- [通信交互流程图](./architecture-communication.md)
