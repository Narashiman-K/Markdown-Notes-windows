/**
 * File → Page setup: paper size and direction, margins, a header, page
 * numbers and the number to start from. Saved into the document (one hidden
 * line, lib/pageSetup.ts), so the page view and printing follow it.
 *
 * Kept identical across the Windows app and the web app.
 */
import { useState } from 'react'
import { MARGINS, PAPERS, type FooterKind, type HeaderKind, type PageSetup, type Paper } from '../lib/pageSetup'

interface Props {
  setup: PageSetup & { fromSource?: boolean }
  onCancel: () => void
  onApply: (setup: PageSetup) => void
}

const MM_PER_PT = 25.4 / 72

export default function PageSetupDialog(props: Props): React.JSX.Element {
  const s0 = props.setup
  const landscape0 = s0.width > s0.height
  const [paper, setPaper] = useState<Paper>(s0.paper)
  const [landscape, setLandscape] = useState(landscape0)
  // Custom size in millimetres (portrait).
  const [customW, setCustomW] = useState(Math.round(Math.min(s0.width, s0.height) * MM_PER_PT))
  const [customH, setCustomH] = useState(Math.round(Math.max(s0.width, s0.height) * MM_PER_PT))
  const [margins, setMargins] = useState<[number, number, number, number]>(s0.margins)
  const [header, setHeader] = useState<HeaderKind>(s0.header)
  const [headerText, setHeaderText] = useState(s0.headerText)
  const [footer, setFooter] = useState<FooterKind>(s0.footer)
  const [start, setStart] = useState(s0.start)
  const [first, setFirst] = useState(s0.first)

  const preset = (Object.entries(MARGINS) as Array<[string, number[]]>).find(([, m]) => m.every((v, i) => Math.abs(v - margins[i]) < 0.05))?.[0] ?? 'custom'

  const apply = (): void => {
    let [w, h] = paper === 'Custom' ? [customW / MM_PER_PT, customH / MM_PER_PT] : PAPERS[paper]
    if (landscape !== w > h) [w, h] = [h, w]
    props.onApply({ paper, width: w, height: h, margins, header, headerText, footer, start: Math.max(0, start || 0), first })
  }
  const side = (i: number, label: string): React.JSX.Element => (
    <label className="ps-mm">
      {label}
      <input
        type="number"
        min={0}
        max={80}
        step={0.5}
        value={margins[i]}
        onChange={(e) => {
          const next = [...margins] as [number, number, number, number]
          next[i] = Math.max(0, Math.min(80, Number(e.target.value) || 0))
          setMargins(next)
        }}
      />
      mm
    </label>
  )

  return (
    <div className="modal-backdrop" onMouseDown={props.onCancel}>
      <div className="modal page-setup" role="dialog" aria-label="Page setup" onMouseDown={(e) => e.stopPropagation()}>
        <h3>Page setup</h3>
        {s0.fromSource && <p className="muted small">This document keeps the page size of the PDF it came from. Changing it here sets its own.</p>}

        <fieldset>
          <legend>Paper</legend>
          <select value={paper} onChange={(e) => setPaper(e.target.value as Paper)}>
            {(Object.keys(PAPERS) as Paper[]).map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
            <option value="Custom">Custom size…</option>
          </select>
          {paper === 'Custom' && (
            <>
              <label className="ps-mm">
                Width <input type="number" min={50} max={1000} value={customW} onChange={(e) => setCustomW(Number(e.target.value) || 210)} /> mm
              </label>
              <label className="ps-mm">
                Height <input type="number" min={50} max={1000} value={customH} onChange={(e) => setCustomH(Number(e.target.value) || 297)} /> mm
              </label>
            </>
          )}
          <label>
            <input type="radio" checked={!landscape} onChange={() => setLandscape(false)} /> Portrait
          </label>
          <label>
            <input type="radio" checked={landscape} onChange={() => setLandscape(true)} /> Landscape
          </label>
        </fieldset>

        <fieldset>
          <legend>Margins</legend>
          <select value={preset} onChange={(e) => e.target.value !== 'custom' && setMargins(MARGINS[e.target.value as keyof typeof MARGINS])}>
            <option value="narrow">Narrow (12.7 mm)</option>
            <option value="normal">Normal (25.4 mm)</option>
            <option value="wide">Wide</option>
            <option value="custom">Custom</option>
          </select>
          <div className="ps-margins">
            {side(0, 'Top')}
            {side(2, 'Bottom')}
            {side(3, 'Left')}
            {side(1, 'Right')}
          </div>
        </fieldset>

        <fieldset>
          <legend>Header</legend>
          <select value={header} onChange={(e) => setHeader(e.target.value as HeaderKind)}>
            <option value="none">None</option>
            <option value="title">Document title</option>
            <option value="date">Today’s date</option>
            <option value="title-date">Title and date</option>
            <option value="custom">My own words…</option>
          </select>
          {header === 'custom' && <input className="ps-text" value={headerText} maxLength={120} placeholder="Header text" onChange={(e) => setHeaderText(e.target.value)} />}
        </fieldset>

        <fieldset>
          <legend>Page numbers</legend>
          <select value={footer} onChange={(e) => setFooter(e.target.value as FooterKind)}>
            <option value="page-of">Page 3 of 12</option>
            <option value="page">3</option>
            <option value="none">None</option>
          </select>
          <label className="ps-mm">
            Start at <input type="number" min={0} max={9999} value={start} onChange={(e) => setStart(Number(e.target.value))} />
          </label>
          <label>
            <input type="checkbox" checked={!first} onChange={(e) => setFirst(!e.target.checked)} /> No header or number on the first page (a title page)
          </label>
        </fieldset>

        <div className="modal-actions">
          <span className="muted small grow">Saved in the document; the page view and printing follow it.</span>
          <button onClick={props.onCancel}>Cancel</button>
          <button className="primary" onClick={apply}>
            Apply
          </button>
        </div>
      </div>
    </div>
  )
}
