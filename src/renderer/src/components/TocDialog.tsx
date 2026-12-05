/**
 * Insert → Table of contents: how deep the list goes.
 *
 * Two levels (chapters and their sections) unless the reader picks three;
 * the choice is remembered for next time and written into the document's
 * contents marker, so later updates keep it.
 *
 * Kept identical across the Windows app and the web app.
 */
import { useState } from 'react'

const KEY = 'mn.tocLevels'

/** The depth chosen last time (2 if never chosen). */
export function rememberedTocLevels(): number {
  try {
    const n = Number(localStorage.getItem(KEY))
    return n === 3 ? 3 : 2
  } catch {
    return 2
  }
}

interface Props {
  /** The book has its own contents list (it is checked, not replaced). */
  bookList: boolean
  /** A contents list the app made is already in the document. */
  existing: boolean
  initial: number
  onCancel: () => void
  onApply: (levels: number) => void
}

export default function TocDialog(props: Props): React.JSX.Element {
  const [levels, setLevels] = useState(props.initial)
  const apply = (): void => {
    try {
      localStorage.setItem(KEY, String(levels))
    } catch {
      /* private mode: not remembered */
    }
    props.onApply(levels)
  }
  return (
    <div className="modal-backdrop" onMouseDown={props.onCancel}>
      <div className="modal toc-dialog" role="dialog" aria-label="Table of contents" onMouseDown={(e) => e.stopPropagation()}>
        <h3>Table of contents</h3>
        <p className="muted small">
          {props.bookList
            ? 'This document has its own contents list. It is checked, not rewritten: links that do not open their chapter are fixed and chapters it leaves out are added.'
            : props.existing
              ? 'The contents list is rebuilt from the headings, in the same place.'
              : 'A list of links to the headings goes before the first chapter. It updates itself when you save.'}
        </p>
        <label className="toc-choice">
          <input type="radio" name="toc-levels" checked={levels === 2} onChange={() => setLevels(2)} />
          <span>
            <strong>2 levels</strong> — chapters and their sections (recommended)
          </span>
        </label>
        <label className="toc-choice">
          <input type="radio" name="toc-levels" checked={levels === 3} onChange={() => setLevels(3)} />
          <span>
            <strong>3 levels</strong> — chapters, sections and sub-sections
          </span>
        </label>
        <div className="modal-actions">
          <span className="grow" />
          <button onClick={props.onCancel}>Cancel</button>
          <button className="primary" autoFocus onClick={apply}>
            {props.bookList ? 'Check contents' : props.existing ? 'Update' : 'Insert'}
          </button>
        </div>
      </div>
    </div>
  )
}
