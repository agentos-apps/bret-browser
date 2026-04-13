# Bret Browser 0.1.0 打包与发布说明

## 目标

本文档只描述当前仓库已经具备的桌面端打包链路：

- 本地可以生成 macOS / Windows 安装产物
- CI 可以重复执行验证与构建
- macOS 构建支持签名，并可按环境变量开启 notarization
- 构建产物统一输出到 `build/release/<version>/`

不包含的内容：

- 旧版 Go backend 打包链路
- `backend/dist` 二进制注入
- 安装后自动 smoke test
- 灰度更新 / 回滚

## 当前构建命令

### 本地验证

```bash
pnpm pretest
pnpm test:electron
```

说明：

- `pnpm pretest`：验证 renderer、main、preload 的生产构建
- `pnpm test:electron`：执行 Electron 相关测试

### 本地构建

```bash
pnpm build:dir
pnpm build:mac:zip
pnpm build:mac:dmg
pnpm build:win
```

说明：

- `build:dir`：生成未封装 app 目录，适合本地 smoke test
- `build:mac:zip`：生成 macOS zip 包
- `build:mac:dmg`：生成 macOS dmg 安装镜像
- `build:win`：生成 Windows NSIS 安装器

### 正式发布

```bash
pnpm release:mac:zip
pnpm release:mac:dmg
pnpm release:win
```

说明：

- `release:*` 会执行 `electron-builder --publish always`
- 发布源由 `electron-builder.config.cjs` 按环境变量自动选择
- 优先级：`BRET_UPDATE_BASE_URL` > GitHub Releases

## 版本约定

- 桌面端版本号以根目录 `package.json` 为唯一来源
- 当前版本为 `0.1.0`
- 产物目录按版本分组输出到 `build/release/<version>/`

## 产物结构

默认输出目录：

```text
build/release/<version>/
```

macOS 典型产物：

- `Bret_<version>.zip`
- `Bret_<version>.zip.blockmap`
- `Bret_<version>.dmg`
- `Bret_<version>.dmg.blockmap`
- `builder-debug.yml`
- `mac-arm64/` 未封装应用目录

Windows 典型产物：

- `Bret_<version>.exe`
- 对应的 blockmap / builder 元数据文件

## 更新源配置

### 方案 A：GitHub Releases

适用场景：

- 使用 GitHub Actions 发布
- 安装包和更新元数据托管在 GitHub Releases

触发条件：

- CI 环境存在 `GITHUB_REPOSITORY`
- 未设置 `BRET_UPDATE_BASE_URL`

常用命令：

- `pnpm release:mac:zip`
- `pnpm release:mac:dmg`
- `pnpm release:win`

### 方案 B：静态更新源

适用场景：

- 使用对象存储 / CDN / Nginx 静态目录
- 通过 `generic` provider 提供更新

必须设置：

- `BRET_UPDATE_BASE_URL=https://your-static-host/releases/0.1.0/`

要求：

- `latest*.yml` 和安装包必须位于同一静态目录
- URL 必须直接指向静态文件根目录，不能指向网页型 release 页面

## 签名与 notarization

macOS 正式发布时需要以下环境变量：

- `CSC_LINK`
- `CSC_KEY_PASSWORD`
- `APPLE_API_KEY`
- `APPLE_API_KEY_ID`
- `APPLE_API_ISSUER`

说明：

- 签名配置已经写入 `electron-builder.config.cjs`
- notarization 由 `BRET_ENABLE_NOTARIZE=1` 控制
- entitlements 文件位于 `build/entitlements.mac.plist`

Windows 正式发布建议设置：

- `WIN_CSC_LINK`
- `WIN_CSC_KEY_PASSWORD`

## CI 流程

仓库内已有 GitHub Actions 工作流：

- 路径：`.github/workflows/release.yml`
- 触发方式：
  - 推送 tag：`v*`
  - 手动触发：`workflow_dispatch`

包含三个任务：

1. `validate`
   - `pnpm pretest`
   - `pnpm test:electron`

2. `build-mac`
   - 安装 Node / pnpm
   - 手动触发时执行 `pnpm build:mac:zip`
   - tag 发布时执行 `pnpm release:mac:zip`
   - 非 tag 构建上传 `build/release/**` 目录中的产物

3. `build-win`
   - 安装 Node / pnpm
   - 手动触发时执行 `pnpm build:win`
   - tag 发布时执行 `pnpm release:win`
   - 非 tag 构建上传 `build/release/**` 目录中的产物

## 提测建议

建议先不要直接依赖自动更新，先把安装包作为测试产物分发：

1. CI 产出 zip / dmg / exe / yml
2. 上传到内部制品库或对象存储
3. QA 直接下载安装验证

## 提测检查清单

- [ ] `pnpm pretest` 通过
- [ ] `pnpm test:electron` 通过
- [ ] `pnpm build:mac:zip` 通过
- [ ] `pnpm build:mac:dmg` 通过
- [ ] `pnpm build:win` 通过
- [ ] macOS 安装包可以正常打开应用
- [ ] 主浏览器界面、侧边助手、内部页面可正常使用
- [ ] AgentOS 连接状态可见，工具调用链路可用
- [ ] 未配置发布凭据时，本地构建不会误触发发布

## 下一步建议

如果要继续推进正式发布，下一轮优先级建议如下：

1. 增加安装后 smoke test
2. 增加 DMG notarization 完成后的 stapler 校验
3. 增加 Windows 签名和安装验证
4. 明确自动更新元数据的发布与验证流程
