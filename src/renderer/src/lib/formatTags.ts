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
  if (!/<(span|mark|u|s|del|ins|div)\b/i.test(text)) return []
  const out: Deco[] = []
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
  '.cm-annot': { borderRadius: '2px' }
})

/** The compartment that holds the folding, so it can be switched on and off. */
export const formatTagsCompartment = new Compartment()

/** Folding on (`show` false) or off (`show` true: the raw tags are shown). */
export function formatTags(show: boolean): Extension {
  return show ? [] : [plugin, theme]
}
