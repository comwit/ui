import type { Ctx } from '@milkdown/kit/ctx'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorView } from '@milkdown/kit/prose/view'

import { MAX_ATTACHMENT_BYTES, formatBytes, validateAttachment } from '../file-meta'
import { normalizeImageUpload, readIntrinsicSize } from '../image'
import { FILE_NODE, fileBlockSchema } from './file-schema'
import { errorMessage } from './icons'
import { IMAGE_NODE, imageBlockSchema } from './image-schema'
import { blockRuntimeCtx, type BlockRuntime } from './runtime'
import { newUploadKey } from './upload-bus'

/**
 * Upload flows of the image and file blocks. A block is inserted at once with an upload key; the node view shows
 * progress from the editor's upload bus; on success the attributes are set in one transaction (that is the only
 * document change), on failure the block shows the reason with retry and remove.
 */

type BlockNode = typeof IMAGE_NODE | typeof FILE_NODE

function findByUploadKey(
  view: EditorView,
  type: BlockNode,
  key: string
): { node: Node; pos: number } | null {
  let found: { node: Node; pos: number } | null = null
  view.state.doc.descendants((node, pos) => {
    if (found) return false
    if (node.type.name === type && node.attrs.uploadKey === key) {
      found = { node, pos }
      return false
    }
    return true
  })
  return found
}

/** Whether the document still holds the block of an upload (a moved block keeps its key). */
export function hasUploadBlock(view: EditorView, type: BlockNode, key: string): boolean {
  return findByUploadKey(view, type, key) !== null
}

/** The position right after an uploading block, where the next of several files goes. */
export function positionAfter(view: EditorView, type: BlockNode, key: string): number | undefined {
  const found = findByUploadKey(view, type, key)
  return found ? found.pos + found.node.nodeSize : undefined
}

function insertBlock(view: EditorView, node: Node, at?: number) {
  const tr =
    typeof at === 'number'
      ? view.state.tr.insert(at, node)
      : view.state.tr.replaceSelectionWith(node)
  view.dispatch(tr.scrollIntoView())
}

function removeBlock(view: EditorView, type: BlockNode, runtime: BlockRuntime, key: string) {
  const target = view.isDestroyed ? null : findByUploadKey(view, type, key)
  if (target) view.dispatch(view.state.tr.delete(target.pos, target.pos + target.node.nodeSize))
  runtime.bus.clear(key)
}

// ── Image ────────────────────────────────────────────────────────────────

/**
 * Inserts an uploading image block and starts the upload; returns its upload key. With `at` the block goes there,
 * otherwise it replaces the selection (paste, slash menu).
 */
export function startImageUpload(ctx: Ctx, view: EditorView, file: File, at?: number): string {
  const runtime = ctx.get(blockRuntimeCtx.key)
  const uploadKey = newUploadKey()
  insertBlock(view, imageBlockSchema.type(ctx).create({ uploadKey }), at)

  if (!file.type.startsWith('image/')) {
    runtime.bus.emit(uploadKey, {
      phase: 'error',
      message: runtime.labels().image.onlyImages,
      retriable: false,
    })
    return uploadKey
  }
  runtime.bus.setFile(uploadKey, file)
  runtime.bus.emit(uploadKey, { phase: 'uploading' })
  void runImageUpload(runtime, view, uploadKey)
  return uploadKey
}

