/**
 * Callout and toggle blocks for the Tiptap engine. They read and write the same markdown as the block editor
 * (see ./callout.ts and ./toggle.ts) and render the same DOM, so one theme styles both engines.
 */

import {
  InputRule,
  Node,
  mergeAttributes,
  type Editor,
  type JSONContent,
  type MarkdownToken,
} from '@tiptap/react'
import type { Node as ProseNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'

import {
  CALLOUT_INPUT_RE,
  calloutIconTarget,
  isCalloutKind,
  nextCalloutKind,
  parseCalloutMarker,
  prefixCalloutMarker,
  type CalloutKind,
} from './callout'
import { TOGGLE_CLOSE, buildToggleOpen, createToggleButton, parseToggleOpen } from './toggle'

/** Transaction meta marking a change that is not the user's input (shared with ./tiptap.tsx). */
export const EXTERNAL_META = 'comwitExternalContent'

export const CALLOUT_NODE = 'callout'
export const TOGGLE_NODE = 'toggle'
export const TOGGLE_SUMMARY_NODE = 'toggleSummary'

type RenderHelpers = {
  renderChildren: (nodes: JSONContent | JSONContent[], separator?: string) => string
  renderChild?: (node: JSONContent, index: number) => string
}

// ── Callout ───────────────────────────────────────────────────────────────

/** The blocks of a quote as `> ` lines, the way the blockquote extension writes them. */
function quoteLines(blocks: JSONContent[], h: RenderHelpers): string {
  return blocks
    .map((child, index) =>
      (h.renderChild?.(child, index) ?? h.renderChildren([child]))
        .split('\n')
        .map((line) => (line.trim() === '' ? '>' : `> ${line}`))
        .join('\n')
    )
    .join('\n>\n')
}

/**
 * Callout: a quote with a kind, rendered as `<blockquote data-callout="note">`. It takes the blockquote token
 * before the blockquote extension does and passes on quotes without a marker. A press on the icon switches
 * the kind; typing `[!note] ` at the start of a quote turns the quote into a callout.
 */
export const Callout = Node.create({
  name: CALLOUT_NODE,
  group: 'block',
  content: 'block+',
  defining: true,
  // Above the blockquote extension, for both HTML and markdown parsing.
  priority: 110,

  addAttributes() {
    return {
      kind: {
        default: 'note',
        parseHTML: (element) => {
          const kind = element.getAttribute('data-callout')
          return isCalloutKind(kind) ? kind : 'note'
        },
        renderHTML: (attributes) => ({ 'data-callout': attributes.kind as string }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'blockquote[data-callout]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['blockquote', HTMLAttributes, 0]
  },

  markdownTokenName: 'blockquote',

  parseMarkdown(token, helpers) {
    const tokens = (token.tokens ?? []) as MarkdownToken[]
    const first = tokens[0]
    // `text` is the source of the paragraph, so an escaped marker (`\[!NOTE]`) does not match.
    const marker =
      first?.type === 'paragraph' && typeof first.text === 'string'
        ? parseCalloutMarker(first.text)
        : null
    if (!first || !marker) return []

    const rest = (first.text as string).slice(marker.length)
    const body = rest
      ? [{ ...first, raw: rest, text: rest, tokens: helpers.tokenizeInline?.(rest) ?? [] }]
      : []
    const parse = helpers.parseBlockChildren ?? helpers.parseChildren
    const content = parse([...body, ...tokens.slice(1)])
    return helpers.createNode(
      CALLOUT_NODE,
      { kind: marker.kind },
      content.length > 0 ? content : [{ type: 'paragraph' }]
    )
  },

  renderMarkdown(node: JSONContent, h: RenderHelpers) {
    const blocks = node.content ?? []
    const quote = quoteLines(blocks, h)
    // Sharing the blockquote token also routes plain quotes here; they are written as they were.
    if (node.type !== CALLOUT_NODE) return quote
    const kind = isCalloutKind(node.attrs?.kind) ? node.attrs.kind : 'note'
    return prefixCalloutMarker(kind, quote, blocks[0]?.type === 'paragraph')
  },

  addInputRules() {
    return [
      new InputRule({
        find: CALLOUT_INPUT_RE,
        handler: ({ state, range, match }) => {
          const $start = state.doc.resolve(range.from)
          if ($start.depth < 2 || $start.parentOffset !== 0 || $start.index(-1) !== 0) return null
          const quote = $start.node(-1)
          if (quote.type.name !== 'blockquote') return null
          state.tr
            .delete(range.from, range.to)
            .setNodeMarkup($start.before(-1), this.type, { kind: match[1]!.toLowerCase() })
        },
      }),
    ]
  },

  addProseMirrorPlugins() {
    const name = this.name
    return [
      new Plugin({
        key: new PluginKey('comwitCalloutKind'),
        props: {
          handleDOMEvents: {
            mousedown: (view, event) => {
              if (!view.editable) return false
              const element = calloutIconTarget(event)
              if (!element) return false
              const $pos = view.state.doc.resolve(view.posAtDOM(element, 0))
              for (let depth = $pos.depth; depth > 0; depth -= 1) {
                const node = $pos.node(depth)
                if (node.type.name !== name) continue
                event.preventDefault()
                view.dispatch(
                  view.state.tr.setNodeAttribute(
                    $pos.before(depth),
                    'kind',
                    nextCalloutKind(node.attrs.kind as CalloutKind)
                  )
                )
                return true
              }
              return false
            },
          },
        },
      }),
    ]
  },
})

/** Wraps the selection in a callout, or unwraps the callout the selection is in. */
export function toggleCallout(editor: Editor, kind: CalloutKind = 'note'): boolean {
  const chain = editor.chain().focus()
  return editor.isActive(CALLOUT_NODE)
    ? chain.lift(CALLOUT_NODE).run()
    : chain.wrapIn(CALLOUT_NODE, { kind }).run()
}

// ── Toggle ────────────────────────────────────────────────────────────────

export interface ToggleOptions {
  /** Hint in an empty summary. */
  summaryPlaceholder: string
  /** Open/close button label. */
  toggleLabel: string
}

/** Index of the line that closes the toggle whose content starts at `from`, or -1. Skips fenced code. */
function closingLine(lines: string[], from: number): number {
  let depth = 0
  let fence: string | null = null
  for (let i = from; i < lines.length; i += 1) {
    const line = lines[i]!.trim()
    const marker = /^(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = null
      continue
    }
    if (marker) fence = marker
    else if (/^<details[\s>]/i.test(line)) depth += 1
    else if (/^<\/details\s*>$/i.test(line)) {
      if (depth === 0) return i
      depth -= 1
    }
  }
  return -1
}

/** Toggle summary: plain text, no marks. */
export const ToggleSummary = Node.create({
  name: TOGGLE_SUMMARY_NODE,
  content: 'text*',
  marks: '',
  defining: true,
  selectable: false,

  parseHTML() {
    return [{ tag: 'div[data-slot="editor-toggle-summary"]' }, { tag: 'summary' }]
  },

  renderHTML() {
    return ['div', { 'data-slot': 'editor-toggle-summary' }, 0]
  },
})

function toggleDecorations(doc: ProseNode, options: ToggleOptions): DecorationSet {
  const set: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== TOGGLE_NODE) return
    const open = Boolean(node.attrs.open)
    set.push(
      Decoration.widget(
        pos + 2,
        (view, getPos) =>
          createToggleButton(options.toggleLabel, open, () => {
            const at = getPos()
            if (at !== undefined) setToggleOpen(view, at - 2, !open)
          }),
        { side: -1, key: `toggle-${open}`, ignoreSelection: true }
      )
    )
    const summary = node.firstChild!
    if (summary.content.size === 0)
      set.push(
        Decoration.node(pos + 1, pos + 1 + summary.nodeSize, {
          'data-empty': '',
          'data-placeholder': options.summaryPlaceholder,
        })
      )
  })
  return DecorationSet.create(doc, set)
}

/** Opens or closes the toggle at `pos` without an edit or an undo step. */
function setToggleOpen(view: EditorView, pos: number, open: boolean) {
  const node = view.state.doc.nodeAt(pos)
  if (!node || node.type.name !== TOGGLE_NODE || node.attrs.open === open) return
  const tr = view.state.tr
    .setMeta('addToHistory', false)
    .setMeta(EXTERNAL_META, true)
    .setNodeAttribute(pos, 'open', open)
  // Closing moves a caret that was inside the content up to the summary.
  const { from } = view.state.selection
  const summaryEnd = pos + 1 + node.firstChild!.nodeSize - 1
  if (!open && from > summaryEnd && from < pos + node.nodeSize)
    tr.setSelection(TextSelection.create(tr.doc, summaryEnd))
  view.dispatch(tr)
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
 * Toggle: a plain-text summary followed by blocks that show while it is open. `open` is view state: it is not
 * written to markdown, and changing it is neither an edit nor an undo step. A toggle read from markdown starts
 * closed. Rendered as `<div data-slot="editor-toggle" data-open>`.
 */
export const Toggle = Node.create<ToggleOptions>({
  name: TOGGLE_NODE,
  group: 'block',
  content: `${TOGGLE_SUMMARY_NODE} block+`,
  defining: true,
  // Above the default keymap, so Enter and Backspace around the summary reach the toggle first.
  priority: 1000,

  addOptions() {
    return { summaryPlaceholder: '', toggleLabel: '' }
  },

  addAttributes() {
    return {
      open: {
        default: false,
        parseHTML: (element) => element.hasAttribute('data-open') || element.hasAttribute('open'),
        renderHTML: (attributes) => (attributes.open ? { 'data-open': '' } : {}),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-slot="editor-toggle"]' }, { tag: 'details' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-slot': 'editor-toggle' }, HTMLAttributes), 0]
  },

  markdownTokenizer: {
    name: TOGGLE_NODE,
    level: 'block',
    start: (src: string) => {
      const match = /(?:^|\n)<details[\s>]/i.exec(src)
      return match ? match.index + (match[0].startsWith('\n') ? 1 : 0) : -1
    },
    tokenize: (src, _tokens, lexer) => {
      // The opening block runs to the first blank line and holds nothing but the summary.
      const blank = /\n[ \t]*(?:\n|$)/.exec(src)
      const head = blank ? src.slice(0, blank.index) : src
      const open = parseToggleOpen(head)
      if (!open) return undefined
      const lines = src.split('\n')
      const first = head.split('\n').length
      const close = closingLine(lines, first)
      if (close < 0) return undefined
      const raw = lines.slice(0, close + 1).join('\n')
      const inner = lines.slice(first, close).join('\n').trim()
      return {
        type: TOGGLE_NODE,
        // Take the line break after the closing tag with the token.
        raw: src.startsWith(`${raw}\n`) ? `${raw}\n` : raw,
        summary: open.summary,
        tokens: inner ? lexer.blockTokens(inner) : [],
      }
    },
  },

  parseMarkdown(token, helpers) {
    const parse = helpers.parseBlockChildren ?? helpers.parseChildren
    const content = parse((token.tokens ?? []) as MarkdownToken[])
    const summary = String(token.summary ?? '')
    return helpers.createNode(TOGGLE_NODE, { open: false }, [
      helpers.createNode(
        TOGGLE_SUMMARY_NODE,
        undefined,
        summary ? [helpers.createTextNode(summary)] : []
      ),
      ...(content.length > 0 ? content : [{ type: 'paragraph' }]),
    ])
  },

  renderMarkdown(node: JSONContent, h: RenderHelpers) {
    const [summary, ...blocks] = node.content ?? []
    const title = (summary?.content ?? []).map((child) => child.text ?? '').join('')
    const body = blocks
      .map((child, index) => h.renderChild?.(child, index + 1) ?? h.renderChildren([child]))
      .filter((block) => block.trim() !== '')
      .join('\n\n')
    return `${buildToggleOpen(title)}\n\n${body ? `${body}\n\n` : ''}${TOGGLE_CLOSE}`
  },

  addProseMirrorPlugins() {
    const options = this.options
    return [
      new Plugin<DecorationSet>({
        key: toggleKey,
        state: {
          init: (_config, state) => toggleDecorations(state.doc, options),
          apply: (tr, set) => (tr.docChanged ? toggleDecorations(tr.doc, options) : set),
        },
        props: {
          decorations: (state) => toggleKey.getState(state),
          handleKeyDown: (view, event) => toggleKeyDown(view, event, () => {}),
        },
        // A closed toggle opens as soon as the caret enters its content, so typing never lands in hidden text.
        appendTransaction: (transactions, _oldState, state) => {
          if (!transactions.some((tr) => tr.selectionSet || tr.docChanged)) return null
          const { $from } = state.selection
          let tr = null
          for (let depth = $from.depth; depth > 0; depth -= 1) {
            const node = $from.node(depth)
            // index 0 is the summary: a caret there leaves the toggle as it is.
            if (node.type.name !== TOGGLE_NODE || node.attrs.open || $from.index(depth) === 0)
              continue
            tr = (
              tr ?? state.tr.setMeta('addToHistory', false).setMeta(EXTERNAL_META, true)
            ).setNodeAttribute($from.before(depth), 'open', true)
          }
          return tr
        },
      }),
    ]
  },
})

/** Inserts an open toggle (replacing an empty block) and puts the caret in its summary. */
export function insertToggle(editor: Editor): boolean {
  const { state, view, schema } = editor
  const toggle = schema.nodes[TOGGLE_NODE]!.create({ open: true }, [
    schema.nodes[TOGGLE_SUMMARY_NODE]!.create(),
    schema.nodes.paragraph!.create(),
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
  if (summary < 0) return false
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, summary)).scrollIntoView())
  view.focus()
  return true
}
