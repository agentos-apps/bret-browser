# Bret Browser - 认证架构设计

本文档描述 Bret Browser 的用户认证流程架构，参考 ChatGPT Atlas 的登录体验设计。

## 设计目标

1. **用户未登录时**：显示欢迎页面 + 登录按钮，无浏览器控制栏（标签栏、地址栏、侧边栏）
2. **点击登录按钮后**：显示账号密码登录表单，右上角有关闭按钮可返回欢迎页
3. **登录成功后**：平滑过渡到完整浏览器界面
4. **后端关闭认证时**：自动跳过登录流程，直接进入浏览器

## 整体状态机

```mermaid
stateDiagram-v2
    [*] --> Checking: App 启动

    Checking --> BrowserMode: auth disabled
    Checking --> BrowserMode: saved token 有效
    Checking --> Welcome: auth enabled & 无有效 token
    Checking --> NetworkError: 后端不可达

    NetworkError --> Checking: 用户点击重试

    Welcome --> LoginForm: 用户点击登录按钮
    LoginForm --> Welcome: 用户点击关闭/返回
    LoginForm --> BrowserMode: 登录成功

    BrowserMode --> Welcome: 用户登出
```

| 状态 | UI 表现 | 窗口组成 |
|------|---------|----------|
| `Checking` | 全屏 Loading | BrowserWindow + HostViewApp |
| `Welcome` | 品牌欢迎页 + 登录按钮 | BrowserWindow + HostViewApp |
| `LoginForm` | 登录表单 + 关闭按钮 | BrowserWindow + HostViewApp |
| `NetworkError` | 错误提示 + 重试按钮 | BrowserWindow + HostViewApp |
| `BrowserMode` | 完整浏览器 | BrowserWindow + HostView(透明) + Top/Side/Overlay + Tab 页 |

## 两阶段启动架构

```mermaid
graph TB
    subgraph "Phase 1: 认证阶段"
        Start[App 启动] --> CreateWin[创建 BrowserWindow]
        CreateWin --> LoadHost[加载 HostViewApp]
        LoadHost --> AuthCheck[AuthManager.checkAuth]
        
        AuthCheck -->|auth disabled| EnterBrowser
        AuthCheck -->|token 有效| EnterBrowser
        AuthCheck -->|需要登录| ShowWelcome[HostViewApp 显示欢迎页]
        AuthCheck -->|后端不可达| ShowError[HostViewApp 显示错误页]
        
        ShowWelcome -->|用户点击登录| ShowLogin[HostViewApp 显示登录表单]
        ShowLogin -->|提交凭据| AuthLogin[AuthManager.login]
        AuthLogin -->|成功| EnterBrowser
        AuthLogin -->|失败| ShowLogin
    end
    
    subgraph "Phase 2: 浏览器阶段"
        EnterBrowser[enterBrowserMode]
        EnterBrowser --> InitShell[ShellViewManager.initialize<br/>创建 Top/Side/Overlay 视图]
        EnterBrowser --> InitTab[TabManager 初始化<br/>+ 创建第一个标签页]
        EnterBrowser --> InitAgent[AgentExecutor 初始化]
        EnterBrowser --> InitBridge[BackendBridge 初始化]
        EnterBrowser --> NotifyHost[通知 HostViewApp → 透明]
    end
    
    style Start fill:#4A90E2
    style EnterBrowser fill:#50C878
    style AuthCheck fill:#F39C12
    style ShowWelcome fill:#9B59B6
    style ShowLogin fill:#9B59B6
```

### Phase 1 — 认证阶段

- 仅创建 `BrowserWindow` 并加载 `HostViewApp`
- **不创建** ShellViewManager（Top/Side/Overlay 视图）
- **不创建** TabManager、AgentExecutor、BackendBridge
- 窗口只有 macOS 红绿灯（最小化/最大化/关闭），无浏览器 chrome
- `HostViewApp` 承载欢迎页和登录表单的渲染

### Phase 2 — 浏览器阶段

