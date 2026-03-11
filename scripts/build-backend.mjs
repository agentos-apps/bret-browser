import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, '..')
const backendRoot = path.join(projectRoot, 'backend')
const backendDist = path.join(backendRoot, 'dist')

fs.mkdirSync(backendDist, { recursive: true })

const executableName = process.platform === 'win32' ? 'bret.exe' : 'bret'
const outputPath = path.join(backendDist, executableName)

const result = spawnSync('go', ['build', '-o', outputPath, 'main.go'], {
  cwd: backendRoot,
  stdio: 'inherit',
  env: process.env,
})

if (result.status !== 0) {
  process.exit(result.status ?? 1)
}
