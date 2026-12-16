import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { renderMarkdown } from '../lib/markdown'
import { drawMermaid } from '../lib/mermaidView'
import { linkTarget } from '../lib/links'
import { sheetStyle } from '../lib/pages'
import { footerText, headerText, mmToEm, pageSetupOf } from '../lib/pageSetup'
import { buildSourceMap, indexTextNodes, domToOffset, toSourceRange, type TextNodeIndexEntry } from '../lib/align'
import { HIGHLIGHT_COLORS } from '../lib/annotations'
import type { Table } from '../lib/table'
import TableTools from './TableTools'
import type { AnnotationType } from '../../../shared/types'

export interface PreviewHandle {
  getSelectionRange: () => [number, number] | null
  /** Where the reader last clicked in the text (no selection), as a source range of one character. */
  getCaretRange: () => [number, number] | null
  getHtml: () => string
  scrollToSlug: (slug: string) => void
  scrollToAnnotation: (id: string) => void
  scrollToText: (text: string) => boolean
  clearSelection: () => void
}

interface Props {
  source: string
  zoom: number
  activeAnnotation: string | null
  onAnnotate: (type: AnnotationType, color?: string) => void
  onComment: () => void
  /** Turns the selected text into a link. */
  onLink?: () => void
  onRemoveAnnotation: (id: string) => void
  onSelectAnnotation: (id: string | null) => void
  /**
   * While reading, the size comes from the reading settings instead of the
   * zoom. An inline style beats every stylesheet rule, so leaving it on made
   * the reader's own text-size control do nothing at all.
   */
  readerMode?: boolean
  onEditAnnotationNote: (id: string) => void
  onScrollRatio?: (ratio: number) => void
  /**
   * Show the document on sheets of its original page size, one per original
   * page (lib/pages.ts). A4 for a document that recorded no size.
   */
  pageView?: boolean
  /** Leave out scanned pages' own pictures, showing only their text. */
  hideScans?: boolean
  /** Open the table editor on the table starting at this source line. */
  onTableEdit?: (line: number) => void
  /** The document's title, for a page header that shows it. */
  title?: string
  /** In page view: the page at the top of the window, and how many there are. */
  onPageInfo?: (current: number, total: number) => void
  /** Change the table starting at this source line (undoable). */
  onTableChange?: (line: number, change: (t: Table) => Table, label: string) => void
}

interface ToolbarState {
  x: number
  y: number
  visible: boolean
  flip: boolean
}

