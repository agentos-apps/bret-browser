import { app } from 'electron'
import { randomUUID } from 'crypto'
import { promises as fs } from 'fs'
import path from 'path'

export type ScriptSource = 'preset' | 'local' | 'imported' | 'cloud'

export type ScriptItem = {
  id: string
  name: string
  description?: string
  script: string
  language: 'javascript'
  tags?: string[]
  createdAt: number
  updatedAt: number
  source: ScriptSource
  origin?: string
}

type ScriptLibraryFile = {
  version: number
  scripts: ScriptItem[]
}

const PRESET_SCRIPTS: ScriptItem[] = [
  {
    id: 'preset_page_basic',
    name: '页面基础信息',
    description: '返回标题、URL、语言和可视区域尺寸。',
    script:
      "return { title: document.title || '', url: location.href, lang: document.documentElement.lang || '', viewport: { width: window.innerWidth, height: window.innerHeight } };",
    language: 'javascript',
    tags: ['页面', '摘要'],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    source: 'preset',
  },
  {
    id: 'preset_links_top',
    name: '链接列表（前 50）',
    description: '提取前 50 个可见链接的标题与地址。',
    script:
      "return Array.from(document.querySelectorAll('a'))\n  .map(a => ({ text: (a.textContent || '').replace(/\\s+/g,' ').trim(), href: a.href }))\n  .filter(item => item.text && item.href)\n  .slice(0, 50);",
    language: 'javascript',
    tags: ['链接', '提取'],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    source: 'preset',
  },
  {
    id: 'preset_visible_text',
    name: '可视区域文本',
    description: '提取当前可视区域的文本。',
    script:
      "const range = document.createRange();\nrange.selectNodeContents(document.body);\nconst text = window.getSelection ? window.getSelection().toString() : '';\nconst fallback = document.body ? document.body.innerText : '';\nreturn (text || fallback || '').replace(/\\s+/g,' ').trim().slice(0, 2000);",
    language: 'javascript',
    tags: ['文本', '可视'],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    source: 'preset',
  },
  {
    id: 'preset_form_fields',
    name: '表单字段清单',
    description: '列出输入框、下拉框、文本域的名称与占位符。',
    script:
      "const fields = [];\nconst pushField = (el, type) => fields.push({ type, name: el.getAttribute('name') || '', placeholder: el.getAttribute('placeholder') || '', label: el.getAttribute('aria-label') || '' });\nArray.from(document.querySelectorAll('input')).forEach(el => pushField(el, (el.getAttribute('type') || 'text').toLowerCase()));\nArray.from(document.querySelectorAll('textarea')).forEach(el => pushField(el, 'textarea'));\nArray.from(document.querySelectorAll('select')).forEach(el => pushField(el, 'select'));\nreturn fields;",
    language: 'javascript',
    tags: ['表单', '字段'],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    source: 'preset',
  },
  {
    id: 'preset_first_table',
    name: '首个表格数据',
    description: '提取页面第一个表格的表头与前 20 行。',
    script:
      "const table = document.querySelector('table');\nif (!table) return [];\nconst rows = Array.from(table.querySelectorAll('tr'));\nreturn rows.slice(0, 20).map(row => Array.from(row.querySelectorAll('th,td')).map(cell => (cell.textContent || '').replace(/\\s+/g,' ').trim()));",
    language: 'javascript',
    tags: ['表格', '提取'],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    source: 'preset',
  },
]

export class ScriptLibrary {
  private scripts = new Map<string, ScriptItem>()
  private loaded = false
  private filePath: string | null = null

  async list(): Promise<ScriptItem[]> {
    await this.ensureLoaded()
    return Array.from(this.scripts.values()).sort((a, b) => b.updatedAt - a.updatedAt)
  }

  async get(id: string): Promise<ScriptItem | null> {
    await this.ensureLoaded()
    return this.scripts.get(id) ?? null
  }

  async upsert(input: {
    id?: string
    name: string
    description?: string
    script: string
    tags?: string[]
    source?: ScriptSource
  }): Promise<ScriptItem> {
    await this.ensureLoaded()
    const now = Date.now()
    const id = input.id?.trim() || `script_${randomUUID()}`
    const existing = this.scripts.get(id)
    const item: ScriptItem = {
      id,
      name: input.name.trim(),
      description: input.description?.trim() || '',
      script: input.script,
      language: 'javascript',
      tags: input.tags || [],
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      source: input.source || existing?.source || 'local',
      origin: existing?.origin,
    }
    this.scripts.set(id, item)
    await this.persist()
    return item
  }

  async remove(id: string): Promise<boolean> {
    await this.ensureLoaded()
    const existed = this.scripts.delete(id)
    if (existed) await this.persist()
    return existed
  }

  async importFromFile(filePath: string, overrideName?: string): Promise<ScriptItem[]> {
    await this.ensureLoaded()
    const absolutePath = path.resolve(filePath)
    const content = await fs.readFile(absolutePath, 'utf-8')
    let imported: ScriptItem[] = []

    if (absolutePath.endsWith('.json')) {
      const parsed = JSON.parse(content)
      const scripts = Array.isArray(parsed?.scripts) ? parsed.scripts : Array.isArray(parsed) ? parsed : []
      imported = scripts.map((item: any) => ({
        id: item.id?.toString() || `script_${randomUUID()}`,
        name: String(item.name || overrideName || '未命名脚本'),
        description: String(item.description || ''),
        script: String(item.script || ''),
        language: 'javascript',
        tags: Array.isArray(item.tags) ? item.tags.map((t: any) => String(t)) : [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        source: 'imported',
        origin: absolutePath,
      }))
    } else {
      imported = [
        {
          id: `script_${randomUUID()}`,
          name: overrideName || path.basename(absolutePath),
          description: '',
          script: content,
          language: 'javascript',
          tags: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
          source: 'imported',
          origin: absolutePath,
        },
      ]
    }

    imported = imported.filter((item) => item.script && item.name)
    for (const item of imported) {
      this.scripts.set(item.id, item)
    }
    await this.persist()
    return imported
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return
    const filePath = this.resolveFilePath()
    let data: ScriptLibraryFile | null = null
    try {
      const raw = await fs.readFile(filePath, 'utf-8')
      data = JSON.parse(raw) as ScriptLibraryFile
    } catch (error) {
      data = null
    }

    const now = Date.now()
    for (const preset of PRESET_SCRIPTS) {
      const existing = this.scripts.get(preset.id)
      if (existing) continue
      this.scripts.set(preset.id, { ...preset, createdAt: now, updatedAt: now })
    }

    if (data?.scripts?.length) {
      for (const item of data.scripts) {
        if (!item || !item.id || !item.name || !item.script) continue
        this.scripts.set(item.id, { ...item, language: 'javascript' })
      }
    } else {
      await this.persist()
    }

    this.loaded = true
  }

  private resolveFilePath(): string {
    if (this.filePath) return this.filePath
    const base = app.isReady() ? app.getPath('userData') : process.cwd()
    const dir = path.join(base, 'scripts')
    this.filePath = path.join(dir, 'library.json')
    return this.filePath
  }

  private async persist(): Promise<void> {
    const filePath = this.resolveFilePath()
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    const payload: ScriptLibraryFile = {
      version: 1,
      scripts: Array.from(this.scripts.values()),
    }
    await fs.writeFile(filePath, JSON.stringify(payload, null, 2), 'utf-8')
  }
}
