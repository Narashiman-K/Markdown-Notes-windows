/**
 * Pasting a picture (a screenshot, an image copied from a page): keep it as a
 * picture, or read the text in it with offline OCR and paste the text.
 *
 * "Remember my choice" stores the answer on this device, so later pastes skip
 * the question; Edit → Paste picture: ask each time brings it back.
 *
 * Kept identical across the Windows app and the web app.
 */
import { useState } from 'react'
import { BUILT_IN_OCR_LANGUAGES, DOWNLOADABLE_OCR_LANGUAGES } from '../lib/ocrLanguages'

const KEY = 'mn.pasteImage'

export type PasteChoice = 'picture' | 'text'

/** The choice remembered on this device, or null to ask. */
export function rememberedPasteChoice(): PasteChoice | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'picture' || v === 'text' ? v : null
  } catch {
    return null
  }
}

export function forgetPasteChoice(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* nothing remembered */
  }
}

interface Props {
  /** The picture, to show what is being pasted. */
  preview: string
  languages: readonly string[]
  onCancel: () => void
  onChoose: (choice: PasteChoice, languages: string[]) => void
}

export default function PasteImageDialog(props: Props): React.JSX.Element {
  const [remember, setRemember] = useState(false)
  const [langs, setLangs] = useState<string[]>([...props.languages])
  const choose = (c: PasteChoice): void => {
    if (remember) {
      try {
        localStorage.setItem(KEY, c)
      } catch {
        /* private mode: not remembered */
      }
    }
    props.onChoose(c, langs.length ? langs : ['eng'])
  }
  return (
    <div className="modal-backdrop" onMouseDown={props.onCancel}>
      <div className="modal paste-image" role="dialog" aria-label="Paste a picture" onMouseDown={(e) => e.stopPropagation()}>
        <h3>Paste a picture</h3>
        <div className="paste-image-body">
          <img src={props.preview} alt="The picture being pasted" />
          <div className="paste-image-choices">
            <button className="primary" autoFocus onClick={() => choose('picture')}>
              🖼 Insert as picture
            </button>
            <span className="muted small">The picture goes into the document as it is.</span>
            <button onClick={() => choose('text')}>🔤 Extract the text (OCR)</button>
            <span className="muted small">The words in the picture are read on this computer (nothing is uploaded) and pasted as text.</span>
            <div className="paste-image-langs small">
              Text in:
              {[...BUILT_IN_OCR_LANGUAGES, ...DOWNLOADABLE_OCR_LANGUAGES.filter((l) => props.languages.includes(l.code))].map((l) => (
                <label key={l.code}>
                  <input
                    type="checkbox"
                    checked={langs.includes(l.code)}
                    onChange={(e) => setLangs((cur) => (e.target.checked ? [...cur, l.code] : cur.filter((c) => c !== l.code)))}
                  />{' '}
                  {l.name}
                </label>
              ))}
            </div>
          </div>
        </div>
        <div className="modal-actions">
          <label className="small">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember my choice (Edit → Paste picture: ask each time
            to change it)
          </label>
          <span className="grow" />
          <button onClick={props.onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
