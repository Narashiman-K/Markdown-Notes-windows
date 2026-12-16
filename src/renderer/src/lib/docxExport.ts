/**
 * Export to Word (.docx) with a style template.
 *
 * The document is rendered to HTML exactly as the preview shows it (colours,
 * highlights, tables, lists, pictures, footnotes, page breaks), and docx's own
 * HTML reader turns that into Word paragraphs in Word's own styles (Heading 1,
 * Quote, Hyperlink…), so the template decides how it looks. Notes on
 * highlights become footnotes. The page setup (paper, margins, header, page
 * numbers, start number, title page) becomes the Word section's.
 *
 * A template is one of the built-in looks, or the styles of the user's own
 * Word file (.docx or .dotx): its word/styles.xml is used as it is.
 *
 * Kept identical to the copy in the Windows app. Change one, copy it across.
 */
import { AlignmentType, Document, Footer, Header, Packer, PageNumber, Paragraph, TextRun, type IStylesOptions } from 'docx'
import { htmlToContent } from 'docx/html'
import JSZip from 'jszip'
import { renderMarkdown } from './markdown'
import { headerText, pageSetupOf, type PageSetup } from './pageSetup'

import type { WordTemplate } from './wordTemplates'
export { WORD_TEMPLATES, type WordTemplate } from './wordTemplates'

interface Look {
  font: string
  headFont: string
  size: number // points
  color: string
  head: string
  line: number // 240 = single
  sizes: [number, number, number, number, number, number]
  boldHeads: boolean
}

const LOOKS: Record<WordTemplate, Look> = {
  clean: { font: 'Calibri', headFont: 'Calibri Light', size: 11, color: '222222', head: '1F3864', line: 264, sizes: [20, 16, 13, 12, 11, 11], boldHeads: false },
  classic: { font: 'Georgia', headFont: 'Georgia', size: 11, color: '1A1A1A', head: '000000', line: 276, sizes: [22, 17, 14, 12, 11, 11], boldHeads: true },
  modern: { font: 'Segoe UI', headFont: 'Segoe UI Semibold', size: 10.5, color: '242424', head: '0F6CBD', line: 276, sizes: [22, 16, 13, 11.5, 10.5, 10.5], boldHeads: true },
  academic: { font: 'Times New Roman', headFont: 'Times New Roman', size: 12, color: '000000', head: '000000', line: 360, sizes: [16, 14, 12, 12, 12, 12], boldHeads: true }
}

/** Word styles for a built-in look. */
export function templateStyles(id: WordTemplate): IStylesOptions {
  const l = LOOKS[id] ?? LOOKS.clean
  const heading = (i: number): { run: object; paragraph: object } => ({
    run: { font: l.headFont, size: Math.round(l.sizes[i] * 2), bold: l.boldHeads || i >= 3, italics: i === 5, color: l.head },
    paragraph: { spacing: { before: i === 0 ? 240 : 200, after: 80, line: 240 }, keepNext: true, keepLines: true }
  })
  return {
    default: {
      document: { run: { font: l.font, size: Math.round(l.size * 2), color: l.color }, paragraph: { spacing: { after: 120, line: l.line } } },
      title: { run: { font: l.headFont, size: Math.round(l.sizes[0] * 2.6), color: l.head }, paragraph: { spacing: { after: 200 } } },
      heading1: heading(0),
      heading2: heading(1),
      heading3: heading(2),
      heading4: heading(3),
      heading5: heading(4),
      heading6: heading(5),
      hyperlink: { run: { color: '0563C1', underline: {} } }
    },
    paragraphStyles: [
      {
        id: 'Quote',
        name: 'Quote',
        basedOn: 'Normal',
        next: 'Normal',
        run: { italics: true, color: '555555' },
        paragraph: { indent: { left: 567, right: 567 }, spacing: { before: 120, after: 120 } }
      },
      {
        id: 'CodeBlock',
        name: 'Code Block',
        basedOn: 'Normal',
        next: 'Normal',
        run: { font: 'Consolas', size: 19 },
        paragraph: { spacing: { after: 0, line: 240 }, shading: { type: 'clear', fill: 'F4F4F4', color: 'auto' } }
      }
    ],
    characterStyles: [{ id: 'InlineCode', name: 'Inline Code', basedOn: 'DefaultParagraphFont', run: { font: 'Consolas', size: Math.round(l.size * 1.8), shading: { type: 'clear', fill: 'F0F0F0', color: 'auto' } } }]
  } as unknown as IStylesOptions
}

