/**
 * Folds formatting tags in the source editor, so the Markdown stays readable.
 *
 * Colours and panels kept from a converted PDF, and the reader's highlights and
 * comments, are stored in the .md file as small HTML tags:
 *
 *   <span style="color:#2563eb">**001**</span>
 *   <mark class="mn-a mn-highlight" data-mn-id="…" data-mn-color="yellow" …>words</mark>
 *   <div class="pdf-panel" style="background:#081426;color:#fff">
 *
 * In Edit mode those tags are hidden: the words show in their colour (or with
 * their highlight) and a panel shows as a small coloured marker. Only the
 * display changes; the file keeps every tag. Each hidden tag is atomic, so the
 * cursor steps over it in one move. View → Show formatting tags turns this off.
 *
 * Kept identical to the copy in the Windows app. Change one, copy it across.
 */
import { Compartment, RangeSetBuilder, type Extension } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'

/** A colour from a tag's style, only when it is a plain colour (#hex, rgb(), a name). */
const COLOUR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]{3,20})$/i
function safeStyle(style: string): string {
  const out: string[] = []
  for (const part of style.split(';')) {
    const [k, v] = part.split(':').map((s) => s?.trim() ?? '')
    if ((k === 'color' || k === 'background' || k === 'background-color') && COLOUR.test(v)) out.push(`${k === 'background-color' ? 'background' : k}:${v}`)
  }
  return out.join(';')
}

const HIGHLIGHT: Record<string, string> = {
  yellow: 'rgba(250, 204, 21, 0.35)',
  green: 'rgba(74, 222, 128, 0.32)',
  blue: 'rgba(96, 165, 250, 0.32)',
  pink: 'rgba(244, 114, 182, 0.32)',
  orange: 'rgba(251, 146, 60, 0.35)'
}

class PanelMark extends WidgetType {
  constructor(
    readonly colour: string,
    readonly end: boolean
  ) {
    super()
  }
  eq(other: PanelMark): boolean {
    return other.colour === this.colour && other.end === this.end
  }
  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'cm-panel-mark'
    span.textContent = this.end ? '▣ end of box' : '▣ coloured box'
    if (this.colour) span.style.setProperty('--panel', this.colour)
    span.title = this.end ? 'The coloured box (from the PDF) ends here.' : 'A coloured box (from the PDF) starts here. View → Show formatting tags shows the tag itself.'
    return span
  }
  ignoreEvent(): boolean {
    return false
  }
}

/** The app's own notes in a file (page setup, page breaks, contents markers), shown as a small label. */
class NoteMark extends WidgetType {
  constructor(readonly label: string, readonly tip: string) {
    super()
  }
  eq(other: NoteMark): boolean {
    return other.label === this.label
  }
  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'cm-note-mark'
    span.textContent = this.label
    span.title = this.tip
    return span
  }
  ignoreEvent(): boolean {
    return false
  }
}

const NOTE = /<!--\s*(suprasuta:(page-setup|page-size|page-break)\b[^>]*?|toc\b[^>]*?|\/toc)\s*-->/gi
const SHOW = ' View → Show formatting tags shows the line itself.'
function noteLabel(body: string, kind: string | undefined): [string, string] {
  if (kind === 'page-setup') return ['⚙ page setup', 'Paper, margins, header and page numbers for this document (File → Page setup).' + SHOW]
  if (kind === 'page-size') return ['⚙ original page size', 'The page size of the PDF this was converted from.' + SHOW]
  if (kind === 'page-break') {
    const n = body.match(/page="(\d+)"/)?.[1]
    return [n ? `— page ${n} —` : '— page break —', 'A page break from the original document.' + SHOW]
  }
  if (body.startsWith('/')) return ['▤ end of contents', 'The contents list the app keeps up to date ends here.' + SHOW]
  return ['▤ contents list', 'The app keeps the list below up to date when you save (Insert → Table of contents).' + SHOW]
}

function noteDecorations(text: string): Deco[] {
  if (!text.includes('<!--')) return []
  const out: Deco[] = []
  NOTE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = NOTE.exec(text))) {
    const [label, tip] = noteLabel(m[1].trim(), m[2]?.toLowerCase())
    out.push({ from: m.index, to: m.index + m[0].length, deco: Decoration.replace({ widget: new NoteMark(label, tip) }) })
  }
  return out
}

const TAG = /<(\/?)(span|mark|u|s|del|ins|div)\b([^>]*)>/gi
const attr = (attrs: string, name: string): string | null => attrs.match(new RegExp(`${name}="([^"]*)"`, 'i'))?.[1] ?? null

