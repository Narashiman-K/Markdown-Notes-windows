import { describe, it, expect } from 'vitest'
import { blockToMarkdown, restyle } from '../src/renderer/src/lib/docBlocks'
import { placeToc, refreshToc, tocList } from '../src/renderer/src/lib/toc'

describe('bug a: numbers with a dot, and the contents', () => {
  it('a heading keeps "2. Later" without a backslash', () => {
    expect(blockToMarkdown('<h2>2. Later (backlog)</h2>')).toBe('## 2. Later (backlog)')
    expect(restyle('2\\. Later', 'h2')).toBe('## 2. Later')
  })
  it('typing "1. " or "- " at the start of a paragraph starts a list, as in Word', () => {
    expect(blockToMarkdown('<p>1. First step</p>')).toBe('1. First step')
    expect(blockToMarkdown('<p>- An item</p>')).toBe('- An item')
  })
  it('the contents never show backslashes, even from old escaped headings', () => {
    const md = '# Plan\n\n## 1. Next sprint\n\n## 2\\. Later (backlog)\n\n## 4\\. Bugs:\n'
    const list = tocList(md)
    expect(list).toContain('- [2. Later (backlog)]')
    expect(list).toContain('- [4. Bugs:]')
    expect(list).not.toMatch(/\\/)
  })
  it('updating the contents twice changes nothing the second time', () => {
    const md = '# Plan\n\n## 1. Next\n\n## 2\\. Later\n'
    const once = placeToc(md).text
    expect(refreshToc(once)).toBe(once)
    expect(placeToc(once).text).toBe(once)
  })
})