const Preview = forwardRef<PreviewHandle, Props>(function Preview(props, ref) {
  const { source, zoom, activeAnnotation } = props
  const hostRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const indexRef = useRef<{ text: string; entries: TextNodeIndexEntry[] } | null>(null)
  const mapRef = useRef<Int32Array | null>(null)
  const [toolbar, setToolbar] = useState<ToolbarState>({ x: 0, y: 0, visible: false, flip: false })
  const [hoverNote, setHoverNote] = useState<{ x: number; y: number; text: string; id: string } | null>(null)

  // Never while reading: the reader sets its own width and size.
  const pages = props.pageView === true && !props.readerMode
  const hideScans = props.hideScans === true
  const html = useMemo(() => renderMarkdown(source, { screen: true, pages, hideScans }), [source, pages, hideScans])
  // The page: the document's page setup, the original PDF's size, or A4 with narrow margins.
  const setup = useMemo(() => (pages ? pageSetupOf(source) : null), [source, pages])
  const sheet = useMemo(() => {
    if (!setup) return null
    const s: Record<string, string> = sheetStyle({ width: setup.width, height: setup.height })
    // A converted PDF's text keeps the usual inner margin; any other page uses its setup's margins.
    if (!setup.fromSource) s['--mn-page-pad'] = setup.margins.map((m) => `${mmToEm(m).toFixed(2)}em`).join(' ')
    return s
  }, [setup])
  const onPageInfoRef = useRef(props.onPageInfo)
  onPageInfoRef.current = props.onPageInfo
  const titleRef = useRef(props.title ?? '')
  titleRef.current = props.title ?? ''

  /**
   * A document without its own page breaks (anything not converted from a
   * PDF) is laid out on sheets here: blocks go onto a sheet until the next
   * would run past its bottom margin, then a new sheet starts. A heading is
   * never left alone at the foot of a sheet. Each sheet gets its header and
   * number from the page setup. Runs again when pictures finish loading.
   */
  const paginate = useCallback((): void => {
    const host = hostRef.current
    if (!host || !setup) return
    // Undo an earlier split: everything back on the first sheet.
    host.querySelectorAll(':scope > .mn-sheet-head, :scope .mn-sheet-head, :scope .mn-sheet-foot').forEach((el) => el.remove())
    const auto = Array.from(host.querySelectorAll<HTMLElement>(':scope > section.mn-sheet.mn-auto'))
    const first = host.querySelector<HTMLElement>(':scope > section.mn-sheet')
    if (!first) return
    for (const s of auto) {
      while (s.firstChild) first.appendChild(s.firstChild)
      s.remove()
    }
    const ownBreaks = source.includes('suprasuta:page-break')
    if (!ownBreaks) {
      const cs = getComputedStyle(first)
      const pageH = parseFloat(getComputedStyle(host).getPropertyValue('--mn-page-h')) * parseFloat(getComputedStyle(host).fontSize) || first.clientHeight
      const limit = pageH - parseFloat(cs.paddingBottom)
      let sheet = first
      for (let guard = 0; guard < 2000; guard++) {
        const kids = Array.from(sheet.children) as HTMLElement[]
        let cut = -1
        for (let k = 1; k < kids.length; k++) {
          if (kids[k].offsetTop + kids[k].offsetHeight > limit) {
            cut = k
            break
          }
        }
        if (cut < 0) break
        // Keep a heading with what follows it.
        while (cut > 1 && /^H[1-6]$/.test(kids[cut - 1].tagName)) cut--
        const next = document.createElement('section')
        next.className = 'mn-sheet mn-auto'
        sheet.after(next)
        for (const el of kids.slice(cut)) next.appendChild(el)
        sheet = next
      }
    }
    // Header and page number on every sheet (a converted page keeps its own number line).
    const sheets = Array.from(host.querySelectorAll<HTMLElement>('.mn-sheet:not(.mn-sheet-original)'))
    const head = headerText(setup, titleRef.current)
    sheets.forEach((s, i) => {
      if (head && (i > 0 || setup.first)) {
        const h = document.createElement('div')
        h.className = 'mn-sheet-head'
        h.dataset.mnIgnore = ''
        h.setAttribute('aria-hidden', 'true')
        h.textContent = head
        s.prepend(h)
      }
      const n = footerText(setup, i, sheets.length)
      if (n && !s.querySelector('.mn-page-num')) {
        const f = document.createElement('div')
        f.className = 'mn-sheet-foot'
        f.dataset.mnIgnore = ''
        f.setAttribute('aria-hidden', 'true')
        f.textContent = n
        s.appendChild(f)
      }
    })
    reportPage()
  }, [setup, source]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Which sheet is at the top of the window. */
  const reportPage = (): void => {
    const host = hostRef.current
    const scroller = scrollRef.current
    if (!host || !scroller || !pages) return
    const sheets = Array.from(host.querySelectorAll<HTMLElement>('.mn-sheet:not(.mn-sheet-original)'))
    if (!sheets.length) return
    const top = scroller.getBoundingClientRect().top + 40
    let current = 1
    sheets.forEach((s, i) => {
      if (s.getBoundingClientRect().top <= top) current = i + 1
    })
    onPageInfoRef.current?.(current, sheets.length)
  }

  useLayoutEffect(() => {
    if (!pages) {
      onPageInfoRef.current?.(0, 0)
      return
    }
    paginate()
    // Pictures change the height of what holds them once they load.
    const host = hostRef.current
    let timer = 0
    const again = (): void => {
      window.clearTimeout(timer)
      timer = window.setTimeout(paginate, 150)
    }
    const imgs = Array.from(host?.querySelectorAll('img') ?? []).filter((i) => !i.complete)
    imgs.forEach((i) => i.addEventListener('load', again, { once: true }))
    window.addEventListener('resize', again)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('resize', again)
    }
  }, [html, pages, paginate])

  // Re-index the rendered DOM whenever the document changes.
  useEffect(() => {
    if (!hostRef.current) return
    indexRef.current = indexTextNodes(hostRef.current)
    mapRef.current = buildSourceMap(source, indexRef.current.text)
    setToolbar((t) => ({ ...t, visible: false }))
  }, [html, source])

  // Draw Mermaid diagrams (loaded only when the document has one).
  useEffect(() => {
    if (hostRef.current && html.includes('mn-mermaid')) void drawMermaid(hostRef.current).then(() => paginate())
  }, [html])

  const getSelectionRange = useCallback((): [number, number] | null => {
    const sel = window.getSelection()
    const host = hostRef.current
    const index = indexRef.current
    const map = mapRef.current
    if (!sel || sel.isCollapsed || !host || !index || !map) return null
    const range = sel.getRangeAt(0)
    if (!host.contains(range.commonAncestorContainer)) return null

    const start = domToOffset(index.entries, range.startContainer, range.startOffset)
    const end = domToOffset(index.entries, range.endContainer, range.endOffset)
    if (start === null || end === null || end <= start) return null
    return toSourceRange(map, start, end)
  }, [])

  const getCaretRange = useCallback((): [number, number] | null => {
    const sel = window.getSelection()
    const host = hostRef.current
    const index = indexRef.current
    const map = mapRef.current
    if (!sel || !sel.rangeCount || !host || !index || !map) return null
    const range = sel.getRangeAt(0)
    if (!host.contains(range.startContainer)) return null
    const at = domToOffset(index.entries, range.startContainer, range.startOffset)
    if (at === null) return null
    return toSourceRange(map, at, at + 1)
  }, [])

  useImperativeHandle(ref, () => ({
    getSelectionRange,
    getCaretRange,
    getHtml: () => hostRef.current?.innerHTML ?? '',
    scrollToSlug: (slug: string) => {
      hostRef.current?.querySelector(`#${CSS.escape(slug)}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    },
    scrollToAnnotation: (id: string) => {
      const el = hostRef.current?.querySelector(`[data-mn-id="${CSS.escape(id)}"]`)
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    },
    /** Finds a passage in the rendered text and scrolls to it with a flash. */
    scrollToText: (text: string) => {
      const host = hostRef.current
      const index = indexRef.current
      if (!host || !index) return false

      const needle = text.replace(/\s+/g, ' ').trim().slice(0, 60).toLowerCase()
      if (needle.length < 4) return false
      const hay = index.text.replace(/\s+/g, ' ').toLowerCase()
      const at = hay.indexOf(needle)
      if (at === -1) return false

      // Map the normalised hit back to a text node and scroll its element.
      let scanned = 0
      for (const entry of index.entries) {
        const normalisedLength = (entry.node.nodeValue ?? '').replace(/\s+/g, ' ').length
        if (scanned + normalisedLength >= at) {
          const el = entry.node.parentElement
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' })
            el.classList.add('mn-flash')
            window.setTimeout(() => el.classList.remove('mn-flash'), 1600)
            return true
          }
        }
        scanned += normalisedLength
      }
      return false
    },
    clearSelection: () => {
      window.getSelection()?.removeAllRanges()
      setToolbar((t) => ({ ...t, visible: false }))
    }
  }))

  // Floating selection toolbar
  useEffect(() => {
    function onSelectionChange(): void {
      const sel = window.getSelection()
      const host = hostRef.current
      if (!sel || sel.isCollapsed || !host || sel.rangeCount === 0) {
        setToolbar((t) => (t.visible ? { ...t, visible: false } : t))
        return
      }
      const range = sel.getRangeAt(0)
      if (!host.contains(range.commonAncestorContainer)) {
        setToolbar((t) => (t.visible ? { ...t, visible: false } : t))
        return
      }
      const rect = range.getBoundingClientRect()
      if (!rect.width && !rect.height) return
      // Keep the bar inside the window: flip below when the selection is near
      // the top, and clamp horizontally so it never runs off an edge.
      const flip = rect.top < 130
      const half = 130
      setToolbar({
        x: Math.max(half, Math.min(rect.left + rect.width / 2, window.innerWidth - half)),
        y: flip ? rect.bottom + 10 : rect.top - 8,
        visible: true,
        flip
      })
    }
    document.addEventListener('selectionchange', onSelectionChange)
    return () => document.removeEventListener('selectionchange', onSelectionChange)
  }, [])

  // Click / hover on existing annotations
  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    function onClick(e: MouseEvent): void {
      const target = (e.target as HTMLElement).closest('[data-mn-id]') as HTMLElement | null
      props.onSelectAnnotation(target?.dataset.mnId ?? null)
      /*
       * Links. The written href decides, not the resolved one: a relative
       * link such as "chapter2.xhtml" (from a converted EPUB) resolves to an
       * http address of the app itself, and was being opened as a web page,
       * which came up blank.
       *   #target   scrolls to it within the document;
       *   http(s):  and mailto: open outside the app;
       *   anything else (a file that is not here) does nothing.
       */
      const anchor = (e.target as HTMLElement).closest('a') as HTMLAnchorElement | null
      const written = anchor?.getAttribute('href') ?? ''
      if (anchor && written) {
        e.preventDefault()
        // A web address written without https:// (astrology.suprasuta.in) opens too.
        const go = linkTarget(written)
        if (go.kind === 'anchor') {
          hostRef.current?.querySelector(`[id="${CSS.escape(go.id)}"]`)?.scrollIntoView({ block: 'start' })
        } else if (go.kind === 'external') {
          window.open(go.url, '_blank')
        }
      }
    }

    function onOver(e: MouseEvent): void {
      const target = (e.target as HTMLElement).closest('[data-mn-note]') as HTMLElement | null
      if (!target) {
        setHoverNote(null)
        return
      }
      const rect = target.getBoundingClientRect()
      setHoverNote({
        x: rect.left,
        y: rect.bottom + 6,
        text: target.dataset.mnNote ?? '',
        id: target.dataset.mnId ?? ''
      })
    }

    host.addEventListener('click', onClick)
    host.addEventListener('mouseover', onOver)
    return () => {
      host.removeEventListener('click', onClick)
      host.removeEventListener('mouseover', onOver)
    }
  }, [props])

  // Highlight the active annotation
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    host.querySelectorAll('.mn-active').forEach((el) => el.classList.remove('mn-active'))
    if (activeAnnotation) {
      host.querySelectorAll(`[data-mn-id="${CSS.escape(activeAnnotation)}"]`).forEach((el) => el.classList.add('mn-active'))
    }
  }, [activeAnnotation, html])

  const selectedAnnotationId = (): string | null => {
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0) return null
    const node = sel.getRangeAt(0).commonAncestorContainer
    const el = (node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as HTMLElement))?.closest('[data-mn-id]')
    return (el as HTMLElement | null)?.dataset.mnId ?? null
  }

  return (
    <div className="preview-host">
      <div
        ref={scrollRef}
        className={`preview-scroll${pages ? ' page-view' : ''}`}
        onScroll={(e) => {
          const el = e.currentTarget
          props.onScrollRatio?.(el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight))
          reportPage()
        }}
      >
        <article
          ref={hostRef}
          className={`markdown-body${pages ? ' mn-page-view' : ''}`}
          style={props.readerMode ? undefined : ({ fontSize: `${zoom * 16}px`, ...sheet } as React.CSSProperties)}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>

      {toolbar.visible && (
        <div
          className={`sel-toolbar${toolbar.flip ? ' flip' : ''}`}
          data-mn-ignore
          style={{ left: toolbar.x, top: toolbar.y }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {Object.entries(HIGHLIGHT_COLORS).map(([name, hex]) => (
            <button
              key={name}
              className="swatch"
              title={`Highlight ${name}`}
              style={{ background: hex }}
              onClick={() => props.onAnnotate('highlight', name)}
            />
          ))}
          <span className="sep" />
          <button title="Underline (Ctrl+U)" onClick={() => props.onAnnotate('underline')}>
            <u>U</u>
          </button>
          <button title="Strikethrough" onClick={() => props.onAnnotate('strike')}>
            <s>S</s>
          </button>
          <button title="Bold emphasis" onClick={() => props.onAnnotate('bold')}>
            <b>B</b>
          </button>
          <span className="sep" />
          <button title="Add comment" onClick={props.onComment}>
            💬
          </button>
          {props.onLink && (
            <button title="Make a link (Ctrl+K)" onClick={props.onLink}>
              🔗
            </button>
          )}
          <button
            title="Remove annotation"
            onClick={() => {
              const id = selectedAnnotationId()
              if (id) props.onRemoveAnnotation(id)
            }}
          >
            ⌫
          </button>
        </div>
      )}

      <TableTools
        hostRef={hostRef}
        scrollerRef={scrollRef}
        source={source}
        html={html}
        enabled={!!props.onTableChange && !props.readerMode}
        onTableEdit={props.onTableEdit}
        onTableChange={props.onTableChange}
      />

      {hoverNote && (
        <div className="note-tip" data-mn-ignore style={{ left: hoverNote.x, top: hoverNote.y }}>
          <div className="note-tip-text">{hoverNote.text}</div>
          <button className="link" onClick={() => props.onEditAnnotationNote(hoverNote.id)}>
            Edit
          </button>
        </div>
      )}
    </div>
  )
})

export default Preview