interface Open {
  name: string
  from: number
  to: number
  kind: 'colour' | 'annotation' | 'panel' | 'other'
  style: string
  panel: string
}

type Deco = { from: number; to: number; deco: Decoration }

export function tagDecorations(text: string): Deco[] {
  const out: Deco[] = noteDecorations(text)
  if (!/<(span|mark|u|s|del|ins|div)\b/i.test(text)) return out
  const stack: Open[] = []
  TAG.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = TAG.exec(text))) {
    const [whole, close, rawName, attrs] = m
    const name = rawName.toLowerCase()
    const from = m.index
    const to = from + whole.length
    if (!close) {
      const cls = attr(attrs, 'class') ?? ''
      const style = attr(attrs, 'style') ?? ''
      let kind: Open['kind'] = 'other'
      if (/\bmn-a\b/.test(cls)) kind = 'annotation'
      else if (name === 'div' && /\bpdf-panel\b/.test(cls)) kind = 'panel'
      else if (name === 'span' && safeStyle(style)) kind = 'colour'
      let panelColour = ''
      if (kind === 'annotation') {
        const c = (attr(attrs, 'data-mn-color') ?? 'yellow').toLowerCase()
        panelColour = HIGHLIGHT[c] ?? HIGHLIGHT.yellow
      }
      if (kind === 'panel') panelColour = safeStyle(style).match(/background:([^;]+)/)?.[1] ?? ''
      stack.push({ name, from, to, kind, style: safeStyle(style), panel: panelColour })
      continue
    }
    // The matching open tag of the same kind (tags of other kinds may sit between).
    let k = stack.length - 1
    while (k >= 0 && stack[k].name !== name) k--
    if (k < 0) continue
    const open = stack.splice(k, 1)[0]
    if (open.kind === 'other') continue
    if (open.kind === 'panel') {
      out.push({ from: open.from, to: open.to, deco: Decoration.replace({ widget: new PanelMark(open.panel, false) }) })
      out.push({ from, to, deco: Decoration.replace({ widget: new PanelMark(open.panel, true) }) })
      continue
    }
    out.push({ from: open.from, to: open.to, deco: Decoration.replace({}) })
    if (open.to < from) {
      const style = open.kind === 'colour' ? open.style : `background:${open.panel}`
      out.push({ from: open.to, to: from, deco: Decoration.mark({ attributes: { style }, class: open.kind === 'annotation' ? 'cm-annot' : 'cm-coloured' }) })
    }
    out.push({ from, to, deco: Decoration.replace({}) })
  }
  return out.sort((a, b) => a.from - b.from || a.to - b.to)
}

function build(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  for (const d of tagDecorations(view.state.doc.toString())) builder.add(d.from, d.to, d.deco)
  return builder.finish()
}

const plugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = build(view)
    }
    update(u: ViewUpdate): void {
      if (u.docChanged) this.decorations = build(u.view)
    }
  },
  {
    decorations: (v) => v.decorations,
    // Hidden tags are stepped over whole; the coloured words stay editable.
    provide: (p) =>
      EditorView.atomicRanges.of((view) => {
        const all = view.plugin(p)?.decorations ?? Decoration.none
        const b = new RangeSetBuilder<Decoration>()
        const it = all.iter()
        while (it.value) {
          if (!(it.value.spec as { class?: string }).class) b.add(it.from, it.to, it.value)
          it.next()
        }
        return b.finish()
      })
  }
)

const theme = EditorView.baseTheme({
  '.cm-panel-mark': {
    display: 'inline-block',
    padding: '0 6px',
    borderRadius: '4px',
    fontSize: '0.8em',
    fontStyle: 'italic',
    opacity: '0.85',
    borderLeft: '6px solid var(--panel, rgba(127,127,127,0.5))',
    background: 'rgba(127, 127, 127, 0.14)'
  },
  '.cm-annot': { borderRadius: '2px' },
  '.cm-note-mark': {
    display: 'inline-block',
    padding: '0 6px',
    borderRadius: '4px',
    fontSize: '0.8em',
    fontStyle: 'italic',
    opacity: '0.7',
    background: 'rgba(127, 127, 127, 0.14)'
  }
})

/** The compartment that holds the folding, so it can be switched on and off. */
export const formatTagsCompartment = new Compartment()

/** Folding on (`show` false) or off (`show` true: the raw tags are shown). */
export function formatTags(show: boolean): Extension {
  return show ? [] : [plugin, theme]
}
