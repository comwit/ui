import type { ImageUploadResult } from './image'

/**
 * Where the editor content stands against `onSave`:
 * `saved` nothing pending, `dirty` unsaved input (waiting for the debounce, or for `save()` when
 * `autosave` is off), `saving` a request in flight,
 * `error` every retry failed (the next input or `save()` tries again).
 */
export type EditorSaveStatus = 'saved' | 'dirty' | 'saving' | 'error'

/** Props every markdown editor (toolbar, markdown, block) accepts. Content is always a markdown string. */
export interface EditorCommonProps {
  /** Initial markdown. Read on mount; remount (e.g. with `key`) to load another document. */
  defaultValue?: string
  /**
   * Latest markdown from outside, such as a server merge. Applied only while there is no unsaved input or
   * save in flight, and never recorded in the undo history.
   */
  value?: string
  /** Called with the markdown after real user input only, never for mount-time parsing or normalization. */
  onChange?: (markdown: string) => void
  /**
   * Persists the markdown. Returning a string declares what the server stored (possibly merged); the editor
   * reconciles it with input typed meanwhile. Without `onSave` nothing is saved and only `onChange` runs.
   */
  onSave?: (markdown: string) => void | string | Promise<void | string>
  /**
   * Whether `onSave` runs by itself: after a pause in typing, when the tab hides and on unmount. Default
   * true. With `false` it runs only when `save()` is called (a Save button, a shortcut); the save status,
   * `draftKey` and `warnOnLeave` work the same, so unsaved input is still tracked, kept and warned about.
   */
  autosave?: boolean
  /** Debounce before `onSave`, in ms. Default 800. */
  saveDelay?: number
  /** Retries after a failed `onSave`, with exponential backoff. Default 3. */
  saveRetry?: number
  onSaveStatusChange?: (status: EditorSaveStatus) => void
  /** Warn before the page unloads while input is unsaved, saving or failed. */
  warnOnLeave?: boolean
  /** Keeps unsaved input in localStorage under this key and restores it on the next mount. */
  draftKey?: string
  /** Uploads a pasted, dropped or picked image. Without it images are inserted by URL. */
  onImageUpload?: (file: File) => Promise<ImageUploadResult>
  /**
   * Called when an image upload fails. The Tiptap editors remove the pending image; the block editor keeps it
   * as an error card with retry and remove.
   */
  onImageUploadError?: (error: unknown, file: File) => void
  placeholder?: string
  editable?: boolean
  className?: string
  /** ID of the editable area, for `<label htmlFor>`. */
  id?: string
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-invalid'?: boolean
}

/** Imperative handle every markdown editor exposes through `ref`. */
export interface EditorHandle {
  getMarkdown(): string
  getHTML(): string
  /** Saves pending input now. Rejects when every retry failed; resolves at once without `onSave`. */
  save(): Promise<void>
  focus(): void
}
