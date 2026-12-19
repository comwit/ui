import type { Ctx } from '@milkdown/kit/ctx'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorView, NodeView, NodeViewConstructor } from '@milkdown/kit/prose/view'
import { $view } from '@milkdown/kit/utils'

import {
  DEFAULT_IMAGE_MAX_WIDTH,
  buildSrcSet,
  markdownImageSizes,
  type ImageRendition,
} from '../image'
import { blockButton, closeIconSvg, retryIconSvg, slot } from './icons'
import { blockRuntimeCtx, type BlockRuntime } from './runtime'
import type { UploadState } from './upload-bus'
import { IMAGE_NODE, imageBlockSchema } from './image-schema'
import { hasUploadBlock, removeImageBlock, retryImageUpload } from './uploads'

const MIN_WIDTH = 80
const CAPTION_COMMIT_MS = 800

/**
 * Image block node view: a skeleton while uploading (the intrinsic aspect ratio reserves the box), an error card
 * with retry/remove, and when ready a centered image with a resize handle on each edge (fixed px width) and a
 * caption field. Styling hooks: `data-slot="editor-image*"`, `data-state`, `data-selected` and, while a handle
 * is dragged, `data-resizing` on the root; `data-side` on each handle.
 */
class ImageBlockView implements NodeView {
  dom: HTMLElement
  private node: Node
  private readonly runtime: BlockRuntime
  private readonly maxWidth: number
  private unsubscribe: (() => void) | null = null
  private captionTimer: ReturnType<typeof setTimeout> | undefined
  private pendingCaption: (() => void) | null = null
  private activeMove: ((event: PointerEvent) => void) | null = null
  private activeUp: (() => void) | null = null
  /** Intrinsic size read from the loaded image when the markdown did not carry it. */
  private naturalFallback: { w: number; h: number } | null = null

  constructor(
    ctx: Ctx,
    node: Node,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined
  ) {
    this.node = node
    this.runtime = ctx.get(blockRuntimeCtx.key)
    this.maxWidth = this.runtime.imageMaxWidth() || DEFAULT_IMAGE_MAX_WIDTH
    this.dom = slot('div', 'editor-image')
    this.dom.contentEditable = 'false'
    this.renderFromNode()
  }

  private get uploadKey(): string {
    return String(this.node.attrs.uploadKey ?? '')
  }

  private setState(state: 'ready' | 'uploading' | 'error') {
    this.dom.setAttribute('data-state', state)
  }

  private teardownSubscription() {
    this.unsubscribe?.()
    this.unsubscribe = null
  }

  private renderFromNode() {
    this.teardownSubscription()
    if (String(this.node.attrs.src ?? '')) {
      this.renderReady()
      return
    }
    const key = this.uploadKey
    if (key)
      this.unsubscribe = this.runtime.bus.subscribe(key, (state) => this.renderPending(state))
    else this.renderPending({ phase: 'uploading' })
  }

  private renderPending(state: UploadState) {
    if (state.phase === 'error') {
      this.setState('error')
      const labels = this.runtime.labels().attachment
      const card = slot('div', 'editor-image-error')
      const text = slot('div', 'editor-image-error-text')
      text.textContent = state.message
      const actions = slot('div', 'editor-image-error-actions')
      if (state.retriable) {
        actions.append(
          blockButton('text', {
            label: labels.retry,
            icon: retryIconSvg,
            onClick: () => retryImageUpload(this.runtime, this.view, this.uploadKey),
          })
        )
      }
      actions.append(
        blockButton('icon', {
          label: labels.remove,
          icon: closeIconSvg,
          onClick: () => {
            this.runtime.markInput()
            removeImageBlock(this.runtime, this.view, this.uploadKey)
          },
        })
      )
      card.append(text, actions)
      this.dom.replaceChildren(card)
      return
    }

    // Uploading: a quiet skeleton without text; the intrinsic aspect ratio reserves the final box.
    this.setState('uploading')
    const box = slot('div', 'editor-image-skeleton')
    const nw = state.naturalWidth || 0
    const nh = state.naturalHeight || 0
    if (nw && nh) {
      box.style.width = `${Math.min(nw, this.maxWidth)}px`
      box.style.aspectRatio = `${nw} / ${nh}`
    }
    this.dom.replaceChildren(box)
  }

