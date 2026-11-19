/**
 * Web pages → clean tables, before Turndown.
 *
 * Many sites build tables whose cells hold whole layouts: blocks inside
 * blocks, the same name twice (one copy for phones, one for desktops), hidden
 * screen-reader labels and empty spacer columns. Turndown then writes those
 * cells across several lines, and the Markdown comes out as stray "|" lines
 * and "| --- |" rows (GitHub's file list was the reported case).
 *
 * Here every cell is flattened to one line of text (keeping its first link),
 * repeated words inside a cell are dropped, hidden parts are removed, and
 * rows and columns left empty are taken out. A "table" with a single column is
 * really a list, and becomes one.
 *
 * Kept identical to the copy in the web app. Change one, copy it across.
 */

const HIDDEN = '[hidden], [aria-hidden="true"], .sr-only, .visually-hidden, .screen-reader-text, [style*="display:none"], [style*="display: none"], template, script, style, svg, button'

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** One cell as one line: its words once each, and its first link. */
function flattenCell(cell: Element): string {
  cell.querySelectorAll(HIDDEN).forEach((el) => el.remove())
  // The text of each leaf piece, so a name shown twice can be spotted.
  const pieces: string[] = []
  const walk = (node: Node): void => {
    if (node.nodeType === 3) {
      const t = (node.textContent ?? '').replace(/\s+/g, ' ').trim()
      if (t) pieces.push(t)
      return
    }
    node.childNodes.forEach(walk)
  }
  walk(cell)
  const seen = new Set<string>()
  const words = pieces.filter((p) => (seen.has(p) ? false : (seen.add(p), true))).join(' ')
  const link = cell.querySelector('a[href]')
  const href = link?.getAttribute('href') ?? ''
  if (words && href && !href.startsWith('javascript:')) return `<a href="${esc(href)}">${esc(words)}</a>`
  return esc(words)
}

/** Tidies every table in an HTML page; returns the page's HTML. */
export function tidyWebTables(html: string): string {
  if (!/<table[\s>]/i.test(html)) return html
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const table of Array.from(doc.querySelectorAll('table'))) {
    // Nested tables are handled from the inside out by the outer pass flattening them.
    const rows = Array.from(table.rows)
    const grid = rows.map((r) => Array.from(r.cells).map((c) => ({ html: flattenCell(c), head: c.tagName === 'TH' })))
    const width = Math.max(0, ...grid.map((r) => r.length))
    if (!width) {
      table.remove()
      continue
    }
    // Columns empty in every row, and rows with nothing in them, go.
    const keep = Array.from({ length: width }, (_, c) => grid.some((r) => (r[c]?.html ?? '').trim() !== ''))
    // A column that only repeats the one before it (the same names again) goes
    // too; of the two, the one with a heading stays.
    const head = grid[0]?.some((c) => c.head) ? 1 : 0
    for (let c = 1; c < width; c++) {
      let p = c - 1
      while (p >= 0 && !keep[p]) p--
      if (!keep[c] || p < 0) continue
      const rows = grid.slice(head)
      if (!rows.length || !rows.every((r) => (r[c]?.html ?? '') === (r[p]?.html ?? ''))) continue
      const label = (k: number): string => (head ? (grid[0][k]?.html ?? '').trim() : '')
      if (!label(p) && label(c)) keep[p] = false
      else keep[c] = false
    }
    const cols = keep.map((k, c) => (k ? c : -1)).filter((c) => c >= 0)
    const body = grid.filter((r) => cols.some((c) => (r[c]?.html ?? '').trim() !== ''))
    if (!body.length) {
      table.remove()
      continue
    }
    if (cols.length === 1) {
      // One column: a list, not a table.
      const ul = doc.createElement('ul')
      ul.innerHTML = body
        .filter((r) => !r[cols[0]]?.head)
        .map((r) => `<li>${r[cols[0]]?.html ?? ''}</li>`)
        .join('')
      table.replaceWith(ul)
      continue
    }
    // Markdown tables always have a header row: the first row is it.
    const line = (r: Array<{ html: string }>, tag: string): string => `<tr>${cols.map((c) => `<${tag}>${r[c]?.html ?? ''}</${tag}>`).join('')}</tr>`
    const clean = doc.createElement('table')
    clean.innerHTML = `<thead>${line(body[0], 'th')}</thead><tbody>${body.slice(1).map((r) => line(r, 'td')).join('')}</tbody>`
    table.replaceWith(clean)
  }
  return doc.body.innerHTML
}
