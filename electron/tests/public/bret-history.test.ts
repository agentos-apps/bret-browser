import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

describe('bret-history navigation', () => {
  const page = fs.readFileSync(path.resolve(process.cwd(), 'public/bret-history.html'), 'utf8')

  it('opens history record links in a new tab', () => {
    expect(page).toContain('class="item-url"')
    expect(page).toMatch(/class="item-url"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/)
  })
})
