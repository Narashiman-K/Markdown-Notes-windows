import { describe, it, expect } from 'vitest'
import { sheetEntries, studySheet } from '../src/renderer/src/lib/studySheet'

const doc = [
  '# My book',
  '',
  '## Chapter 1',
  '',
  'Some <mark class="mn-a mn-highlight" data-mn-id="a1" data-mn-type="highlight" data-mn-color="green" data-mn-at="x">important **words**</mark> here.',
  '',
  '<!-- suprasuta:page-break page="2" -->',
  '',
  '## Chapter 2',
  '',
  'A <span class="mn-a mn-comment" data-mn-id="c1" data-mn-type="comment" data-mn-note="Check this &quot;claim&quot;" data-mn-at="x">bold claim</span>.',
  ''
].join('\n')

describe('study sheet', () => {
  it('lists every annotation in reading order, with its chapter, page and note', () => {
    const e = sheetEntries(doc)
    expect(e.map((x) => [x.text, x.chapter, x.page, x.note])).toEqual([
      ['important words', 'Chapter 1', 1, ''],
      ['bold claim', 'Chapter 2', 2, 'Check this "claim"']
    ])
  })
  it('writes a document grouped by chapter', () => {
    const md = studySheet(doc, 'My book', new Date(2026, 0, 2))!
    expect(md).toContain('# Study sheet: My book')
    expect(md).toContain('## Chapter 1\n\n> 🟩 important words *(page 1)*')
    expect(md).toContain('## Chapter 2\n\n> 💬 bold claim *(page 2)*\n\n**Note:** Check this "claim"')
  })
  it('says nothing when there is nothing to list', () => {
    expect(studySheet('# Plain\n\nText.', 'Plain')).toBeNull()
  })
})
