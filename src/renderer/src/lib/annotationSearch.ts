/**
 * Annotate → Search highlights and notes: one search over the highlights,
 * underlines and comments in every document of a folder (and the one open).
 *
 * The app reads the folder's Markdown files (the Windows app: any folder it is
 * shown; the web app: a folder chosen in Chrome or Edge), keeps only those
 * with annotations, and this file finds the matches. Each result knows its
 * document, chapter and page, so opening it lands on the very highlight.
 *
 * Kept identical to the copy in the Windows app. Change one, copy it across.
 */
import { sheetEntries, type SheetEntry } from './studySheet'

export interface NoteDoc {
  /** Shown to the reader. */
  name: string
  /** Where to open it from: a file path (Windows) or a key the web app knows. */
  path: string
  text: string
}

export interface NoteHit extends SheetEntry {
  doc: NoteDoc
}

export type NoteKind = 'all' | 'highlight' | 'note' | 'comment' | 'underline'

/** Every annotation in the documents, in document order. */
export function collectNotes(docs: NoteDoc[]): NoteHit[] {
  const out: NoteHit[] = []
  for (const doc of docs) for (const e of sheetEntries(doc.text)) out.push({ ...e, doc })
  return out
}

const fold = (s: string): string => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()

/**
 * The annotations matching every word of the query (in their text, note,
 * chapter or document name), of the kind and colour asked for.
 */
export function searchNotes(all: NoteHit[], query: string, kind: NoteKind = 'all', color = ''): NoteHit[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return all.filter((h) => {
    if (kind === 'note' && !h.note) return false
    if (kind === 'highlight' && h.type !== 'highlight') return false
    if (kind === 'comment' && h.type !== 'comment') return false
    if (kind === 'underline' && h.type !== 'underline') return false
    if (color && (h.type !== 'highlight' || h.color.toLowerCase() !== color)) return false
    if (!words.length) return true
    const hay = fold(`${h.text} ${h.note} ${h.chapter} ${h.doc.name}`)
    return words.every((w) => hay.includes(w))
  })
}

/** The results as Markdown, to keep (grouped by document, then chapter). */
export function notesDocument(hits: NoteHit[], query: string): string {
  const out = [`# Highlights and notes${query.trim() ? `: “${query.trim()}”` : ''}`, '', `_${hits.length} found._`, '']
  let doc = ''
  let chapter: string | null = null
  for (const h of hits) {
    if (h.doc.path !== doc) {
      doc = h.doc.path
      chapter = null
      out.push(`## ${h.doc.name}`, '')
    }
    if (h.chapter !== chapter) {
      chapter = h.chapter
      if (chapter) out.push(`### ${chapter}`, '')
    }
    if (h.text) out.push(`> ${h.text}${h.page ? ` *(page ${h.page})*` : ''}`, '')
    if (h.note) out.push(`**Note:** ${h.note}`, '')
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}
