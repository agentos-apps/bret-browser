# Bret Browser 1.0.0 提测打包与部署

## 目标

本方案只解决 `1.0.0` 提测所需的最小闭环：

- 本地可以稳定生成可验证产物
- CI 可以重复构建 macOS / Windows 安装包
- Electron 安装包内置 backend
- backend 与桌面端版本号一致
- 提测时有明确的检查清单

不在本轮内解决的内容：

- 灰度更新 / 回滚

## 当前构建命令

### 本地验证

```bash
pnpm pretest
pnpm build:backend
pnpm build:dir
```

说明：

- `pnpm pretest`：验证 renderer / main / preload 基础构建
- `pnpm build:backend`：编译内置 Go backend，并注入版本信息
- `pnpm build:dir`：生成未封装 app 目录，适合本地 smoke test

### 提测产物

```bash
pnpm build:mac:zip
pnpm build:mac:dmg
pnpm build:win
```

说明：

- `build:mac:zip` 作为 mac 提测主产物，稳定性优先
- `build:mac:dmg` 单独执行，避免 DMG 失败阻断全部打包
- `build:win` 产出 NSIS 安装器

### 正式发布

```bash
pnpm release:mac:zip
pnpm release:mac:dmg
pnpm release:win
```

说明：

- `release:*` 会执行 `electron-builder --publish always`
- 发布源由 `electron-builder.config.cjs` 按环境变量自动选择
- 优先级：`BRET_UPDATE_BASE_URL` > GitHub Release

## 版本约定

- 桌面端版本号以根目录 `package.json` 为唯一来源
- backend 构建脚本会把以下信息注入可执行文件：
  - `Version`
  - `BuildTime`
  - `GoVersion`

验证方法：

```bash
./backend/dist/bret --version
```

Windows:

```powershell
.\backend\dist\bret.exe --version
```

## 产物结构

默认输出目录：

```text
release/<version>/
```

关键文件：

- mac zip：`Bret 浏览器_<version>.zip`
- mac dmg：`Bret 浏览器_<version>.dmg`
- win nsis：`Bret 浏览器_<version>.exe`
- 更新元数据：`latest-mac.yml` / `latest.yml`

应用内部应包含：

- `Contents/Resources/backend/bret`
- `resources/backend/bret.exe`

## 更新源配置

### 方案 A：GitHub Releases

适用场景：

- 使用 GitHub Actions 发布
- 安装包和更新元数据都托管在 GitHub Releases

触发条件：

- CI 环境存在 `GITHUB_REPOSITORY`
- 未设置 `BRET_UPDATE_BASE_URL`

产物上传方式：

- `pnpm release:mac:zip`
- `pnpm release:win`

### 方案 B：静态更新源

适用场景：

- 使用对象存储 / CDN / Nginx 静态目录
- 需要通过 `generic` provider 提供更新

必须设置：

- `BRET_UPDATE_BASE_URL=https://your-static-host/releases/1.0.0/`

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
- 启用条件由 `BRET_ENABLE_NOTARIZE=1` 控制
- entitlements 文件位于 `build/entitlements.mac.plist`

Windows 正式发布建议设置：

- `WIN_CSC_LINK`
- `WIN_CSC_KEY_PASSWORD`

## CI 流程

仓库内提供了一版 GitHub Actions 工作流：

- 路径：`.github/workflows/release.yml`
- 触发方式：
  - 推送 tag：`v*`
  - 手动触发：`workflow_dispatch`

包含三类任务：

1. `validate`
   - `pnpm pretest`
   - `go test ./...`

2. `build-mac`
   - 安装 Node / pnpm / Go
   - 手动触发时执行 `pnpm build:mac:zip`
   - tag 发布时执行 `pnpm release:mac:zip`
   - tag 发布时自动使用签名 / notarization 环境变量

3. `build-win`
   - 安装 Node / pnpm / Go
   - 手动触发时执行 `pnpm build:win`
   - tag 发布时执行 `pnpm release:win`
   - 非 tag 构建上传 `release/<version>` 目录中的产物

## 部署建议

### 提测阶段

建议先不要直接依赖应用内自动更新，先把安装包作为测试产物分发：

1. CI 产出 zip / exe / yml
2. 上传到内部制品库或对象存储
3. QA 直接下载安装验证

### 正式发布前

当前已具备脚手架，正式发布前只需要补齐真实凭据和分发地址：

1. 配置 GitHub Release 或静态更新源
2. 配置 macOS 签名与 notarization 凭据
3. 配置 Windows 签名凭据
4. 完成安装后 smoke test

更新源要求：

- `latest*.yml` 与对应安装包必须同路径、同版本发布
- `generic` provider 需要指向静态文件根目录，不能指向网页型 release 页面

建议目标：

- S3 / OSS / Cloudflare R2 / Nginx 静态目录
- 或 GitHub Releases

## 提测检查清单

- [ ] `pnpm pretest` 通过
- [ ] `pnpm build:backend` 通过
- [ ] `pnpm build:mac:zip` 通过
- [ ] `pnpm build:win` 通过
- [ ] 安装包内存在内置 backend 可执行文件
- [ ] backend `--version` 与桌面端版本一致
- [ ] 首次启动可以自动拉起 backend
- [ ] 聊天链路和浏览器工具调用可用
- [ ] 未配置 API Key / 登录态异常时有可读提示

## 下一步建议

如果要把提测包推进到正式发布，下一轮优先级建议如下：

1. 修复 `electron-updater` 发布源为静态文件地址
2. 增加安装后 smoke test
3. 增加 DMG 与 notarization 成功后的 stapler 校验
4. 增加 Windows 签名与静默安装验证
