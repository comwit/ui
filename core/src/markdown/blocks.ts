import { transformMarkdownBlocks, type MarkdownBlockNode } from '../editor/markdown-blocks'

/**
 * Remark plugin: callouts and toggles as the editors save them.
 *
 * - A blockquote that starts with `[!NOTE]` (TIP, IMPORTANT, WARNING, CAUTION) loses the marker line and
 *   renders as `<blockquote data-callout="note">`.
 * - `<details>` + `<summary>Title</summary>` … `</details>` around markdown renders as real `<details>` and
 *   `<summary>` elements with the markdown inside, without enabling raw HTML. Any other HTML stays text.
 */
export function remarkMarkdownBlocks() {
  return (tree: unknown, file?: unknown): void => {
    transformMarkdownBlocks(tree as MarkdownBlockNode, {
      source: file === undefined ? undefined : String(file),
    })
  }
}
