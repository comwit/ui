import type { Ctx } from '@milkdown/kit/ctx'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorView, NodeView, NodeViewConstructor } from '@milkdown/kit/prose/view'
import { $view } from '@milkdown/kit/utils'

import { fileBadge, formatBytes } from '../file-meta'
import { FILE_NODE, fileBlockSchema } from './file-schema'
import { blockButton, closeIconSvg, downloadIconSvg, retryIconSvg, slot } from './icons'
import { blockRuntimeCtx, type BlockRuntime } from './runtime'
import type { UploadState } from './upload-bus'
import { hasUploadBlock, removeFileBlock, retryFileUpload } from './uploads'

function badge(name: string): HTMLElement {
  const { label, tone } = fileBadge(name)
  const element = slot('span', 'editor-file-badge')
  element.setAttribute('data-tone', tone)
  element.textContent = label
  return element
}

/**
 * File block node view: an attachment card (type badge, name, "PDF · 1.2 MB", download) when ready, an
 * indeterminate bar with cancel while uploading, the reason with retry/remove on error. Styling hooks:
 * `data-slot="editor-file*"`, `data-state` and `data-selected` on the root.
 */
class FileBlockView implements NodeView {
  dom: HTMLElement
  private node: Node
  private readonly runtime: BlockRuntime
  private unsubscribe: (() => void) | null = null

  constructor(
    ctx: Ctx,
    node: Node,
    private readonly view: EditorView
  ) {
    this.node = node
    this.runtime = ctx.get(blockRuntimeCtx.key)
    this.dom = slot('div', 'editor-file')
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

  private renderReady() {
    const src = String(this.node.attrs.src ?? '')
    const name = String(this.node.attrs.name ?? '')
    const size = Number(this.node.attrs.size ?? 0) || 0
    const { label } = fileBadge(name)

    this.setState('ready')

    const card = slot('a', 'editor-file-card')
    card.href = src
    card.target = '_blank'
    card.rel = 'noopener noreferrer'
    card.setAttribute('download', name)

    const meta = slot('div', 'editor-file-meta')
    const nameElement = slot('div', 'editor-file-name')
    nameElement.textContent = name || src
    const sub = slot('div', 'editor-file-sub')
    sub.textContent = size > 0 ? `${label} · ${formatBytes(size)}` : label
    meta.append(nameElement, sub)

    const action = slot('span', 'editor-file-action')
    action.innerHTML = downloadIconSvg

    card.append(badge(name), meta, action)
    this.dom.replaceChildren(card)
  }

  private renderPending(state: UploadState) {
    const name = String(this.node.attrs.name ?? '')
    const key = this.uploadKey
    const labels = this.runtime.labels().attachment

    const container = slot('div', 'editor-file-pending')
    const meta = slot('div', 'editor-file-meta')
    const nameElement = slot('div', 'editor-file-name')
    nameElement.textContent = name || labels.file
    meta.append(nameElement)

    const remove = (label: string) =>
      blockButton('icon', {
        label,
        icon: closeIconSvg,
        onClick: () => {
          this.runtime.markInput()
          removeFileBlock(this.runtime, this.view, key)
        },
      })

    if (state.phase === 'error') {
      this.setState('error')
      const error = slot('div', 'editor-file-error')
      error.textContent = state.message
      meta.append(error)
      container.append(badge(name), meta)
      if (state.retriable) {
        container.append(
          blockButton('text', {
            label: labels.retry,
            icon: retryIconSvg,
            onClick: () => retryFileUpload(this.runtime, this.view, key),
          })
        )
      }
      container.append(remove(labels.remove))
    } else {
      // A quiet indeterminate bar, without text.
      this.setState('uploading')
      const progress = slot('div', 'editor-file-progress')
      const bar = slot('div', 'editor-file-bar')
      bar.append(slot('div', 'editor-file-bar-fill'))
      progress.append(bar)
      meta.append(progress)
      container.append(badge(name), meta, remove(labels.cancel))
    }

    this.dom.replaceChildren(container)
  }

  update(node: Node): boolean {
    if (node.type !== this.node.type) return false
    this.node = node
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
    return !!target?.closest?.('a, button')
  }

  ignoreMutation(): boolean {
    return true
  }

  destroy() {
    this.teardownSubscription()
    // An unfinished upload whose block is gone (not merely moved): release its bus entry and file.
    const key = this.uploadKey
    if (!String(this.node.attrs.src ?? '') && key) {
      const { runtime, view } = this
      queueMicrotask(() => {
        if (!hasUploadBlock(view, FILE_NODE, key)) runtime.bus.clear(key)
      })
    }
  }
}

export const fileBlockView = $view(
  fileBlockSchema.node,
  (ctx): NodeViewConstructor =>
    (node, view) =>
      new FileBlockView(ctx, node, view)
)
