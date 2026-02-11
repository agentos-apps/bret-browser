import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const require = createRequire(import.meta.url)
const __dirname = path.dirname(fileURLToPath(import.meta.url))

// 应用根目录
process.env.APP_ROOT = path.join(__dirname, '../..')

// 主进程和渲染进程的输出目录
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron')
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')

// Vite 开发服务器 URL
export const VITE_DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL

// 静态资源目录
export const VITE_PUBLIC = VITE_DEV_SERVER_URL
  ? path.join(process.env.APP_ROOT, 'public')
  : RENDERER_DIST

// Preload 脚本路径
export const PRELOAD_PATH = path.join(__dirname, '../preload/index.mjs')

// 主 HTML 文件路径
export const INDEX_HTML_PATH = path.join(RENDERER_DIST, 'index.html')