- 登录成功（或无需认证）后触发 `enterBrowserMode()`
- 初始化 ShellViewManager → 创建 Top/Side/Overlay 视图
- 初始化 TabManager → 创建第一个标签页
- 初始化 AgentExecutor + BackendBridge
- 通知 HostViewApp 切换到 `authenticated` 状态（变为透明 div）

## 分层架构

```mermaid
graph TB
    subgraph "Main Process 主进程"
        AuthMgr["<b>AuthManager (新增)</b><br/>认证生命周期管理<br/>Token 持久化存储<br/>状态转换控制"]
        
        ShellViewMgr["ShellViewManager<br/>(延迟初始化)"]
        TabMgr["TabManager<br/>(延迟初始化)"]
        AgentExec["AgentExecutor<br/>(延迟初始化)"]
        Bridge["BackendBridge<br/>(延迟初始化)"]
        
        AuthMgr -->|enterBrowserMode| ShellViewMgr
        AuthMgr -->|enterBrowserMode| TabMgr
        AuthMgr -->|enterBrowserMode| AgentExec
        AuthMgr -->|enterBrowserMode| Bridge
    end
    
    subgraph "IPC Bridge"
        AuthIPC["auth:check<br/>auth:login<br/>auth:logout<br/>auth:state-changed"]
    end
    
    subgraph "Renderer Process 渲染进程"
        HostView["<b>HostViewApp (改造)</b><br/>loading → welcome → login → authenticated"]
        ShellViews["Shell Views<br/>Top / Side / Overlay<br/>(仅 browser mode 存在)"]
    end
    
    subgraph "Backend 后端"
        AuthAPI["GET /api/v1/auth/check<br/>POST /api/v1/auth/login"]
    end
    
    AuthMgr <-->|IPC| AuthIPC
    AuthIPC <-->|IPC| HostView
    AuthMgr -->|HTTP| AuthAPI
    
    style AuthMgr fill:#E94B3C,color:#fff
    style HostView fill:#9B59B6,color:#fff
    style AuthIPC fill:#F39C12
```

## 新增模块详细设计

### 1. AuthManager（Main Process - 新增）

认证生命周期的核心管理器，职责：

```
AuthManager
├── checkAuth()          检查后端是否启用认证 + 本地 token 校验
├── login(user, pass)    调用后端登录 API，存储 token
├── logout()             清除 token，销毁浏览器阶段资源
├── getToken()           获取当前 token（供 BackendBridge 等使用）
├── getUser()            获取当前用户信息
├── isAuthenticated()    判断是否已认证
└── persistToken()       Token 持久化（safeStorage 加密）
```

#### Token 持久化策略

```mermaid
graph LR
    subgraph "写入"
        Token[JWT Token + User] --> Encrypt["safeStorage.encryptString()"]
        Encrypt --> File["userData/auth.enc"]
    end
    
    subgraph "读取"
        File2["userData/auth.enc"] --> Decrypt["safeStorage.decryptString()"]
        Decrypt --> Parse["JSON.parse()"]
        Parse --> Validate["校验 token 有效期"]
    end
```

- 使用 Electron `safeStorage` API 加密存储
  - macOS：利用 Keychain 加密
  - Windows：利用 DPAPI 加密
  - Linux：利用 libsecret 加密
- 存储路径：`app.getPath('userData')/auth.enc`
- 存储内容：`{ token: string, user: { id, username } }`

#### 认证检查流程

```
checkAuth():
  1. 调用 GET /api/v1/auth/check
     ├── 失败 (网络不通) → 返回 { state: 'error', reason: 'network' }
     └── 成功 → { enabled: boolean }
  
  2. 如果 enabled = false → 返回 { state: 'authenticated' } (无需认证)
  
  3. 如果 enabled = true → 检查本地 token
     ├── 无本地 token → 返回 { state: 'need_login' }
     └── 有本地 token → 解析 JWT 过期时间
         ├── 已过期 → 清除本地 token → 返回 { state: 'need_login' }
         └── 未过期 → 返回 { state: 'authenticated', user }
```

