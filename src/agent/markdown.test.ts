import { describe, expect, it } from 'vitest'
import { renderAgentMarkdown, resolveAgentResourceUrl } from './markdown'

const PAGE_URL = 'https://stage.tomato-lab.com/blog/en/coffee'

describe('agent markdown page resources', () => {
  it('resolves root-relative page images against the active website', () => {
    expect(resolveAgentResourceUrl('/blog/en/images/refractometer.png', PAGE_URL)).toBe(
      'https://stage.tomato-lab.com/blog/en/images/refractometer.png',
    )
  })

  it('resolves path-relative images against the active page directory', () => {
    expect(resolveAgentResourceUrl('images/chart.png', PAGE_URL)).toBe(
      'https://stage.tomato-lab.com/blog/en/images/chart.png',
    )
  })

  it('renders relative Markdown image and link URLs as absolute URLs', () => {
    const html = renderAgentMarkdown(
      [
        '![How a refractometer reads TDS](/blog/en/images/refractometer.png)',
        '[Read more](../water)',
        '[Cooking science](/blog/en/science_of_cooking#solving-hard-problems)',
        '[Coffee section](#filter-coffee-vs-espresso)',
      ].join('\n\n'),
      PAGE_URL,
    )
    expect(html).toContain('src="https://stage.tomato-lab.com/blog/en/images/refractometer.png"')
    expect(html).toContain('href="https://stage.tomato-lab.com/blog/water"')
    expect(html).toContain('href="https://stage.tomato-lab.com/blog/en/science_of_cooking#solving-hard-problems"')
    expect(html).toContain('href="https://stage.tomato-lab.com/blog/en/coffee#filter-coffee-vs-espresso"')
  })

  it('also resolves image and link URLs in raw HTML returned by a model', () => {
    const html = renderAgentMarkdown(
      '<img src="/blog/en/images/refractometer.png" alt="TDS"><a href="#filter-coffee-vs-espresso">Compare</a>',
      PAGE_URL,
    )
    expect(html).toContain('src="https://stage.tomato-lab.com/blog/en/images/refractometer.png"')
    expect(html).toContain('href="https://stage.tomato-lab.com/blog/en/coffee#filter-coffee-vs-espresso"')
  })

  it('leaves embedded and already absolute image URLs intact', () => {
    expect(resolveAgentResourceUrl('data:image/png;base64,AAAA', PAGE_URL)).toBe('data:image/png;base64,AAAA')
    expect(resolveAgentResourceUrl('https://cdn.example.com/chart.png', PAGE_URL)).toBe('https://cdn.example.com/chart.png')
  })
})