async function runImageUpload(runtime: BlockRuntime, view: EditorView, uploadKey: string) {
  const file = runtime.bus.getFile(uploadKey)
  if (!file) return

  // Read the intrinsic size first so the skeleton reserves the box; a failed decode still uploads.
  const intrinsic = await readIntrinsicSize(file).catch(() => null)
  runtime.bus.emit(uploadKey, {
    phase: 'uploading',
    naturalWidth: intrinsic?.width ?? 0,
    naturalHeight: intrinsic?.height ?? 0,
  })

  try {
    const upload = runtime.imageUpload()
    if (!upload) throw new Error(runtime.labels().attachment.uploadFailed)
    const image = normalizeImageUpload(await upload(file), intrinsic)
    if (!image.src) throw new Error(runtime.labels().attachment.uploadFailed)
    // The default display width is the intrinsic width, capped by the maximum; unknown means full width.
    const width = image.naturalWidth ? Math.min(image.naturalWidth, runtime.imageMaxWidth()) : 0

    const target = view.isDestroyed ? null : findByUploadKey(view, IMAGE_NODE, uploadKey)
    if (target) {
      runtime.markInput()
      const tr = view.state.tr
      tr.setNodeAttribute(target.pos, 'naturalWidth', image.naturalWidth)
      tr.setNodeAttribute(target.pos, 'naturalHeight', image.naturalHeight)
      tr.setNodeAttribute(target.pos, 'renditions', image.renditions)
      tr.setNodeAttribute(target.pos, 'width', width)
      // src last: the node view turns ready when it appears.
      tr.setNodeAttribute(target.pos, 'src', image.src)
      view.dispatch(tr)
    }
    runtime.bus.clear(uploadKey)
  } catch (error) {
    runtime.onImageUploadError(error, file)
    // The block is gone (deleted, editor unmounted): nothing to show.
    if (!findByUploadKey(view, IMAGE_NODE, uploadKey)) {
      runtime.bus.clear(uploadKey)
      return
    }
    runtime.bus.emit(uploadKey, {
      phase: 'error',
      message: errorMessage(error, runtime.labels().attachment.uploadFailed),
      retriable: true,
    })
  }
}

export function retryImageUpload(runtime: BlockRuntime, view: EditorView, uploadKey: string) {
  runtime.bus.emit(uploadKey, { phase: 'uploading' })
  void runImageUpload(runtime, view, uploadKey)
}

export function removeImageBlock(runtime: BlockRuntime, view: EditorView, uploadKey: string) {
  removeBlock(view, IMAGE_NODE, runtime, uploadKey)
}

// ── File ─────────────────────────────────────────────────────────────────

/**
 * Inserts an uploading file block and starts the upload; returns its upload key. A file that fails the type or
 * size check stays as an error block with the reason and is never uploaded.
 */
export function startFileUpload(ctx: Ctx, view: EditorView, file: File, at?: number): string {
  const runtime = ctx.get(blockRuntimeCtx.key)
  const uploadKey = newUploadKey()
  insertBlock(
    view,
    fileBlockSchema
      .type(ctx)
      .create({ name: file.name, size: file.size, mime: file.type, uploadKey }),
    at
  )

  const limits = runtime.attachment()
  const validation = validateAttachment(file, limits)
  if (!validation.ok) {
    const labels = runtime.labels().attachment
    runtime.bus.emit(uploadKey, {
      phase: 'error',
      message:
        validation.reason === 'type'
          ? labels.typeNotAllowed
          : labels.tooLarge(formatBytes(limits.maxBytes ?? MAX_ATTACHMENT_BYTES)),
      retriable: false,
    })
    return uploadKey
  }
  runtime.bus.setFile(uploadKey, file)
  runtime.bus.emit(uploadKey, { phase: 'uploading' })
  void runFileUpload(runtime, view, uploadKey)
  return uploadKey
}

async function runFileUpload(runtime: BlockRuntime, view: EditorView, uploadKey: string) {
  const file = runtime.bus.getFile(uploadKey)
  if (!file) return
  try {
    const upload = runtime.fileUpload()
    if (!upload) throw new Error(runtime.labels().attachment.uploadFailed)
    const url = await upload(file)
    if (!url) throw new Error(runtime.labels().attachment.uploadFailed)
    const target = view.isDestroyed ? null : findByUploadKey(view, FILE_NODE, uploadKey)
    if (target) {
      runtime.markInput()
      view.dispatch(view.state.tr.setNodeAttribute(target.pos, 'src', url))
    }
    runtime.bus.clear(uploadKey)
  } catch (error) {
    if (!findByUploadKey(view, FILE_NODE, uploadKey)) {
      runtime.bus.clear(uploadKey)
      return
    }
    runtime.bus.emit(uploadKey, {
      phase: 'error',
      message: errorMessage(error, runtime.labels().attachment.uploadFailed),
      retriable: true,
    })
  }
}

export function retryFileUpload(runtime: BlockRuntime, view: EditorView, uploadKey: string) {
  runtime.bus.emit(uploadKey, { phase: 'uploading' })
  void runFileUpload(runtime, view, uploadKey)
}

export function removeFileBlock(runtime: BlockRuntime, view: EditorView, uploadKey: string) {
  removeBlock(view, FILE_NODE, runtime, uploadKey)
}
