/**
 * The built-in looks for File → Export as Word. Kept apart from docxExport.ts
 * so the export dialog can list them without loading the Word library, which
 * is only fetched when the user actually exports.
 *
 * Kept identical to the copy in the Windows app. Change one, copy it across.
 */
export type WordTemplate = 'clean' | 'classic' | 'modern' | 'academic'

export const WORD_TEMPLATES: Array<{ id: WordTemplate; name: string; about: string }> = [
  { id: 'clean', name: 'Clean', about: 'Calibri, blue headings. Word’s everyday look.' },
  { id: 'classic', name: 'Classic', about: 'Georgia serif, black headings. For reports and letters.' },
  { id: 'modern', name: 'Modern', about: 'Segoe UI, bold accent headings. For guides and notes.' },
  { id: 'academic', name: 'Academic', about: 'Times New Roman 12, 1.5 line spacing. For papers.' }
]
