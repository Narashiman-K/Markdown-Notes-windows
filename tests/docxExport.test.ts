// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { Packer } from 'docx'
import { buildWordDocument, stylesFromWordFile, wordHtml } from '../src/renderer/src/lib/docxExport'
import { pageSetupOf, writePageSetup, DEFAULT_SETUP } from '../src/renderer/src/lib/pageSetup'

const SAMPLE = [
  '# Report',
  '',
  'Some **bold**, *italic* and `code` with a <mark class="mn-a mn-highlight" data-mn-id="a1" data-mn-type="highlight" data-mn-color="green" data-mn-note="Check this">highlight</mark>.',
  '',
  '<span style="color:#c00000">Red words</span>',
  '',
  '## Section',
  '',
  '- one',
  '- two',
  '  1. nested',
  '',
  '| A | B |',
  '|---|---|',
  '| 1 | 2 |',
  '',
  '> A quote',
  '',
  '```',
  'let x = 1',
  '```',
  '',
  '<!-- suprasuta:page-break page="2" -->',
  '',
  'After the break.'
].join('\n')

async function parts(markdown: string, opts: Parameters<typeof buildWordDocument>[2] = { title: 'Report' }): Promise<Record<string, string>> {
  const doc = buildWordDocument(wordHtml(markdown), pageSetupOf(markdown), opts)
  const zip = await JSZip.loadAsync(await Packer.toArrayBuffer(doc))
  const out: Record<string, string> = {}
  for (const name of Object.keys(zip.files)) if (name.endsWith('.xml')) out[name] = await zip.file(name)!.async('string')
  return out
}

describe('Export to Word', () => {
  it('keeps headings, lists, tables, quotes, code, colours, highlights and page breaks', async () => {
    const p = await parts(SAMPLE)
    const body = p['word/document.xml']
    expect(body).toContain('w:val="Heading1"')
    expect(body).toContain('w:val="Heading2"')
    expect(body).toContain('<w:numPr>')
    expect(body).toContain('<w:tbl>')
    expect(body).toContain('w:val="Quote"')
    expect(body).toContain('w:val="CodeBlock"')
    expect(body).toMatch(/w:color w:val="C00000"/i)
    expect(body).toMatch(/w:fill="B8F2C1"/i)
    expect(body).toMatch(/w:pageBreakBefore|w:br w:type="page"/)
    expect(body).not.toContain('suprasuta:')
  })

  it('turns notes on highlights into footnotes', async () => {
    const p = await parts(SAMPLE)
    expect(p['word/footnotes.xml']).toContain('Check this')
    expect(p['word/document.xml']).toContain('w:footnoteReference')
  })

  it('uses the page setup: paper, margins, header, numbers and start', async () => {
    const md = writePageSetup(SAMPLE, { ...DEFAULT_SETUP, paper: 'Letter', width: 612, height: 792, header: 'title', start: 5, first: false })
    const p = await parts(md)
    const body = p['word/document.xml']
    expect(body).toContain('w:w="12240"')
    expect(body).toContain('w:h="15840"')
    expect(body).toContain('w:start="5"')
    expect(body).toContain('<w:titlePg')
    const headers = Object.entries(p).filter(([k]) => k.startsWith('word/header')).map(([, v]) => v).join('')
    expect(headers).toContain('Report')
    const footers = Object.entries(p).filter(([k]) => k.startsWith('word/footer')).map(([, v]) => v).join('')
    expect(footers).toContain('PAGE')
    // Numbered from 5: Word's own total would say "of 2", so it is left out.
    expect(footers).not.toContain('NUMPAGES')
  })

  it('uses the styles of the user’s own Word file', async () => {
    const own = await parts('# Hello', { title: 'x', template: 'classic' })
    const zip = new JSZip()
    zip.file('word/styles.xml', own['word/styles.xml'].replace('Georgia', 'Garamond'))
    const xml = await stylesFromWordFile(await zip.generateAsync({ type: 'uint8array' }))
    expect(xml).toContain('Garamond')
    const p = await parts('# Hello', { title: 'x', stylesXml: xml })
    expect(p['word/styles.xml']).toContain('Garamond')
    expect(await stylesFromWordFile(new Uint8Array([1, 2, 3]))).toBeNull()
  })
})
