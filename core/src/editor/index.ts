// @comwit/ui/editor — engine-independent pieces shared by every markdown editor and the markdown viewer.
// Imports no editor engine; the engines live in @comwit/ui/editor/tiptap and @comwit/ui/editor/block.

export type { EditorCommonProps, EditorHandle, EditorSaveStatus } from './types'
export { useEditorPersistence } from './persistence'
export type { EditorPersistence, EditorPersistenceOptions } from './persistence'
export { mergeConcurrentText } from './merge-concurrent-text'
export type { TextMergeResult } from './merge-concurrent-text'
export { pickFiles } from './pick-files'

// ── Attachment markdown convention: image size fragments and file links.
export {
  DEFAULT_IMAGE_MAX_WIDTH,
  MARKDOWN_IMAGE_SIZES,
  buildSrcSet,
  markdownImageSizes,
  normalizeImageUpload,
  readIntrinsicSize,
} from './image'
export type { ImageRendition, ImageUploadResult, UploadedImage } from './image'
export { buildImageFrag, parseImageFrag } from './image-frag'
export type { ImageFrag } from './image-frag'
export {
  ALLOWED_ATTACHMENT_EXTENSIONS,
  FILE_TITLE_PREFIX,
  FILE_TONES,
  MAX_ATTACHMENT_BYTES,
  attachmentAccept,
  attachmentExtension,
  buildFileTitle,
  fileBadge,
  formatBytes,
  isAllowedAttachmentName,
  parseFileTitle,
  validateAttachment,
} from './file-meta'
export type { AttachmentValidation, FileTone } from './file-meta'

// ── Block markdown conventions: callouts (`> [!NOTE]`) and toggles (`<details>`).
export {
  CALLOUT_KINDS,
  calloutMarker,
  isCalloutKind,
  nextCalloutKind,
  parseCalloutMarker,
} from './callout'
export type { CalloutKind } from './callout'
export { TOGGLE_CLOSE, buildToggleOpen, isToggleClose, parseToggleOpen } from './toggle'
