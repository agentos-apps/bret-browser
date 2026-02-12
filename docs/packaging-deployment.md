# Bret Browser 打包与部署方案（面向用户）

## 1. 目标

从用户角度，安装后应满足：

- 双击安装包即可使用（无需手动启动 backend）
- macOS 和 Windows 都有可安装产物
- 首次启动流程清晰（登录/配置 API Key）
- 升级可控（手动检查更新或自动更新）

## 2. 当前现状（基于仓库配置）

- Electron 已配置 `electron-builder`，支持：
  - macOS: `dmg`、`zip`
  - Windows: `nsis`（x64）
- 但客户端当前默认依赖 `http://127.0.0.1:8080`
- Electron 主进程不会自动拉起 backend
- 结果是：普通用户即使安装成功，也可能因为本地没有启动 backend 而无法正常使用

## 3. 推荐交付架构

推荐采用“客户端内置 backend”：

1. backend 编译为各平台独立二进制（mac / win）
2. 打包时将 backend 放入 Electron 安装包（`extraResources`）
3. Electron 启动时自动拉起 backend
4. 客户端通过动态地址连接 backend（优先动态端口，不写死 8080）
5. 关闭应用时优雅停止 backend 子进程

这样用户只需安装一个应用，不需要理解“前后端分离”。

## 4. 平台支持结论

### 是否支持 mac + Windows 打包？

支持“配置层面”的双平台打包，但目前建议按以下方式发布：

- 在 macOS runner 构建 mac 安装包
- 在 Windows runner 构建 Windows 安装包
- 不建议在单一系统内做跨平台最终发布产物

## 5. 构建与发布流程（建议）

### 5.1 构建矩阵

- macOS:
  - 产物：`*.dmg`（主安装包）、`*.zip`（更新/分发）
- Windows:
  - 产物：`*.exe`（NSIS 安装器）

### 5.2 发布产物

每个版本建议至少包含：

- mac: 安装包 + 对应 `latest-mac.yml`
- win: 安装包 + 对应 `latest.yml`
- 校验信息（可选：sha256）

### 5.3 发布渠道

- 内网制品库 / 对象存储 / HTTP 静态站点均可
- `electron-updater` 所需元数据与安装包必须同版本同步发布

## 6. 代码改造清单（最小闭环）

### 6.1 主进程：管理 backend 子进程

- 新增 `BackendProcessManager`（建议放在 `electron/main/managers/`）
- 职责：
  - 启动 backend
  - 健康检查（`GET /health`）
  - 失败重试与错误日志
  - 应用退出时关闭子进程

### 6.2 后端地址：改为运行时注入

当前前端读取 `VITE_BROWSER_BACKEND_URL`（构建时变量），建议改为：

- 主进程确定 backend 实际地址（如 `http://127.0.0.1:{port}`）
- 通过 preload/IPC 暴露给 renderer
- `AgentService` 与 `AuthManager` 统一读取运行时地址

避免写死 `8080` 导致端口冲突。

### 6.3 打包配置：携带 backend 二进制

在 `electron-builder` 配置中补充 `extraResources`，按平台打包对应 backend 可执行文件，例如：

- mac: `backend/bin/browserwing-macos-*`
- win: `backend/bin/browserwing-windows-x64.exe`

### 6.4 安全与配置

- 不要将开发环境密钥写入发布包
- `backend/config.toml` 只保留安全默认值
- 首次启动引导用户配置 LLM API Key / 账号

## 7. 8080 端口策略建议

不建议线上固定 8080，建议：

1. 默认随机可用端口（或先探测 8080，不可用则回退随机端口）
2. 启动后将实际端口回传到 renderer
3. 日志中记录最终监听地址，便于排障

## 8. 用户安装体验建议

首次安装后流程：

1. 打开应用
2. 应用内部自动启动 backend（用户无感）
3. 若未配置 API Key，显示引导页
4. 完成配置后进入主界面

错误兜底（必须可见）：

- backend 启动失败：展示可读错误 + “重试”按钮
- 端口占用：自动切换端口，不要求用户手工处理
- 健康检查失败：提示日志路径与诊断信息

## 9. 发布前检查清单

- [ ] macOS 安装、启动、聊天链路可用
- [ ] Windows 安装、启动、聊天链路可用
- [ ] 首次启动无需命令行操作
- [ ] backend 异常时前端有可读提示
- [ ] 自动更新检查流程可用（如启用）
- [ ] 配置文件中无测试密钥/默认弱口令

## 10. 里程碑建议

### P0（必须）

- 内置 backend + 自动拉起 + 运行时地址注入
- 双平台安装包稳定可用

### P1（推荐）

- CI 自动构建与发布
- 完整安装后自检（health、登录、一次会话）

### P2（优化）

- 灰度更新与回滚策略
- 崩溃自动恢复与诊断上报
