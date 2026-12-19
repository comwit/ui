import type { Ctx } from '@milkdown/kit/ctx'
import { paragraphSchema } from '@milkdown/kit/preset/commonmark'
import type { Node, Node as ProseNode } from '@milkdown/kit/prose/model'
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view'
import { $nodeSchema, $prose } from '@milkdown/kit/utils'

import { TOGGLE_MDAST, TOGGLE_SUMMARY_MDAST } from '../markdown-blocks'
import { TOGGLE_CLOSE, buildToggleOpen, createToggleButton } from '../toggle'
import { EXTERNAL_META } from './apply'
import { blockRuntimeCtx } from './runtime'

/**
 * Toggle block: a plain-text summary followed by blocks that show while the toggle is open.
 *
 * `open` is view state, not content: it is not written to markdown and changing it is neither an edit nor an
 * undo step. A toggle read from markdown starts closed; a new one starts open. Rendered as
 * `<div data-slot="editor-toggle" data-open>` holding `<div data-slot="editor-toggle-summary">` and the blocks.
 * Markdown: see ../toggle.ts.
 */
export const TOGGLE_NODE = 'toggle'
export const TOGGLE_SUMMARY_NODE = 'toggle_summary'

export const toggleSummarySchema = $nodeSchema(TOGGLE_SUMMARY_NODE, () => ({
  content: 'text*',
  marks: '',
  defining: true,
  selectable: false,
  parseDOM: [{ tag: 'div[data-slot="editor-toggle-summary"]' }],
  toDOM: () => ['div', { 'data-slot': 'editor-toggle-summary' }, 0],
  parseMarkdown: {
    match: ({ type }) => type === TOGGLE_SUMMARY_MDAST,
    runner: (state, node, type) => {
      state.openNode(type)
      if (node.children) state.next(node.children)
      state.closeNode()
    },
  },
  toMarkdown: {
    // Written by the toggle itself.
    match: (node) => node.type.name === TOGGLE_SUMMARY_NODE,
    runner: () => {},
  },
}))

export const toggleSchema = $nodeSchema(TOGGLE_NODE, () => ({
  content: `${TOGGLE_SUMMARY_NODE} block+`,
  group: 'block',
  defining: true,
  attrs: { open: { default: false } },
  parseDOM: [
    {
      tag: 'div[data-slot="editor-toggle"]',
      getAttrs: (dom) => ({ open: (dom as HTMLElement).hasAttribute('data-open') }),
    },
  ],
  toDOM: (node) => [
    'div',
    { 'data-slot': 'editor-toggle', ...(node.attrs.open ? { 'data-open': '' } : null) },
    0,
  ],
  parseMarkdown: {
    match: ({ type }) => type === TOGGLE_MDAST,
    runner: (state, node, type) => {
      state.openNode(type, { open: false }).next(node.children).closeNode()
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === TOGGLE_NODE,
    runner: (state, node) => {
      state.addNode('html', undefined, buildToggleOpen(node.firstChild?.textContent ?? ''))
      node.forEach((child, _offset, index) => {
        if (index > 0) state.next(child)
      })
      state.addNode('html', undefined, TOGGLE_CLOSE)
    },
  },
}))

/** A transaction that only changes view state: no edit, no undo step. */
function viewState(view: EditorView) {
  return view.state.tr.setMeta('addToHistory', false).setMeta(EXTERNAL_META, true)
}

/** Opens or closes the toggle at `pos`. Closing moves a caret that was inside the content up to the summary. */
function setOpen(view: EditorView, pos: number, open: boolean) {
  const node = view.state.doc.nodeAt(pos)
  if (!node || node.type.name !== TOGGLE_NODE || node.attrs.open === open) return
  const tr = viewState(view).setNodeAttribute(pos, 'open', open)
  const { from } = view.state.selection
  const summaryEnd = pos + 1 + node.firstChild!.nodeSize - 1
  if (!open && from > summaryEnd && from < pos + node.nodeSize)
    tr.setSelection(TextSelection.create(tr.doc, summaryEnd))
  view.dispatch(tr)
}

function decorations(doc: Node, label: () => string, placeholder: () => string): DecorationSet {
  const set: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== TOGGLE_NODE) return
    const open = Boolean(node.attrs.open)
    set.push(
      Decoration.widget(
        pos + 2,
        (view, getPos) =>
          createToggleButton(label(), open, () => {
            const at = getPos()
            if (at !== undefined) setOpen(view, at - 2, !open)
          }),
        { side: -1, key: `toggle-${open}`, ignoreSelection: true }
      )
    )
    const summary = node.firstChild!
    if (summary.content.size === 0)
      set.push(
        Decoration.node(pos + 1, pos + 1 + summary.nodeSize, {
          'data-empty': '',
          'data-placeholder': placeholder(),
        })
      )
  })
  return DecorationSet.create(doc, set)
}

// ── Keys ──────────────────────────────────────────────────────────────────

