/**
 * Page setup: paper, margins, header and page numbers.
 *
 * Every document shows on pages. One converted from a PDF keeps the PDF's own
 * page size (its page-size note, lib/pages.ts); any other document is A4 with
 * narrow margins unless File → Page setup says otherwise. The choice is kept
 * in the document itself, as one invisible line:
 *
 *   <!-- suprasuta:page-setup paper="A4" w="595" h="842" margins="12.7 12.7 12.7 12.7" header="title" footer="page-of" start="1" first="1" -->
 *
 * so it travels with the file, prints the same everywhere this app opens it,
 * and other Markdown apps simply do not show it.
 *
 * Kept identical to the copy in the Windows app. Change one, copy it across.
 */
import { readPageSize, type PageSize } from './pages'

export type Paper = 'A4' | 'A3' | 'A5' | 'Letter' | 'Legal' | 'Custom'
export type HeaderKind = 'none' | 'title' | 'date' | 'title-date' | 'custom'
export type FooterKind = 'page-of' | 'page' | 'none'

export interface PageSetup {
  paper: Paper
  /** Points (1/72 inch), already turned for landscape. */
  width: number
  height: number
  /** Millimetres: top, right, bottom, left. */
  margins: [number, number, number, number]
  header: HeaderKind
  headerText: string
  footer: FooterKind
  /** The number on the first page. */
  start: number
  /** Show the header and number on the first page (off for a title page). */
  first: boolean
}

export const PAPERS: Record<Exclude<Paper, 'Custom'>, [number, number]> = {
  A4: [595, 842],
  A3: [842, 1191],
  A5: [420, 595],
  Letter: [612, 792],
  Legal: [612, 1008]
}

/** Margin presets in millimetres, as Word names them. */
export const MARGINS: Record<'narrow' | 'normal' | 'wide', [number, number, number, number]> = {
  narrow: [12.7, 12.7, 12.7, 12.7],
  normal: [25.4, 25.4, 25.4, 25.4],
  wide: [25.4, 50.8, 25.4, 50.8]
}

export const DEFAULT_SETUP: PageSetup = {
  paper: 'A4',
  width: 595,
  height: 842,
  margins: MARGINS.narrow,
  header: 'none',
  headerText: '',
  footer: 'page-of',
  start: 1,
  first: true
}

const LINE = /^<!-- suprasuta:page-setup ([^>]*)-->[ \t]*$/m
const attr = (s: string, name: string): string | null => s.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? null
const unescapeAttr = (s: string): string => s.replace(/&#45;/g, '-').replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&')
const escapeAttr = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/--/g, '&#45;&#45;')

/** The page setup written in a document, or null when it has none. */
export function readSetupLine(markdown: string): PageSetup | null {
  const m = LINE.exec(markdown)
  if (!m) return null
  const a = m[1]
  const num = (name: string, fallback: number): number => {
    const v = Number(attr(a, name))
    return Number.isFinite(v) && v > 0 ? v : fallback
  }
  const paper = (attr(a, 'paper') ?? 'A4') as Paper
  const margins = (attr(a, 'margins') ?? '')
    .split(/\s+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n >= 0 && n < 100)
  const header = (attr(a, 'header') ?? 'none') as HeaderKind
  const footer = (attr(a, 'footer') ?? 'page-of') as FooterKind
  return {
    paper: paper in PAPERS || paper === 'Custom' ? paper : 'A4',
    width: Math.min(14400, Math.max(72, num('w', 595))),
    height: Math.min(14400, Math.max(72, num('h', 842))),
    margins: margins.length === 4 ? (margins as [number, number, number, number]) : DEFAULT_SETUP.margins,
    header: ['none', 'title', 'date', 'title-date', 'custom'].includes(header) ? header : 'none',
    headerText: unescapeAttr(attr(a, 'text') ?? ''),
    footer: ['page-of', 'page', 'none'].includes(footer) ? footer : 'page-of',
    start: Math.max(0, Math.floor(num('start', 1))),
    first: attr(a, 'first') !== '0'
  }
}

