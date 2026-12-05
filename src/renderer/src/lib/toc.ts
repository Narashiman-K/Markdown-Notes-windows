/**
 * Tables of contents.
 *
 * Insert → Table of contents writes a list of links to the document's
 * headings between two invisible markers:
 *
 *   <!-- toc -->
 *   - [Introduction](#introduction)
 *     - [Background](#background)
 *   <!-- /toc -->
 *
 * The markers let the app rebuild the list whenever the headings change (on
 * leaving Edit and on saving), and any other Markdown app still shows a
 * normal list of links.
 *
 * Also here: bringing older converted files up to date. Before 1.3 a converted
 * PDF had a big "## Page 3" heading at the top of every page; now the number
 * sits small and grey at the page's foot, like a footer, and contents links
 * work.
 *
 * Kept identical to the copy in the Windows app. Change one, copy it across.
 */
import { extractHeadings } from './markdown'
import { pageBreakLine, pageNumberLine } from './convert/pageNotes'
import { tidyContents } from './convert/contents'

export const TOC_START = '<!-- toc -->'
export const TOC_END = '<!-- /toc -->'
/** The opening marker, with the depth chosen for it: `<!-- toc levels="3" -->`. */
const START_LINE = /^<!-- toc(?: levels="([1-3])")? -->$/
const TOC_BLOCK = /<!-- toc(?: levels="[1-3]")? -->\n[\s\S]*?<!-- \/toc -->/
const isStart = (line: string): boolean => START_LINE.test(line.trim())

/** How many heading levels a contents list shows: 2 unless the reader chose otherwise. */
export const DEFAULT_TOC_LEVELS = 2

/** The depth written in a document's contents marker (2 when none is given). */
export function tocLevels(markdown: string): number {
  const m = markdown.match(/<!-- toc(?: levels="([1-3])")? -->/)
  return m?.[1] ? Number(m[1]) : DEFAULT_TOC_LEVELS
}

const startMarker = (levels: number): string => (levels === DEFAULT_TOC_LEVELS ? TOC_START : `<!-- toc levels="${levels}" -->`)

