import { remarkStringifyOptionsCtx } from '@milkdown/kit/core'
import type { Ctx } from '@milkdown/kit/ctx'
import { $remark } from '@milkdown/kit/utils'

import { prefixCalloutMarker } from '../callout'
import { calloutKindOf, transformMarkdownBlocks, type MarkdownBlockNode } from '../markdown-blocks'

/** Parsing: callout markers and `<details>` pairs become callout quotes and toggle nodes. */
export const remarkBlocks = $remark(
  'comwitRemarkBlocks',
  () => () => (tree: unknown, file: unknown) => {
    transformMarkdownBlocks(tree as MarkdownBlockNode, { source: String(file), pad: true })
  }
)

/** The parts of the markdown writer's state the blockquote writer uses (mdast-util-to-markdown). */
interface WriterState {
  enter: (construct: string) => () => void
  createTracker: (info: unknown) => {
    move: (value: string) => string
    shift: (columns: number) => void
    current: () => unknown
  }
  containerFlow: (node: unknown, info: unknown) => string
  indentLines: (
    value: string,
    map: (line: string, index: number, blank: boolean) => string
  ) => string
}

/** The writer's own blockquote, then the callout marker in front when the quote is a callout. */
function writeBlockquote(
  node: MarkdownBlockNode,
  _parent: unknown,
  state: WriterState,
  info: unknown
): string {
  const exit = state.enter('blockquote')
  const tracker = state.createTracker(info)
  tracker.move('> ')
  tracker.shift(2)
  const quote = state.indentLines(
    state.containerFlow(node, tracker.current()),
    (line, _index, blank) => `>${blank ? '' : ' '}${line}`
  )
  exit()
  const kind = calloutKindOf(node)
  if (!kind) return quote
  return prefixCalloutMarker(kind, quote, node.children?.[0]?.type === 'paragraph')
}

/** Serializing: a callout quote is written with its marker line. Call from the engine's config. */
export function configureBlockWriter(ctx: Ctx) {
  ctx.update(remarkStringifyOptionsCtx, (prev) => ({
    ...prev,
    handlers: { ...prev.handlers, blockquote: writeBlockquote as never },
  }))
}
