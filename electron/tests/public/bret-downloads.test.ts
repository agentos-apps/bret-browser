import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

describe('bret-downloads item layout', () => {
  const page = fs.readFileSync(path.resolve(process.cwd(), 'public/bret-downloads.html'), 'utf8')

  it('groups download state and actions in a dedicated responsive control area', () => {
    expect(page).toContain('<div class="item-controls">')
    expect(page).toMatch(/\.item-controls\s*\{[^}]*flex-direction:\s*column;/s)
    expect(page).toMatch(/@media \(max-width: 600px\)[\s\S]*?\.item-controls\s*\{[^}]*flex-direction:\s*row;/)
  })
})