/**
 * The page setup in effect: the document's own, or for a converted PDF its
 * original page size (with no extra margins: the PDF's text keeps its place),
 * or the default A4 with narrow margins.
 */
export function pageSetupOf(markdown: string): PageSetup & { fromSource: boolean } {
  const own = readSetupLine(markdown)
  if (own) return { ...own, fromSource: false }
  const size: PageSize | null = readPageSize(markdown)
  if (size) {
    const named = (Object.entries(PAPERS) as Array<[Paper, [number, number]]>).find(([, [w, h]]) => (Math.abs(w - size.width) <= 3 && Math.abs(h - size.height) <= 3) || (Math.abs(h - size.width) <= 3 && Math.abs(w - size.height) <= 3))
    return { ...DEFAULT_SETUP, paper: named?.[0] ?? 'Custom', width: size.width, height: size.height, fromSource: true }
  }
  return { ...DEFAULT_SETUP, fromSource: false }
}

export function setupLine(s: PageSetup): string {
  const parts = [
    `paper="${s.paper}"`,
    `w="${Math.round(s.width * 10) / 10}"`,
    `h="${Math.round(s.height * 10) / 10}"`,
    `margins="${s.margins.map((m) => Math.round(m * 10) / 10).join(' ')}"`,
    `header="${s.header}"`,
    s.header === 'custom' && s.headerText ? `text="${escapeAttr(s.headerText)}"` : '',
    `footer="${s.footer}"`,
    `start="${s.start}"`,
    `first="${s.first ? 1 : 0}"`
  ].filter(Boolean)
  return `<!-- suprasuta:page-setup ${parts.join(' ')} -->`
}

/** The document with its page setup line written (replacing an old one; after the title when new). */
export function writePageSetup(markdown: string, s: PageSetup): string {
  const line = setupLine(s)
  if (LINE.test(markdown)) return markdown.replace(LINE, line)
  const lines = markdown.split('\n')
  const title = lines.findIndex((l) => /^#\s/.test(l))
  const at = title >= 0 && title < 5 ? title + 1 : 0
  lines.splice(at, 0, ...(at === 0 ? [line, ''] : ['', line]))
  return lines.join('\n').replace(/\n{3,}/g, '\n\n')
}

/** Millimetres to the em the page view uses (16px text; 1pt = 1/12 em there). */
export const mmToEm = (mm: number): number => ((mm / 25.4) * 72) / 12

/** The header's words for a document (its title and today's date, as chosen). */
export function headerText(s: PageSetup, title: string, now = new Date()): string {
  const date = now.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
  switch (s.header) {
    case 'title':
      return title
    case 'date':
      return date
    case 'title-date':
      return `${title} · ${date}`
    case 'custom':
      return s.headerText
    default:
      return ''
  }
}

/** A page's number as the footer shows it, or '' when it shows none. */
export function footerText(s: PageSetup, index: number, total: number): string {
  if (s.footer === 'none' || (index === 0 && !s.first)) return ''
  const n = s.start + index
  return s.footer === 'page' ? String(n) : `Page ${n} of ${s.start + total - 1}`
}

/** @page rules for printing with this setup. */
export function printPageCss(s: PageSetup, title: string): string {
  const [t, r, b, l] = s.margins
  const head = headerText(s, title).replace(/\\/g, '\\\\').replace(/'/g, "\\'")
  const font = "font: 8.5pt system-ui, 'Segoe UI', sans-serif; color: #8a8a8a;"
  const number = s.footer === 'none' ? '' : s.footer === 'page' ? "content: counter(page);" : "content: 'Page ' counter(page) ' of ' counter(pages);"
  const rules = [
    `@page { size: ${s.width}pt ${s.height}pt; margin: ${t}mm ${r}mm ${b}mm ${l}mm;`,
    head ? ` @top-center { content: '${head}'; ${font} }` : '',
    number ? ` @bottom-right { ${number} ${font} }` : '',
    ' }',
    !s.first ? ' @page :first { @top-center { content: none } @bottom-right { content: none } }' : '',
    s.start !== 1 ? ` html { counter-reset: page ${s.start - 1}; }` : ''
  ]
  return rules.join('')
}
