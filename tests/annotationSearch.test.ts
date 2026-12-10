import { describe, it, expect } from 'vitest'
import { collectNotes, notesDocument, searchNotes } from '../src/renderer/src/lib/annotationSearch'

const a = (id: string, type: string, color: string, text: string, note = ''): string =>
  `<mark class="mn-a mn-${type}" data-mn-id="${id}" data-mn-type="${type}" data-mn-color="${color}"${note ? ` data-mn-note="${note}"` : ''} data-mn-at="x">${text}</mark>`

const docs = [
  { name: 'Book A.md', path: 'A', text: `# A\n\n## Sleep\n\n${a('1', 'highlight', 'green', 'Sleep protects memory')} and ${a('2', 'highlight', 'yellow', 'naps help', 'try a 20 minute nap')}.` },
  { name: 'Book B.md', path: 'B', text: `# B\n\n## Café culture\n\n${a('3', 'highlight', 'blue', 'Coffee and memory')}.` }
]

describe('search highlights and notes across documents', () => {
  const all = collectNotes(docs)
  it('finds every word, in text, note or chapter, accents aside', () => {
    expect(searchNotes(all, 'memory').map((h) => h.id)).toEqual(['1', '3'])
    expect(searchNotes(all, 'nap minute').map((h) => h.id)).toEqual(['2'])
    expect(searchNotes(all, 'cafe').map((h) => h.id)).toEqual(['3'])
  })
  it('filters by kind and colour', () => {
    expect(searchNotes(all, '', 'note').map((h) => h.id)).toEqual(['2'])
    expect(searchNotes(all, '', 'all', 'green').map((h) => h.id)).toEqual(['1'])
  })
  it('keeps the results as a document grouped by book and chapter', () => {
    const md = notesDocument(searchNotes(all, 'memory'), 'memory')
    expect(md).toContain('# Highlights and notes: “memory”')
    expect(md).toContain('## Book A.md\n\n### Sleep\n\n> Sleep protects memory')
    expect(md).toContain('## Book B.md\n\n### Café culture\n\n> Coffee and memory')
  })
})
