// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { tagDecorations } from '../src/renderer/src/lib/formatTags'

const kinds = (text: string): string[] =>
  tagDecorations(text).map((d) => {
    const spec = d.deco.spec as { widget?: unknown; class?: string; attributes?: { style?: string } }
    const what = spec.widget ? 'widget' : spec.class ? `mark ${spec.attributes?.style}` : 'hide'
    return `${what}:${text.slice(d.from, d.to)}`
  })

describe('formatting tags folded in the editor', () => {
  it('hides a colour tag and shows its words in that colour', () => {
    expect(kinds('A <span style="color:#2563eb">**001**</span> B')).toEqual(['hide:<span style="color:#2563eb">', 'mark color:#2563eb:**001**', 'hide:</span>'])
  })
  it('hides a highlight and keeps its words highlighted', () => {
    const k = kinds('<mark class="mn-a mn-highlight" data-mn-id="x1" data-mn-color="green">words</mark>')
    expect(k[0].startsWith('hide:<mark')).toBe(true)
    expect(k[1]).toMatch(/^mark background:rgba\(74, 222, 128/)
    expect(k[2]).toBe('hide:</mark>')
  })
  it('a coloured box shows as a small marker at its start and end', () => {
    expect(kinds('<div class="pdf-panel" style="background:#081426;color:#fff">\n\ntext\n\n</div>')).toEqual([
      'widget:<div class="pdf-panel" style="background:#081426;color:#fff">',
      'widget:</div>'
    ])
  })
  it('leaves other HTML alone, and unsafe styles are not applied', () => {
    expect(kinds('<span class="x">a</span> <span style="position:fixed">b</span>')).toEqual([])
  })
})


describe('the app’s own notes folded in the editor', () => {
  it('shows page setup, page breaks and contents markers as small labels', () => {
    const text = '# T\n\n<!-- suprasuta:page-setup paper="A5" w="420" h="595" -->\n\n<!-- toc levels="2" -->\n- [A](#a)\n<!-- /toc -->\n\n<!-- suprasuta:page-break page="3" -->\n\n<!-- an ordinary comment -->'
    const k = kinds(text)
    expect(k.filter((x) => x.startsWith('widget:')).length).toBe(4)
    expect(k.some((x) => x.includes('an ordinary comment'))).toBe(false)
  })
})