const plain = (t: string): string =>
  t
    // Markdown's backslash escapes ("2\. Later") are not part of the title;
    // left in, they were escaped again and showed as "2\\." in the contents.
    .replace(/\\([\\`*_{}[\]()#+\-.!|<>~])/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .trim()

/**
 * The headings a contents list is made of: the chapters and, below them, as
 * many levels as asked for. The document's title and the contents' own
 * heading are not entries.
 */
function tocHeadings(markdown: string, levels: number): Array<{ level: number; text: string; slug: string; depth: number }> {
  // Headings inside an existing contents block are not part of it.
  const heads = extractHeadings(markdown.replace(TOC_BLOCK, ''))
  // The first top-level heading is the document's title, not a section.
  const all = heads[0]?.level === 1 && heads.filter((h) => h.level === 1).length === 1 ? heads.slice(1) : heads
  const list = all.filter((h) => !CONTENTS_TITLE.test(plain(h.text)))
  if (!list.length) return []
  const top = Math.min(...list.map((h) => h.level))
  return list.filter((h) => h.level - top < levels).map((h) => ({ ...h, depth: h.level - top }))
}

const entryText = (t: string): string => plain(t).replace(/([[\]\\])/g, '\\$1')

/** The list of links to the headings (without the document's title). */
export function tocList(markdown: string, levels = tocLevels(markdown)): string {
  const list = tocHeadings(markdown, levels)
  if (!list.length) return '_No headings yet: add some (Insert → Heading) and this list fills itself in._'
  return list.map((h) => `${'  '.repeat(h.depth)}- [${entryText(h.text)}](#${h.slug})`).join('\n')
}

/** A whole contents block, ready to insert. */
export function tocBlock(markdown: string, levels = tocLevels(markdown)): string {
  return `${startMarker(levels)}\n${tocList(markdown, levels)}\n${TOC_END}`
}

export function hasToc(markdown: string): boolean {
  return TOC_BLOCK.test(markdown)
}

/** The document with its contents block rebuilt from the current headings (at its own depth, or the one given). */
export function refreshToc(markdown: string, levels = tocLevels(markdown)): string {
  if (!hasToc(markdown)) return markdown
  return markdown.replace(TOC_BLOCK, () => tocBlock(markdown, levels))
}

/** What checking a contents list found. */
export interface TocReport {
  /** Entries whose link already opened the right place. */
  ok: number
  /** Entries whose broken link was pointed at their chapter. */
  fixed: number
  /** Chapters that were missing and were added. */
  added: number
  /** Entries whose chapter could not be found (left as they are). */
  unknown: number
}

const norm = (t: string): string =>
  plain(t)
    .toLowerCase()
    .replace(/^[\divxlc]+[.):]?\s+/i, '') // "01." "IV." "3)" numbering in front
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/**
 * Checks a book's own contents list without rewriting it: every link must
 * open a heading or page that exists. A broken one is pointed at the chapter
 * with the same name; a chapter (down to the chosen depth) that the list does
 * not mention is added in its place in the order of the book. Everything else
 * (the wording, the numbering, the page numbers) stays as the book has it.
 */
export function repairContents(markdown: string, levels = DEFAULT_TOC_LEVELS): { text: string; report: TocReport } | null {
  const lines = markdown.split('\n')
  const sec = contentsSection(lines)
  if (!sec) return null
  const heads = extractHeadings(markdown)
  const slugs = new Set(heads.map((h) => h.slug))
  // Pages that exist: page 1, and every page a page break starts.
  const pages = new Set<number>([1])
  for (const m of markdown.matchAll(/<!-- suprasuta:page-break page="(\d+)" -->/g)) pages.add(Number(m[1]))
  const valid = (target: string): boolean => {
    const p = target.match(/^#page-(\d+)$/)
    return p ? pages.has(Number(p[1])) : slugs.has(target.slice(1))
  }
  const byName = new Map<string, string>()
  for (const h of heads) if (!byName.has(norm(h.text))) byName.set(norm(h.text), h.slug)
  const findSlug = (text: string): string | null => {
    const n = norm(text)
    if (!n) return null
    if (byName.has(n)) return byName.get(n)!
    // "01. Core AI and learning paradigms" ~ "Core AI and learning paradigms"
    for (const [k, v] of byName) if (k.length > 6 && (n.endsWith(k) || k.endsWith(n))) return v
    return null
  }
  const report: TocReport = { ok: 0, fixed: 0, added: 0, unknown: 0 }
  const mentioned = new Set<string>()
  const body = lines.slice(sec.head + 1, sec.end).map((l) => {
    const m = l.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/)
    if (!m) return l
    const link = m[3].match(/^\[(.+)\]\((#[^)\s]+)\)(.*)$/)
    if (link) {
      const [, text, target, rest] = link
      const slug = findSlug(text)
      if (slug) mentioned.add(slug)
      if (valid(target)) {
        report.ok++
        if (target.startsWith('#') && !target.startsWith('#page-')) mentioned.add(target.slice(1))
        return l
      }
      if (slug) {
        report.fixed++
        return `${m[1]}${m[2]} [${text}](#${slug})${rest}`
      }
      report.unknown++
      return l
    }
    // An entry without a link gets one when its chapter can be found.
    const slug = findSlug(m[3])
    if (slug) {
      mentioned.add(slug)
      report.fixed++
      return `${m[1]}${m[2]} [${m[3].trim()}](#${slug})`
    }
    report.unknown++
    return l
  })
  // Chapters the list leaves out (only when the list follows the book's headings at all).
  const wanted = tocHeadings(markdown, levels)
  const byPage = /\]\(#page-\d+\)/.test(body.join('\n'))
  const missing = byPage ? [] : wanted.filter((h) => !mentioned.has(h.slug) && !CONTENTS_TITLE.test(plain(h.text)))
  if (missing.length && mentioned.size) {
    // Each goes after the last listed entry whose chapter comes before it.
    const order = new Map(wanted.map((h, i) => [h.slug, i]))
    const entryAt = (l: string): number => {
      const t = l.match(/\]\(#([^)\s]+)\)/)?.[1]
      return t && order.has(t) ? order.get(t)! : -1
    }
    for (const h of missing) {
      const idx = order.get(h.slug)!
      let at = -1
      body.forEach((l, i) => {
        const e = entryAt(l)
        if (e >= 0 && e < idx) at = i
      })
      body.splice(at + 1, 0, `${'  '.repeat(h.depth)}- [${entryText(h.text)}](#${h.slug})`)
      report.added++
    }
  }
  const text = [...lines.slice(0, sec.head + 1), ...body, ...lines.slice(sec.end)].join('\n')
  return { text, report }
}

/** A heading that names a contents list. */
const CONTENTS_TITLE = /^(table of contents|contents|index)$/i
/** Lines inside a contents section that are not part of the list: page notes and markers. */
const KEEP_IN_SECTION = /^(\s*|<!--[\s\S]*-->|— \d+ —)$/

/**
 * The book's own contents section: a "Table of Contents" (or "Contents")
 * heading and everything up to the next heading, when it holds at least two
 * list entries or links. A converted PDF has one like this.
 */
function contentsSection(lines: string[]): { head: number; end: number } | null {
  let fence = false
  let inBlock = false
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (/^\s*(```|~~~)/.test(l)) fence = !fence
    if (isStart(l)) inBlock = true
    if (l.trim() === TOC_END) inBlock = false
    if (fence || inBlock) continue
    const m = l.match(/^#{1,6}\s+(.+?)\s*#*\s*$/)
    if (!m || !CONTENTS_TITLE.test(plain(m[1]))) continue
    let end = i + 1
    while (end < lines.length && !/^#{1,6}\s/.test(lines[end])) end++
    const entries = lines.slice(i + 1, end).filter((x) => /^\s*([-*+]|\d+\.)\s|\]\(#/.test(x)).length
    if (entries >= 2) return { head: i, end }
  }
  return null
}

/** Whether the document has its own contents list (not one the app made). */
export function hasBookContents(markdown: string): boolean {
  const lines = markdown.split('\n')
  const sec = contentsSection(lines)
  if (!sec) return false
  const s = lines.findIndex(isStart)
  return !(s > sec.head && s < sec.end)
}

/**
 * Creates or updates the table of contents, never adding a second one:
 *
 *  1. The book has its own contents list (a "Contents" heading with entries,
 *     as a converted PDF has): it is checked, not rewritten. Broken links are
 *     pointed at their chapter, missing chapters are added in order, and the
 *     book's own wording and page numbers stay (repairContents). A contents
 *     block the app added elsewhere earlier is removed, so there is only one.
 *  2. Otherwise a contents block the app made is rebuilt where it is, at the
 *     depth chosen (2 levels unless 3 were asked for).
 *  3. Otherwise a new one goes just before the first chapter or introduction:
 *     the first heading after the title (front matter such as a title page
 *     stays above it).
 */
export function placeToc(
  markdown: string,
  levels?: number
): { text: string; updated: boolean; where: 'section' | 'block' | 'new'; report?: TocReport } {
  let lines = markdown.split('\n')
  const section = contentsSection(lines)
  const s = lines.findIndex(isStart)
  const e = lines.findIndex((l, i) => i > s && l.trim() === TOC_END)
  const blockInSection = section && s > section.head && s < section.end
  if (section && !blockInSection) {
    // Take out a contents block that sits outside the book's own section.
    if (s >= 0 && e > s) {
      lines = [...lines.slice(0, s), ...lines.slice(e + 1)]
      while (s > 0 && s < lines.length && !lines[s - 1].trim() && !lines[s].trim()) lines.splice(s, 1)
    }
    const r = repairContents(lines.join('\n'), levels ?? DEFAULT_TOC_LEVELS)!
    return { text: r.text, updated: true, where: 'section', report: r.report }
  }
  if (hasToc(markdown)) return { text: refreshToc(markdown, levels ?? tocLevels(markdown)), updated: true, where: 'block' }
  levels = levels ?? DEFAULT_TOC_LEVELS

  lines = markdown.split('\n')
  let fence = false
  const heads: number[] = []
  lines.forEach((l, i) => {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence
    if (!fence && /^#{1,6}\s/.test(l)) heads.push(i)
  })
  const titleIsFirst = heads.length && /^#\s/.test(lines[heads[0]])
  let at = titleIsFirst ? (heads[1] ?? heads[0] + 1) : (heads[0] ?? 0)
  if (heads.length === 0) at = 0
  const block = tocBlock(markdown, levels)
  const before = lines.slice(0, at).join('\n').replace(/\s+$/, '')
  const after = lines.slice(at).join('\n').replace(/^\s+/, '')
  return { text: `${before ? `${before}\n\n` : ''}${block}\n\n${after}`, updated: false, where: 'new' }
}

/* ------------------------------------------------- older converted files */

const OLD_PAGE_HEADING = /^## Page (\d{1,5})\s*$/
const BREAK = /^<!-- suprasuta:page-break(?: page="\d+")? -->\s*$/

/** Whether a file still has the old big "## Page N" headings from conversion. */
export function hasOldPageHeadings(markdown: string): boolean {
  return (markdown.match(/^## Page \d{1,5}\s*$/gm) ?? []).length >= 2
}

/**
 * Turns the old "## Page N" headings into the new page notes: the number at
 * the foot of each page, and breaks that know which page follows, so contents
 * links can open it. A run-on contents paragraph is also split into entries
 * linked to their chapters.
 */
export function upgradeOldPages(markdown: string): string {
  const lines = markdown.split('\n')
  const out: string[] = []
  let current: number | null = null
  let fence = false
  const footer = (): void => {
    if (current === null) return
    while (out.length && !out[out.length - 1].trim()) out.pop()
    // The footer goes before the break that ended this page.
    let at = out.length
    if (at && BREAK.test(out[at - 1])) {
      at--
      while (at && !out[at - 1].trim()) at--
    }
    out.splice(at, 0, '', pageNumberLine(current), '')
  }
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    const m = fence ? null : OLD_PAGE_HEADING.exec(line)
    if (!m) {
      out.push(line)
      continue
    }
    const n = Number(m[1])
    footer()
    // Give the break before this page its number.
    for (let i = out.length - 1; i >= 0 && i >= out.length - 6; i--) {
      if (BREAK.test(out[i])) {
        out[i] = pageBreakLine(n)
        break
      }
    }
    current = n
  }
  footer()
  return tidyContents(out.join('\n').replace(/\n{3,}/g, '\n\n'))
}
