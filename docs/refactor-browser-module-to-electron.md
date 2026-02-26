# Bret Browser - Browser 模块仅保留 Electron 模式实施方案

## 1. 目标

browser 模块统一为 **Electron Browser 单引擎**。

1. `/api/v1/browser/*` 继续可用。
2. browser 主链路不再提供 `rod` 运行模式。
3. 不再通过 `browser.engine` 进行引擎切换。
4. 录制、回放、多实例接口继续对外保持兼容语义（内部由 Electron 实现）。

## 2. 现状结论

当前工程已经具备可用的 Electron 执行链路：

1. 后端通过 `/api/v1/tools/register`、`/api/v1/tools/execute` 与 Electron 通信。
2. Electron 侧已具备 `navigate/click/input/evaluate/snapshot/tabs` 等工具能力。
3. browser 模块已新增 `ElectronEngine` 并完成主要 API 委托。

因此，本次改造重点是：**删除 rod 模式入口与配置开关，固定使用 ElectronEngine**。

## 3. 目标架构（单引擎）

### 3.1 模块关系

1. `browser.Manager`：对外 API 门面，统一委托 `ElectronEngine`。
2. `ElectronEngine`：唯一执行引擎，负责生命周期、页面控制、录制、回放、实例管理。
3. `BretBrowserTools + CallbackRegistry`：唯一后端到 Electron 的执行通道。

### 3.2 配置约束

`browser` 配置仅保留 Electron 相关参数：

1. `electron_tool_timeout_ms`
2. `electron_retry`
3. `locator_retry_max`
4. `locator_snapshot_retry`
5. `locator_enable_xpath_fallback`

不再支持：

1. `browser.engine`
2. `rod` 模式回滚开关

## 4. 实施项

### A. 代码层清理

1. 删除 `RodEngine` 相关实现文件。
2. `newBrowserEngine()` 固定返回 `ElectronEngine`。
3. 删除 `BrowserEngineRod` 常量与 `rod/electron` 分支选择逻辑。
4. 删除 `config.Browser.Engine` 字段及默认值逻辑。

### B. 兼容层要求

1. `Manager` 对外方法签名保持不变，避免影响 API/SDK 调用方。
2. `IsRecording/GetRecordingInfo/GetCurrentPageCookies` 统一走 Electron 结果。
3. 多实例接口保留，Electron 下按“默认实例 + 标签页”语义实现兼容。

### C. 录制与回放

1. 录制继续使用页面脚本注入 + 轮询桥接。
2. 回放动作统一映射到 Electron tools。
3. 元素定位采用 `ref -> css/xpath fallback`，失败时刷新 snapshot 重试。
4. 执行日志必须输出定位策略与失败上下文，便于排障。

## 5. 验收标准

在仅 Electron 模式下，以下接口可用：

1. `/api/v1/browser/start`
2. `/api/v1/browser/stop`
3. `/api/v1/browser/status`
4. `/api/v1/browser/open`
5. `/api/v1/browser/record/start`
6. `/api/v1/browser/record/stop`
7. `/api/v1/browser/play`
8. `/api/v1/browser/instances/*`

并满足：

1. 不存在 `rod` 模式配置入口。
2. 不存在 `browser.engine=rod` 回滚路径。
3. 关键回放脚本在 Electron 下可执行并返回兼容结果结构。

## 6. 发布与回归建议

1. 发布前执行 browser API 回归测试（生命周期/录制/回放/实例管理）。
2. 增加至少 1 条录制脚本的端到端回放检查。
3. 重点观察：定位重试次数、回放失败率、下载记录完整性。
