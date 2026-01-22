# 多视图分层方案（4-View）

## 背景与问题
- 目前网页使用 WebContentsView 渲染，层级永远高于 renderer，导致 header/tooltip/omnibox 无法覆盖网页。
- 由于 agent 需要稳定控制网页，底层网页 view 不能被移动或替换为非 WebContentsView 渲染。
- 需要一种在不改变网页核心能力的前提下，实现 UI 覆盖网页的方案。

## 目标
- 保持网页 WebContentsView 作为核心交互与 agent 控制对象。
- 顶部导航、右侧侧栏、以及 tooltip/omnibox 弹层可覆盖网页显示。
- sidebar resize 交互保持顺滑，避免明显掉帧或抖动。

## 方案概览
采用 4 个 WebContentsView（或等价 View）分层：
1. **pageView（网页）**：最低层，保持现有导航与 agent 控制逻辑。
2. **topView（顶部）**：仅渲染 Header/地址栏/标签等 UI。
3. **sideView（右栏）**：渲染 AI 侧边栏与交互面板。
4. **overlayView（弹层）**：仅渲染 tooltip / omnibox suggestion / 其他全局浮层。

> 关键原则：所有 UI 都在 View 层级中完成，避免依赖 renderer 覆盖网页。

## 视图层级与职责
- 层级顺序（从下到上）：`pageView` → `topView` → `sideView` → `overlayView`
- `pageView`：内容区域，始终占据窗口可用区域减去 header 与 sidebar。
- `topView`：固定高度（headerHeight），覆盖窗口顶部。
- `sideView`：固定宽度（sidebarWidth），位于窗口右侧，覆盖网页。
- `overlayView`：不常驻交互区域，仅用于悬浮 UI；可覆盖 top + page + side。

## 交互与事件流
- Renderer 中只负责各 UI view 的 React 组件渲染。
- 主进程负责统一布局计算与 view bounds 更新。
- 关键事件：
  - Header/Sidebar 尺寸变化 → IPC → LayoutManager 更新 → applyToViews
  - Omnibox 打开/关闭 → IPC → overlayView 显示/隐藏 + bounds 更新
  - Tooltip 进入/退出 → IPC → overlayView 位置更新

## 布局与 resize 策略
- LayoutManager 维护统一 metrics：`width/height/headerHeight/sidebarWidth/sidebarOpen`。
- `pageView` bounds：`x=0, y=headerHeight, width=windowWidth-sidebarWidth, height=windowHeight-headerHeight`
- `topView` bounds：`x=0, y=0, width=windowWidth, height=headerHeight`
- `sideView` bounds：`x=windowWidth-sidebarWidth, y=0, width=sidebarWidth, height=windowHeight`
- `overlayView` bounds：
  - 常态：`0,0,windowWidth,windowHeight`（全屏透明）
  - 或按需：仅覆盖 header + suggestion 区域

## overlayView 交互策略
- 默认透明背景，防止遮挡视觉。
- 需要响应鼠标事件时开启交互；否则保持“穿透”。
- 典型场景：
  - omnibox suggestion 打开：overlayView 接管点击关闭逻辑
  - tooltip 显示：overlayView 渲染浮层，点击不阻塞下层

## sidebar resize 顺滑度评估
- 多 3 个 view 的 `setBounds` 更新不会成为瓶颈。
- 保证顺滑的策略：
  - 只有在尺寸变化时更新 bounds
  - resize 操作中使用轻微节流（如 requestAnimationFrame 或 16ms 级别）
  - overlayView 避免在拖拽时频繁做复杂布局

## IPC 与模块拆分建议
- 新增 IPC:
  - `shell:layout:update`：包含 header/side/overlay 状态
  - `shell:overlay:show/hide/update`：控制 overlayView
- 新增 Manager：
  - `OverlayViewManager`：负责 overlayView 生命周期、显示逻辑、位置
- Renderer 拆分：
  - `TopViewApp`：仅渲染 Header
  - `SideViewApp`：仅渲染 Sidebar
  - `OverlayViewApp`：仅渲染浮层

## 风险与备选
- 风险：多 view 增加 IPC 复杂度与状态同步成本。
- 风险：透明 view 点击穿透处理需谨慎，避免输入阻塞。
- 备选方案：
  - 使用 `<webview>` 替代 pageView（风险更高，不建议）
  - 将 overlayView 改为单独 BrowserWindow（实现更重）

## 实施计划（建议）
1. **结构拆分**
   - 新建 top/side/overlay 的入口渲染文件
   - 主窗口加载多个 view，并保持固定顺序
2. **LayoutManager 扩展**
   - 增加多 view bounds 计算
   - 统一在 `refreshLayout` 中更新所有 view
3. **OverlayViewManager**
   - 管理 overlay 生命周期
   - 定义 show/hide/update IPC
4. **UI 接入**
   - Header/Sidebar 挪至各自 view
   - Omnibox/tooltip 进入 overlayView
5. **交互回归**
   - sidebar resize 顺滑度验证
   - omnibox / tooltip 覆盖验证
   - agent 操作网页验证