### 2. HostViewApp 改造（Renderer - 改造）

从空透明 div 变为认证门控组件，四个内部状态：

```mermaid
stateDiagram-v2
    [*] --> loading: 组件挂载

    loading --> welcome: 需要登录
    loading --> authenticated: 无需认证 / token 有效
    loading --> error: 网络错误

    welcome --> login: 点击"登录"按钮
    login --> welcome: 点击关闭按钮
    login --> authenticated: 登录成功
    login --> login: 登录失败 (显示错误)

    error --> loading: 点击重试

    authenticated --> [*]: 透明，不遮挡浏览器
```

#### Welcome 页面布局

```
┌─────────────────────────────────────────────────┐
│ ● ● ●                                          │  ← macOS 红绿灯
│                                                  │
│              -webkit-app-region: drag            │  ← 可拖拽区域
│                                                  │
│                                                  │
│                  ┌──────────┐                    │
│                  │  App Logo │                    │
│                  └──────────┘                    │
│                                                  │
│             欢迎使用 Bret 浏览器                  │
│                                                  │
│    Bret 将 AI 能力与网页浏览整合为一款强大的      │
│    工具。一站式操作——提问、获取建议或让            │
│    AI 帮您完成任务。                              │
│                                                  │
│           ┌──────────────────────┐               │
│           │   通过 Bret 登录      │               │  ← 主按钮
│           └──────────────────────┘               │
│                                                  │
└─────────────────────────────────────────────────┘
```

#### Login 页面布局

```
┌─────────────────────────────────────────────────┐
│ ● ● ●                                      ✕   │  ← 红绿灯 + 关闭按钮
│                                                  │
│              -webkit-app-region: drag            │
│                                                  │
│                   登录                           │
│                                                  │
│         ┌──────────────────────────┐            │
│         │  用户名                   │            │
│         └──────────────────────────┘            │
│                                                  │
│         ┌──────────────────────────┐            │
│         │  密码                     │            │
│         └──────────────────────────┘            │
│                                                  │
│         ┌──────────────────────────┐            │
│         │         登录              │            │  ← 登录按钮
│         └──────────────────────────┘            │
│                                                  │
│         ┌──────────────────────────┐            │
│         │    ⚠️ 错误信息 (如有)     │            │
│         └──────────────────────────┘            │
│                                                  │
└─────────────────────────────────────────────────┘
```

### 3. IPC 通道设计

#### 新增通道

| 通道名称 | 方向 | 类型 | 参数 | 返回值 | 说明 |
|----------|------|------|------|--------|------|
| `auth:check` | Renderer → Main | invoke | 无 | `{ state: 'authenticated' \| 'need_login' \| 'error', user?: User, reason?: string }` | 检查认证状态 |
| `auth:login` | Renderer → Main | invoke | `{ username: string, password: string }` | `{ success: boolean, error?: string, user?: User }` | 提交登录 |
| `auth:logout` | Renderer → Main | send | 无 | 无 | 登出 |
| `auth:state-changed` | Main → Renderer | send | `{ state: string, user?: User }` | 无 | 通知认证状态变化 |

#### Preload 扩展

```typescript
// electron/preload/index.ts 新增
contextBridge.exposeInMainWorld('authAPI', {
  check: () => ipcRenderer.invoke('auth:check'),
  login: (username: string, password: string) =>
    ipcRenderer.invoke('auth:login', { username, password }),
  logout: () => ipcRenderer.send('auth:logout'),
  onStateChanged: (callback: (event: any, data: any) => void) => {
    const subscription = (_event: any, ...args: any[]) => callback(_event, ...args)
    ipcRenderer.on('auth:state-changed', subscription)
    return () => ipcRenderer.removeListener('auth:state-changed', subscription)
  },
})
```

#### TypeScript 类型声明