/** Enter at the end of the summary moves into the first block when it is empty, instead of adding one. */
function enterInSummary(view: EditorView): boolean {
  const { selection } = view.state
  const { $from } = selection
  if (!selection.empty || $from.parent.type.name !== TOGGLE_SUMMARY_NODE) return false
  const toggle = $from.node(-1)
  const first = toggle.child(1)
  if ($from.parentOffset !== $from.parent.content.size) return false
  if (!first.isTextblock || first.content.size !== 0) return false
  const start = $from.before(-1) + 1 + $from.parent.nodeSize + 1
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start)))
  return true
}

/**
 * Backspace at the start of the summary turns the toggle back into plain blocks; at the start of the first
 * block it moves up to the summary.
 */
function backspaceInToggle(view: EditorView, onEdit: () => void): boolean {
  const { selection, schema } = view.state
  const { $from } = selection
  if (!selection.empty || $from.parentOffset !== 0 || $from.depth < 2) return false
  const toggle = $from.node(-1)
  if (toggle.type.name !== TOGGLE_NODE) return false
  const pos = $from.before(-1)
  const summary = toggle.firstChild!

  if ($from.parent.type.name === TOGGLE_SUMMARY_NODE) {
    const blocks: ProseNode[] = []
    toggle.forEach((child, _offset, index) => {
      if (index > 0) blocks.push(child)
    })
    const title = summary.content.size > 0 ? [schema.nodes.paragraph!.create(null, summary.content)] : []
    // An empty toggle leaves one empty paragraph, not two.
    const rest =
      title.length === 0 || blocks.some((block) => block.content.size > 0) ? blocks : []
    onEdit()
    const tr = view.state.tr.replaceWith(pos, pos + toggle.nodeSize, [...title, ...rest])
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView())
    return true
  }

  if ($from.index(-1) !== 1) return false
  const end = pos + 1 + summary.nodeSize - 1
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)))
  return true
}

/** Handles the toggle's own keys. The engine does not pass keys on while an IME is composing. */
function toggleKeyDown(view: EditorView, event: KeyboardEvent, onEdit: () => void): boolean {
  if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false
  if (event.key === 'Enter') return enterInSummary(view)
  if (event.key === 'Backspace') return backspaceInToggle(view, onEdit)
  return false
}

const toggleKey = new PluginKey<DecorationSet>('comwitToggle')

/**
 * Draws the open/close button and the empty-summary hint, handles Enter and Backspace around the summary, and
 * opens a closed toggle as soon as the caret enters its content (so typing never lands in hidden text).
 */
export const togglePlugin = $prose((ctx) => {
  const labels = () => ctx.get(blockRuntimeCtx.key).labels().toggle
  const build = (doc: Node) =>
    decorations(
      doc,
      () => labels().toggle,
      () => labels().summary
    )
  return new Plugin<DecorationSet>({
    key: toggleKey,
    state: {
      init: (_config, state) => build(state.doc),
      apply: (tr, set) => (tr.docChanged ? build(tr.doc) : set),
    },
    props: {
      decorations: (state) => toggleKey.getState(state),
      handleKeyDown: (view, event) =>
        toggleKeyDown(view, event, () => ctx.get(blockRuntimeCtx.key).markInput()),
    },
    appendTransaction: (transactions, _oldState, state) => {
      if (!transactions.some((tr) => tr.selectionSet || tr.docChanged)) return null
      const { $from } = state.selection
      let tr = null
      for (let depth = $from.depth; depth > 0; depth -= 1) {
        const node = $from.node(depth)
        // index 0 is the summary: a caret there leaves the toggle as it is.
        if (node.type.name !== TOGGLE_NODE || node.attrs.open || $from.index(depth) === 0) continue
        tr = (tr ?? state.tr.setMeta('addToHistory', false).setMeta(EXTERNAL_META, true))
          .setNodeAttribute($from.before(depth), 'open', true)
      }
      return tr
    },
  })
})

/** Replaces the current (empty) block with an open toggle and puts the caret in its summary. */
export function insertToggle(ctx: Ctx, view: EditorView): boolean {
  const { state } = view
  const toggle = toggleSchema.type(ctx).create({ open: true }, [
    toggleSummarySchema.type(ctx).create(),
    paragraphSchema.type(ctx).create(),
  ])
  const { $from } = state.selection
  const empty = $from.depth > 0 && $from.parent.isTextblock && $from.parent.content.size === 0
  const tr = empty
    ? state.tr.replaceRangeWith($from.before(), $from.after(), toggle)
    : state.tr.replaceSelectionWith(toggle)
  // The caret goes into the summary of the toggle that was just placed: the one inside the changed range.
  let from = tr.doc.content.size
  let to = 0
  tr.mapping.maps.forEach((map) =>
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      from = Math.min(from, newStart)
      to = Math.max(to, newEnd)
    })
  )
  let summary = -1
  tr.doc.nodesBetween(from, Math.max(from, to), (node, pos) => {
    if (summary >= 0) return false
    if (node.type.name === TOGGLE_NODE && pos >= from && node.firstChild!.content.size === 0) {
      summary = pos + 2
      return false
    }
    return true
  })
  if (summary >= 0) tr.setSelection(TextSelection.create(tr.doc, summary))
  view.dispatch(tr.scrollIntoView())
  view.focus()
  return true
}
