import { app } from 'electron'
import { join } from 'node:path'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

export interface Settings {
  /** Audiobooks linked to documents by hand: document path → audio path. */
  audiobooks?: Record<string, string>
  /** Annotate → Search highlights and notes: the folder searched. */
  notesFolder?: string
  recentFiles: string[]
  theme: 'light' | 'dark' | 'system'
  zoom: number
  author: string
  windowBounds?: { width: number; height: number; x?: number; y?: number; maximized?: boolean }
  /** Remembered destination folder for converted Markdown. */
  convertDir: string | null
  /** Whether to open a converted file straight away. */
  convertOpenAfter: 'ask' | 'always' | 'never'
  /** Whether opening a non-Markdown file offers conversion. */
  convertOnOpen: 'ask' | 'always' | 'never'
  /** AI credentials, encrypted at rest via safeStorage (DPAPI on Windows). */
  aiKeys: { anthropic: string; openai: string; gemini: string; assemblyai: string }
  aiProvider: 'ollama' | 'anthropic' | 'openai' | 'gemini'
  aiModel: string
  /** Show a diff for approval before AI changes touch the document. */
  aiReviewChanges: boolean
  /**
   * Markdown blocks that get a background tint in the editor, so you can see
   * where each one starts and ends. Empty array switches tinting off.
   *
   * Typed loosely here on purpose: this file runs in the main process and must
   * not import from the renderer, where the BlockKind union is declared.
   */
  blockTints: string[]
  /**
   * Reading preferences: measure, text size, line spacing and palette.
   * Loosely typed for the same reason as blockTints — this file runs in the
   * main process and must not import from the renderer.
   */
  reader: { width: string; size: string; spacing: string; palette: string }
  /** Dictation: model size, language, translate, voice commands (renderer-checked). */
  dictation?: { model: string; language: string; translate: boolean; commands: boolean }
  /** Read aloud options (renderer-checked). */
  readAloud?: Record<string, unknown>
  /**
   * Languages offline OCR reads, as Tesseract codes ('eng', 'kan', 'hin').
   * Loosely typed for the same reason; the renderer cleans it on load.
   */
  ocrLanguages: string[]
  /** Scanned PDFs: keep each page's picture beside its text. */
  keepPageImages: boolean
  /** The folder a file dialog last used; dialogs open there (Electron 43+ would pick Downloads). */
  lastDialogDir?: string
  /** Where a .md opened from Explorer goes while the app is running. */
  openFromExplorer: 'ask' | 'new' | 'here'
  /** Save into the file every 30 s while there are changes (recovery copy when there is no file). */
  autosave: boolean
  /** Text PDFs: take their pictures out too. */
  pdfImages: boolean
  /** Synced folders added by hand (File > Add a cloud folder…); the usual ones are found (cloud-folders.ts). */
  cloudFolders?: Array<{ label: string; path: string }>
}

const DEFAULTS: Settings = {
  recentFiles: [],
  theme: 'system',
  zoom: 1,
  author: '',
  convertDir: null,
  convertOpenAfter: 'ask',
  convertOnOpen: 'ask',
  aiKeys: { anthropic: '', openai: '', gemini: '', assemblyai: '' },
  aiProvider: 'ollama',
  aiModel: '',
  aiReviewChanges: true,
  blockTints: ['codeBlock', 'blockquote'],
  reader: { width: 'medium', size: 'normal', spacing: 'normal', palette: 'auto' },
  ocrLanguages: ['eng'],
  keepPageImages: false,
  openFromExplorer: 'ask',
  autosave: true,
  pdfImages: true
}

let cache: Settings | null = null

function file(): string {
  return join(app.getPath('userData'), 'settings.json')
}

export function getSettings(): Settings {
  if (cache) return cache
  let next: Settings = { ...DEFAULTS }
  try {
    if (existsSync(file())) {
      const saved = JSON.parse(readFileSync(file(), 'utf8')) as Partial<Settings>
      next = {
        ...DEFAULTS,
        ...saved,
        aiKeys: { ...DEFAULTS.aiKeys, ...(saved.aiKeys ?? {}) }
      }
    }
  } catch {
    next = { ...DEFAULTS }
  }
  cache = next
  return next
}

export function setSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch }
  cache = next
  try {
    writeFileSync(file(), JSON.stringify(next, null, 2), 'utf8')
  } catch {
    /* non-fatal */
  }
  return next
}

export function addRecent(path: string): string[] {
  const s = getSettings()
  const list = [path, ...s.recentFiles.filter((p) => p !== path)].slice(0, 12)
  setSettings({ recentFiles: list })
  return list
}

export function clearRecent(): void {
  setSettings({ recentFiles: [] })
}
