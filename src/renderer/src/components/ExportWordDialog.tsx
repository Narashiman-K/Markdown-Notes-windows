/**
 * File → Export as Word (.docx): choose the look.
 *
 * One of the built-in style templates, or the styles of the user's own Word
 * document or template (.docx / .dotx), so the export matches their house
 * style. The choice of built-in look is remembered.
 *
 * Kept identical across the Windows app and the web app.
 */
import { useRef, useState } from 'react'
import { WORD_TEMPLATES, type WordTemplate } from '../lib/wordTemplates'

const KEY = 'mn.wordTemplate'

function remembered(): WordTemplate {
  try {
    const v = localStorage.getItem(KEY) as WordTemplate | null
    return WORD_TEMPLATES.some((t) => t.id === v) ? (v as WordTemplate) : 'clean'
  } catch {
    return 'clean'
  }
}

interface Props {
  onCancel: () => void
  onExport: (choice: { template: WordTemplate; stylesXml: string | null }) => void
}

export default function ExportWordDialog(props: Props): React.JSX.Element {
  const [template, setTemplate] = useState<WordTemplate>(remembered)
  const [own, setOwn] = useState<{ name: string; xml: string } | null>(null)
  const [useOwn, setUseOwn] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)

  const pickFile = async (file: File | undefined): Promise<void> => {
    if (!file) return
    setError('')
    const { stylesFromWordFile } = await import('../lib/docxExport')
    const xml = await stylesFromWordFile(await file.arrayBuffer())
    if (!xml) {
      setError(`“${file.name}” has no Word styles in it. Choose a .docx or .dotx file.`)
      return
    }
    setOwn({ name: file.name, xml })
    setUseOwn(true)
  }

  const go = (): void => {
    if (!useOwn) {
      try {
        localStorage.setItem(KEY, template)
      } catch {
        /* not remembered */
      }
    }
    props.onExport({ template, stylesXml: useOwn && own ? own.xml : null })
  }

  return (
    <div className="modal-backdrop" onMouseDown={props.onCancel}>
      <div className="modal toc-dialog" role="dialog" aria-label="Export as Word" onMouseDown={(e) => e.stopPropagation()}>
        <h3>Export as Word (.docx)</h3>
        <p className="muted small">
          Headings, lists, tables, pictures, colours and highlights are kept. Notes on highlights become footnotes, and the
          page setup (paper, margins, header, page numbers) carries over. Choose how it looks:
        </p>
        {WORD_TEMPLATES.map((t) => (
          <label className="toc-choice" key={t.id}>
            <input type="radio" name="word-template" checked={!useOwn && template === t.id} onChange={() => { setTemplate(t.id); setUseOwn(false) }} />
            <span>
              <strong>{t.name}</strong> — {t.about}
            </span>
          </label>
        ))}
        <label className="toc-choice">
          <input
            type="radio"
            name="word-template"
            checked={useOwn}
            onChange={() => (own ? setUseOwn(true) : input.current?.click())}
          />
          <span>
            <strong>My own Word file’s styles</strong> —{' '}
            {own ? own.name : 'use the styles of a .docx or .dotx you already have.'}{' '}
            <button type="button" className="small" onClick={() => input.current?.click()}>
              {own ? 'Change…' : 'Choose file…'}
            </button>
          </span>
        </label>
        <input
          ref={input}
          type="file"
          accept=".docx,.dotx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.wordprocessingml.template"
          style={{ display: 'none' }}
          onChange={(e) => {
            void pickFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        {error && <p className="error-text small">{error}</p>}
        <div className="modal-actions">
          <span className="grow" />
          <button onClick={props.onCancel}>Cancel</button>
          <button className="primary" autoFocus onClick={go} disabled={useOwn && !own}>
            Export
          </button>
        </div>
      </div>
    </div>
  )
}
