import { describe, expect, it } from 'vitest'
import {
  createAgentPageContext,
  normalizeAgentSiteKey,
  sanitizeAgentPageUrl,
} from '../../../shared/agentPageContext'

describe('agent page context', () => {
  it('matches paths and protocols by normalized website hostname', () => {
    expect(normalizeAgentSiteKey('https://www.Example.com/a')).toBe('example.com')
    expect(normalizeAgentSiteKey('http://example.com/b?x=1')).toBe('example.com')
    expect(normalizeAgentSiteKey('https://docs.example.com/')).toBe('docs.example.com')
  })

  it('keeps ports for local development sites', () => {
    expect(normalizeAgentSiteKey('http://localhost:3000/a')).toBe('localhost:3000')
    expect(normalizeAgentSiteKey('http://127.0.0.1:8080/a')).toBe('127.0.0.1:8080')
  })

  it('rejects internal pages and removes URL credentials', () => {
    expect(normalizeAgentSiteKey('bret://agent')).toBeNull()
    expect(sanitizeAgentPageUrl('https://user:secret@example.com/path?q=1#part')).toBe('https://example.com/path?q=1#part')
  })

  it('creates the renderer and main-process context from the same tab shape', () => {
    expect(createAgentPageContext({
      id: 3,
      url: 'https://www.example.com/path',
      title: 'Example',
      favicon: 'file:///tmp/example.ico',
      loadingState: 'idle',
    })).toEqual({
      tabId: 3,
      url: 'https://www.example.com/path',
      siteKey: 'example.com',
      title: 'Example',
      favicon: 'file:///tmp/example.ico',
      loadingState: 'idle',
    })
  })
})
