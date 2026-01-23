# Bret Browser

<p align="center">
  <img src="public/icon.png" width="128" height="128" alt="Bret Browser">
</p>

<p align="center">
  <strong>AI 驱动的智能浏览器</strong>
</p>

<p align="center">
  简体中文 | <a href="./README.md">English</a>
</p>

---

## 概述

Bret Browser 是一款基于 Electron 构建的极简 Chrome 风格浏览器，集成了 AI 代理聊天面板（类似 ChatGPT Atlas）。AI 代理可以直接控制当前网页 —— 导航、点击、输入、提取内容 —— 将浏览器变成 AI 驱动自动化的"远程控制浏览器"。

## 特性

- 🌐 **Chrome 风格外壳** — 熟悉的标签页浏览体验
- 🤖 **AI 代理面板** — 右侧聊天界面与 AI 交互
- 🎯 **网页控制** — 代理可导航、点击、输入、滚动、读取 DOM
- 📸 **截图捕获** — 为 AI 操作提供视觉依据
- 🔒 **安全优先** — 上下文隔离、沙箱视图、严格 IPC 白名单
- ⚡ **现代技术栈** — Electron 39 + React 18 + TypeScript + Vite

## 架构

```
用户交互 (渲染进程 - SideView)
        ↓
编排器 (渲染进程服务) - "大脑"
  ├── 管理步骤、预算和重试
  └── 通过 IPC 发送指令
        ↓
主进程 (Electron) - "身体"
  ├── ShellViewManager (管理 Host, Top, Side, Overlay 视图)
  ├── AgentExecutor (代理运行时门面)
  │     ├── agent-runtime/ (EventBus, Watchdogs, ToolDispatchers)
  │     └── 直接 DOM 注入 (通过 executeJavaScript)
  ├── TabManager (标签页生命周期与状态)
  └── ViewLayoutManager (定位 WebContentsViews)
        ↓
WebContentsView (活动标签页内容)
```

**核心设计理念：** 编排逻辑（步骤、预算）位于渲染进程 (`Orchestrator`)，充当"远程控制器"。主进程提供健壮的 `agent-runtime` 以安全执行原子操作。

## 快速开始

### 环境要求

- Node.js >= 18
- pnpm >= 8

### 安装

```bash
# 克隆仓库
git clone https://github.com/user/bret-browser.git
cd bret-browser

# 安装依赖
pnpm install
```

### 开发

```bash
# 启动开发服务器
pnpm dev
```

### 构建

```bash
# 生产环境构建
pnpm build
```

## 项目结构

```
bret-browser/
├── electron/
│   ├── main/
│   │   ├── index.ts           # 主进程入口
│   │   ├── ShellViewManager.ts # 多视图架构管理器
│   │   ├── AgentExecutor.ts   # 代理运行时入口
│   │   ├── agent-runtime/     # 核心代理逻辑 (watchdogs, dispatchers)
│   │   ├── TabManager.ts      # 标签页生命周期管理
│   │   └── ViewLayoutManager.ts # 视图定位
│   └── preload/
│       └── index.ts           # 预加载脚本 (IPC 桥接)
├── src/
│   ├── views/                 # Electron 视图入口点
│   │   ├── HostViewApp.tsx
│   │   ├── TopViewApp.tsx
│   │   ├── SideViewApp.tsx
│   │   └── OverlayViewApp.tsx
│   ├── services/              # 业务逻辑
│   │   ├── Orchestrator.ts    # 代理执行循环与状态
│   │   └── AgentService.ts    # AI 后端接口
│   ├── components/            # React 组件
│   └── App.tsx
├── docs/
│   ├── architecture.md        # 系统设计
└── public/
```

## 代理执行器 API

浏览器通过 `Orchestrator` 暴露了一套标准化的内部工具箱：

| 工具名称 | 描述 |
|----------|------|
| `elementAction` | 与元素交互 (点击, 输入, 滚动, 聚焦) |
| `navigate` | 导航控制 (跳转, 后退, 前进, 刷新) |
| `readPage` | 将页面内容提炼为结构化数据 (IDs, 文本, 可交互元素) |
| `tabsManage` | 创建, 关闭, 切换标签页 |
| `capturePage` | 捕获截图以提供视觉依据 |

## IPC 协议

### 渲染进程 → 主进程

| 频道 | 负载 | 描述 |
|------|------|------|
| `shell:layout:update` | `{ sidebarWidth, toolbarHeight }` | 更新布局指标 |
| `shell:tabs:create` | `url?` | 创建新标签页 |
| `shell:tabs:switch` | `{ id }` | 切换活动标签页 |
| `shell:tabs:close` | `{ id }` | 关闭标签页 |
| `shell:navigate` | `{ id, url }` | 导航标签页到 URL |

### 主进程 → 渲染进程

| 频道 | 负载 | 描述 |
|------|------|------|
| `shell:tabs:created` | `{ id, title, url }` | 标签页创建事件 |
| `shell:tabs:updated` | `{ id, change }` | 标签页状态变更 |

## 语言
所有文案使用中文

## 路线图

- [x] 浏览器外壳：标签页、地址栏、导航
- [x] 侧边面板：聊天 UI、按标签页的会话状态
- [x] 代理 MVP：读取 DOM + 点击/输入 + 确认机制
- [x] Phase 0（P0）：稳定执行闭环
  - readPage DOM 蒸馏：elements + tagged markdown，ID-only 交互
  - Orchestrator 状态机：重试/预算/确认，ActionResult 结构化
- [x] Phase 1（P1）：工具补齐与控制增强
  - 导航/标签/键盘/表单等工具补齐
  - 事件驱动执行 + watchdog 统一错误语义与超时
  - Planner 结构化输出（仅提议，不直接调用）
- [x] Phase 2（P2）：可视化与复杂场景
  - 视觉辅助：截图/坐标/高亮，跨 frame 处理
  - 更强恢复策略与复杂交互
  - 多代理编排 & 知识工作区

## 安全性

- `contextIsolation: true` — 渲染进程无法访问 Node.js
- `nodeIntegration: false` — 网页内容无 Node 权限
- `sandbox: true` — WebContentsViews 在沙箱中运行
- 严格的 IPC 白名单与模式验证
- LLM 密钥仅保存在主进程

## 技术栈

| 层级 | 技术 |
|------|------|
| 框架 | Electron 39 |
| UI | React 18 + TypeScript |
| 构建工具 | Vite 5 |
| 样式 | Tailwind CSS |
| 包管理器 | pnpm |
| 测试 | Vitest + Playwright |

## 许可证

[MIT](./LICENSE)

---

<p align="center">
  为 AI 原生浏览时代而构建 ❤️
</p>
