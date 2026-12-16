/**
 * Annotate → Study sheet: every highlight, underline and comment in the
 * document, in reading order, as a new document to revise from.
 *
 * Each one sits under the chapter it is in (the heading above it), with its
 * page when the document has pages (a converted PDF), its colour, and the
 * reader's own note beneath it. The original document is not changed.
 *
 * Kept identical to the copy in the Windows app. Change one, copy it across.
 */
import { TAG_NAMES as TAGS, findMatchingClose, unescapeAttr } from './annotations'

export interface SheetEntry {
  id: string
  type: string
  color: string
  note: string
  text: string
  chapter: string
  page: number | null
}

const attr = (tag: string, name: string): string => {
  const m = new RegExp(`${name}="([^"]*)"`, 'i').exec(tag)
  return m ? unescapeAttr(m[1]) : ''
}

const plain = (s: string): string =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]+/g, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!|<>~])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()

/** Every annotation, in the order it appears, with the chapter and page it is in. */
export function sheetEntries(source: string): SheetEntry[] {
  const re = new RegExp(`<(${TAGS.join('|')})\\b[^>]*data-mn-id="[^"]+"[^>]*>`, 'gi')
  const byId = new Map<string, SheetEntry>()
  const order: SheetEntry[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(source))) {
    const tag = m[0]
    const id = attr(tag, 'data-mn-id')
    const close = findMatchingClose(source, m[1], m.index + tag.length)
    const text = plain(close ? source.slice(m.index + tag.length, close[0]) : '')
    const existing = byId.get(id)
    if (existing) {
      // One annotation spread over several pieces (across a list or a table): one entry.
      if (text) existing.text = `${existing.text} ${text}`.trim()
      continue
    }
    const before = source.slice(0, m.index)
    const heads = [...before.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)]
    const breaks = [...before.matchAll(/<!-- suprasuta:page-break page="(\d+)" -->/g)]
    const entry: SheetEntry = {
      id,
      type: attr(tag, 'data-mn-type') || 'highlight',
      color: attr(tag, 'data-mn-color'),
      note: attr(tag, 'data-mn-note'),
      text,
      chapter: heads.length ? plain(heads[heads.length - 1][1]) : '',
      page: breaks.length ? Number(breaks[breaks.length - 1][1]) : /suprasuta:page-break/.test(source) ? 1 : null
    }
    byId.set(id, entry)
    order.push(entry)
  }
  return order.filter((e) => e.text || e.note)
}

const COLOUR_MARK: Record<string, string> = { yellow: '🟨', green: '🟩', blue: '🟦', pink: '🟪', purple: '🟪', orange: '🟧', red: '🟥' }

function mark(e: SheetEntry): string {
  if (e.type === 'comment') return '💬'
  if (e.type === 'underline') return '⎁'
  if (e.type === 'strike') return '✂'
  return COLOUR_MARK[e.color.toLowerCase()] ?? '🟨'
}

/** The study sheet as Markdown, or null when the document has no annotations. */
export function studySheet(source: string, title: string, now = new Date()): string | null {
  const entries = sheetEntries(source)
  if (!entries.length) return null
  const notes = entries.filter((e) => e.note).length
  const date = now.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
  const out: string[] = [
    `# Study sheet: ${title}`,
    '',
    // Counted as passages: a comment is a marked passage too, so "2 highlights and 1 note" miscounted.
    `_${entries.length} marked passage${entries.length === 1 ? '' : 's'}${notes ? `, ${notes} with a note` : ''}, from “${title}”, in reading order. Made on ${date}._`,
    ''
  ]
  let chapter: string | null = null
  for (const e of entries) {
    if (e.chapter !== chapter) {
      chapter = e.chapter
      out.push(`## ${chapter || 'Before the first chapter'}`, '')
    }
    if (e.text) out.push(`> ${mark(e)} ${e.text}${e.page ? ` *(page ${e.page})*` : ''}`, '')
    if (e.note) out.push(`**Note:** ${e.note}${!e.text && e.page ? ` *(page ${e.page})*` : ''}`, '')
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}