```typescript
// src/vite-env.d.ts 新增
interface Window {
  authAPI: {
    check: () => Promise<{
      state: 'authenticated' | 'need_login' | 'error'
      user?: { id: string; username: string }
      reason?: string
    }>
    login: (username: string, password: string) => Promise<{
      success: boolean
      error?: string
      user?: { id: string; username: string }
    }>
    logout: () => void
    onStateChanged: (
      callback: (event: any, data: { state: string; user?: any }) => void
    ) => () => void
  }
}
```

## createWindow() 改造

### 当前流程 vs 改造后流程

```mermaid
graph LR
    subgraph "当前 (一步到位)"
        A1[createWindow] --> A2[BrowserWindow]
        A2 --> A3[ViewLayoutManager]
        A3 --> A4[ShellViewManager.init]
        A4 --> A5[TabManager]
        A5 --> A6[AgentExecutor]
        A6 --> A7[BackendBridge]
        A7 --> A8[loadURL host]
        A8 --> A9[createTab]
    end
```

```mermaid
graph LR
    subgraph "改造后 (两阶段)"
        B1["createWindow()"] --> B2[BrowserWindow]
        B2 --> B3[loadURL host]
        B3 --> B4["authManager.checkAuth()"]
        B4 -->|需要登录| B5[等待 auth:login]
        B4 -->|无需认证| B6["enterBrowserMode()"]
        B5 -->|登录成功| B6
        B6 --> B7[ViewLayoutManager]
        B7 --> B8[ShellViewManager.init]
        B8 --> B9[TabManager + createTab]
        B9 --> B10[AgentExecutor]
        B10 --> B11[BackendBridge]
    end
```

### 关键改造点

```typescript
// 伪代码 - createWindow() 改造后
async function createWindow() {
  // Phase 1: 仅创建窗口
  win = new BrowserWindow({ /* 同现有配置 */ })
  
  // 此时不初始化任何 Manager
  // 仅加载 HostViewApp
  win.loadURL(getRendererUrl('host'))
  
  // 初始化 AuthManager (不依赖其他 Manager)
  authManager = new AuthManager({
    backendURL: process.env.BRET_BROWSER_BACKEND_URL || 'http://127.0.0.1:8080',
  })
  
  // 注册 IPC handlers
  registerAuthIPC()
  
  // 检查认证状态
  const authResult = await authManager.checkAuth()
  if (authResult.state === 'authenticated') {
    enterBrowserMode()
  }
  // 否则等待渲染器通过 IPC 触发登录
}

function enterBrowserMode() {
  // Phase 2: 初始化完整浏览器
  viewLayoutManager = new ViewLayoutManager(win)
  shellViewManager = new ShellViewManager(win, viewLayoutManager, preload, getRendererUrl)
  shellViewManager.initialize()
  
  tabManager = new TabManager(win, viewLayoutManager, ...)
  agentExecutor = new AgentExecutor(tabManager)
  backendBridge = new BackendBridge(agentExecutor, { ... })
  
  tabManager.createTab()
  
  // 通知 HostViewApp 切换到 authenticated
  win.webContents.send('auth:state-changed', { state: 'authenticated' })
}
```

## 登出流程

```mermaid
sequenceDiagram
    participant R as HostViewApp (Renderer)
    participant M as Main Process
    participant AM as AuthManager
    participant SM as ShellViewManager
    participant TM as TabManager

    R->>M: auth:logout
    M->>AM: logout()
    AM->>AM: 清除 token 文件
    
    M->>TM: 关闭所有标签页
    TM->>TM: 移除所有 WebContentsView
    
    M->>SM: 销毁所有 Shell 视图
    SM->>SM: 移除 top/side/overlay View
    
    M->>M: 重置 Manager 引用为 null
    M->>R: auth:state-changed { state: 'welcome' }
    
    R->>R: 显示欢迎页面
```

### 关键清理步骤

