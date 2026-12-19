import type { Ctx } from '@milkdown/kit/ctx'
import { blockquoteAttr, blockquoteSchema } from '@milkdown/kit/preset/commonmark'
import { wrapIn } from '@milkdown/kit/prose/commands'
import { InputRule } from '@milkdown/kit/prose/inputrules'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { $inputRule, $prose } from '@milkdown/kit/utils'

import {
  CALLOUT_INPUT_RE,
  calloutIconTarget,
  isCalloutKind,
  nextCalloutKind,
  type CalloutKind,
} from '../callout'
import { calloutKindOf } from '../markdown-blocks'
import { blockRuntimeCtx } from './runtime'

/**
 * Callout: the engine's blockquote with a `kind` attribute (`null` for a plain quote), so quote commands,
 * keys and drag handles keep working. Rendered as `<blockquote data-callout="note">`; the icon is drawn by
 * the theme and a press on it switches the kind. Markdown: see ../callout.ts.
 */
export const calloutSchema = blockquoteSchema.extendSchema((prev) => (ctx) => {
  const base = prev(ctx)
  return {
    ...base,
    attrs: { ...base.attrs, kind: { default: null } },
    parseDOM: [
      {
        tag: 'blockquote',
        getAttrs: (dom) => {
          const kind = (dom as HTMLElement).getAttribute('data-callout')
          return { kind: isCalloutKind(kind) ? kind : null }
        },
      },
    ],
    toDOM: (node) => {
      const kind = node.attrs.kind as CalloutKind | null
      return [
        'blockquote',
        { ...ctx.get(blockquoteAttr.key)(node), ...(kind ? { 'data-callout': kind } : null) },
        0,
      ]
    },
    parseMarkdown: {
      match: ({ type }) => type === 'blockquote',
      runner: (state, node, type) => {
        state
          .openNode(type, { kind: calloutKindOf(node) })
          .next(node.children)
          .closeNode()
      },
    },
    toMarkdown: {
      match: (node) => node.type.name === 'blockquote',
      runner: (state, node) => {
        const kind = node.attrs.kind as CalloutKind | null
        // `calloutKind` reaches the blockquote writer in ./markdown-blocks.ts, which adds the marker line.
        state
          .openNode('blockquote', undefined, kind ? { calloutKind: kind } : undefined)
          .next(node.content)
          .closeNode()
      },
    },
  }
})

/** Position of the blockquote node rendered by `element`, or null. */
function quotePosition(view: EditorView, element: HTMLElement): number | null {
  const $pos = view.state.doc.resolve(view.posAtDOM(element, 0))
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if ($pos.node(depth).type.name === 'blockquote') return $pos.before(depth)
  }
  return null
}

/** A press on the callout icon switches to the next kind. */
export const calloutKindPlugin = $prose(
  (ctx) =>
    new Plugin({
      key: new PluginKey('comwitCalloutKind'),
      props: {
        handleDOMEvents: {
          mousedown: (view, event) => {
            if (!view.editable) return false
            const element = calloutIconTarget(event)
            if (!element) return false
            const pos = quotePosition(view, element)
            const node = pos === null ? null : view.state.doc.nodeAt(pos)
            if (pos === null || !node || !isCalloutKind(node.attrs.kind)) return false
            event.preventDefault()
            ctx.get(blockRuntimeCtx.key).markInput()
            view.dispatch(
              view.state.tr.setNodeAttribute(pos, 'kind', nextCalloutKind(node.attrs.kind))
            )
            return true
          },
        },
      },
    })
)

/** Typing `[!note] ` at the start of a plain quote turns it into a callout. */
export const calloutInputRule = $inputRule(
  () =>
    new InputRule(CALLOUT_INPUT_RE, (state, match, start, end) => {
      const $start = state.doc.resolve(start)
      if ($start.depth < 2 || $start.parentOffset !== 0 || $start.index(-1) !== 0) return null
      const quote = $start.node(-1)
      if (quote.type.name !== 'blockquote' || quote.attrs.kind) return null
      return state.tr
        .delete(start, end)
        .setNodeAttribute($start.before(-1), 'kind', match[1]!.toLowerCase())
    })
)

/** Wraps the current block in a callout. */
export function insertCallout(ctx: Ctx, view: EditorView, kind: CalloutKind = 'note'): boolean {
  return wrapIn(blockquoteSchema.type(ctx), { kind })(view.state, view.dispatch)
}
