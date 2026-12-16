import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Toolbar from './components/Toolbar'
import Preview, { type PreviewHandle } from './components/Preview'
import Editor, { type EditorHandle } from './components/Editor'
import Sidebar from './components/Sidebar'
import FindBar from './components/FindBar'
import NoteDialog from './components/NoteDialog'
import MindMapView from './components/MindMapView'
import TableEditor, { TableSizePicker } from './components/TableEditor'
import { linesOf, newTable, parseTable, replaceLines, serializeTable, tableAtLine, type Table, type TableRange } from './lib/table'
import AboutDialog from './components/AboutDialog'
import ConvertDialog from './components/ConvertDialog'
import MergeDialog from './components/MergeDialog'
import { normaliseOcrLanguages } from './lib/ocrLanguages'
import {
  annotationSummary,
  describeImport,
  exportAnnotations,
  importAnnotations,
  annotationsNotInFile,
  parseAnnotationsFile
} from './lib/annotationTransfer'
import AiPanel from './components/AiPanel'
import DiffDialog from './components/DiffDialog'
import { analyticsAvailable, analyticsNoticeDue, analyticsOn, commandName, setAnalytics, startAnalytics, track } from './lib/analytics'
import VersionsDialog from './components/VersionsDialog'
import DiagramDialog from './components/DiagramDialog'
import TocDialog, { rememberedTocLevels } from './components/TocDialog'
import ExportWordDialog from './components/ExportWordDialog'
import PageSetupDialog from './components/PageSetupDialog'
import { studySheet } from './lib/studySheet'
import AnnotationSearchDialog from './components/AnnotationSearchDialog'
import { pageSetupOf, printPageCss, writePageSetup } from './lib/pageSetup'
import PasteImageDialog, { forgetPasteChoice, rememberedPasteChoice, type PasteChoice } from './components/PasteImageDialog'
import DocEditor, { type DocEditorHandle } from './components/DocEditor'
import { insertAfter } from './lib/docBlocks'
import { undoScope } from './lib/undoScope'
import { installEscapeClose } from './lib/escapeClose'
import { markdownLink, normaliseUrl } from './lib/links'
import AiToolsDialog, { type AiTool } from './components/AiToolsDialog'
import { pathKey, snapshot } from './lib/versions'
import { installSignature, signatureComment } from './lib/signature'
import { findQuoteRange, type AiMode } from './lib/aiPrompts'
import { featureRequestUrl } from '../../shared/brand'
import type { Chunk, SourceDoc } from './lib/retrieval'
import {
  EMPTY_HISTORY,
  canRedo,
  canUndo,
  record,
  redo as redoHistory,
  undo as undoHistory,
  type HistoryState
} from './lib/history'
import { extractHeadings, documentStats, renderMarkdown, standaloneHtml } from './lib/markdown'
import { readPageSize, hasScans, removeScans } from './lib/pages'
import { placeToc, refreshToc, hasToc, hasOldPageHeadings, upgradeOldPages, tocLevels, hasBookContents } from './lib/toc'
import {
  applyAnnotation,
  listAnnotations,
  removeAnnotation,
  removeAllAnnotations,
  updateNote,
  repairPictures
} from './lib/annotations'
import { wrapSelection, prefixLines, insertBlock, TABLE_SNIPPET, toFileUrl } from './lib/editing'
import { DEFAULT_BLOCK_TINTS, type BlockKind } from './lib/blockTints'
import { linkScrollers, previewScrollTarget, type ScrollSyncTarget } from './lib/syncScroll'
import LivePreview, { type PreviewFormat } from './components/LivePreview'
import ReaderControls from './components/ReaderControls'
import CompareView, { type CompareSource } from './components/CompareView'
import DictationPanel from './components/DictationPanel'
import ReadAloudPanel from './components/ReadAloudPanel'
import { DEFAULT_READ, type ReadOptions } from './lib/speech/readAloud'
import { DEFAULT_DICTATION, type DictationSettings } from './lib/speech/dictation'
import { joinText, DICTATION_LANGUAGES, type DictationAction } from './lib/speech/commands'
import { convertToMarkdown as convertForCompare } from './lib/convert'
import MenuBar from './components/MenuBar'
import {
  applyReaderVariables,
  DEFAULT_READER,
  type ReaderSettings
} from './lib/reader'
import { ZOOM_LEVELS, type AnnotationType } from '../../shared/types'
import { withDiagrams } from './lib/mermaidView'
import markdownCss from './styles/markdown.css?inline'
import hljsCss from 'highlight.js/styles/github.css?inline'

const WELCOME = `# Welcome to Suprasūtā Markdown Notes

A fast Markdown **viewer**, **editor** and **annotator** for Windows 11.

## Quick start

1. Press **Ctrl+O** to open an existing \`.md\` file.
2. Select any text in view mode to highlight, underline or comment on it.
3. Press **Ctrl+E** to edit the source, then **Ctrl+S** to save and return to view mode.

> Annotations are written straight into the Markdown file as standard HTML
> tags, so the file stays a valid \`.md\` you can open anywhere.

| Shortcut | Action |
| --- | --- |
| Ctrl+O | Open |
| Ctrl+S | Save |
| Ctrl+E | Edit mode |
| Ctrl+P | Print |
| Ctrl+F | Find |
| F1 | All shortcuts |
`

type Mode = 'view' | 'edit'
type SidebarMode = 'none' | 'outline' | 'comments'
type Theme = 'light' | 'dark' | 'system'

/** How often AutoSave runs while there are unsaved changes (shortened for the test run). */
const AUTOSAVE_MS = window.api?.smokeMode ? 1500 : 30_000

/**
 * Speech models are downloaded once from Hugging Face by the page itself and
 * kept in the browser cache inside the app's profile; after that dictation
 * is offline. This is the one place the page reaches the network directly,
 * which the CSP's connect-src allows for Hugging Face only. No key, no
 * document content and no audio is ever sent: only the model files are
 * fetched.
 */
type ProviderId = 'ollama' | 'anthropic' | 'openai' | 'gemini'

const DICTATION_HOST = {
  useBrowserCache: true,
  /**
   * Dictated Indian-language text, translated to English by the AI chosen in
   * the AI panel (Ollama: free, offline, nothing leaves the PC).
   */
  translate: async (text: string, language: string): Promise<string> => {
    const name = DICTATION_LANGUAGES.find(([c]) => c === language)?.[1] ?? language
    const s = await window.api.getSettings()
    const provider = (s?.aiProvider ?? 'ollama') as ProviderId
    let model: string = s?.aiModel ?? ''
    if (!model) model = (await window.api.aiModels(provider))?.models?.[0] ?? ''
    const r = await window.api.aiChat({
      provider,
      model,
      system: `Translate the user's ${name} text into natural, fluent English. It is dictated speech, so fix obvious recognition slips from context. Reply with the English translation only: no notes, no quotation marks, no original text.`,
      messages: [{ role: 'user', content: text }],
      temperature: 0,
      maxTokens: 600
    })
    if (!r?.ok) throw new Error(r?.error ?? 'The AI did not answer.')
    return String(r.text ?? '').trim()
  }
}

/** Page view is on for every document unless the reader turned it off. */
function rememberedPageView(): boolean {
  try {
    return localStorage.getItem('mn.pageView') !== '0'
  } catch {
    return true
  }
}