/** The styles part of a Word document or template, or null when the file has none. */
export async function stylesFromWordFile(bytes: ArrayBuffer | Uint8Array): Promise<string | null> {
  try {
    const zip = await JSZip.loadAsync(bytes)
    const xml = await zip.file('word/styles.xml')?.async('string')
    return xml && /<w:styles\b/.test(xml) ? xml : null
  } catch {
    return null
  }
}

const mmToTwip = (mm: number): number => Math.round((mm / 25.4) * 1440)

/**
 * The HTML handed to Word: the preview's HTML, without the app's own
 * markings (page numbers, hidden notes), with page breaks Word understands
 * and highlight notes as footnotes.
 */
export function wordHtml(markdown: string, render: (md: string) => string = (m) => renderMarkdown(m, { screen: true })): string {
  const html = render(markdown)
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  doc.querySelectorAll('[data-mn-ignore], .mn-page-anchor').forEach((e) => e.remove())
  // A page break is an empty div; Word needs it on a paragraph.
  doc.querySelectorAll('div.mn-page-break').forEach((e) => {
    const p = doc.createElement('p')
    p.setAttribute('style', 'page-break-before: always; margin: 0')
    e.replaceWith(p)
  })
  // Notes on highlights become footnotes, numbered after the document's own.
  const notes = Array.from(doc.querySelectorAll<HTMLElement>('[data-mn-note]'))
  if (notes.length) {
    let section = doc.querySelector('section.footnotes')
    let list = section?.querySelector('ol') ?? null
    if (!section || !list) {
      section = doc.createElement('section')
      section.className = 'footnotes'
      list = doc.createElement('ol')
      list.className = 'footnotes-list'
      section.appendChild(list)
      doc.body.appendChild(section)
    }
    let n = list.children.length
    for (const el of notes) {
      const text = el.getAttribute('data-mn-note') ?? ''
      if (!text.trim()) continue
      n++
      const id = `mn-note-${n}`
      const sup = doc.createElement('sup')
      sup.className = 'footnote-ref'
      const a = doc.createElement('a')
      a.href = `#${id}`
      a.id = `${id}-ref`
      a.textContent = `[${n}]`
      sup.appendChild(a)
      el.after(sup)
      const li = doc.createElement('li')
      li.id = id
      li.className = 'footnote-item'
      for (const line of text.split('\n')) {
        const p = doc.createElement('p')
        p.textContent = line
        li.appendChild(p)
      }
      list.appendChild(li)
    }
  }
  // A highlight's colour is in its data, not a style: Word needs the style.
  doc.querySelectorAll<HTMLElement>('mark[data-mn-color]').forEach((m) => {
    const c = m.getAttribute('data-mn-color') ?? ''
    if (!m.style.backgroundColor) m.style.backgroundColor = HIGHLIGHTS[c] ?? (/^#[0-9a-f]{3,8}$/i.test(c) ? c : HIGHLIGHTS.yellow)
  })
  return doc.body.innerHTML
}

const HIGHLIGHTS: Record<string, string> = {
  yellow: '#ffe680',
  green: '#b8f2c1',
  blue: '#bcdcff',
  pink: '#ffc7e0',
  purple: '#e2ccff',
  orange: '#ffd8a8',
  red: '#ffc9c9',
  gray: '#e0e0e0',
  grey: '#e0e0e0'
}

const WORD_CSS = `
mark { background-color: #ffe680; }
pre, code { font-family: Consolas; }
table { border-collapse: collapse; }
th, td { border: 1px solid #bfbfbf; padding: 4px 6px; vertical-align: top; }
th { background-color: #f2f2f2; font-weight: bold; }
.pdf-panel { padding: 6px; }
`

export interface WordOptions {
  title: string
  template?: WordTemplate
  /** The styles.xml of the user's own Word file, used instead of a built-in look. */
  stylesXml?: string | null
  /** Pictures that are not data URLs, by address (fetched beforehand: docx downloads nothing). */
  images?: Record<string, Uint8Array>
  now?: Date
}

/** The addresses of the pictures in a document's HTML that need fetching. */
export function pictureAddresses(html: string): string[] {
  const out = new Set<string>()
  for (const m of html.matchAll(/<img\b[^>]*?\ssrc="([^"]+)"/gi)) {
    const src = m[1].replace(/&amp;/g, '&')
    if (!src.startsWith('data:')) out.add(src)
  }
  return [...out]
}

