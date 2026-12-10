import { describe, it, expect } from 'vitest'
import { DEFAULT_SETUP, footerText, headerText, pageSetupOf, printPageCss, readSetupLine, writePageSetup } from '../src/renderer/src/lib/pageSetup'

describe('page setup', () => {
  it('a plain document is A4 with narrow margins and "Page X of Y"', () => {
    const s = pageSetupOf('# Notes\n\nText.')
    expect(s.paper).toBe('A4')
    expect([s.width, s.height]).toEqual([595, 842])
    expect(s.margins).toEqual([12.7, 12.7, 12.7, 12.7])
    expect(s.fromSource).toBe(false)
  })

  it('a converted PDF keeps its own page size', () => {
    const s = pageSetupOf('# Book\n\n<!-- suprasuta:page-size width="576" height="720" -->\n\nText.')
    expect([s.width, s.height]).toEqual([576, 720])
    expect(s.paper).toBe('Custom')
    expect(s.fromSource).toBe(true)
    expect(pageSetupOf('<!-- suprasuta:page-size width="612" height="792" -->').paper).toBe('Letter')
  })

  it('is written into the document after the title, and read back the same', () => {
    const doc = '# Notes\n\nText.'
    const s = { ...DEFAULT_SETUP, paper: 'A5' as const, width: 595, height: 420, header: 'custom' as const, headerText: 'Draft "two" -- <b>', start: 5, first: false }
    const out = writePageSetup(doc, s)
    expect(out.split('\n')[2]).toMatch(/^<!-- suprasuta:page-setup /)
    expect(out).not.toMatch(/--[^>]*--[^>]*-->/) // no "--" inside the comment
    const back = readSetupLine(out)!
    expect(back).toMatchObject({ paper: 'A5', width: 595, height: 420, header: 'custom', headerText: 'Draft "two" -- <b>', start: 5, first: false })
    // Writing again replaces the line instead of adding a second one.
    expect(writePageSetup(out, { ...s, start: 7 }).match(/suprasuta:page-setup/g)).toHaveLength(1)
  })

  it('headers and page numbers follow the setup', () => {
    const s = { ...DEFAULT_SETUP, header: 'title' as const, start: 3, first: false }
    expect(headerText(s, 'My book')).toBe('My book')
    expect(footerText(s, 0, 10)).toBe('')
    expect(footerText(s, 1, 10)).toBe('Page 4 of 12')
    expect(footerText({ ...s, footer: 'page' }, 1, 10)).toBe('4')
    expect(footerText({ ...s, footer: 'none' }, 1, 10)).toBe('')
  })

  it('printing uses the paper, margins and header', () => {
    const css = printPageCss({ ...DEFAULT_SETUP, header: 'title' }, "Ann's book")
    expect(css).toContain('size: 595pt 842pt')
    expect(css).toContain('margin: 12.7mm 12.7mm 12.7mm 12.7mm')
    expect(css).toContain("content: 'Ann\\'s book'")
    expect(css).toContain("counter(pages)")
  })
})