export default function App(): React.JSX.Element {
  const [content, setContent] = useState(WELCOME)
  const [filePath, setFilePath] = useState<string | null>(null)
  const [fileName, setFileName] = useState('Untitled')
  /*
   * Page view: the document on sheets of its original page size. On by itself
   * for a document that recorded one (a converted PDF), until the user says
   * otherwise; the choice lasts until another document is opened.
   */
  const [pageViewChoice, setPageViewChoice] = useState<boolean | null>(null)
  const docHasPages = useMemo(() => readPageSize(content) !== null, [content])
  const pageView = pageViewChoice ?? (docHasPages || rememberedPageView())
  // The menu handler is a memoised callback; it reads this, not a stale copy.
  const pageViewRef = useRef(pageView)
  pageViewRef.current = pageView
  /*
   * Scanned pages' own pictures (Convert > Keep each scanned page's picture):
   * shown beside the text to compare, or hidden to see, print and export the
   * converted text alone. Hiding keeps them in the file; Edit > Remove
   * original page pictures takes them out for good.
   */
  const [showScans, setShowScans] = useState(true)
  const docHasScans = useMemo(() => hasScans(content), [content])
  useEffect(() => setPageViewChoice(null), [filePath, fileName])
  const [dirty, setDirty] = useState(false)
  /*
   * AutoSave (File menu, on by default). Every 30 seconds while there are
   * unsaved changes, a document with a file is saved into it, and one without
   * (new, converted or merged, not yet named) is kept as a recovery copy that
   * the next start offers back if the app closes without saving it.
   */
  const [autosave, setAutosave] = useState(true)
  const [autoSavedAt, setAutoSavedAt] = useState<Date | null>(null)
  /** Synced cloud folders on this PC: File > Cloud storage, and the status bar. */
  const [cloudFolders, setCloudFolders] = useState<Array<{ provider: string; label: string; path: string }>>([])
  const cloudHome = useMemo(() => {
    if (!filePath) return null
    const p = filePath.toLowerCase()
    return cloudFolders.find((c) => p.startsWith(c.path.toLowerCase().replace(/[\\/]?$/, '\\'))) ?? null
  }, [filePath, cloudFolders])
  const [recoveryKept, setRecoveryKept] = useState(false)
  /** This document's recovery copy; a new one for each document loaded. */
  const recoveryId = useRef<string>(crypto.randomUUID())
  /** A "changed elsewhere" question is open: AutoSave waits for the answer. */
  const conflictOpen = useRef(false)
  /** Whether AutoSave has already asked this document for a name (once only). */
  const askedForName = useRef(false)
  const [mode, setMode] = useState<Mode>('view')
  const [zoom, setZoom] = useState(1)
  const [theme, setTheme] = useState<Theme>('system')
  const [systemDark, setSystemDark] = useState(false)
  const [sidebar, setSidebar] = useState<SidebarMode>('none')
  const [findOpen, setFindOpen] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [cursor, setCursor] = useState({ line: 1, col: 1 })
  const [toast, setToast] = useState<string | null>(null)
  const [showAbout, setShowAbout] = useState(false)
  const [showVersions, setShowVersions] = useState(false)
  const [showDiagram, setShowDiagram] = useState(false)
  // Edit mode: colour, highlight and box tags folded away unless asked for (remembered).
  const [showTags, setShowTags] = useState(() => {
    try {
      return localStorage.getItem('mn.showTags') === '1'
    } catch {
      return false
    }
  })
  // Insert → Table of contents: the depth popup (null when closed).
  // File → Page setup, and the page at the top of the window ("Page 3 of 12").
  const [pageSetupOpen, setPageSetupOpen] = useState(false)
  // Annotate → Search highlights and notes in all documents.
  const [noteSearch, setNoteSearch] = useState(false)
  const [pageInfo, setPageInfo] = useState<[number, number]>([0, 0])
  const [tocAsk, setTocAsk] = useState<{ bookList: boolean; existing: boolean; initial: number } | null>(null)
  const [wordAsk, setWordAsk] = useState(false)
  // A pasted picture waiting for "keep it, or read its text?" (null when none).
  const [pastedImage, setPastedImage] = useState<{ bytes: Uint8Array; dataUrl: string; at: [number, number] | null } | null>(null)
  // The Doc Editor is on (it shows in place of the View page).
  const [docOn, setDocOn] = useState(false)
  const docOnRef = useRef(false)
  useEffect(() => {
    docOnRef.current = docOn && !readerOn
  })
  const docRef = useRef<DocEditorHandle>(null)
  /** Markdown put after the paragraph being written in the Doc Editor (or at the end). */
  const insertDocMarkdown = (md: string, label: string): void => {
    docRef.current?.commit()
    const line = docRef.current?.insertLine() ?? null
    // Stop the frozen writing view, so the new block shows at once.
    docRef.current?.release()
    setContent((cur) => {
      const next = insertAfter(cur, line === null ? null : { kind: 'text', start: line, end: line, text: '' }, md)
      setHistory((h) => record(h, cur, label))
      return next
    })
    setDirty(true)
  }
  const [aiTool, setAiTool] = useState<AiTool | null>(null)
  const [convertSeed, setConvertSeed] = useState<string[] | null>(null)
  const [mergeOpen, setMergeOpen] = useState(false)
  const [compareOpen, setCompareOpen] = useState(false)
  const [dictationOpen, setDictationOpen] = useState(false)
  const [readOpen, setReadOpen] = useState(false)
  const [mindOpen, setMindOpen] = useState(false)
  // The reader's own audiobook for this document: same name beside it, or linked.
  type Audiobook = { name: string; url: string; sidecar: string | null; linked: boolean }
  const [audiobook, setAudiobook] = useState<Audiobook | null>(null)
  // The chapter map open in it (null: the book overview), and whether the
  // reader left it to look at the document (then a button leads back).
  const [mindFocus, setMindFocus] = useState<string | null>(null)
  const [mindBack, setMindBack] = useState(false)
  // While the mind map is being edited, Undo and Redo act on the map.
  const mindUndo = useRef<((dir: 'undo' | 'redo') => boolean) | null>(null)
  // The table editor: picking a size for a new table, or editing one.
  const [tableDialog, setTableDialog] = useState<
    | { kind: 'size'; from: number; to: number }
    | { kind: 'edit'; table: Table; range: TableRange | null; via: 'edit' | 'view'; from?: number; to?: number }
    | null
  >(null)
  const [readToggle, setReadToggle] = useState(0)
  // The action handler is memoised and does not list these, so it reads
  // them through a ref: otherwise it sees a stale "open" and the toolbar
  // button stops opening the bar after the first open and close.
  const barsOpen = useRef({ read: false, dictation: false })
  const [readOptions, setReadOptions] = useState<ReadOptions>(DEFAULT_READ)
  const [dictationToggle, setDictationToggle] = useState(0)
  const [dictation, setDictation] = useState<DictationSettings>(DEFAULT_DICTATION)
  const [appDragging, setAppDragging] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  // A quick action chosen from the AI menu, waiting for the panel to pick it
  // up. Null whenever there is nothing outstanding.
  const [pendingQuick, setPendingQuick] = useState<AiMode | null>(null)
  const [extraDocs, setExtraDocs] = useState<SourceDoc[]>([])
  const [selectionText, setSelectionText] = useState('')
  const [history, setHistory] = useState<HistoryState>(EMPTY_HISTORY)
  const [reviewChanges, setReviewChanges] = useState(true)
  const [blockTints, setBlockTints] = useState<BlockKind[]>(() => [...DEFAULT_BLOCK_TINTS])
  // Languages offline OCR reads. Remembered: a user with Kannada scans should
  // not have to tick Kannada every time.
  const [ocrLanguages, setOcrLanguages] = useState<string[]>(['eng'])
  const ocrLanguagesRef = useRef(ocrLanguages)
  ocrLanguagesRef.current = ocrLanguages
  const [keepPageImages, setKeepPageImages] = useState(false)
  const [pdfImages, setPdfImages] = useState(true)
  const changePdfImages = useCallback((on: boolean) => {
    setPdfImages(on)
    void window.api.setSettings({ pdfImages: on })
  }, [])
  /** File menu: where a .md opened from Explorer goes (main/index.ts chooseWhereToOpen). */
  const [openMode, setOpenMode] = useState<'ask' | 'new' | 'here'>('ask')
  const changeKeepPageImages = useCallback((keep: boolean) => {
    setKeepPageImages(keep)
    void window.api.setSettings({ keepPageImages: keep })
  }, [])
  const changeOcrLanguages = useCallback((codes: string[]) => {
    const clean = normaliseOcrLanguages(codes)
    setOcrLanguages(clean)
    void window.api.setSettings({ ocrLanguages: clean })
  }, [])
  const [recentFiles, setRecentFiles] = useState<string[]>([])
  const [readerOn, setReaderOn] = useState(false)
  const [reader, setReader] = useState<ReaderSettings>(DEFAULT_READER)
  /*
   * State, not refs.
   *
   * A ref object keeps the same identity forever, so an effect depending on
   * one never re-runs when the elements inside are swapped — which happens on
   * every remount and every hot reload. Scroll syncing stayed bound to
   * detached nodes and quietly stopped working. Holding the elements in state
   * makes the effect re-link whenever they actually change.
   */
  const [previewEls, setPreviewEls] = useState<{
    scroller: HTMLDivElement
    body: HTMLElement
  } | null>(null)
  const [editorTarget, setEditorTarget] = useState<ScrollSyncTarget | null>(null)
  const [pendingDiff, setPendingDiff] = useState<{ next: string; label: string } | null>(null)
  const [dialog, setDialog] = useState<
    | { kind: 'newComment'; range: [number, number] }
    | { kind: 'editNote'; id: string; initial: string }
    | { kind: 'link'; from: number; to: number; view?: boolean }
    | null
  >(null)

  const previewRef = useRef<PreviewHandle>(null)
  const editorRef = useRef<EditorHandle>(null)

  const dark = theme === 'dark' || (theme === 'system' && systemDark)

  /*
   * Reading variables live on the root element, so they have to be
   * re-applied whenever the palette's meaning could change. `auto` resolves
   * against the app's own light or dark state, which is why `dark` is a
   * dependency: the whole point of that setting is that it follows the
   * device.
   */
  useEffect(() => {
    applyReaderVariables(readerOn, reader, dark)
  }, [readerOn, reader, dark])

  const changeReader = useCallback((next: ReaderSettings) => {
    setReader(next)
    void window.api.setSettings({ reader: next })
  }, [])

  /*
   * Join the editor and the live preview once both are on screen.
   *
   * Keyed on `mode` because the split only exists while editing; leaving edit
   * mode unmounts the preview, and a listener left on a detached element would
   * keep it alive. The editor's own view is rebuilt when the theme or zoom
   * changes, so those belong in the dependency list too — the handle would
   * otherwise point at a destroyed CodeMirror.
   */
  useEffect(() => {
    if (mode !== 'edit' || !previewEls || !editorTarget) return
    const { scroller, body } = previewEls

    // Below 1060px the stylesheet hides the preview — there is no room for
    // both panes — and a hidden element measures as zero, so linking to it
    // would feed meaningless offsets back into the editor.
    if (scroller.offsetParent === null) return

    return linkScrollers(editorTarget, previewScrollTarget(scroller, body))
    // Both panes are dependencies now. Each reports itself when it is built
    // and withdraws itself when it is torn down, so this re-links whenever
    // either side is replaced rather than relying on a proxy like the theme
    // or the zoom changing at the same time.
  }, [mode, previewEls, editorTarget])
  const headings = useMemo(() => extractHeadings(content), [content])
  const annotations = useMemo(() => listAnnotations(content), [content])
  const stats = useMemo(() => documentStats(content), [content])

  /* ------------------------------------------------------------- helpers */

  const flash = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 2600)
  }, [])

  const updateContent = useCallback((next: string, markDirty = true) => {
    setContent(next)
    if (markDirty) setDirty(true)
  }, [])

  /*
   * Formatting applied by selecting in the rendered pane beside the editor.
   *
   * The range arrives as character offsets into the source, worked out from
   * the rendered DOM, so the same edit helpers the editor's own toolbar uses
   * do the work. Going through applyEdit rather than setting the content
   * directly matters: applyEdit reduces this to the smallest change, which
   * keeps undo granular and stops the editor scrolling away from whatever you
   * were looking at.
   */
  const formatFromPreview = useCallback(
    (action: PreviewFormat, [from, to]: [number, number]) => {
      const edit =
        action === 'bold'
          ? wrapSelection(content, from, to, '**')
          : action === 'italic'
            ? wrapSelection(content, from, to, '*')
            : action === 'code'
              ? wrapSelection(content, from, to, '`')
              : action === 'link'
                ? wrapSelection(content, from, to, '[', '](url)')
                : prefixLines(content, from, to, '## ')

      /*
       * The caret is collapsed to the end of the change rather than left
       * selecting it. The editor shows its own floating toolbar whenever a
       * range is selected, so selecting the result meant a second toolbar
       * appeared in the other pane the instant you used the first one.
       */
      editorRef.current?.applyEdit({ ...edit, selectionStart: edit.selectionEnd })
      updateContent(edit.text)
    },
    [content, updateContent]
  )

  /**
   * Applies a change that should be undoable at document level. Typing in the
   * source editor deliberately does NOT go through here — CodeMirror keeps its
   * own fine-grained history for that. This covers annotations and AI edits,
   * which happen outside the editor and would otherwise be irreversible.
   */
  const commitContent = useCallback(
    (next: string, label: string) => {
      setContent((current) => {
        if (current === next) return current
        setHistory((h) => record(h, current, label))
        return next
      })
      setDirty(true)
    },
    []
  )

  /*
   * Compare documents: another window can read this one's document and save
   * changes into it (undoable here), through the main process
   * (compare:windowText / compare:setWindowText). The ref keeps the answer
   * current without re-registering on every keystroke.
   */
  const compareDocRef = useRef({ name: 'Untitled', content: '' })
  compareDocRef.current = { name: fileName, content }
  useEffect(() => {
    const w = window as unknown as { __mnCompare?: { get: () => { name: string; content: string }; set: (t: string) => boolean } }
    w.__mnCompare = {
      get: () => compareDocRef.current,
      set: (text: string) => {
        commitContent(text, 'Changes from Compare documents')
        return true
      }
    }
    return () => {
      delete w.__mnCompare
    }
  }, [commitContent])

  /** Where the other side of a comparison can come from, in the Windows app. */
  const compareSources = useCallback(async (): Promise<CompareSource[]> => {
    const TEXT = ['md', 'markdown', 'mdown', 'mkd', 'mdx', 'txt', 'text']
    const list: CompareSource[] = [
      {
        id: 'file',
        label: 'Another file…',
        detail: 'Markdown or text, or Word, PDF, PowerPoint, EPUB… (converted first, on this PC)',
        load: async () => {
          const r = await window.api.convertPickInput()
          const path: string | undefined = r.ok ? r.filePaths?.[0] : undefined
          if (!path) return null
          const name: string = await window.api.basename(path)
          const b = await window.api.readBytes(path)
          if (!b.ok) throw new Error(b.error ?? `Could not read ${name}.`)
          const bytes = new Uint8Array(b.bytes)
          const ext = name.split('.').pop()?.toLowerCase() ?? ''
          const isText = TEXT.includes(ext)
          let text: string
          if (isText) text = new TextDecoder('utf-8').decode(bytes)
          else {
            const c = await convertForCompare(bytes, name, { ocrMode: 'offline', ocrLanguages, keepPageImages })
            if (!c.ok) throw new Error(c.error || `Could not read ${name}.`)
            text = c.markdown
          }
          return {
            name,
            text,
            // A text file is saved where it is; anything converted is saved as
            // a new Markdown file, never over the original Word or PDF.
            saveLabel: isText ? `Save ${name}` : 'Save as Markdown…',
            save: async (t: string) => {
              const w = isText
                ? await window.api.writeText({ filePath: path, text: t })
                : await window.api.exportText({ text: t, suggestedName: name.replace(/\.[^.]+$/, '') + '.md', title: 'Save the compared document' })
              return w.ok || w.canceled ? null : (w.error ?? 'Could not save.')
            }
          }
        }
      }
    ]
    const path = filePath
    if (path) {
      list.push({
        id: 'saved',
        label: 'The saved version of this document',
        detail: 'What you changed since it was last saved',
        load: async () => {
          const r = await window.api.readFile(path)
          if (!r?.ok || typeof r.content !== 'string') throw new Error(r?.error ?? 'Could not read the saved file.')
          return { name: `${fileName} (saved)`, text: r.content }
        }
      })
    }
    for (const w of await window.api.compareWindows().catch(() => [])) {
      list.push({
        id: `win:${w.id}`,
        label: w.name,
        detail: 'Open in another window',
        load: async () => {
          const got = await window.api.compareWindowText(w.id)
          if (!got) throw new Error('That window did not answer. It may have been closed.')
          return {
            name: got.name,
            text: got.content,
            saveLabel: 'Update that window',
            save: async (t: string) =>
              (await window.api.compareSetWindowText({ id: w.id, content: t })) ? null : 'That window did not answer. It may have been closed.'
          }
        }
      })
    }
    return list
  }, [filePath, fileName, ocrLanguages, keepPageImages])

  /** Dictated text goes in at the editor's cursor, joined to what precedes it. */
  const applyDictation = useCallback((actions: DictationAction[]) => {
    // The Doc Editor: words go where its caret is.
    if (docOnRef.current && docRef.current) {
      for (const a of actions) {
        if (a.kind === 'undo') document.execCommand('undo')
        else if (a.kind === 'text' && !docRef.current.insertText(a.text)) flash('Click in the text where the words should go, then speak.')
      }
      return
    }
    const editor = editorRef.current
    if (!editor) return
    for (const a of actions) {
      if (a.kind === 'undo') editor.undo()
      else if (a.kind === 'text') {
        const at = editor.getSelection().from
        editor.insertText(joinText(editor.getValue().slice(0, at), a.text))
      }
    }
  }, [])

  const doUndo = useCallback(() => {
    // In edit mode the source editor owns undo, so keystroke-level history
    // still works; fall through to document history when it has nothing left.
    if (mode === 'edit' && editorRef.current?.undo()) return
    setContent((current) => {
      const result = undoHistory(history, current)
      if (!result) {
        flash('Nothing left to undo.')
        return current
      }
      setHistory(result.state)
      setDirty(true)
      flash(`Undid: ${result.label}. Ctrl+Y redoes it.`)
      return result.content
    })
  }, [flash, history, mode])

  const doRedo = useCallback(() => {
    if (mode === 'edit' && editorRef.current?.redo()) return
    setContent((current) => {
      const result = redoHistory(history, current)
      if (!result) {
        flash('Nothing to redo: redo brings back what Undo took away.')
        return current
      }
      setHistory(result.state)
      setDirty(true)
      flash(`Redid: ${result.label}`)
      return result.content
    })
  }, [flash, history, mode])

  // A contents block (Insert > Table of contents) follows the headings:
  // rebuilt on leaving Edit, so the view always shows the current list.
  useEffect(() => {
    if (mode !== 'view' || !hasToc(content)) return
    const fresh = refreshToc(content)
    if (fresh !== content) setContent(fresh)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  // Look for an audiobook whenever a different file is open.
  useEffect(() => {
    setAudiobook(null)
    if (!filePath) return
    let live = true
    void window.api.audiobookFind(filePath).then((b) => live && setAudiobook(b))
    return () => {
      live = false
    }
  }, [filePath])

  const loadDocument = useCallback((path: string | null, text: string) => {
    // The document being replaced was saved or knowingly discarded: its
    // recovery copy goes, and the new document gets its own.
    void window.api.clearRecovery(recoveryId.current)
    recoveryId.current = crypto.randomUUID()
    askedForName.current = false
    setAutoSavedAt(null)
    setRecoveryKept(false)
    // A picture damaged by an earlier highlight (see repairPictures) is
    // mended on opening; the mended text counts as unsaved until saved.
    const mended = repairPictures(text)
    setContent(mended.source)
    setFilePath(path)
    setDirty(mended.repaired > 0)
    if (mended.repaired) {
      flash(`Repaired ${mended.repaired} picture(s) damaged by an earlier highlight. Save to keep the repair.`)
    }
    // A file converted before 1.3 has a big "## Page 3" heading on every page.
    if (hasOldPageHeadings(mended.source)) {
      void (async () => {
        const yes = await window.api.confirm({
          title: 'Tidy up page numbers?',
          message: 'Show the page numbers small, like a footer, and make the contents links work?',
          detail:
            'This file was converted by an earlier version, which put a large "Page 3" heading at the top of every page. ' +
            'They become small grey page numbers at the foot of each page, and the table of contents opens each chapter. ' +
            'Nothing else changes, and you can undo it by not saving.'
        })
        if (!yes) return
        setContent((c) => (c === mended.source ? upgradeOldPages(c) : c))
        setDirty(true)
        flash('Page numbers tidied and contents links added. Save to keep the change.')
      })()
    }
    setMode('view')
    setActiveId(null)
    setHistory(EMPTY_HISTORY)
    if (path) window.api.basename(path).then(setFileName)
    else setFileName('Untitled')

    /*
     * Re-read the recent list from the main process.
     *
     * The main process owns it: it appends to the settings file whenever it
     * hands a path to the renderer. The renderer used to read that list once,
     * at startup, so the File menu showed whatever was there when the window
     * opened and never grew — the file you had just opened was missing from it
     * until the next launch. Every open funnels through here, so this is the
     * one place that needs to ask again.
     */
    if (path) {
      void window.api.getSettings().then((s) => {
        if (Array.isArray(s?.recentFiles)) setRecentFiles(s.recentFiles as string[])
      })
    }
  }, [flash])

  /* ------------------------------------------------------------ file ops */

  /**
   * Handles the three outcomes of opening a path: plain read, "this format
   * must be converted first", and "this opens but would read better
   * converted" (indented .txt, whose indentation Markdown treats as code).
   */
  const handleOpenResult = useCallback(
    async (r: {
      ok?: boolean
      filePath?: string
      content?: string
      needsConversion?: boolean
      offerConversion?: boolean
      ext?: string
      error?: string
      canceled?: boolean
    }) => {
      if (r.canceled) return
      if (!r.ok) {
        if (r.error) flash(r.error)
        return
      }
      // A file that only needs converting does not replace the open document,
      // so there is nothing to lose and nothing to ask about.
      if (r.needsConversion && r.filePath) {
        setConvertSeed([r.filePath])
        return
      }
      if (typeof r.content !== 'string' || !r.filePath) return

      // Only now, when the current document is about to be replaced, is it
      // worth interrupting to ask about unsaved changes.
      if (!(await guardUnsavedRef.current())) return

      loadDocument(r.filePath, r.content)

      if (r.offerConversion) {
        const yes = await window.api.confirm({
          title: 'Convert to Markdown?',
          message: `Convert this .${r.ext} file to Markdown first?`,
          detail:
            'This file contains indented lines. Markdown reads indented text as a code block, ' +
            'which stops highlights and comments from showing up. Converting cleans that up.'
        })
        if (yes) setConvertSeed([r.filePath])
      }
    },
    [flash, loadDocument]
  )

  const doOpen = useCallback(
    async (folder?: string) => {
      await handleOpenResult(await window.api.openDialog(folder ? { folder } : undefined))
    },
    [handleOpenResult]
  )

  const doSave = useCallback(
    async (saveAs = false, folder?: string, purpose?: 'autosave'): Promise<boolean> => {
      // The contents block is brought up to date with the headings first.
      const text = refreshToc(content)
      if (text !== content) setContent(text)
      const r = await window.api.saveFile({ filePath, content: text, saveAs, folder, purpose })
      if (r.ok && r.filePath) {
        setFilePath(r.filePath)
        setDirty(false)
        void snapshot(pathKey(r.filePath), text, purpose === 'autosave')
        const base = await window.api.basename(r.filePath)
        setFileName(base)
        // Stay where you are. Saving used to switch to View mode, so after
        // every save you had to go back to Edit and find your place again.
        void window.api.clearRecovery(recoveryId.current)
        setRecoveryKept(false)
        setAutoSavedAt(null)
        flash(`Saved ${base}`)
        return true
      }
      if (r.error) flash(`Could not save: ${r.error}`)
      return false
    },
    [content, filePath, flash]
  )

  const guardUnsaved = useCallback(async (): Promise<boolean> => {
    if (!dirty) return true
    const choice = await window.api.confirmUnsaved(fileName)
    if (choice === 'cancel') return false
    if (choice === 'save') return doSave(false)
    return true
  }, [dirty, doSave, fileName])

  const doNew = useCallback(async () => {
    if (!(await guardUnsaved())) return
    loadDocument(null, '# Untitled\n\n')
    setMode('edit')
  }, [guardUnsaved, loadDocument])

  const buildStandalone = useCallback(
    (forPrint: boolean) =>
      signatureComment() +
      '\n' +
      standaloneHtml(
        fileName,
        // Printed and exported as shown: without the page pictures while they are hidden.
        withDiagrams(renderMarkdown(content, { hideScans: !showScans })),
        `${markdownCss}\n${hljsCss}`,
        forPrint,
        readPageSize(content),
        printPageCss(pageSetupOf(content), (content.match(/^#\s+(.+)$/m)?.[1] ?? fileName ?? '').replace(/[*_`]/g, '').trim())
      ),
    [content, fileName, showScans]
  )

  /* ----------------------------------------------------------- annotate */

  const annotate = useCallback(
    (type: AnnotationType, color?: string, note?: string, range?: [number, number]) => {
      const r = range ?? previewRef.current?.getSelectionRange()
      if (!r) {
        flash('Select some text in view mode first.')
        return
      }
      const author = undefined
      const result = applyAnnotation(content, r[0], r[1], { type, color, note, author })
      if (result.applied === 0) {
        flash('That selection cannot be annotated (code blocks are skipped).')
        return
      }
      commitContent(result.source, `Add ${type}`)
      setActiveId(result.id)
      previewRef.current?.clearSelection()
    },
    [commitContent, content, flash]
  )

  const doRemove = useCallback(
    (id: string) => {
      commitContent(removeAnnotation(content, id), 'Remove annotation')
      setActiveId(null)
    },
    [commitContent, content]
  )

  /* ----------------------------------------------------------------- AI */

  /** Places AI-suggested annotations by locating each quote in the source. */
  const applyAiAnnotations = useCallback(
    (items: Array<{ quote: string; type: string; color?: string; note?: string }>) => {
      let next = content
      let placed = 0
      const missed: string[] = []

      // Apply from the end of the document backwards so earlier offsets stay valid.
      const located = items
        .map((item) => ({ item, range: findQuoteRange(next, item.quote) }))
        .filter((entry): entry is { item: typeof entry.item; range: [number, number] } => {
          if (!entry.range) missed.push(entry.item.quote.slice(0, 40))
          return entry.range !== null
        })
        .sort((a, b) => b.range[0] - a.range[0])

      for (const { item, range } of located) {
        const result = applyAnnotation(next, range[0], range[1], {
          type: item.type as AnnotationType,
          color: item.color,
          note: item.note,
          author: 'AI'
        })
        if (result.applied > 0) {
          next = result.source
          placed++
        } else {
          missed.push(item.quote.slice(0, 40))
        }
      }

      if (!placed) {
        flash('None of the suggested passages could be matched in the document.')
        return
      }
      commitContent(next, `AI annotations (${placed})`)
      setSidebar('comments')
      flash(
        missed.length
          ? `Added ${placed} annotation${placed === 1 ? '' : 's'}; ${missed.length} could not be matched.`
          : `Added ${placed} annotation${placed === 1 ? '' : 's'}.`
      )
    },
    [commitContent, content, flash]
  )

  const applyAiRevision = useCallback(
    (next: string, label: string) => {
      if (next.trim() === content.trim()) {
        flash('The AI returned the document unchanged.')
        return
      }
      if (reviewChanges) setPendingDiff({ next, label })
      else {
        commitContent(next, label)
        flash(`${label} applied. Ctrl+Z to undo.`)
      }
    },
    [commitContent, content, flash, reviewChanges]
  )

  const addContextDocuments = useCallback(async () => {
    const r = await window.api.convertPickInput()
    if (!r.ok || !r.filePaths) return
    const added: SourceDoc[] = []
    for (const path of r.filePaths) {
      const read = await window.api.readFile(path)
      if (read.ok && typeof read.content === 'string') {
        added.push({ id: path, name: await window.api.basename(path), content: read.content })
      } else if (read.needsConversion) {
        flash(`${await window.api.basename(path)} must be converted to Markdown first (Ctrl+Shift+M).`)
      }
    }
    if (added.length) {
      setExtraDocs((docs) => [...docs, ...added.filter((a) => !docs.some((d) => d.id === a.id))])
      flash(`Added ${added.length} document${added.length === 1 ? '' : 's'} to the AI context.`)
    }
  }, [flash])

  const jumpToChunk = useCallback((chunk: Chunk) => {
    setMode('view')
    window.setTimeout(() => {
      const found = previewRef.current?.scrollToText(chunk.text)
      if (!found) previewRef.current?.scrollToSlug(chunk.heading.toLowerCase().replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-'))
    }, 60)
  }, [])

  /* ----------------------------------------------------- source editing */

  /** Rewrites one table in Edit mode, through the editor so undo works there. */
  const editTableInEditor = useCallback((line: number, change: (t: Table) => Table) => {
    const ed = editorRef.current
    if (!ed) return
    const text = ed.getValue()
    const range = tableAtLine(text, line)
    const table = range ? parseTable(linesOf(text, range)) : null
    if (!range || !table) return
    const { from } = ed.getSelection()
    const next = replaceLines(text, range, serializeTable(change(table)))
    const at = Math.min(from, next.length)
    ed.applyEdit({ text: next, selectionStart: at, selectionEnd: at })
  }, [])

  const editorEdit = useCallback(
    (fn: (text: string, from: number, to: number) => ReturnType<typeof wrapSelection>) => {
      if (mode !== 'edit' || !editorRef.current) {
        flash('Switch to Edit mode (Ctrl+E) to use this.')
        return
      }
      const { from, to } = editorRef.current.getSelection()
      editorRef.current.applyEdit(fn(editorRef.current.getValue(), from, to))
    },
    [flash, mode]
  )

  /* ------------------------------------------------------- menu actions */

  /* ------------------------------------------------ annotation transfer */

  /*
   * An annotations file beside the document just opened ("report.annotations
   * .json" next to "report.md", as Export without annotations offers to
   * save): offered once per document, and only when it holds annotations the
   * document does not have yet.
   */
  const offeredBeside = useRef<string | null>(null)
  useEffect(() => {
    if (!filePath || offeredBeside.current === filePath) return
    offeredBeside.current = filePath
    const path = filePath
    void (async () => {
      const beside = await window.api.annotationsBeside(path)
      if (!beside) return
      let file
      try {
        file = parseAnnotationsFile(beside.content)
      } catch {
        return
      }
      const preview = importAnnotations(content, file)
      if (!preview.placed) return
      const load = await window.api.confirm({
        title: 'Annotations found',
        message: `“${beside.name}” beside this document has ${preview.placed} annotation${preview.placed === 1 ? '' : 's'} that ${preview.placed === 1 ? 'is' : 'are'} not on it yet. Load ${preview.placed === 1 ? 'it' : 'them'}?`,
        detail: 'They are placed on the same words. You can also load annotations any time with File > Load annotations…'
      })
      if (load) await loadAnnotationsText(beside.content, beside.name)
    })()
    // Only a newly opened document is checked; content is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath])

  /** Saves this document's annotations as name.annotations.json. */
  const saveAnnotationsFile = useCallback(
    async (folder?: string): Promise<void> => {
      const base = fileName.replace(/\.[^.]+$/, '').replace(/-clean$/, '')
      const r = await window.api.exportText({
        text: JSON.stringify(exportAnnotations(content, fileName), null, 2),
        suggestedName: `${base}.annotations.json`,
        folder: folder ?? (filePath ? await window.api.dirname(filePath) : undefined),
        title: 'Save annotations'
      })
      if (r.ok) flash('Annotations saved. Load them onto any copy with File > Load annotations…')
    },
    [content, fileName, filePath, flash]
  )

  /** Places the annotations in an annotations file onto this document. */
  const loadAnnotationsText = useCallback(
    async (text: string, name: string): Promise<void> => {
      let file
      try {
        file = parseAnnotationsFile(text)
      } catch (err) {
        flash(String((err as Error).message ?? err))
        return
      }
      // Annotations here that the file does not have: keep them (add only),
      // or remove them so the document matches the file.
      const extras = annotationsNotInFile(content, file)
      let replace = false
      if (extras.length) {
        const list = extras
          .slice(0, 8)
          .map((x) => `• “${x.text.replace(/\s+/g, ' ').trim().slice(0, 70)}”`)
          .join('\n')
        replace = await window.api.confirm({
          title: 'Load annotations',
          message: `This document has ${extras.length} annotation${extras.length === 1 ? '' : 's'} that ${extras.length === 1 ? 'is' : 'are'} not in ${name}. Remove ${extras.length === 1 ? 'it' : 'them'} so the document matches the file?`,
          detail: `${list}${extras.length > 8 ? `\n…and ${extras.length - 8} more` : ''}\n\nYes: remove, so the annotations are exactly the file's.\nNo: keep, and only add what the file has. Either way Ctrl+Z undoes the load.`
        })
      }
      const r = importAnnotations(content, file, { replace })
      if (r.placed || r.removed) commitContent(r.source, `Load annotations (${r.placed} added${r.removed ? `, ${r.removed} removed` : ''})`)
      const { summary, detail } = describeImport(r, name)
      if (detail) await window.api.message({ type: r.notPlaced.length ? 'warning' : 'info', title: 'Load annotations', message: summary, detail })
      else flash(summary)
    },
    [commitContent, content, flash]
  )

  const handleAction = useCallback(
    async (action: string, payload?: unknown) => {
      // Usage counts: the command's name only, never its argument.
      const cmd = commandName(action)
      if (cmd) track('command', { name: cmd })
      // The Insert menu acts in the Doc Editor too (headings, lists, table, code…).
      if (docOnRef.current && action.startsWith('insert:') && docRef.current?.run(action)) return
      if (action.startsWith('ai:tool:')) {
        setAiTool(action.slice(8) as AiTool)
        return
      }
      switch (action) {
        case 'file:new':
          return doNew()
        case 'file:openIn':
          return doOpen(String(payload))
        case 'file:saveIn':
          return doSave(true, String(payload))
        case 'file:addCloudFolder': {
          const r = await window.api.addCloudFolder()
          if (r.ok && r.folders) {
            setCloudFolders(r.folders)
            flash('Cloud folder added: it is in the File menu under Cloud storage.')
          }
          return
        }
        case 'file:autosave': {
          const next = !latest.current.autosave
          setAutosave(next)
          void window.api.setSettings({ autosave: next })
          flash(next ? 'AutoSave on: changes are saved every 30 seconds.' : 'AutoSave off: only a recovery copy is kept until you save.')
          return
        }
        case 'file:newWindow':
          void window.api.newWindow()
          return
        case 'file:openMode:ask':
        case 'file:openMode:new':
        case 'file:openMode:here': {
          const mode = action.split(':')[2] as 'ask' | 'new' | 'here'
          setOpenMode(mode)
          void window.api.setSettings({ openFromExplorer: mode })
          flash(mode === 'ask' ? 'Files from Explorer: you will be asked each time.' : mode === 'new' ? 'Files from Explorer open in a new window.' : 'Files from Explorer open in this window.')
          return
        }
        case 'file:open':
          return doOpen()
        case 'file:openPath':
          await handleOpenResult(await window.api.readFile(String(payload)))
          return
        case 'convert:open':
          setConvertSeed([])
          return
        case 'file:compare':
          setCompareOpen(true)
          return
        case 'file:versions':
          setShowVersions(true)
          return
        case 'view:mindmap':
          setMindBack(false)
          setMindOpen((o) => !o)
          return
        case 'view:readAloud':
          // Reads the rendered page, so it needs View (or Reader) mode.
          if (barsOpen.current.read) setReadOpen(false)
          else {
            setMode('view')
            setReadOpen(true)
          }
          return
        case 'view:readAloud:play':
          setMode('view')
          if (barsOpen.current.read) setReadToggle((n) => n + 1)
          else setReadOpen(true)
          return
        case 'edit:dictateBar':
          // The toolbar button opens and closes the bar.
          if (barsOpen.current.dictation) setDictationOpen(false)
          else {
            // The Doc Editor takes dictation itself; otherwise the Markdown editor does.
            if (!docOnRef.current) setMode('edit')
            setDictationOpen(true)
          }
          return
        case 'edit:dictate':
          // Dictation types at the editor's cursor (or the Doc Editor's).
          if (!docOnRef.current) setMode('edit')
          if (barsOpen.current.dictation) setDictationToggle((n) => n + 1)
          else setDictationOpen(true)
          return
        case 'file:merge':
          setMergeOpen(true)
          return
        case 'ai:toggle':
          setAiOpen((v) => !v)
          return
        case 'ai:quick:summarise':
        case 'ai:quick:compare':
        case 'ai:quick:explain':
        case 'ai:quick:annotate':
          /*
           * Open the panel and hand it the action. Opening is unconditional
           * rather than a toggle: choosing "Summarise" from a menu is a request
           * to see the answer, and toggling would close the panel it is about
           * to write into.
           */
          setAiOpen(true)
          setPendingQuick(action.slice('ai:quick:'.length) as AiMode)
          return
        case 'edit:undo':
        case 'edit:redo': {
          const dir = action === 'edit:undo' ? 'undo' : 'redo'
          // A popup with its own history (the table editor) first.
          if (undoScope.current) {
            undoScope.current(dir)
            return
          }
          // Doc Editor: typing is saved into the document as you go, so Undo and
          // Redo walk the document's history (the words typed since the last pause first).
          if (docOnRef.current && !document.activeElement?.closest('.modal')) {
            if (docRef.current?.pending()) {
              docRef.current.commit()
              window.setTimeout(() => void actionRef.current(action), 40)
              return
            }
            docRef.current?.release()
            if (dir === 'undo') doUndo()
            else doRedo()
            return
          }
          // Typing in a box of a dialog: the box's own undo.
          const box = document.activeElement as HTMLElement | null
          if (box && !box.closest('.cm-editor') && (box.isContentEditable || (/^(INPUT|TEXTAREA)$/.test(box.tagName) && box.closest('.modal')))) {
            document.execCommand(dir)
            return
          }
          if (mindUndo.current) {
            // Typing in a box on the map: the box's own undo.
            const el = document.activeElement as HTMLElement | null
            if (el && /^(INPUT|TEXTAREA)$/.test(el.tagName)) document.execCommand(dir)
            else mindUndo.current(dir)
            return
          }
          if (dir === 'undo') doUndo()
          else doRedo()
          return
        }
        case 'convert:settings':
          setConvertSeed((s) => s ?? [])
          return
        case 'file:save':
          // Doc Editor: what is being typed goes into the document first.
          if (docOn && docRef.current?.pending()) {
            docRef.current.commit()
            window.setTimeout(() => void actionRef.current('file:save'), 30)
            return
          }
          await doSave(false)
          return
        case 'file:saveAs':
          await doSave(true)
          return
        case 'file:export:docx':
          setWordAsk(true)
          return
        case 'file:export:html': {
          const r = await window.api.exportHtml({ html: buildStandalone(false), suggestedName: fileName })
          if (r.ok) flash('HTML exported.')
          return
        }
        case 'file:export:pdf': {
          const r = await window.api.exportPdf({ html: buildStandalone(true), suggestedName: fileName })
          if (r.ok) flash('PDF exported.')
          else if (r.error) flash(`Export failed: ${r.error}`)
          return
        }
        case 'file:export:clean': {
          const r = await window.api.exportMarkdown({
            text: removeAllAnnotations(content),
            suggestedName: fileName
          })
          if (!r.ok) return
          flash('Clean Markdown exported.')
          // The annotations need not be lost: offer to keep them beside it,
          // ready for File > Load annotations… on this or any copy.
          if (annotations.length) {
            const keep = await window.api.confirm({
              title: 'Save the annotations separately?',
              message: `Save this document's ${annotations.length} annotation${annotations.length === 1 ? '' : 's'} in a separate file?`,
              detail:
                'An annotations file (.annotations.json) can be loaded back onto the clean copy, or any copy of this ' +
                'document, with File > Load annotations…, and they land on the same words.'
            })
            if (keep) await saveAnnotationsFile(r.filePath ? await window.api.dirname(r.filePath) : undefined)
          }
          return
        }
        case 'file:export:annotations':
          if (!annotations.length) {
            flash('This document has no annotations to export.')
            return
          }
          await saveAnnotationsFile()
          return
        case 'file:export:annotationSummary': {
          if (!annotations.length) {
            flash('This document has no annotations to summarise.')
            return
          }
          const base = fileName.replace(/\.[^.]+$/, '')
          const r = await window.api.exportText({
            text: annotationSummary(exportAnnotations(content, fileName)),
            suggestedName: `${base} - annotations.md`,
            title: 'Export annotation summary'
          })
          if (r.ok) flash('Annotation summary saved.')
          return
        }
        case 'file:importAnnotations': {
          const picked = await window.api.pickAnnotations(filePath ? { folder: await window.api.dirname(filePath) } : undefined)
          if (!picked.ok || !picked.content) {
            if (picked.error) flash(picked.error)
            return
          }
          await loadAnnotationsText(picked.content, picked.name ?? 'the file')
          return
        }
        case 'file:print': {
          const r = await window.api.print({ html: buildStandalone(true), title: fileName })
          if (!r.ok && r.error && !/cancel/i.test(r.error)) flash(`Print failed: ${r.error}`)
          return
        }
        case 'edit:find':
          // Two different find experiences, because the two modes are two
          // different things: the reader searches rendered text, the editor
          // searches source and can replace in it. Previously the edit branch
          // only focused the editor, so the menu item did nothing visible
          // while Ctrl+F worked — CodeMirror's own keymap was handling that.
          if (mode === 'view') setFindOpen(true)
          else editorRef.current?.openSearch()
          return

        case 'edit:selectAll':
          // The editor pane when editing, the document otherwise. A
          // document-level select-all would take the reading pane instead.
          if (mode === 'edit') editorRef.current?.selectAll()
          else document.execCommand('selectAll')
          return

        case 'file:clearRecent': {
          /*
           * Clearing lives in the main process, which owns the settings file
           * and the hidden native menu that also lists them. The renderer
           * re-reads afterwards rather than assuming it worked.
           */
          await window.api.appCommand('clearRecent')
          const after = await window.api.getSettings()
          setRecentFiles(Array.isArray(after?.recentFiles) ? (after.recentFiles as string[]) : [])
          return
        }

        case 'view:scans':
          setShowScans((v) => !v)
          break
        case 'edit:removeScans': {
          const { markdown, removed } = removeScans(content)
          if (!removed) {
            flash('This document has no original page pictures.')
            break
          }
          commitContent(markdown, 'Remove original page pictures')
          setShowScans(true)
          flash(`Removed ${removed} original page picture${removed === 1 ? '' : 's'}. Ctrl+Z puts them back.`)
          break
        }
        case 'view:pages':
          setPageViewChoice(!pageViewRef.current)
          try {
            localStorage.setItem('mn.pageView', pageViewRef.current ? '0' : '1')
          } catch {
            /* not remembered */
          }
          break
        case 'view:reader':
          /*
           * Reading implies view mode. Entering it from the editor and
           * leaving the source visible underneath would be a mode within a
           * mode, and the chrome that gets hidden includes the editor's own.
           */
          setMode('view')
          setReaderOn((on) => !on)
          return

        /*
         * Choosing a mode explicitly leaves reader mode.
         *
         * Without this, picking View while already reading did nothing
         * visible - it was already in view mode - so the only way out was the
         * reader toggle itself, which is not where anyone looks.
         */
        case 'view:mode:view':
          setReaderOn(false)
          setDocOn(false)
          setMode('view')
          return
        case 'view:mode:edit':
          setReaderOn(false)
          setDocOn(false)
          setMode('edit')
          return
        case 'view:mode:doc':
          // Doc Editor: write formatted text; the file stays Markdown (components/DocEditor.tsx).
          setReaderOn(false)
          setMode('view')
          setDocOn(true)
          return
        case 'view:zoom:in':
          setZoom((z) => ZOOM_LEVELS[Math.min(ZOOM_LEVELS.length - 1, ZOOM_LEVELS.findIndex((v) => v >= z) + 1)] ?? z)
          return
        case 'view:zoom:out':
          setZoom((z) => {
            const i = ZOOM_LEVELS.findIndex((v) => v >= z)
            return ZOOM_LEVELS[Math.max(0, (i === -1 ? ZOOM_LEVELS.length - 1 : i) - 1)]
          })
          return
        case 'view:zoom:reset':
          setZoom(1)
          return
        case 'annotate:search':
          setNoteSearch(true)
          return
        case 'annotate:studySheet': {
          // Every highlight and note, in reading order, as a new document.
          const title = (content.match(/^#\s+(.+)$/m)?.[1] ?? fileName ?? 'Untitled').replace(/[*_`]/g, '').trim()
          const sheet = studySheet(content, title)
          if (!sheet) {
            flash('This document has no highlights or notes yet. Select some text and pick a colour, then try again.')
            return
          }
          const name = `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Document'} - study sheet.md`
          if (!(await guardUnsaved())) return
          loadDocument(null, sheet)
          setFileName(name)
          setDirty(true)
          setMode('view')
          flash(`${name} is ready: every highlight and note in reading order. Save it to keep it.`)
          return
        }
        case 'file:pageSetup':
          setPageSetupOpen(true)
          return
        case 'edit:pasteImageAsk':
          forgetPasteChoice()
          flash('Pasting a picture will ask again: keep it as a picture, or read its text.')
          return
        case 'view:formatTags': {
          const next = !showTags
          setShowTags(next)
          try {
            localStorage.setItem('mn.showTags', next ? '1' : '0')
          } catch {
            /* not remembered */
          }
          flash(next ? 'Formatting tags shown in Edit mode (colours, highlights, coloured boxes).' : 'Formatting tags folded away in Edit mode: you see the coloured words, the file keeps the tags.')
          return
        }
        case 'view:sidebar:outline':
          setSidebar((s) => (s === 'outline' ? 'none' : 'outline'))
          return
        case 'view:sidebar:comments':
          setSidebar((s) => (s === 'comments' ? 'none' : 'comments'))
          return
        case 'view:theme:light':
          setTheme('light')
          return
        case 'view:theme:dark':
          setTheme('dark')
          return
        case 'view:theme:system':
          setTheme('system')
          return

        case 'annot:highlight:yellow':
          return annotate('highlight', 'yellow')
        case 'annot:highlight:green':
          return annotate('highlight', 'green')
        case 'annot:highlight:blue':
          return annotate('highlight', 'blue')
        case 'annot:highlight:pink':
          return annotate('highlight', 'pink')
        case 'annot:underline':
          return annotate('underline')
        case 'annot:strike':
          return annotate('strike')
        case 'annot:bold':
          return annotate('bold')
        case 'annot:comment': {
          const r = previewRef.current?.getSelectionRange()
          if (!r) {
            flash('Select some text in view mode first.')
            return
          }
          setDialog({ kind: 'newComment', range: r })
          return
        }
        case 'annot:remove':
          if (activeId) doRemove(activeId)
          else flash('Click an annotation first, then remove it.')
          return
        case 'annot:clearAll': {
          const ok = await window.api.confirm({
            title: 'Remove all annotations',
            message: `Remove all ${annotations.length} annotations from this document?`,
            detail: 'The underlying text is kept. This can be undone with Ctrl+Z in edit mode only after saving.'
          })
          if (ok) {
            commitContent(removeAllAnnotations(content), 'Remove all annotations')
            setActiveId(null)
            flash('All annotations removed.')
          }
          return
        }

        case 'insert:bold':
          return editorEdit((t, f, to) => wrapSelection(t, f, to, '**'))
        case 'insert:italic':
          return editorEdit((t, f, to) => wrapSelection(t, f, to, '*'))
        case 'insert:code':
          return editorEdit((t, f, to) => wrapSelection(t, f, to, '`'))
        case 'insert:strike':
          return editorEdit((t, f, to) => wrapSelection(t, f, to, '~~'))
        case 'insert:codeblock':
          return editorEdit((t, f, to) => {
            const sel = t.slice(f, to)
            const block = '```\n' + (sel || 'code here') + '\n```'
            const needsLead = f > 0 && t[f - 1] !== '\n'
            const body = (needsLead ? '\n\n' : '') + block + '\n'
            return { text: t.slice(0, f) + body + t.slice(to), selectionStart: f, selectionEnd: f + body.length }
          })
        case 'insert:h1':
          return editorEdit((t, f, to) => prefixLines(t, f, to, '# '))
        case 'insert:h2':
          return editorEdit((t, f, to) => prefixLines(t, f, to, '## '))
        case 'insert:h3':
          return editorEdit((t, f, to) => prefixLines(t, f, to, '### '))
        case 'insert:ul':
          return editorEdit((t, f, to) => prefixLines(t, f, to, '- '))
        case 'insert:ol':
          return editorEdit((t, f, to) => prefixLines(t, f, to, '1. ', true))
        case 'insert:task':
          return editorEdit((t, f, to) => prefixLines(t, f, to, '- [ ] '))
        case 'insert:quote':
          return editorEdit((t, f, to) => prefixLines(t, f, to, '> '))
        case 'insert:hr':
          return editorEdit((t, f, to) => insertBlock(t, f, to, '---'))
        case 'insert:table': {
          // In a table: edit it. Elsewhere: pick a size, then fill it in.
          if (mode !== 'edit' || !editorRef.current) {
            flash('Switch to Edit mode (Ctrl+E) to place a new table. To change a table, point at it and choose ✎ Edit table.')
            return
          }
          const text = editorRef.current.getValue()
          const { from, to } = editorRef.current.getSelection()
          const range = tableAtLine(text, text.slice(0, from).split('\n').length - 1)
          const table = range ? parseTable(linesOf(text, range)) : null
          if (range && table) setTableDialog({ kind: 'edit', table, range, via: 'edit' })
          else setTableDialog({ kind: 'size', from, to })
          return
        }
        case 'insert:diagram':
          setShowDiagram(true)
          return
        case 'insert:toc': {
          // Asks how deep (2 levels unless 3 are chosen), then places or checks it.
          const existing = hasToc(content)
          setTocAsk({ bookList: hasBookContents(content), existing, initial: existing ? tocLevels(content) : rememberedTocLevels() })
          return
        }
        case 'insert:toc:apply': {
          // Updates the book's own contents, or the one already added; never a second one.
          const levels = typeof payload === 'number' ? payload : undefined
          const r = placeToc(content, levels)
          const rep = r.report
          const summary = rep
            ? `Contents checked: ${rep.ok} link${rep.ok === 1 ? '' : 's'} already worked${rep.fixed ? `, ${rep.fixed} fixed` : ''}${rep.added ? `, ${rep.added} chapter${rep.added === 1 ? '' : 's'} added` : ''}${rep.unknown ? `, ${rep.unknown} could not be matched to a chapter` : ''}.`
            : ''
          if (r.text === content) {
            flash(summary || 'The table of contents is already up to date.')
            return
          }
          commitContent(r.text, r.updated ? 'Update table of contents' : 'Insert table of contents')
          flash(r.where === 'section' ? `${summary} Ctrl+Z to undo.` : r.where === 'block' ? 'Table of contents updated.' : 'Table of contents added before the first chapter. It updates itself when you save. Ctrl+Z to undo.')
          return
        }
        case 'insert:link': {
          // View mode: the selected text on the page; Edit mode: the editor's selection.
          if (mode !== 'edit' || !editorRef.current) {
            const r = previewRef.current?.getSelectionRange()
            if (!r) {
              flash('Select the words to turn into a link first, then choose Link (or press Ctrl+K).')
              return
            }
            setDialog({ kind: 'link', from: r[0], to: r[1], view: true })
            return
          }
          const sel = editorRef.current.getSelection()
          setDialog({ kind: 'link', from: sel.from, to: sel.to })
          return
        }
        case 'insert:image': {
          if (mode !== 'edit' && !docOn) {
            flash('Switch to Edit mode (Ctrl+E) to insert an image.')
            return
          }
          const r = await window.api.pickImage()
          if (!r.ok || !r.filePath) return
          const base = await window.api.basename(r.filePath)
          if (docOn) {
            insertDocMarkdown(`![${base}](${toFileUrl(r.filePath)})`, 'Insert picture')
            return
          }
          editorEdit((t, f, to) => ({
            text: t.slice(0, f) + `![${base}](${toFileUrl(r.filePath!)})` + t.slice(to),
            selectionStart: f,
            selectionEnd: f + base.length + toFileUrl(r.filePath!).length + 5
          }))
          return
        }

        case 'help:about':
          setShowAbout(true)
          return
        case 'help:analytics': {
          const next = !analyticsOn()
          setAnalytics(next)
          flash(
            !next
              ? 'Usage statistics off: nothing is sent.'
              : analyticsAvailable()
                ? 'Anonymous usage statistics on: only which features are used, never what you write.'
                : 'Usage statistics on. (This test build has no statistics key yet, so nothing is actually sent.)'
          )
          return
        }
        case 'help:featureVote':
          window.open(featureRequestUrl(), '_blank')
          flash('Opening GitHub — your vote helps decide what gets built next.')
          return
        case 'help:shortcuts':
          await window.api.message({
            title: 'Keyboard shortcuts',
            message: 'Suprasūtā Markdown Notes shortcuts',
            detail: [
              'Ctrl+N  New          Ctrl+O  Open',
              'Ctrl+S  Save         Ctrl+Shift+S  Save As',
              'Ctrl+P  Print        Ctrl+F  Find',
              'Ctrl+E  Edit mode    Ctrl+Shift+V  View mode',
              'Ctrl +/-/0  Zoom     Ctrl+Shift+O  Outline',
              'Ctrl+Shift+C  Annotations panel',
              '',
              'Annotate (view mode, with text selected):',
              'Ctrl+Alt+1..4  Highlight yellow/green/blue/pink',
              'Ctrl+U  Underline    Ctrl+Shift+X  Strikethrough',
              'Ctrl+Alt+M  Add comment',
              'Ctrl+Alt+Backspace  Remove selected annotation'
            ].join('\n')
          })
          return
      }
    },
    [
      activeId,
      annotate,
      annotations.length,
      saveAnnotationsFile,
      loadAnnotationsText,
      filePath,
      buildStandalone,
      commitContent,
      content,
      doNew,
      doOpen,
      doRedo,
      doRemove,
      doSave,
      doUndo,
      editorEdit,
      fileName,
      flash,
      guardUnsaved,
      handleOpenResult,
      mode,
      updateContent
    ]
  )

  barsOpen.current = { read: readOpen, dictation: dictationOpen }
  const actionRef = useRef(handleAction)
  // Alt+M opens and closes the mind map.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault()
        void actionRef.current('view:mindmap')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  actionRef.current = handleAction

  /**
   * A picture pasted into the document: as a picture, or as the text read from
   * it (offline OCR, nothing uploaded). It goes where the cursor is: in Edit at
   * the cursor, in the Doc Editor after the paragraph being written, in View
   * after the selected text (or at the end).
   */
  const placePasted = (md: string, at: [number, number] | null, label: string): void => {
    if (docOnRef.current && docRef.current) {
      insertDocMarkdown(md, label)
      return
    }
    if (mode === 'edit' && editorRef.current) {
      editorEdit((t, f, to) => {
        const before = t.slice(0, f)
        const pad = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : ''
        const inserted = `${pad}${md}\n\n`
        return { text: before + inserted + t.slice(to), selectionStart: f + inserted.length, selectionEnd: f + inserted.length }
      })
      return
    }
    // View: after the line the selection ends on, or at the end of the document.
    const lineEnd = at ? content.indexOf('\n', at[1]) : -1
    const cut = at ? (lineEnd < 0 ? content.length : lineEnd) : content.length
    const next = `${content.slice(0, cut).replace(/\s+$/, '')}\n\n${md}\n\n${content.slice(cut).replace(/^\s+/, '')}`.replace(/\s+$/, '\n')
    commitContent(next, label)
  }

  const applyPastedImage = async (img: { bytes: Uint8Array; dataUrl: string; at: [number, number] | null }, choice: PasteChoice, langs: string[]): Promise<void> => {
    if (choice === 'picture') {
      placePasted(`![Pasted picture](${img.dataUrl})`, img.at, 'Paste picture')
      flash('Picture pasted. Ctrl+Z to undo.')
      return
    }
    flash('Reading the text in the picture (on this computer)…')
    const r = await convertForCompare(img.bytes, 'pasted.png', { ocrMode: 'offline', ocrLanguages: langs })
    if (!r.ok || !r.markdown) {
      flash(`No text could be read from the picture${r.ok ? '' : `: ${r.error}`}. You can paste it as a picture instead.`)
      return
    }
    // The converter gives the text a title from the file name; a paste has none.
    const read = r.markdown.replace(/^# .*\n+/, '').trim()
    const text = read.split('\n').every((l) => !l.trim() || /^>/.test(l)) ? read.replace(/^> ?/gm, '').trim() : read
    if (!text) {
      flash('No text could be read from the picture.')
      return
    }
    placePasted(text, img.at, 'Paste text from picture')
    flash('Text from the picture pasted. Check it: reading text from pictures is not always exact. Ctrl+Z to undo.')
  }
  const applyPastedRef = useRef(applyPastedImage)
  applyPastedRef.current = applyPastedImage

  useEffect(() => {
    const onPaste = (e: ClipboardEvent): void => {
      const items = Array.from(e.clipboardData?.items ?? [])
      const item = items.find((i) => i.kind === 'file' && i.type.startsWith('image/'))
      if (!item) return
      const target = e.target as HTMLElement | null
      // Boxes in popups and panels handle their own pastes.
      if (target?.closest('.modal, .ai-panel, input, textarea, select') && !target.closest('.cm-editor')) return
      const blob = item.getAsFile()
      if (!blob) return
      e.preventDefault()
      e.stopPropagation()
      const at = previewRef.current?.getSelectionRange?.() ?? previewRef.current?.getCaretRange?.() ?? null
      void (async () => {
        const bytes = new Uint8Array(await blob.arrayBuffer())
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result))
          reader.readAsDataURL(blob)
        })
        const img = { bytes, dataUrl, at }
        const remembered = rememberedPasteChoice()
        if (remembered) void applyPastedRef.current(img, remembered, ocrLanguagesRef.current)
        else setPastedImage(img)
      })()
    }
    window.addEventListener('paste', onPaste, true)
    return () => window.removeEventListener('paste', onPaste, true)
  }, [])

  // The AI tools' link to whichever AI is set up in the AI panel.
  const aiBridge = useMemo(
    () => ({
      status: async () => {
        const s = await window.api.getSettings()
        return window.api.aiStatus(s?.aiProvider ?? 'ollama')
      },
      ask: async (system: string, user: string) => {
        const s = await window.api.getSettings()
        const provider = (s?.aiProvider ?? 'ollama') as ProviderId
        let model: string = s?.aiModel ?? ''
        if (!model) model = (await window.api.aiModels(provider))?.models?.[0] ?? ''
        return window.api.aiChat({ provider, model, system, messages: [{ role: 'user', content: user }], temperature: 0.2, maxTokens: 2000 })
      }
    }),
    []
  )

  // Esc closes whichever popup is in front (lib/escapeClose.ts).
  useEffect(() => installEscapeClose(), [])

  // Anonymous usage statistics (see lib/analytics.ts), with a one-time notice.
  useEffect(() => {
    startAnalytics('windows', __APP_VERSION__)
    if (analyticsNoticeDue())
      flash('Anonymous usage counts help improve the app; nothing you write is sent. Turn off: Help → Send anonymous usage statistics.')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* ------------------------------------------------------------- effects */

  useEffect(() => {
    const offMenu = window.api.onMenuAction(({ action, payload }) => void actionRef.current(action, payload))
    const offOpened = window.api.onFileOpened(({ filePath: p, content: c }) => {
      void (async () => {
        loadDocument(p, c)
      })()
    })
    const offTheme = window.api.onSystemThemeChanged((isDark) => setSystemDark(isDark))
    // A document the app closed without saving, offered back at start-up.
    const offRecovered = window.api.onFileRecovered((entry) => {
      loadDocument(entry.filePath, entry.content)
      recoveryId.current = entry.id
      setDirty(true)
      setRecoveryKept(true)
      setMode('edit')
      if (!entry.filePath) setFileName(entry.name || 'Untitled')
      flash(`Recovered ${entry.name || 'Untitled'}: its changes are not saved yet.`)
    })
    const offClose = window.api.onBeforeClose(() => {
      void (async () => {
        if (await guardUnsavedRef.current()) {
          // Saved, or deliberately not: nothing left to recover.
          await window.api.clearRecovery(recoveryId.current)
          window.api.forceClose()
        }
      })()
    })
    const offDisk = window.api.onFileChangedOnDisk(({ filePath: p }) => {
      void (async () => {
        if (conflictOpen.current) return
        const r = await window.api.readFile(p)
        // The app's own save (AutoSave every 30 s) also fires this; nothing
        // changed, so there is nothing to reload or announce.
        if (!r.ok || typeof r.content !== 'string' || r.content === latest.current.content) return
        /*
         * Changed by another program (the web app, another window, another
         * editor) while there are unsaved changes here. This used to be
         * ignored, and AutoSave then overwrote the other version within 30
         * seconds. The user chooses; AutoSave waits for the answer.
         */
        if (dirtyRef.current) {
          conflictOpen.current = true
          const loadTheirs = await window.api.confirm({
            title: 'File changed elsewhere',
            message: `“${latest.current.fileName}” was changed by another program while you have unsaved changes here.`,
            detail:
              'Yes: load the changed file (your unsaved changes here are discarded).\n' +
              'No: keep your version here (saving it will replace the other one).'
          })
          conflictOpen.current = false
          if (loadTheirs) {
            setContent(r.content)
            setDirty(false)
            flash('Loaded the version changed outside this window.')
          }
          return
        }
        setContent(r.content)
        flash('Updated: the file was changed outside this window.')
      })()
    })

    window.api.getSettings().then((s) => {
      if (s?.theme) setTheme(s.theme)
      if (s?.zoom) setZoom(s.zoom)
      if (typeof s?.aiReviewChanges === 'boolean') setReviewChanges(s.aiReviewChanges)
      // Absent means the setting predates this feature, which is not the same
      // as an empty array — that is a deliberate "tint nothing".
      if (Array.isArray(s?.recentFiles)) setRecentFiles(s.recentFiles as string[])
      if (Array.isArray(s?.blockTints)) setBlockTints(s.blockTints as BlockKind[])
      setOcrLanguages(normaliseOcrLanguages(s?.ocrLanguages))
      setKeepPageImages(s?.keepPageImages === true)
      if (s?.openFromExplorer) setOpenMode(s.openFromExplorer)
      if (typeof s?.autosave === 'boolean') setAutosave(s.autosave)
      if (s?.dictation && typeof s.dictation === 'object') {
        const d = s.dictation as Partial<DictationSettings>
        setDictation({ ...DEFAULT_DICTATION, ...d, model: d.model === 'small' ? 'small' : 'base' })
      }
      if (s?.readAloud && typeof s.readAloud === 'object') setReadOptions({ ...DEFAULT_READ, ...(s.readAloud as Partial<ReadOptions>) })
      if (typeof s?.pdfImages === 'boolean') setPdfImages(s.pdfImages)
      void window.api.cloudFolders().then(setCloudFolders)
      if (s?.reader) setReader({ ...DEFAULT_READER, ...(s.reader as Partial<ReaderSettings>) })
    })

    // Cloud folders come and go (OneDrive signed into, Google Drive mounted
    // after the app started): look again whenever the window comes forward.
    const refreshCloud = (): void => void window.api.cloudFolders().then(setCloudFolders)
    window.addEventListener('focus', refreshCloud)

    // Track the current selection so the AI panel can explain it.
    const onSel = (): void => {
      const text = window.getSelection()?.toString() ?? ''
      setSelectionText(text.trim().length > 2 ? text.trim() : '')
    }
    document.addEventListener('selectionchange', onSel)
    setSystemDark(window.matchMedia('(prefers-color-scheme: dark)').matches)

    // Tell the main process we are listening. Only now is it safe for it to
    // send a file that was passed on the command line (a double-clicked .md).
    void window.api.rendererReady()

    return () => {
      offMenu()
      offOpened()
      offTheme()
      offRecovered()
      window.removeEventListener('focus', refreshCloud)
      offClose()
      offDisk()
      document.removeEventListener('selectionchange', onSel)
    }
  }, [flash, loadDocument])

  const guardUnsavedRef = useRef(guardUnsaved)
  guardUnsavedRef.current = guardUnsaved
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty

  /* ------------------------------------------------------------ AutoSave */

  const latest = useRef({ content, filePath, fileName, autosave })
  latest.current = { content, filePath, fileName, autosave }
  const autosaveTimer = useRef<number | null>(null)
  const doSaveRef = useRef(doSave)
  doSaveRef.current = doSave

  const runAutosave = useCallback(async () => {
    if (!dirtyRef.current || conflictOpen.current) return
    const { content: text, filePath: path, fileName: name, autosave: on } = latest.current
    /*
     * A document with no file yet: ask for a name, once. Saved, it is kept
     * up to date from then on like any other; cancelled, it is not asked
     * again (that would interrupt every 30 seconds), and a recovery copy is
     * kept instead.
     */
    if (on && !path && !askedForName.current) {
      askedForName.current = true
      if (await doSaveRef.current(true, undefined, 'autosave')) {
        setAutoSavedAt(new Date())
        return
      }
    }
    if (on && path) {
      const r = await window.api.saveFile({ filePath: path, content: text, quiet: true })
      if (r.ok) {
        // Typing may have gone on while the file was written; only what was
        // written counts as saved.
        if (latest.current.content === text) setDirty(false)
        setAutoSavedAt(new Date())
        setRecoveryKept(false)
        void window.api.clearRecovery(recoveryId.current)
        return
      }
    }
    // No file to save into, AutoSave off, or the save failed (a read-only or
    // disconnected drive): keep a recovery copy instead.
    const r = await window.api.writeRecovery({ id: recoveryId.current, name, filePath: path, content: text })
    if (r?.ok) setRecoveryKept(true)
  }, [])

  useEffect(() => {
    if (!dirty) {
      if (autosaveTimer.current) window.clearTimeout(autosaveTimer.current)
      autosaveTimer.current = null
      return
    }
    // Every 30 seconds while changes go on, not 30 seconds after the last
    // keystroke: steady typing would otherwise never be saved.
    if (autosaveTimer.current) return
    autosaveTimer.current = window.setTimeout(() => {
      autosaveTimer.current = null
      void runAutosave()
    }, AUTOSAVE_MS)
  }, [dirty, content, runAutosave])

  useEffect(
    () => () => {
      if (autosaveTimer.current) window.clearTimeout(autosaveTimer.current)
    },
    []
  )

  useEffect(() => {
    installSignature()
  }, [])

  // Drag a file anywhere onto the window: Markdown opens, anything else is
  // handed to the converter.
  useEffect(() => {
    const stop = (e: DragEvent): void => {
      e.preventDefault()
      e.stopPropagation()
    }
    const onOver = (e: DragEvent): void => {
      stop(e)
      if (e.dataTransfer?.types?.includes('Files')) setAppDragging(true)
    }
    const onLeave = (e: DragEvent): void => {
      stop(e)
      if (e.relatedTarget === null) setAppDragging(false)
    }
    const onDrop = (e: DragEvent): void => {
      stop(e)
      setAppDragging(false)
      const files = Array.from(e.dataTransfer?.files ?? [])
      const paths = files.map((f) => window.api.pathForFile(f)).filter(Boolean)
      if (!paths.length) return
      const isMd = /\.(md|markdown|mdown|mkd|mdx)$/i.test(paths[0])
      if (paths.length === 1 && isMd) void actionRef.current('file:openPath', paths[0])
      else setConvertSeed(paths)
    }
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  }, [dark])

  useEffect(() => {
    window.api.setTitle({ filePath, dirty })
  }, [filePath, dirty])

  useEffect(() => {
    window.api.setSettings({ zoom, theme })
  }, [zoom, theme])

  // Ctrl + mouse wheel zoom
  useEffect(() => {
    function onWheel(e: WheelEvent): void {
      if (!e.ctrlKey) return
      e.preventDefault()
      void actionRef.current(e.deltaY < 0 ? 'view:zoom:in' : 'view:zoom:out')
    }
    window.addEventListener('wheel', onWheel, { passive: false })
    return () => window.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') {
        // Innermost thing first: a dialog, then find, then reader mode. Escape
        // should peel one layer, not drop the reader out of the document
        // because a dialog happened to be open over it.
        if (dialog) setDialog(null)
        else if (findOpen) setFindOpen(false)
        else if (readerOn) setReaderOn(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialog, findOpen])

  /* --------------------------------------------------------------- render */

  return (
    <div className={`app ${dark ? 'dark' : 'light'}`}>
      {readerOn && (
        <ReaderControls
          settings={reader}
          onChange={changeReader}
          onExit={() => setReaderOn(false)}
          readOpen={readOpen}
          onReadAloud={() => void actionRef.current('view:readAloud')}
        />
      )}
      <MenuBar
        onAction={(a, payload) => void actionRef.current(a, payload)}
        recentFiles={recentFiles}
        theme={theme}
        pageView={pageView}
        scansShown={docHasScans && showScans}
        openMode={openMode}
        autosave={autosave}
        cloudFolders={cloudFolders}
      />
      <Toolbar
        mode={mode}
        readerOn={readerOn}
        docOn={docOn}
        zoom={zoom}
        dirty={dirty}
        fileName={fileName}
        sidebar={sidebar}
        aiOpen={aiOpen}
        dictationOpen={dictationOpen}
        readOpen={readOpen}
        mindOpen={mindOpen}
        scans={docHasScans ? (showScans ? 'shown' : 'hidden') : 'none'}
        onAction={(a) => void actionRef.current(a)}
      />

      {findOpen && mode === 'view' && <FindBar onClose={() => setFindOpen(false)} />}

      <main className="workspace">
        {sidebar !== 'none' && (
          <Sidebar
            mode={sidebar}
            headings={headings}
            annotations={annotations}
            activeId={activeId}
            onClose={() => setSidebar('none')}
            onPickHeading={(slug) => {
              setMode('view')
              window.setTimeout(() => previewRef.current?.scrollToSlug(slug), 30)
            }}
            onPickAnnotation={(id) => {
              setActiveId(id)
              setMode('view')
              window.setTimeout(() => previewRef.current?.scrollToAnnotation(id), 30)
            }}
            onEditNote={(id) => {
              const a = annotations.find((x) => x.id === id)
              setDialog({ kind: 'editNote', id, initial: a?.note ?? '' })
            }}
            onRemove={doRemove}
          />
        )}

        <section className="stage">
          {mode === 'view' && docOn && !readerOn ? (
            <DocEditor
              ref={docRef}
              source={content}
              zoom={zoom}
              onChange={(next, label) => commitContent(next, label)}
              onTableEdit={(line) => {
                const range = tableAtLine(content, line)
                const table = range ? parseTable(linesOf(content, range)) : null
                if (range && table) setTableDialog({ kind: 'edit', table, range, via: 'view' })
              }}
              onInsertImage={() => void actionRef.current('insert:image')}
              onUpdateToc={() => void actionRef.current('insert:toc')}
              onTableChange={(line, change, label) => {
                const range = tableAtLine(content, line)
                const table = range ? parseTable(linesOf(content, range)) : null
                if (range && table) commitContent(replaceLines(content, range, serializeTable(change(table))), label)
              }}
            />
          ) : mode === 'view' ? (
            <Preview
              ref={previewRef}
              source={content}
              zoom={zoom}
              activeAnnotation={activeId}
              readerMode={readerOn}
              pageView={pageView}
              hideScans={!showScans}
              title={(content.match(/^#\s+(.+)$/m)?.[1] ?? fileName ?? '').replace(/[*_`]/g, '').trim()}
              onPageInfo={(cur, total) => setPageInfo((p) => (p[0] === cur && p[1] === total ? p : [cur, total]))}
              onTableEdit={(line) => {
                const range = tableAtLine(content, line)
                const table = range ? parseTable(linesOf(content, range)) : null
                if (range && table) setTableDialog({ kind: 'edit', table, range, via: 'view' })
              }}
              onTableChange={(line, change, label) => {
                const range = tableAtLine(content, line)
                const table = range ? parseTable(linesOf(content, range)) : null
                if (range && table) commitContent(replaceLines(content, range, serializeTable(change(table))), label)
              }}
              onAnnotate={(type, color) => annotate(type, color)}
              onComment={() => void actionRef.current('annot:comment')}
              onLink={() => void actionRef.current('insert:link')}
              onRemoveAnnotation={doRemove}
              onSelectAnnotation={setActiveId}
              onEditAnnotationNote={(id) => {
                const a = annotations.find((x) => x.id === id)
                setDialog({ kind: 'editNote', id, initial: a?.note ?? '' })
              }}
            />
          ) : (
            <div className="edit-split">
              <Editor
              showTags={showTags}
                ref={editorRef}
                value={content}
                dark={dark}
                zoom={zoom}
                onChange={(v) => updateContent(v)}
                onCursor={(line, col) => setCursor({ line, col })}
                onFormat={(action) => void actionRef.current(action)}
                blockTintKinds={blockTints}
                onScrollTarget={setEditorTarget}
              />
              <LivePreview
                source={content}
                zoom={zoom}
                onFormat={formatFromPreview}
                onElements={setPreviewEls}
                onTableEdit={(line) => {
                  const text = editorRef.current?.getValue() ?? content
                  const range = tableAtLine(text, line)
                  const table = range ? parseTable(linesOf(text, range)) : null
                  if (range && table) setTableDialog({ kind: 'edit', table, range, via: 'edit' })
                }}
                onTableChange={(line, change) => editTableInEditor(line, change)}
              />
            </div>
          )}
          {mindOpen && (
            <MindMapView
              key={fileName}
              source={content}
              name={fileName}
              dark={dark}
              focus={mindFocus}
              onFocus={setMindFocus}
              openLink={(url) => window.open(url, '_blank', 'noopener')}
              registerUndo={(fn) => (mindUndo.current = fn)}
              onClose={() => {
                setMindOpen(false)
                setMindBack(false)
              }}
              onShowInDocument={({ slug, line }) => {
                setMindOpen(false)
                setMindBack(true)
                if (mode === 'edit' && editorRef.current && line >= 0) {
                  editorRef.current.gotoLine(line + 1)
                  return
                }
                if (slug) window.setTimeout(() => previewRef.current?.scrollToSlug(slug), 30)
              }}
              onInsert={(mermaid) => {
                setMindOpen(false)
                const block = '```mermaid\n' + mermaid + '\n```'
                if (mode === 'edit' && editorRef.current) {
                  const ed = editorRef.current
                  const { from, to } = ed.getSelection()
                  ed.applyEdit(insertBlock(ed.getValue(), from, to, block))
                } else {
                  const lines = content.split('\n')
                  const title = lines.findIndex((l) => /^#\s/.test(l))
                  lines.splice(title + 1, 0, '', block)
                  commitContent(lines.join('\n'), 'Insert mind map')
                }
                flash('Mind map inserted as a Mermaid diagram (it draws on GitHub, in Obsidian and other Mermaid-aware apps).')
              }}
              ai={{
                status: async () => {
                  const s = await window.api.getSettings()
                  const provider = s?.aiProvider ?? 'ollama'
                  return window.api.aiStatus(provider)
                },
                ask: async (system, user) => {
                  const s = await window.api.getSettings()
                  const provider = (s?.aiProvider ?? 'ollama') as ProviderId
                  let model: string = s?.aiModel ?? ''
                  if (!model) model = (await window.api.aiModels(provider))?.models?.[0] ?? ''
                  return window.api.aiChat({ provider, model, system, messages: [{ role: 'user', content: user }], temperature: 0.2, maxTokens: 1200 })
                }
              }}
              saveText={async (name, text) => {
                const r = await window.api.exportText({ text, suggestedName: name, title: 'Save study cards' })
                if (r.ok) flash(`Saved ${r.filePath ?? name}`)
                else if (r.error) flash(`Could not save: ${r.error}`)
              }}
              saveImage={async (name, data) => {
                const r = await window.api.exportImage({ bytes: new Uint8Array(await data.arrayBuffer()), suggestedName: name })
                if (r.ok) flash(`Saved ${r.filePath ?? name}`)
                else if (r.error) flash(`Could not save the picture: ${r.error}`)
              }}
              print={async (html) => {
                const r = await window.api.print({ html, title: `${fileName} mind map` })
                if (!r.ok && r.error && !/cancel/i.test(r.error)) flash(`Print failed: ${r.error}`)
              }}
              loadState={async () => (filePath ? window.api.mindmapLoad(filePath) : null)}
              saveState={async (json) => (filePath ? (await window.api.mindmapSave({ docPath: filePath, json })).ok : false)}
            />
          )}
          {mindBack && !mindOpen && (
            <div className="mm-back" data-mn-ignore>
              <button className="primary" onClick={() => (setMindBack(false), setMindOpen(true))} title="Back to the mind map (Alt+M)">
                ↩ Back to mind map
              </button>
              <button className="link" onClick={() => setMindBack(false)} title="Hide this button">
                ✕
              </button>
            </div>
          )}
        </section>

        {aiOpen && (
          <AiPanel
            docName={fileName}
            docContent={content}
            extraDocs={extraDocs}
            selection={selectionText}
            onClose={() => setAiOpen(false)}
            onAddDocuments={addContextDocuments}
            onRemoveDocument={(id) => setExtraDocs((docs) => docs.filter((d) => d.id !== id))}
            onJumpToChunk={jumpToChunk}
            onApplyRevision={applyAiRevision}
            onApplyAnnotations={applyAiAnnotations}
            onToast={flash}
            pendingQuick={pendingQuick}
            onQuickHandled={() => setPendingQuick(null)}
          />
        )}
      </main>

      {readOpen && (
        <ReadAloudPanel
          options={readOptions}
          toggleSignal={readToggle}
          onOptions={(next) => {
            setReadOptions(next)
            void window.api.setSettings({ readAloud: next })
          }}
          onClose={() => setReadOpen(false)}
          audiobook={audiobook}
          onLinkAudiobook={async () => {
            if (!filePath) return flash('Save the document first, so an audiobook can be linked to it.')
            const r = await window.api.audiobookLink(filePath)
            if (r.ok) {
              setAudiobook(r.book ?? null)
              flash(`Linked ${r.book?.name ?? 'the audiobook'}${r.book && !r.book.sidecar ? ' (no Book2Audio timing file beside it, so it plays without highlighting)' : ''}.`)
            } else if (r.error) flash(r.error)
          }}
          onUnlinkAudiobook={async () => {
            if (!filePath) return
            const r = await window.api.audiobookUnlink(filePath)
            setAudiobook(r.book ?? null)
          }}
        />
      )}

      {dictationOpen && (
        <DictationPanel
          settings={dictation}
          host={DICTATION_HOST}
          toggleSignal={dictationToggle}
          onSettings={(next) => {
            setDictation(next)
            void window.api.setSettings({ dictation: next })
          }}
          onActions={applyDictation}
          onClose={() => setDictationOpen(false)}
        />
      )}

      <footer className="statusbar" data-mn-ignore>
        <span>{mode === 'view' ? (docOn && !readerOn ? 'Doc Editor · writes Markdown for you' : 'View mode') : `Edit mode · Ln ${cursor.line}, Col ${cursor.col}`}</span>
        <span>{stats.words} words</span>
        <span>{stats.chars} chars</span>
        <span>{annotations.length} annotations</span>
        <span>~{stats.readMin} min read</span>
        {pageView && pageInfo[1] > 0 && !readerOn && mode !== 'edit' && (
          <span title="The page at the top of the window, and how many there are (File → Page setup)">
            {(() => {
              const shift = pageSetupOf(content).start - 1
              return `Page ${pageInfo[0] + shift} of ${pageInfo[1] + shift}`
            })()}
          </span>
        )}
        <span className="grow" />
        {cloudHome && (
          <span title={`In ${cloudHome.path}: ${cloudHome.label} keeps it in sync`}>☁ {cloudHome.label}</span>
        )}
        <span title={autosave ? 'AutoSave is on (File menu)' : 'AutoSave is off (File menu)'}>
          {dirty
            ? recoveryKept
              ? filePath
                ? 'Unsaved changes · recovery copy kept'
                : 'Not saved yet · recovery copy kept'
              : 'Unsaved changes'
            : autoSavedAt
              ? `Saved automatically at ${autoSavedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : 'Saved'}
        </span>
        <span>{Math.round(zoom * 100)}%</span>
      </footer>

      {toast && (
        <div className="toast" data-mn-ignore>
          {toast}
        </div>
      )}

      {appDragging && (
        <div className="drop-overlay" data-mn-ignore>
          <div className="drop-card">
            <div className="dz-icon">⤓</div>
            <strong>Drop to open or convert</strong>
            <span className="muted small">Markdown opens directly · other formats go to the converter</span>
          </div>
        </div>
      )}

      {showAbout && <AboutDialog onClose={() => setShowAbout(false)} />}

      {aiTool && (
        <AiToolsDialog
          key={aiTool}
          tool={aiTool}
          source={content}
          fileName={fileName}
          ai={aiBridge}
          fetchPage={(url) => window.api.fetchPage(url)}
          pickProject={() => window.api.pickProject()}
          anySite
          onClose={() => setAiTool(null)}
          onReview={(text, label) => {
            setAiTool(null)
            setPendingDiff({ next: text, label })
          }}
          onOpenNew={async (text, name) => {
            setAiTool(null)
            if (!(await guardUnsaved())) return
            loadDocument(null, refreshToc(text))
            setFileName(name)
            setDirty(true)
            setMode('view')
            flash(`${name} is ready. Save it to keep it.`)
          }}
        />
      )}

      {pastedImage && (
        <PasteImageDialog
          preview={pastedImage.dataUrl}
          languages={ocrLanguages}
          onCancel={() => setPastedImage(null)}
          onChoose={(choice, langs) => {
            const img = pastedImage
            setPastedImage(null)
            void applyPastedImage(img, choice, langs)
          }}
        />
      )}

      {noteSearch && (
        <AnnotationSearchDialog
          scan={(choose) => window.api.scanNotes(choose)}
          current={{ name: fileName || 'This document', path: filePath ?? '__open__', text: content }}
            onOpen={async (hit) => {
              setNoteSearch(false)
              const openAt = (): void => {
                window.setTimeout(() => {
                  setMode('view')
                  window.setTimeout(() => previewRef.current?.scrollToAnnotation(hit.id), 600)
                }, 50)
              }
              if (hit.doc.path === '__open__' || hit.doc.path === filePath) return openAt()
              void actionRef.current('file:openPath', hit.doc.path)
              openAt()
            }}
          onKeep={async (md) => {
            setNoteSearch(false)
            if (!(await guardUnsaved())) return
            loadDocument(null, md)
            setFileName('Highlights and notes.md')
            setDirty(true)
            setMode('view')
            flash('The search results are a new document. Save it to keep it.')
          }}
          onClose={() => setNoteSearch(false)}
        />
      )}

      {pageSetupOpen && (
        <PageSetupDialog
          setup={pageSetupOf(content)}
          onCancel={() => setPageSetupOpen(false)}
          onApply={(s) => {
            setPageSetupOpen(false)
            commitContent(writePageSetup(content, s), 'Page setup')
            setPageViewChoice(true)
            flash('Page setup saved in the document. Ctrl+Z to undo.')
          }}
        />
      )}

      {wordAsk && (
        <ExportWordDialog
          onCancel={() => setWordAsk(false)}
          onExport={async ({ template, stylesXml }) => {
            setWordAsk(false)
            flash('Making the Word file…')
            try {
              const title = (extractHeadings(content)[0]?.text ?? fileName.replace(/\.[^.]+$/, '')).trim()
              const { markdownToDocx } = await import('./lib/docxExport')
              const blob = await markdownToDocx(content, { title, template, stylesXml })
              const r = await window.api.exportBytes({
                bytes: new Uint8Array(await blob.arrayBuffer()),
                suggestedName: fileName.replace(/\.[^.]+$/, '') + '.docx',
                title: 'Export as Word',
                filter: { name: 'Word document', extensions: ['docx'] }
              })
              if (r.ok) flash('Word file exported.')
              else if (r.error) flash(`Export failed: ${r.error}`)
            } catch (err) {
              flash(`Word export failed: ${(err as Error).message ?? err}`)
            }
          }}
        />
      )}

      {tocAsk && (
        <TocDialog
          {...tocAsk}
          onCancel={() => setTocAsk(null)}
          onApply={(levels) => {
            setTocAsk(null)
            void actionRef.current('insert:toc:apply', levels)
          }}
        />
      )}

      {showDiagram && (
        <DiagramDialog
          editMode={mode === 'edit'}
          onClose={() => setShowDiagram(false)}
          onInsert={(block) => {
            setShowDiagram(false)
            if (docOn) return insertDocMarkdown(block, 'Insert diagram')
            if (mode === 'edit' && editorRef.current) return editorEdit((t, f, to) => insertBlock(t, f, to, block))
            commitContent(content.replace(/\s*$/, '') + '\n\n' + block + '\n', 'Insert diagram')
            flash('Diagram added at the end of the document. Ctrl+Z to undo.')
          }}
        />
      )}

      {showVersions && (
        <VersionsDialog
          docKey={filePath ? pathKey(filePath) : null}
          fileName={fileName}
          current={content}
          onClose={() => setShowVersions(false)}
          onRestore={(text, at) => {
            setShowVersions(false)
            setPendingDiff({ next: text, label: `Version from ${at}` })
          }}
        />
      )}

      {pendingDiff && (
        <DiffDialog
          title={`Review ${pendingDiff.label.toLowerCase()}`}
          before={content}
          after={pendingDiff.next}
          reviewDefault={reviewChanges}
          onCancel={() => setPendingDiff(null)}
          onApply={(skipReview) => {
            commitContent(pendingDiff.next, pendingDiff.label)
            if (skipReview) {
              setReviewChanges(false)
              void window.api.setSettings({ aiReviewChanges: false })
            }
            setPendingDiff(null)
            flash(`${pendingDiff.label} applied. Ctrl+Z to undo.`)
          }}
        />
      )}

      {compareOpen && (
        <CompareView
          leftName={fileName}
          leftText={content}
          onLeftChange={(text, label) => commitContent(text, label)}
          listSources={compareSources}
          ask={async (system, user) => {
            const s = await window.api.getSettings()
            const provider = s?.aiProvider ?? 'ollama'
            let model: string = s?.aiModel ?? ''
            if (!model) model = (await window.api.aiModels(provider))?.models?.[0] ?? ''
            return window.api.aiChat({ provider, model, system, messages: [{ role: 'user', content: user }], temperature: 0.2, maxTokens: 1500 })
          }}
          exportReport={async (name, data, kind) => {
            const r =
              kind === 'html'
                ? await window.api.exportHtml({ html: data, suggestedName: name })
                : await window.api.exportText({ text: data, suggestedName: name, title: 'Export the comparison' })
            if (r?.ok) flash(`Saved ${r.filePath ?? name}.`)
            else if (r && !r.canceled) flash(r.error ?? 'Could not export.')
          }}
          confirm={(title, message) => window.api.confirm({ title, message })}
          onClose={() => setCompareOpen(false)}
        />
      )}

      {mergeOpen && (
        <MergeDialog
          ocrLanguages={ocrLanguages}
          keepPageImages={keepPageImages}
          current={content.trim() ? { name: fileName, markdown: content } : null}
          pickFiles={async () => {
            const r = await window.api.convertPickInput()
            if (!r.ok || !r.filePaths) return []
            return Promise.all(
              r.filePaths.map(async (path: string) => ({
                name: await window.api.basename(path),
                read: async () => {
                  const b = await window.api.readBytes(path)
                  if (!b.ok) throw new Error(b.error ?? 'Could not read the file.')
                  return new Uint8Array(b.bytes)
                }
              }))
            )
          }}
          onClose={() => setMergeOpen(false)}
          onMerged={async (markdown, title, includedOpen) => {
            // The result replaces the open document. When that document went
            // into the merge, its text, unsaved edits included, lives on in
            // the result, so there is nothing to ask: merge, merge again, and
            // save once at the end (or be asked on closing). Only a document
            // left out of the merge would be lost, so only then is saving
            // offered first.
            if (!includedOpen && !(await guardUnsaved())) return
            setMergeOpen(false)
            loadDocument(null, markdown)
            setFileName(title)
            setDirty(true)
            flash('Files merged into a new document. Save it to keep it (Ctrl+S).')
          }}
        />
      )}

      {convertSeed !== null && (
        <ConvertDialog
          ocrLanguages={ocrLanguages}
          onOcrLanguagesChange={changeOcrLanguages}
          keepPageImages={keepPageImages}
          onKeepPageImagesChange={changeKeepPageImages}
          pdfImages={pdfImages}
          onPdfImagesChange={changePdfImages}
          initialFiles={convertSeed}
          onClose={() => setConvertSeed(null)}
          onToast={flash}
          onOpenFile={(path) => {
            setConvertSeed(null)
            void actionRef.current('file:openPath', path)
          }}
        />
      )}

      {dialog?.kind === 'newComment' && (
        <NoteDialog
          title="Add comment"
          initial=""
          onCancel={() => setDialog(null)}
          onSave={(value) => {
            setDialog(null)
            if (value) annotate('comment', undefined, value, dialog.range)
          }}
        />
      )}

      {dialog?.kind === 'editNote' && (
        <NoteDialog
          title="Edit comment"
          initial={dialog.initial}
          onCancel={() => setDialog(null)}
          onSave={(value) => {
            updateContent(updateNote(content, dialog.id, value))
            setDialog(null)
          }}
        />
      )}

      {tableDialog?.kind === 'size' && (
        <TableSizePicker
          onCancel={() => setTableDialog(null)}
          onPick={(rows, cols) =>
            setTableDialog({ kind: 'edit', table: newTable(rows, cols), range: null, via: 'edit', from: tableDialog.from, to: tableDialog.to })
          }
        />
      )}
      {tableDialog?.kind === 'edit' && (
        <TableEditor
          initial={tableDialog.table}
          isNew={!tableDialog.range}
          onCancel={() => setTableDialog(null)}
          onApply={(table) => {
            const d = tableDialog
            setTableDialog(null)
            const markdown = serializeTable(table)
            if (d.via === 'view' && d.range) {
              commitContent(replaceLines(content, d.range, markdown), 'Edit table')
              return
            }
            const ed = editorRef.current
            if (!ed) return
            const text = ed.getValue()
            if (d.range) {
              const at = text.split('\n').slice(0, d.range.start).join('\n').length + (d.range.start ? 1 : 0)
              ed.applyEdit({ text: replaceLines(text, d.range, markdown), selectionStart: at, selectionEnd: at })
            } else {
              ed.applyEdit(insertBlock(text, d.from ?? text.length, d.to ?? text.length, markdown))
            }
          }}
        />
      )}
      {dialog?.kind === 'link' && (
        <NoteDialog
          title="Insert link (the web address; https:// is added if you leave it out)"
          initial=""
          placeholder="astrology.suprasuta.in  or  https://…  or  name@example.com"
          saveLabel="Insert link"
          onCancel={() => setDialog(null)}
          onSave={(typed) => {
            const { from, to, view } = dialog
            setDialog(null)
            // "example.com" becomes https://example.com, an e-mail address a mailto: link.
            const url = normaliseUrl(typed)
            if (!url) return
            if (view) {
              commitContent(content.slice(0, from) + markdownLink(content.slice(from, to), url) + content.slice(to), 'Insert link')
              previewRef.current?.clearSelection()
              flash('Link added. Click it to open it in your browser. Ctrl+Z to undo.')
              return
            }
            editorEdit((t, f, tt) => {
              const inserted = markdownLink(t.slice(f, tt), url)
              return { text: t.slice(0, f) + inserted + t.slice(tt), selectionStart: f, selectionEnd: f + inserted.length }
            })
          }}
        />
      )}
    </div>
  )
}