  private renderReady() {
    const src = String(this.node.attrs.src ?? '')
    const caption = String(this.node.attrs.caption ?? '')
    const width = Number(this.node.attrs.width ?? 0) || 0
    const nw = Number(this.node.attrs.naturalWidth ?? 0) || 0
    const renditions = Array.isArray(this.node.attrs.renditions)
      ? (this.node.attrs.renditions as ImageRendition[])
      : []
    const labels = this.runtime.labels().image

    this.setState('ready')

    const figure = slot('div', 'editor-image-figure')
    const frame = slot('div', 'editor-image-frame')
    const displayWidth = width || (nw ? Math.min(nw, this.maxWidth) : 0)
    if (displayWidth) frame.style.width = `${displayWidth}px`

    const img = slot('img', 'editor-image-img')
    img.src = src
    const srcSet = buildSrcSet(renditions)
    if (srcSet) {
      img.srcset = srcSet
      img.sizes = markdownImageSizes({ maxWidth: this.maxWidth })
      // If only the chosen copy fails, drop the srcset and retry once with the largest fallback src.
      img.addEventListener('error', () => {
        if (!img.srcset) return
        img.srcset = ''
        img.sizes = ''
        img.src = src
      })
    }
    img.alt = caption
    img.draggable = false
    img.decoding = 'async'
    if (!nw) {
      // Intrinsic size unknown (legacy markdown): fill the display width from the loaded image.
      img.addEventListener(
        'load',
        () => {
          if (img.naturalWidth && img.naturalHeight) {
            this.naturalFallback = { w: img.naturalWidth, h: img.naturalHeight }
            if (!width) frame.style.width = `${Math.min(img.naturalWidth, this.maxWidth)}px`
          }
        },
        { once: true }
      )
    }
    frame.append(img)

    // One handle on each edge. The image stays centered, so both resize it symmetrically.
    for (const side of ['left', 'right'] as const) {
      const handle = slot('div', 'editor-image-handle')
      handle.setAttribute('data-side', side)
      handle.setAttribute('aria-label', labels.resize)
      handle.addEventListener('pointerdown', (event) => this.onResizeDown(event, frame, side))
      frame.append(handle)
    }
    figure.append(frame)

    const input = slot('input', 'editor-image-caption')
    input.value = caption
    input.placeholder = labels.caption
    input.readOnly = !this.view.editable
    input.addEventListener('input', () => this.onCaptionInput(input.value))
    input.addEventListener('blur', () => this.commitCaption(input.value))
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        input.blur()
      }
    })
    figure.append(input)

    this.dom.replaceChildren(figure)
  }

  private currentNaturalWidth(): number {
    return Number(this.node.attrs.naturalWidth ?? 0) || 0 || this.naturalFallback?.w || 0
  }

  private onResizeDown(event: PointerEvent, frame: HTMLElement, side: 'left' | 'right') {
    if (!this.view.editable) return
    event.preventDefault()
    event.stopPropagation()

    const startX = event.clientX
    const nw = this.currentNaturalWidth()
    // Start from the stored width (or the capped intrinsic width), not the rendered one: on a narrow screen a
    // mere click must not shrink the image to the screen width (CSS max-width already caps the display).
    const stored = Number(this.node.attrs.width ?? 0) || 0
    const startWidth =
      stored || (nw ? Math.min(nw, this.maxWidth) : frame.getBoundingClientRect().width)
    const max = Math.min(nw || this.maxWidth, this.maxWidth)
    const outward = side === 'right' ? 1 : -1
    let liveWidth = startWidth
    let moved = false

    const move = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault()
      moved = true
      // The image is centered, so dragging a handle outward by dx grows the width by 2·dx and the handle
      // follows the pointer 1:1.
      const next = Math.round(startWidth + (moveEvent.clientX - startX) * outward * 2)
      liveWidth = Math.max(MIN_WIDTH, Math.min(next, max))
      frame.style.width = `${liveWidth}px`
      this.dom.setAttribute('data-resizing', 'true')
    }
    const up = () => {
      this.detachResize()
      this.dom.removeAttribute('data-resizing')
      // A press without a drag is not a resize (no save, no clamp).
      if (moved) this.commitWidth(liveWidth)
    }

    this.activeMove = move
    this.activeUp = up
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  private detachResize() {
    if (this.activeMove) window.removeEventListener('pointermove', this.activeMove)
    if (this.activeUp) window.removeEventListener('pointerup', this.activeUp)
    this.activeMove = null
    this.activeUp = null
  }

  private commitWidth(width: number) {
    const pos = this.getPos()
    if (pos == null) return
    const rounded = Math.round(width)
    if ((Number(this.node.attrs.width ?? 0) || 0) === rounded) return
    this.runtime.markInput()
    this.view.dispatch(this.view.state.tr.setNodeAttribute(pos, 'width', rounded))
  }

  private onCaptionInput(value: string) {
    this.clearCaptionTimer()
    const commit = () => this.commitCaption(value)
    this.pendingCaption = commit
    this.runtime.pending.add(commit)
    this.captionTimer = setTimeout(commit, CAPTION_COMMIT_MS)
  }

  private clearCaptionTimer() {
    clearTimeout(this.captionTimer)
    this.captionTimer = undefined
    if (this.pendingCaption) this.runtime.pending.delete(this.pendingCaption)
    this.pendingCaption = null
  }

  private commitCaption(value: string) {
    this.clearCaptionTimer()
    if (!this.view.editable) return
    const pos = this.getPos()
    if (pos == null) return
    if (String(this.node.attrs.caption ?? '') === value) return
    this.runtime.markInput()
    this.view.dispatch(this.view.state.tr.setNodeAttribute(pos, 'caption', value))
  }

  update(node: Node): boolean {
    if (node.type !== this.node.type) return false
    const prev = this.node
    this.node = node
    // Only the caption changed while it is being typed: keep the DOM (focus and caret stay).
    const input = this.dom.querySelector('[data-slot="editor-image-caption"]')
    if (
      input &&
      document.activeElement === input &&
      prev.attrs.src === node.attrs.src &&
      prev.attrs.width === node.attrs.width &&
      prev.attrs.naturalWidth === node.attrs.naturalWidth &&
      prev.attrs.renditions === node.attrs.renditions
    ) {
      return true
    }
    this.renderFromNode()
    return true
  }

  selectNode() {
    this.dom.setAttribute('data-selected', 'true')
  }

  deselectNode() {
    this.dom.removeAttribute('data-selected')
  }

  stopEvent(event: Event): boolean {
    const target = event.target as HTMLElement | null
    return !!target?.closest?.('input, button, [data-slot="editor-image-handle"]')
  }

  ignoreMutation(): boolean {
    return true
  }

  destroy() {
    this.teardownSubscription()
    this.detachResize()
    // A caption typed just before the block went away is dropped with it.
    this.clearCaptionTimer()
    // An unfinished (or failed) upload whose block is gone: release its bus entry and file. A block that was
    // only moved (drag) or redrawn keeps its key in the new document, and its upload goes on.
    const key = this.uploadKey
    if (!String(this.node.attrs.src ?? '') && key) {
      const { runtime, view } = this
      queueMicrotask(() => {
        if (!hasUploadBlock(view, IMAGE_NODE, key)) runtime.bus.clear(key)
      })
    }
  }
}

export const imageBlockView = $view(
  imageBlockSchema.node,
  (ctx): NodeViewConstructor =>
    (node, view, getPos) =>
      new ImageBlockView(ctx, node, view, getPos)
)
