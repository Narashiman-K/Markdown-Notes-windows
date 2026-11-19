// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { tidyWebTables } from '../src/renderer/src/lib/convert/webTables'
import { htmlToMarkdown } from '../src/renderer/src/lib/convert/html'

// The shape of GitHub's file list: header cells repeated, names twice (one per
// screen size), hidden labels, blocks inside cells and an empty column.
const github = `<h2>Folders and files</h2><table aria-labelledby="folders-and-files">
<thead><tr><th><span class="sr-only">Name</span></th><th><div>Name</div></th><th><div>Last commit message</div></th><th><div>Last commit date</div></th><th></th></tr></thead>
<tbody>
<tr><td><div><div><a href="/x/tree/main/.github/workflows">.github/workflows</a></div><div><a href="/x/tree/main/.github/workflows">.github/workflows</a></div></div></td>
<td><div><a href="/x/tree/main/.github/workflows">.github/workflows</a></div></td>
<td><div><p>Smaller package</p></div></td><td><div>yesterday</div></td><td></td></tr>
<tr><td><div><a href="/x/tree/main/build">build</a></div><div><a href="/x/tree/main/build">build</a></div></td>
<td><a href="/x/tree/main/build">build</a></td><td>Adopt the new logo pack</td><td>2 months ago</td><td></td></tr>
</tbody></table>`

describe('bug d: website tables', () => {
  it('turns a layout table into a clean Markdown table', () => {
    const md = htmlToMarkdown(tidyWebTables(github))
    const lines = md.split('\n').filter((l) => l.startsWith('|'))
    expect(lines[0]).toBe('| Name | Last commit message | Last commit date |')
    expect(lines[1]).toMatch(/^\| ---/)
    expect(lines[2]).toBe('| [.github/workflows](/x/tree/main/.github/workflows) | Smaller package | yesterday |')
    expect(lines[3]).toBe('| [build](/x/tree/main/build) | Adopt the new logo pack | 2 months ago |')
    // No stray pipes or separator rows outside the table.
    expect(md).not.toMatch(/^\|\s*$/m)
    expect(md.split('\n').filter((l) => /^\|[\s|-]*\|$/.test(l)).length).toBe(1)
  })
  it('a one-column table becomes a list', () => {
    const md = htmlToMarkdown(tidyWebTables('<table><tr><td>One</td></tr><tr><td>Two</td></tr></table>'))
    expect(md).toMatch(/^-\s+One\n-\s+Two$/)
  })
  it('leaves pages without tables alone', () => {
    expect(tidyWebTables('<p>Hi</p>')).toBe('<p>Hi</p>')
  })
})