/** Fetches what pictures it can; ones that fail are left out of the Word file. */
export async function fetchPictures(addresses: string[]): Promise<Record<string, Uint8Array>> {
  const images: Record<string, Uint8Array> = {}
  await Promise.all(
    addresses.map(async (src) => {
      try {
        const r = await fetch(src)
        if (r.ok) images[src] = new Uint8Array(await r.arrayBuffer())
      } catch {
        /* left out */
      }
    })
  )
  return images
}

/** Builds the Word document for already-prepared HTML. */
export function buildWordDocument(html: string, setup: PageSetup, opts: WordOptions): Document {
  const [t, r, b, l] = setup.margins
  const textWidthPt = setup.width - ((l + r) / 25.4) * 72
  const external = opts.stylesXml ?? null
  const has = (id: string): boolean => !external || new RegExp(`w:styleId="${id}"`).test(external)
  const styleMap: Record<string, string> = {}
  if (has('Quote')) {
    styleMap.blockquote = 'Quote'
    styleMap['blockquote p'] = 'Quote'
  }
  if (!external) {
    styleMap.pre = 'CodeBlock'
    styleMap[':not(pre) > code'] = 'InlineCode'
  }
  const content = htmlToContent(html, {
    stylesheet: WORD_CSS,
    styleMap,
    images: opts.images ?? {},
    maxImageWidth: Math.max(120, Math.round((textWidthPt * 96) / 72)),
    notes: 'footnotes'
  })
  const small = { size: 17, color: '808080' }
  const head = headerText(setup, opts.title, opts.now)
  const header = head ? new Header({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: head, ...small })] })] }) : undefined
  // Word counts its total pages from 1 whatever the start number, so "Page 6 of 2" would show
  // for a document numbered from 5: the total is left out when the numbering starts elsewhere.
  const numberRuns =
    setup.footer === 'none'
      ? null
      : setup.footer === 'page' || setup.start !== 1
        ? [new TextRun({ children: [PageNumber.CURRENT], ...small })]
        : [new TextRun({ children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], ...small })]
  const footer = numberRuns ? new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: numberRuns })] }) : undefined
  const blank = (): Header => new Header({ children: [new Paragraph({})] })
  const blankFoot = (): Footer => new Footer({ children: [new Paragraph({})] })
  const landscape = setup.width > setup.height
  return new Document({
    creator: 'Suprasūtā Markdown Notes',
    title: opts.title,
    ...(external ? { externalStyles: external } : { styles: templateStyles(opts.template ?? 'clean') }),
    sections: [
      {
        properties: {
          titlePage: !setup.first,
          page: {
            size: {
              // Word wants portrait sizes plus an orientation.
              width: Math.round(Math.min(setup.width, setup.height) * 20),
              height: Math.round(Math.max(setup.width, setup.height) * 20),
              orientation: landscape ? 'landscape' : 'portrait'
            },
            margin: { top: mmToTwip(t), right: mmToTwip(r), bottom: mmToTwip(b), left: mmToTwip(l), header: 425, footer: 425 },
            pageNumbers: { start: setup.start }
          }
        },
        headers: header ? { default: header, ...(!setup.first ? { first: blank() } : {}) } : undefined,
        footers: footer ? { default: footer, ...(!setup.first ? { first: blankFoot() } : {}) } : undefined,
        children: content as Array<Paragraph>
      }
    ]
  } as unknown as ConstructorParameters<typeof Document>[0])
}

/** The Word file (.docx) for a Markdown document. */
export async function markdownToDocx(markdown: string, opts: WordOptions & { render?: (md: string) => string }): Promise<Blob> {
  const html = wordHtml(markdown, opts.render)
  const images = opts.images ?? (await fetchPictures(pictureAddresses(html)))
  const doc = buildWordDocument(html, pageSetupOf(markdown), { ...opts, images })
  return Packer.toBlob(doc)
}
