import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { spawn, type ChildProcess } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import electron from 'vite-plugin-electron/simple'
import pkg from './package.json'

const require = createRequire(import.meta.url)
const electronBinaryPath = require('electron') as string
const electronAppPath = path.resolve(electronBinaryPath, '../../..')
const devAppRoot = path.resolve('.cache/dev-app')
const devAppPath = path.join(devAppRoot, 'Bret.app')
const devAppExecutablePath = path.join(devAppPath, 'Contents/MacOS/Bret')
const DEV_RESTART_MESSAGE = 'bret-browser:dev-restart'
const DEV_ELECTRON_ENTRY = '.'
const DEV_ELECTRON_ARGS = [DEV_ELECTRON_ENTRY, '--no-sandbox']
const DEV_RESTART_TIMEOUT_MS = 5000

let electronProcess: ChildProcess | null = null
let electronRestartInFlight: Promise<void> | null = null
let electronRestartQueued = false
let electronExitHookRegistered = false

function replacePlistValue(plist: string, key: string, value: string) {
  const pattern = new RegExp(`(<key>${key}</key>\\s*<string>)([^<]+)(</string>)`)
  return plist.replace(pattern, `$1${value}$3`)
}

function ensureMacDevAppBundle() {
  if (process.platform !== 'darwin') return electronBinaryPath

  const sourceStat = statSync(electronAppPath)
  const iconPath = path.resolve('build/icon.icns')
  const iconStamp = existsSync(iconPath) ? statSync(iconPath).mtimeMs : 0
  const plistPath = path.join(devAppPath, 'Contents/Info.plist')
  const executablePath = path.join(devAppPath, 'Contents/MacOS/Bret')

  const needsRefresh = !existsSync(devAppPath)
    || !existsSync(plistPath)
    || !existsSync(executablePath)
    || statSync(devAppPath).mtimeMs < sourceStat.mtimeMs
    || (iconStamp > 0 && statSync(devAppPath).mtimeMs < iconStamp)

  if (!needsRefresh) return executablePath

  rmSync(devAppPath, { recursive: true, force: true })
  mkdirSync(devAppRoot, { recursive: true })
  cpSync(electronAppPath, devAppPath, { recursive: true })

  const macOsDir = path.join(devAppPath, 'Contents/MacOS')
  const originalExecutablePath = path.join(macOsDir, 'Electron')
  cpSync(originalExecutablePath, executablePath)
  rmSync(originalExecutablePath, { force: true })

  const resourcesDir = path.join(devAppPath, 'Contents/Resources')
  const devIconPath = path.join(resourcesDir, 'bret.icns')
  if (existsSync(iconPath)) {
    cpSync(iconPath, devIconPath)
  }

  let plist = readFileSync(plistPath, 'utf8')
  plist = replacePlistValue(plist, 'CFBundleDisplayName', 'Bret')
  plist = replacePlistValue(plist, 'CFBundleExecutable', 'Bret')
  plist = replacePlistValue(plist, 'CFBundleIconFile', 'bret.icns')
  plist = replacePlistValue(plist, 'CFBundleIdentifier', 'com.bret.browser.dev')
  plist = replacePlistValue(plist, 'CFBundleName', 'Bret')
  writeFileSync(plistPath, plist)

  return executablePath
}

function spawnElectronProcess() {
  const child = spawn(ensureMacDevAppBundle(), DEV_ELECTRON_ARGS, {
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    env: process.env,
  })

  child.once('exit', (code, signal) => {
    if (electronProcess?.pid === child.pid) {
      electronProcess = null
    }
    if (code !== 0 && signal !== 'SIGTERM' && signal !== 'SIGINT') {
      console.error(`[dev] Electron 退出异常: code=${code ?? 'null'} signal=${signal ?? 'null'}`)
    }
  })

  if (!electronExitHookRegistered) {
    electronExitHookRegistered = true
    process.once('exit', () => {
      if (!electronProcess || electronProcess.killed) return
      electronProcess.kill('SIGTERM')
    })
  }

  electronProcess = child
}

