import { isCalloutKind, parseCalloutMarker, type CalloutKind } from './callout'
import { isToggleClose, parseToggleOpen } from './toggle'

/**
 * Callouts and toggles in a markdown syntax tree (mdast), for every consumer that parses with remark: the
 * block editor and the markdown viewer. Declared structurally so nothing here imports remark or its types.
 */
export interface MarkdownBlockNode {
  type: string
  value?: string
  children?: MarkdownBlockNode[]
  position?: { start?: { offset?: number } }
  data?: { hName?: string; hProperties?: Record<string, unknown>; [key: string]: unknown }
  /** Set on a blockquote that is a callout. */
  calloutKind?: CalloutKind
  [key: string]: unknown
}

export const TOGGLE_MDAST = 'toggle'
export const TOGGLE_SUMMARY_MDAST = 'toggleSummary'

export interface MarkdownBlocksOptions {
  /** The markdown the tree was parsed from. With it an escaped marker (`\[!NOTE]`) stays a plain quote. */
  source?: string
  /** Keeps at least one (empty) paragraph in a callout or toggle, for editors whose blocks cannot be empty. */
  pad?: boolean
}

const emptyParagraph = (): MarkdownBlockNode => ({ type: 'paragraph', children: [] })

function markCallout(quote: MarkdownBlockNode, options: MarkdownBlocksOptions): void {
  const paragraph = quote.children?.[0]
  if (paragraph?.type !== 'paragraph') return
  const text = paragraph.children?.[0]
  if (text?.type !== 'text' || typeof text.value !== 'string') return
  const marker = parseCalloutMarker(text.value)
  if (!marker) return
  // The tree no longer tells `[!NOTE]` from `\[!NOTE]`; the source does.
  const offset = text.position?.start?.offset
  if (options.source !== undefined && offset !== undefined && options.source[offset] !== '[') return

  text.value = text.value.slice(marker.length)
  if (!text.value) {
    paragraph.children!.shift()
    // Some parsers split the line break after the marker into a node of its own.
    if (paragraph.children![0]?.type === 'break') paragraph.children!.shift()
  }
  if (paragraph.children!.length === 0 && !(options.pad && quote.children!.length === 1))
    quote.children!.shift()

  quote.calloutKind = marker.kind
  quote.data = {
    ...quote.data,
    hProperties: { ...quote.data?.hProperties, 'data-callout': marker.kind },
  }
}

/** The HTML of a block of raw HTML. Some parsers wrap such a block in a paragraph of its own. */
function htmlBlock(node: MarkdownBlockNode): string | undefined {
  const html =
    node.type === 'paragraph' && node.children?.length === 1 ? node.children[0]! : node
  return html.type === 'html' && typeof html.value === 'string' ? html.value : undefined
}

/** Index of the `</details>` that closes the toggle opened at `open`, or -1. Toggles nest. */
function closingIndex(children: MarkdownBlockNode[], open: number): number {
  let depth = 0
  for (let i = open + 1; i < children.length; i += 1) {
    const html = htmlBlock(children[i]!)
    if (html === undefined) continue
    if (parseToggleOpen(html)) depth += 1
    else if (isToggleClose(html)) {
      if (depth === 0) return i
      depth -= 1
    }
  }
  return -1
}

function foldToggles(parent: MarkdownBlockNode, options: MarkdownBlocksOptions): void {
  const children = parent.children
  if (!children) return
  for (let i = 0; i < children.length; i += 1) {
    const node = children[i]!
    const html = htmlBlock(node)
    const open = html === undefined ? null : parseToggleOpen(html)
    if (!open) continue
    const close = closingIndex(children, i)
    if (close < 0) continue

    const content = children.slice(i + 1, close)
    if (content.length === 0 && options.pad) content.push(emptyParagraph())
    const summary: MarkdownBlockNode = {
      type: TOGGLE_SUMMARY_MDAST,
      data: { hName: 'summary' },
      children: open.summary ? [{ type: 'text', value: open.summary }] : [],
    }
    children.splice(i, close - i + 1, {
      type: TOGGLE_MDAST,
      summary: open.summary,
      data: { hName: 'details' },
      children: [summary, ...content],
      position: node.position,
    })
  }
}

function visit(node: MarkdownBlockNode, options: MarkdownBlocksOptions): void {
  if (!node.children) return
  foldToggles(node, options)
  for (const child of node.children) {
    if (child.type === 'blockquote') markCallout(child, options)
    visit(child, options)
  }
}

/**
 * Rewrites a tree in place: a blockquote that starts with a callout marker loses the marker and gets
 * `calloutKind` (and a `data-callout` attribute for HTML output); a `<details>` … `</details>` pair of HTML
 * blocks becomes one `toggle` node holding a `toggleSummary` and the blocks between them (`<details>` and
 * `<summary>` for HTML output).
 */
export function transformMarkdownBlocks(
  tree: MarkdownBlockNode,
  options: MarkdownBlocksOptions = {}
): void {
  visit(tree, options)
}

/** The callout kind of a blockquote node the transform marked, or null. */
export function calloutKindOf(node: object): CalloutKind | null {
  const kind = (node as { calloutKind?: unknown }).calloutKind
  return isCalloutKind(kind) ? kind : null
}
