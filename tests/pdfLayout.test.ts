import { describe, it, expect } from 'vitest'
import { headingScale, joinSections, layoutPage, repeatedMargins, withoutMargins, writeSection, type Run, type WriteContext } from '../src/renderer/src/lib/convert/pdfLayout'

const run = (text: string, x0: number, base: number, size = 7, bold = false, extra: Partial<Run> = {}): Run => ({
  text,
  x0,
  x1: x0 + text.length * size * 0.5,
  base,
  size,
  bold,
  italic: false,
  ...extra
})

const ctx = (body = 7): WriteContext => ({
  scale: headingScale(
    [
      { size: body, chars: 5000, inTable: false, pages: 1 },
      { size: 21, chars: 30, inTable: false, pages: 1, bold: true }
    ],
    10
  ),
  headings: [],
  pageCount: 54
})

const write = (runs: Run[], body = 7): string => {
  const layout = layoutPage(runs, body)
  const c = ctx(body)
  return joinSections(layout.sections.map((s) => writeSection(s, c, '#ffffff'))).join('\n\n')
}

/** A card: number + term, full name, one line of text. */
const card = (x: number, y: number, n: string, term: string, name: string, desc: string): Run[] => [
  run(n, x, y, 6.5, true, { color: '#2563eb' }),
  run(term, x + 24, y + 1, 9.4, true),
  run(name, x, y + 13, 7.2, true),
  run(desc, x, y + 23, 6.5)
]

describe('PDF layout: grids, tables and text', () => {
  it('a two-column grid of cards becomes a table, one card per cell, each line kept', () => {
    const runs = [
      ...card(34, 116, '001', 'AI', 'Artificial Intelligence', 'Systems that perform tasks normally associated with human intelligence.'),
      ...card(290, 116, '011', 'RL', 'Reinforcement Learning', 'Learning actions through rewards and interaction.'),
      ...card(34, 173, '002', 'ML', 'Machine Learning', 'AI methods that learn patterns from data.'),
      ...card(290, 173, '012', 'FL', 'Federated Learning', 'Training across distributed data holders.')
    ]
    const md = write(runs)
    const rows = md.split('\n').filter((l) => l.startsWith('|'))
    expect(rows).toHaveLength(4) // empty header, rule, two rows of cards
    expect(rows[2]).toContain('**AI**<br>**Artificial Intelligence**<br>Systems that perform')
    expect(rows[2]).toContain('**RL**')
    expect(rows[3]).toContain('**ML**')
    expect(rows[2]).toContain('<span style="color:#2563eb">**001**</span>')
  })

  it('a contents list (number, title, page) becomes a table with working page links', () => {
    const runs: Run[] = []
    ;[
      ['01', 'Core AI and learning paradigms', '3'],
      ['02', 'Probability and statistics', '4'],
      ['03', 'Linear algebra and numerical methods', '5']
    ].forEach(([n, t, p], i) => {
      const y = 197 + i * 13
      runs.push(run(n, 46, y, 7.1, true), run(t, 66, y, 7, true), run(p, 275, y, 6.6))
    })
    const md = write(runs)
    expect(md).toContain('| **01** | [**Core AI and learning paradigms**](#page-3) | 3 |')
    expect(md).toContain('[**Probability and statistics**](#page-4)')
  })

  it('running text joins its wrapped lines; a short line ends the paragraph', () => {
    const w = 'word '.repeat(18).trim() // fills the column
    const runs = [run(w, 40, 100, 10), run(w, 40, 113, 10), run('end of paragraph.', 40, 126, 10), run(w, 40, 139, 10), run('second one.', 40, 152, 10)]
    const md = write(runs, 10)
    const paras = md.split('\n\n')
    expect(paras).toHaveLength(2)
    expect(paras[0].endsWith('end of paragraph.')).toBe(true)
    expect(paras[0]).not.toContain('\\')
  })

  it('a big line is a heading; a short capital label above it stays a label', () => {
    const runs = [run('CATEGORY 01 / 26', 34, 35, 10, true), run('Core AI and learning paradigms', 34, 62, 21, true), run('The broad families of intelligence.', 34, 80, 7.6)]
    const c = ctx(7)
    const layout = layoutPage(runs, 7)
    const md = joinSections(layout.sections.map((s) => writeSection(s, c, '#ffffff'))).join('\n\n')
    expect(md).toContain('## Core AI and learning paradigms')
    expect(md).not.toMatch(/#+ CATEGORY/)
    expect(c.headings.map((h) => h.text)).toEqual(['Core AI and learning paradigms'])
  })

  it('text that looks like Markdown stays text; bullets become a list', () => {
    const md = write([run('# Shows 48', 40, 100, 10), run('• First point', 40, 140, 10)], 10)
    expect(md).toContain('\\# Shows 48')
    expect(md).toContain('- First point')
  })

  it('footers with the page number come out; a numbered label at the top stays', () => {
    const pages = [3, 4, 5, 6].map((n) => ({
      height: 720,
      runs: [run(`CATEGORY 0${n} / 26`, 34, 35, 10, true), run('Body text here', 34, 300, 7), run(`520 AI/ML Acronyms | Topic ${n}`, 34, 700, 6), run(String(n), 540, 700, 6)]
    }))
    const m = repeatedMargins(pages)
    const kept = withoutMargins(pages[0].runs, 720, m).map((r) => r.text)
    expect(kept).toEqual(['CATEGORY 03 / 26', 'Body text here'])
  })
})

