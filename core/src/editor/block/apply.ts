import type { Node } from '@milkdown/kit/prose/model'
import type { EditorView } from '@milkdown/kit/prose/view'

/** Transaction meta marking content applied from outside (external value, draft, server merge). */
export const EXTERNAL_META = 'comwitExternalContent'

/**
 * Replaces the document with `next` without recording undo history and marked as external. Only the changed
 * range is replaced, so unchanged blocks keep their node views (images do not reload) and the cursor keeps its
 * place in unchanged text.
 */
export function applyDocument(view: EditorView, next: Node) {
  const { state } = view
  const start = state.doc.content.findDiffStart(next.content)
  if (start === null) return
  const end = state.doc.content.findDiffEnd(next.content)
  let endA = end?.a ?? state.doc.content.size
  let endB = end?.b ?? next.content.size
  const overlap = start - Math.min(endA, endB)
  if (overlap > 0) {
    endA += overlap
    endB += overlap
  }
  let tr = state.tr
  try {
    tr.replace(start, endA, next.slice(start, endB))
  } catch {
    tr = state.tr
  }
  if (!tr.doc.eq(next)) {
    // The partial replace could not reproduce the document; replace everything (the selection is mapped).
    tr = state.tr.replaceWith(0, state.doc.content.size, next.content)
  }
  tr.setMeta('addToHistory', false).setMeta(EXTERNAL_META, true)
  view.dispatch(tr)
}
