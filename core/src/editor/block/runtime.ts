import { $ctx } from '@milkdown/kit/utils'

import type { ImageUploadResult } from '../image'
import type { BlockEditorLabels } from './labels'
import { UploadBus } from './upload-bus'

/**
 * Everything the image and file blocks need from the editor that owns them, stored in that editor's context so
 * several editors on one page never share uploads, callbacks or labels. Getters read the latest props.
 */
export interface BlockRuntime {
  bus: UploadBus
  labels: () => BlockEditorLabels
  /** Present only while `onImageUpload` is set. */
  imageUpload: () => ((file: File) => Promise<ImageUploadResult>) | undefined
  onImageUploadError: (error: unknown, file: File) => void
  /** Present only while `onFileUpload` is set. */
  fileUpload: () => ((file: File) => Promise<string>) | undefined
  imageMaxWidth: () => number
  attachment: () => { maxBytes?: number; allowedExtensions?: readonly string[] }
  /** Marks the next document changes as the user's own input. */
  markInput: () => void
  /** A document change not applied from outside (see EXTERNAL_META). */
  onDocumentChange: () => void
  /**
   * Edits a node view keeps back for a moment (a caption being typed). The owner commits them before it reads
   * the markdown to save.
   */
  pending: Set<() => void>
}

export function createBlockRuntime(
  overrides: Partial<Omit<BlockRuntime, 'bus' | 'pending'>> = {}
): BlockRuntime {
  return {
    bus: new UploadBus(),
    pending: new Set(),
    labels: () => {
      throw new Error('Block editor labels are not configured')
    },
    imageUpload: () => undefined,
    onImageUploadError: () => {},
    fileUpload: () => undefined,
    imageMaxWidth: () => 0,
    attachment: () => ({}),
    markInput: () => {},
    onDocumentChange: () => {},
    ...overrides,
  }
}

/** The owning editor's runtime. `useBlockEditor` sets it; tests set their own. */
export const blockRuntimeCtx = $ctx<BlockRuntime, 'comwitBlockRuntime'>(
  createBlockRuntime(),
  'comwitBlockRuntime'
)
