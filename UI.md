# Bret Browser 全量 UI 改版执行清单

## 0. 设计风格与原则
1. 总体风格：冷静灰阶、低饱和、轻边框、弱阴影，避免高对比撞色和重拟物效果。
2. 颜色策略：采用语义化 Token，而不是组件内写死色值。
3. 建议沿用语义层级：
   - `bg`：页面底色（大背景）
   - `surface`：一级面板（顶栏、侧栏、卡片主容器）
   - `surfaceAlt`：二级面板/悬停底色
   - `text` / `textSecondary`：主次文本
   - `border`：统一分割线与描边
   - `primary` / `primaryHover`：主按钮与强调动作
   - `focus`：键盘焦点与输入激活态
4. 层级结构：采用“壳层 + 内容层 + 工具层”三层模型。
5. 壳层：顶部品牌栏、Tab 栏、地址栏保持独立高度，边界清晰，避免视觉黏连。
6. 内容层：以留白和卡片分组为主，不依赖大面积色块区分模块。
7. 工具层：右侧 AI 面板与主内容用 1px 边框隔开，形成稳定主次关系。
8. 圆角体系：统一中小圆角（建议 6/8/12 三档），禁止同屏出现过多圆角尺度。
9. 描边体系：以 1px 边框为主，优先用边框表达层级，少用厚阴影。
10. 阴影体系：仅在浮层、弹出面板、焦点输入使用轻阴影，避免全局漂浮感。
11. 字体策略：系统无衬线优先；字号层级控制在 `12/13/14/16/18/24/30`。
12. 图标策略：线性图标统一线宽与视觉重心，按钮图标尺寸建议 14-18px。
13. 间距节奏：采用 4px 基线网格（4/8/12/16/24/32）。
14. 交互状态：每个可点击元素必须有 `hover/active/focus-visible/disabled` 四态定义。
15. 输入框原则：默认弱对比边框，`focus-within` 时提升边框与背景对比，不用高亮外发光。
16. 动效原则：仅使用短时长过渡（150-220ms），以 `color/border/opacity` 为主，减少位移动画。
17. 信息密度：列表与聊天区优先可读性，避免过高密度导致扫描困难。
18. 一致性要求：React 页面与 `public/*.html` 内置页必须共享同一套 Token 与状态样式。
19. 落地要求：先抽 Token，再替换组件；禁止边改页面边继续新增硬编码样式。

## 1. 基线冻结与分支
2. 启动开发环境：`pnpm dev`
3. 对登录页、浏览器主界面、侧栏聊天、内置页面做现状截图留档

## 2. 设计系统先行（强烈建议优先）
1. 统一设计 Token（颜色、字体、圆角、阴影、间距、动效）
2. 清理散落的硬编码色值和尺寸常量
3. 统一入口文件：
   - `src/index.css`
   - `tailwind.config.js`
   - `src/components/AIChat/chat.css`

## 3. 登录态 UI（Host 视图）
1. 重做加载、欢迎、登录、注册四态视觉
2. 保持拖拽区与可交互区行为正确（`drag/no-drag`）
3. 修改文件：
   - `src/views/HostViewApp.tsx`
   - `src/components/Auth/LoadingScreen.tsx`
   - `src/components/Auth/WelcomeScreen.tsx`
   - `src/components/Auth/LoginForm.tsx`
   - `src/components/Auth/RegisterForm.tsx`

## 4. 顶栏 UI（Top 视图）
1. 重做标签栏（Tab）、地址栏（Omnibox）、操作按钮区
2. 保持 Tab 创建/关闭/切换和导航按钮行为不回归
3. 修改文件：
   - `src/views/TopViewApp.tsx`
   - `src/components/Browser/Header.tsx`
   - `src/components/Browser/Omnibox.tsx`

## 5. 侧栏容器与宽度拖拽（Side 视图）
1. 重做侧栏外观与拖拽手柄反馈
2. 确保开关侧栏、拖拽宽度、窗口尺寸变化都稳定
3. 修改文件：
   - `src/views/SideViewApp.tsx`
   - `src/components/Browser/Sidebar.tsx`

## 6. AI 聊天区完整改版
1. 重做消息列表、输入区、会话历史面板、工具状态展示
2. 保持消息发送、工具调用状态流、会话切换逻辑正确
3. 修改范围：
   - `src/components/AIChat/ChatUI.tsx`
   - `src/components/AIChat/*`

## 7. Overlay 浮层体系
1. 重做 Omnibox 下拉、用户菜单、脚本录制/运行浮层
2. 确保层级、遮罩、点击穿透与关闭行为正确
3. 修改文件：
   - `src/views/OverlayViewApp.tsx`
   - `src/components/Browser/OmniboxOverlay.tsx`
   - `src/components/Browser/UserMenuOverlay.tsx`
   - `src/components/Browser/ScriptRecordingOverlay.tsx`
   - `src/components/Browser/ScriptRunOverlayPanel.tsx`

## 8. 内置静态页面统一风格
1. 与主界面统一视觉语言
2. 修改文件：
   - `public/new-tab.html`
   - `public/bret-tools.html`
   - `public/bret-settings.html`
   - `public/bret-history.html`
   - `public/bret-downloads.html`
   - `public/bret-error.html`

## 9. 改布局结构时必须联动主进程
1. 若涉及 `headerHeight`、`sidebarWidth`、`overlayBounds`，必须同步改 IPC 与布局管理
2. 修改文件：
   - `electron/preload/index.ts`
   - `electron/main/ipc/layout.ipc.ts`
   - `electron/main/managers/ViewLayoutManager.ts`
   - `electron/main/managers/ShellViewManager.ts`

## 10. 回归与验收
1. 构建检查：`pnpm build`
2. 如有测试：`pnpm test`
3. 关键路径验收：
   - 登录/注册/退出
   - Tab 新建/切换/关闭
   - 地址栏导航、前进、后退、刷新
   - 侧栏开关与拖拽
   - AI 聊天发送与工具调用展示
   - Overlay 弹层显示/关闭/交互

## 附：推荐实施节奏
1. 先改 Token 与基础样式，再改各模块页面
2. 每完成一个大模块就做一次可运行验收
3. 最后再做跨模块统一细节（间距、字体、动效、边界态）
