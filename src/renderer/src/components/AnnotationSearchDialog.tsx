/**
 * Annotate → Search highlights and notes in all documents.
 *
 * The documents come from a folder (chosen once, remembered) plus the one that
 * is open. Type to search; pick a kind or a colour; click a result to open its
 * document at that highlight; or keep all the results as a new document.
 *
 * Kept identical across the Windows app and the web app.
 */
import { useEffect, useMemo, useState } from 'react'
import { collectNotes, notesDocument, searchNotes, type NoteDoc, type NoteHit, type NoteKind } from '../lib/annotationSearch'

interface Props {
  /** Reads the folder's annotated documents; `choose` asks for a (new) folder. */
  scan: (choose: boolean) => Promise<{ folder: string | null; docs: NoteDoc[]; scanned: number } | null>
  /** The document that is open, searched too. */
  current: NoteDoc | null
  onOpen: (hit: NoteHit) => void
  onKeep: (markdown: string) => void
  onClose: () => void
}

const COLOURS = ['yellow', 'green', 'blue', 'pink']

export default function AnnotationSearchDialog(props: Props): React.JSX.Element {
  const [folder, setFolder] = useState<string | null>(null)
  const [docs, setDocs] = useState<NoteDoc[]>([])
  const [scanned, setScanned] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<NoteKind>('all')
  const [color, setColor] = useState('')

  const load = async (choose: boolean): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      const r = await props.scan(choose)
      if (r) {
        setFolder(r.folder)
        setDocs(r.docs)
        setScanned(r.scanned)
      }
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }
  useEffect(() => {
    void load(false)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // The open document, unless the folder already has it.
  const all = useMemo(() => {
    const list = [...docs]
    if (props.current && !list.some((d) => d.path === props.current!.path)) list.unshift(props.current)
    return collectNotes(list)
  }, [docs, props.current])
  const hits = useMemo(() => searchNotes(all, query, kind, color), [all, query, kind, color])
  const docCount = new Set(all.map((h) => h.doc.path)).size

  const mark = (text: string): React.ReactNode => {
    const words = query.trim().split(/\s+/).filter((w) => w.length > 1)
    if (!words.length) return text
    const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
    return text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
  }

  let lastDoc = ''
  return (
    <div className="modal-backdrop" onMouseDown={props.onClose}>
      <div className="modal note-search" role="dialog" aria-label="Search highlights and notes" onMouseDown={(e) => e.stopPropagation()}>
        <h3>Search highlights and notes</h3>
        <div className="ns-folder small">
          {busy ? (
            'Reading the folder…'
          ) : folder ? (
            <>
              In <strong>{folder}</strong> ({scanned} document{scanned === 1 ? '' : 's'} read, {docCount} with highlights or notes)
              {props.current ? ' and the open document' : ''}.
            </>
          ) : (
            <>Only the open document so far. Choose the folder your documents are in to search them all.</>
          )}{' '}
          <button className="link" disabled={busy} onClick={() => void load(true)}>
            {folder ? 'Change folder…' : 'Choose folder…'}
          </button>
        </div>
        <div className="ns-bar">
          <input autoFocus placeholder="Search words in highlights, notes or chapter names" value={query} onChange={(e) => setQuery(e.target.value)} />
          <select value={kind} onChange={(e) => setKind(e.target.value as NoteKind)}>
            <option value="all">Everything</option>
            <option value="highlight">Highlights</option>
            <option value="note">With a note</option>
            <option value="comment">Comments</option>
            <option value="underline">Underlines</option>
          </select>
          <select value={color} onChange={(e) => setColor(e.target.value)}>
            <option value="">Any colour</option>
            {COLOURS.map((c) => (
              <option key={c} value={c}>
                {c[0].toUpperCase() + c.slice(1)}
              </option>
            ))}
          </select>
        </div>
        {error && <div className="warn small">{error}</div>}
        <div className="ns-results">
          {!hits.length && !busy && <div className="muted small">{all.length ? 'Nothing matches.' : 'No highlights or notes found yet.'}</div>}
          {hits.slice(0, 500).map((h) => {
            const head = h.doc.path !== lastDoc ? <div className="ns-doc">{h.doc.name}</div> : null
            lastDoc = h.doc.path
            return (
              <div key={`${h.doc.path}#${h.id}`}>
                {head}
                <button className="ns-hit" onClick={() => props.onOpen(h)} title="Open the document at this highlight">
                  <span className={`ns-swatch ns-${h.type === 'highlight' ? h.color || 'yellow' : h.type}`} />
                  <span className="ns-text">
                    {h.text && <span>{mark(h.text)}</span>}
                    {h.note && <span className="ns-note">💬 {mark(h.note)}</span>}
                    <span className="ns-where muted">
                      {h.chapter || 'Start'}
                      {h.page ? ` · page ${h.page}` : ''}
                    </span>
                  </span>
                </button>
              </div>
            )
          })}
          {hits.length > 500 && <div className="muted small">Showing the first 500 of {hits.length}. Narrow the search to see the rest.</div>}
        </div>
        <div className="modal-actions">
          <span className="muted small grow">
            {hits.length} found{docCount ? ` in ${new Set(hits.map((h) => h.doc.path)).size} document${new Set(hits.map((h) => h.doc.path)).size === 1 ? '' : 's'}` : ''}.
          </span>
          <button disabled={!hits.length} onClick={() => props.onKeep(notesDocument(hits, query))}>
            Keep the results as a document
          </button>
          <button onClick={props.onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}
