import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, '..')
const backendRoot = path.join(projectRoot, 'backend')
const backendDist = path.join(backendRoot, 'dist')
const buildCacheRoot = path.join(projectRoot, '.cache', 'go-build')
const packageJsonPath = path.join(projectRoot, 'package.json')

fs.mkdirSync(backendDist, { recursive: true })
fs.mkdirSync(buildCacheRoot, { recursive: true })

const executableName = process.platform === 'win32' ? 'bret.exe' : 'bret'
const outputPath = path.join(backendDist, executableName)
const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'))
const appVersion = process.env.BRET_BUILD_VERSION || packageJson.version
const buildTime = new Date().toISOString()

const goVersionResult = spawnSync('go', ['version'], {
  cwd: backendRoot,
  encoding: 'utf8',
  env: {
    ...process.env,
    GOCACHE: process.env.GOCACHE || buildCacheRoot,
  },
})

if (goVersionResult.status !== 0) {
  process.exit(goVersionResult.status ?? 1)
}

const goVersion = goVersionResult.stdout.trim().split(/\s+/)[2] || ''
const ldflags = [
  '-s',
  '-w',
  `-X`,
  `main.Version=${appVersion}`,
  `-X`,
  `main.BuildTime=${buildTime}`,
  `-X`,
  `main.GoVersion=${goVersion}`,
].join(' ')

const result = spawnSync('go', ['build', '-ldflags', ldflags, '-o', outputPath, 'main.go'], {
  cwd: backendRoot,
  stdio: 'inherit',
  env: {
    ...process.env,
    GOCACHE: process.env.GOCACHE || buildCacheRoot,
  },
})

if (result.status !== 0) {
  process.exit(result.status ?? 1)
}