function waitForChildExit(child: ChildProcess, timeoutMs: number) {
  return new Promise<void>((resolve) => {
    let settled = false
    let timer: NodeJS.Timeout | null = setTimeout(() => {
      if (settled) return
      settled = true
      resolve()
    }, timeoutMs)

    child.once('exit', () => {
      if (settled) return
      settled = true
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      resolve()
    })
  })
}

async function stopElectronProcessGracefully() {
  const child = electronProcess
  if (!child) return

  const exited = waitForChildExit(child, DEV_RESTART_TIMEOUT_MS)
  try {
    child.send?.(DEV_RESTART_MESSAGE)
  } catch {
    child.kill('SIGTERM')
  }

  await exited

  if (electronProcess?.pid === child.pid) {
    electronProcess.kill('SIGTERM')
    await waitForChildExit(child, 1000)
  }
}

async function restartElectronProcess() {
  if (electronRestartInFlight) {
    electronRestartQueued = true
    return electronRestartInFlight
  }

  electronRestartInFlight = (async () => {
    if (!electronProcess) {
      spawnElectronProcess()
      return
    }

    await stopElectronProcessGracefully()
    spawnElectronProcess()
  })()

  try {
    await electronRestartInFlight
  } finally {
    electronRestartInFlight = null
    if (electronRestartQueued) {
      electronRestartQueued = false
      await restartElectronProcess()
    }
  }
}

// https://vitejs.dev/config/
export default defineConfig(({ command }) => {
  rmSync('dist-electron', { recursive: true, force: true })

  const isServe = command === 'serve'
  const isBuild = command === 'build'
  const sourcemap = isServe || !!process.env.VSCODE_DEBUG

  return {
    base: './',
    resolve: {
      alias: {
        '@': path.join(__dirname, 'src')
      },
    },
    plugins: [
      react(),
      electron({
        main: {
          // Shortcut of `build.lib.entry`
          entry: 'electron/main/index.ts',
          async onstart(args) {
            if (process.env.VSCODE_DEBUG) {
              console.log(/* For `.vscode/.debug.script.mjs` */'[startup] Electron App')
            } else {
              await restartElectronProcess()
            }
          },
          vite: {
            build: {
              sourcemap,
              minify: isBuild,
              outDir: 'dist-electron/main',
              rollupOptions: {
                external: Object.keys('dependencies' in pkg ? pkg.dependencies : {}),
              },
            },
          },
        },
        preload: {
          // Shortcut of `build.rollupOptions.input`.
          // Preload scripts may contain Web assets, so use the `build.rollupOptions.input` instead `build.lib.entry`.
          input: 'electron/preload/index.ts',
          vite: {
            build: {
              sourcemap: sourcemap ? 'inline' : undefined, // #332
              minify: isBuild,
              outDir: 'dist-electron/preload',
              rollupOptions: {
                external: Object.keys('dependencies' in pkg ? pkg.dependencies : {}),
              },
            },
          },
        },
        // Ployfill the Electron and Node.js API for Renderer process.
        // If you want use Node.js in Renderer process, the `nodeIntegration` needs to be enabled in the Main process.
        // See 👉 https://github.com/electron-vite/vite-plugin-electron-renderer
        renderer: {},
      }),
    ],
    build: {
      rollupOptions: {
        input: {
          app: path.resolve(__dirname, 'index.html'),
          'bret-agent': path.resolve(__dirname, 'bret-agent.html'),
          'bret-settings': path.resolve(__dirname, 'bret-settings.html'),
        },
        output: {
          entryFileNames: (chunkInfo) => chunkInfo.name === 'bret-agent'
            ? 'assets/bret-agent.js'
            : 'assets/[name]-[hash].js',
        },
      },
    },
    server: process.env.VSCODE_DEBUG && (() => {
      const url = new URL(pkg.debug.env.VITE_DEV_SERVER_URL)
      return {
        host: url.hostname,
        port: 3000,
      }
    })(),
    clearScreen: false,
  }
})
