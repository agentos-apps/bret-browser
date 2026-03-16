import { app } from 'electron'
import os from 'node:os'
import { getAppBootstrap } from './bootstrap/AppBootstrap'

// Disable GPU Acceleration for Windows 7
if (os.release().startsWith('6.1')) app.disableHardwareAcceleration()

// 明确设置应用名，避免 macOS 开发环境菜单首项回退为 Electron
// 必须在 app.ready() 之前调用
app.setName('Bret')

// Set application name for Windows 10+ notifications
if (process.platform === 'win32') app.setAppUserModelId(app.getName())

if (!app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}

const bootstrap = getAppBootstrap()

app.whenReady().then(async () => {
  try {
    await bootstrap.start()
  } catch {
    // 启动失败时 AppBootstrap 已负责提示并退出
  }
})