```typescript
// 伪代码 - exitBrowserMode()
function exitBrowserMode() {
  // 1. 关闭所有标签页
  tabManager?.closeAllTabs()
  
  // 2. 销毁 Shell 视图
  shellViewManager?.destroy()  // 需要新增 destroy() 方法
  
  // 3. 重置引用
  tabManager = null
  shellViewManager = null
  viewLayoutManager = null
  agentExecutor = null
  backendBridge?.stop()
  backendBridge = null
  
  // 4. 通知渲染器
  win?.webContents.send('auth:state-changed', { state: 'welcome' })
}
```

## Token 生命周期

```mermaid
sequenceDiagram
    participant App as App 启动
    participant AM as AuthManager
    participant FS as 文件系统
    participant SS as safeStorage
    participant BE as Backend

    Note over App,BE: 启动时 Token 检查
    App->>AM: checkAuth()
    AM->>BE: GET /api/v1/auth/check
    BE-->>AM: { enabled: true }
    AM->>FS: 读取 auth.enc
    FS-->>AM: 加密数据
    AM->>SS: decryptString(data)
    SS-->>AM: { token, user }
    AM->>AM: 解析 JWT 检查过期时间
    AM-->>App: { state: 'authenticated', user }

    Note over App,BE: 登录时 Token 写入
    App->>AM: login(username, password)
    AM->>BE: POST /api/v1/auth/login
    BE-->>AM: { token, user }
    AM->>SS: encryptString(JSON.stringify({ token, user }))
    SS-->>AM: 加密数据
    AM->>FS: 写入 auth.enc
    AM-->>App: { success: true, user }

    Note over App,BE: 登出时 Token 清除
    App->>AM: logout()
    AM->>FS: 删除 auth.enc
```

## 需要修改的文件清单

| 文件 | 变更类型 | 说明 |
|------|---------|------|
| `electron/main/AuthManager.ts` | **新增** | 认证生命周期管理器 |
| `electron/main/index.ts` | **修改** | 两阶段启动 + IPC handlers |
| `electron/main/ShellViewManager.ts` | **修改** | 新增 `destroy()` 方法 |
| `electron/main/TabManager.ts` | **修改** | 新增 `closeAllTabs()` 方法 |
| `electron/preload/index.ts` | **修改** | 暴露 `authAPI` |
| `src/vite-env.d.ts` | **修改** | 新增 `authAPI` 类型声明 |
| `src/views/HostViewApp.tsx` | **修改** | 认证门控 + Welcome/Login UI |
| `src/App.tsx` | **修改** | 可能需要传递认证状态 |

## 安全考量

### 1. Token 安全

- **加密存储**：使用 `safeStorage` 利用操作系统级加密（非明文 JSON）
- **进程隔离**：Token 仅存在于 Main Process，不暴露给 Renderer
- **传输安全**：登录凭据通过 IPC invoke（进程内通信），不经过网络

### 2. 资源隔离

- **零预创建**：登录前不创建任何浏览器资源（Shell 视图、标签页）
- **无绕过路径**：未登录时根本不存在 TabManager 和 Shell 视图，无法通过 IPC 操作

### 3. 错误处理

- **网络异常**：后端不可达时显示友好错误页 + 重试按钮，不放行
- **Token 过期**：检测到过期自动清除，引导重新登录
- **后端 401**：后续可在请求拦截中检测，触发重新登录流程

## 边界情况处理

| 场景 | 处理方式 |
|------|---------|
| 后端 auth disabled | 完全跳过认证，直接进入浏览器 |
| 后端不可达 | 显示错误页 + 重试按钮 |
| Token 过期 | 清除本地 token，显示登录页 |
| 登录失败（密码错误） | 表单显示错误提示，不清除输入 |
| 窗口 resize 时在登录页 | HostViewApp 响应式布局，居中显示 |
| macOS 红绿灯点击 | 正常工作（最小化/最大化/关闭窗口） |
| 用户登出后再登入 | exitBrowserMode → 等待登录 → enterBrowserMode |

---

**相关文档**：
- [Electron App 架构流程图](./architecture-electron-app.md)
- [Backend 后端架构流程图](./architecture-backend.md)
- [通信交互流程图](./architecture-communication.md)
