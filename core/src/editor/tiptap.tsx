'use client'

/**
 * @comwit/ui/editor/tiptap — Tiptap engine for the toolbar and markdown editors.
 *
 * Reads and writes markdown through the official `@tiptap/markdown` extension. Only formats that survive a
 * markdown round trip are configured (no underline, colors or alignment). Saving, drafts and external values
 * go through useEditorPersistence; this module reports real input and applies external markdown without an
 * undo step. It emits no classes: templates style the content.
 */

import * as React from 'react'
import {
  Extension,
  useEditor,
  type AnyExtension,
  type Editor,
  type JSONContent,
} from '@tiptap/react'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Markdown } from '@tiptap/markdown'

import { buildImageFrag } from './image-frag'
import { normalizeImageUpload, readIntrinsicSize } from './image'
import { useEditorPersistence, type EditorPersistence } from './persistence'
import { pickFiles } from './pick-files'
import { Callout, EXTERNAL_META, Toggle, ToggleSummary } from './tiptap-blocks'
import type { EditorCommonProps, EditorHandle } from './types'

export type { Editor as TiptapEditor } from '@tiptap/react'
export { Callout, Toggle, ToggleSummary, insertToggle, toggleCallout } from './tiptap-blocks'
export type { ToggleOptions } from './tiptap-blocks'

// The extensions above register their commands (toggleBold, setLink, toggleTaskList, insertTable, undo, …)
// and `editor.getMarkdown()` through @tiptap/core module augmentation. Value imports disappear from the
// published .d.ts files, so re-export the option types to carry those augmentations to consumers: template
// toolbars then get typed editor.chain()/can() without importing the extensions themselves.
export type { StarterKitOptions } from '@tiptap/starter-kit'
export type { LinkOptions } from '@tiptap/extension-link'
export type { ImageOptions } from '@tiptap/extension-image'
export type { PlaceholderOptions } from '@tiptap/extension-placeholder'
export type { TaskItemOptions, TaskListOptions } from '@tiptap/extension-list'
export type { TableKitOptions } from '@tiptap/extension-table'
export type { MarkdownExtensionOptions } from '@tiptap/markdown'


// ── Image upload placeholders ─────────────────────────────────────────────
// A pending upload is a widget decoration, not a node, so the markdown never contains a temporary URL and
// the placeholder follows edits made while the upload runs.

const uploadKey = new PluginKey<DecorationSet>('comwitImageUpload')
type UploadMeta = { add: { id: string; pos: number; preview?: string } } | { remove: string }

function placeholderElement(preview?: string) {
  const element = document.createElement('span')
  element.setAttribute('data-slot', 'editor-image-upload')
  element.setAttribute('aria-busy', 'true')
  element.contentEditable = 'false'
  if (preview) {
    const img = document.createElement('img')
    img.src = preview
    img.alt = ''
    element.appendChild(img)
  }
  return element
}

const ImageUploadPlaceholder = Extension.create({
  name: 'imageUploadPlaceholder',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: uploadKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            let next = set.map(tr.mapping, tr.doc)
            const meta = tr.getMeta(uploadKey) as UploadMeta | undefined
            if (meta && 'add' in meta) {
              const { id, pos, preview } = meta.add
              next = next.add(tr.doc, [
                Decoration.widget(pos, () => placeholderElement(preview), { id, key: id }),
              ])
            } else if (meta && 'remove' in meta) {
              next = next.remove(next.find(undefined, undefined, (spec) => spec.id === meta.remove))
            }
            return next
          },
        },
        props: {
          decorations(state) {
            return uploadKey.getState(state)
          },
        },
      }),
    ]
  },
})

function uploadPosition(state: EditorState, id: string): number | null {
  const found = uploadKey.getState(state)?.find(undefined, undefined, (spec) => spec.id === id)
  return found?.length ? found[0]!.from : null
}

let uploadSeq = 0

// ── Extensions ─────────────────────────────────────────────────────────────

export interface MarkdownExtensionsOptions {
  /** Empty-document hint. A function is read whenever the hint is drawn. */
  placeholder?: string | (() => string)
  /** GitHub-flavored markdown tables. Default true. */
  table?: boolean
  /** Text of the toggle block: the hint in an empty summary and the open/close button label. */
  toggle?: { summary?: string; toggle?: string }
}

/**
 * The extension set the markdown editors use: StarterKit (without underline), links, images, task lists,
 * optional tables, callouts, toggles, markdown parsing/serialization and image upload placeholders. Useful on its own for
 * converting markdown with a headless `new Editor()`.
 */
export function createMarkdownExtensions({
  placeholder,
  table = true,
  toggle,
}: MarkdownExtensionsOptions = {}): AnyExtension[] {
  return [
    StarterKit.configure({
      // Underline has no markdown syntax.
      underline: false,
      link: {
        openOnClick: false,
        autolink: true,
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
      },
    }),
    Placeholder.configure({
      placeholder: typeof placeholder === 'function' ? () => placeholder() : (placeholder ?? ''),
    }),
    Image,
    TaskList,
    TaskItem.configure({ nested: true }),
    ...(table ? [TableKit.configure({ table: { resizable: false } })] : []),
    Callout,
    ToggleSummary,
    Toggle.configure({
      summaryPlaceholder: toggle?.summary ?? '',
      toggleLabel: toggle?.toggle ?? '',
    }),
    Markdown,
    ImageUploadPlaceholder,
  ]
}

/**
 * The editor content as markdown. Blank lines at either end carry no meaning in markdown and come and go with
 * the trailing empty paragraph StarterKit keeps for typing below a list or code block, so they are removed.
 */
export function getEditorMarkdown(editor: Editor): string {
  return editor.getMarkdown().replace(/^\n+|\n+$/g, '')
}

/**
 * Replaces the document with parsed markdown without recording undo history or reporting input. Only the
 * changed range is replaced, so the cursor keeps its place in unchanged text.
 */
export function applyMarkdown(editor: Editor, markdown: string) {
  if (editor.isDestroyed || !editor.markdown) return
  let json: JSONContent = editor.markdown.parse(markdown)
  if (!json.content?.length) json = { type: 'doc', content: [{ type: 'paragraph' }] }
  const next = editor.schema.nodeFromJSON(json)
  const { state } = editor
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
    // The partial replace could not reproduce the document; replace everything and clamp the cursor.
    tr = state.tr.replaceWith(0, state.doc.content.size, next.content)
  }
  tr.setMeta('addToHistory', false).setMeta(EXTERNAL_META, true)
  editor.view.dispatch(tr)
}

// ── Hook ───────────────────────────────────────────────────────────────────

export interface UseTiptapMarkdownEditorOptions extends Omit<
  EditorCommonProps,
  'className' | 'id' | 'aria-label' | 'aria-labelledby' | 'aria-invalid'
> {
  /** Attributes for the contenteditable element: id, aria-*, class. */
  attributes?: Record<string, string>
  /** GitHub-flavored markdown tables. Read on mount. Default true. */
  table?: boolean
  /** Text of the toggle block: hint in an empty summary, open/close button label. Read on mount. */
  toggle?: { summary?: string; toggle?: string }
}

export interface TiptapMarkdownEditor extends Pick<
  EditorPersistence,
  'status' | 'save' | 'restoredDraft' | 'discardDraft'
> {
  /** Null until mounted on the client. */
  editor: Editor | null
  /** getMarkdown/getHTML/save/focus, for `useImperativeHandle`. */
  handle: EditorHandle
  /** Whether `onImageUpload` is set, so images are uploaded rather than inserted by URL. */
  canUploadImages: boolean
  /** Number of image uploads in progress. */
  uploadingImages: number
  /** Uploads image files and inserts them at `pos` (default: the cursor). Other files are ignored. */
  uploadImages: (files: Iterable<File>, pos?: number) => void
  /** Opens the file picker and uploads the chosen images at the cursor. */
  pickImages: () => Promise<void>
}

const ROLE_ATTRIBUTES = { role: 'textbox', 'aria-multiline': 'true' }

export function useTiptapMarkdownEditor(
  options: UseTiptapMarkdownEditorOptions = {}
): TiptapMarkdownEditor {
  const {
    defaultValue = '',
    placeholder,
    editable = true,
    attributes,
    table = true,
    toggle,
  } = options
  const optionsRef = React.useRef(options)
  optionsRef.current = options
  const notifyRef = React.useRef<() => void>(() => {})
  const editorRef = React.useRef<Editor | null>(null)
  const uploadRef = React.useRef<(files: Iterable<File>, pos?: number) => void>(() => {})

  const placeholderRef = React.useRef(placeholder)
  placeholderRef.current = placeholder
  const [extensions] = React.useState(() =>
    createMarkdownExtensions({ placeholder: () => placeholderRef.current ?? '', table, toggle })
  )

  // Option objects compare by reference in useEditor; keep them stable unless the attributes change.
  const attributesKey = JSON.stringify(attributes ?? {})
  const editorProps = React.useMemo(
    () => ({
      attributes: { ...ROLE_ATTRIBUTES, ...(JSON.parse(attributesKey) as Record<string, string>) },
      handlePaste: (_view: unknown, event: ClipboardEvent) => {
        if (!optionsRef.current.onImageUpload) return false
        const files = Array.from(event.clipboardData?.files ?? []).filter((file) =>
          file.type.startsWith('image/')
        )
        if (files.length === 0) return false
        event.preventDefault()
        uploadRef.current(files)
        return true
      },
      handleDrop: (
        view: { posAtCoords: (coords: { left: number; top: number }) => { pos: number } | null },
        event: DragEvent,
        _slice: unknown,
        moved: boolean
      ) => {
        if (moved || !optionsRef.current.onImageUpload) return false
        const files = Array.from(event.dataTransfer?.files ?? []).filter((file) =>
          file.type.startsWith('image/')
        )
        if (files.length === 0) return false
        event.preventDefault()
        uploadRef.current(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos)
        return true
      },
    }),
    [attributesKey]
  )

  const [initialContent] = React.useState(defaultValue)
  const editor = useEditor({
    immediatelyRender: false,
    extensions,
    content: initialContent,
    contentType: 'markdown',
    editable,
    editorProps,
    // Tiptap emits update only for document changes. setContent/setEditable are never used with emitUpdate,
    // and external applications carry EXTERNAL_META, so what remains is the user's own editing.
    onUpdate: ({ transaction }) => {
      if (transaction.getMeta(EXTERNAL_META)) return
      notifyRef.current()
    },
  })
  editorRef.current = editor

  const persistence = useEditorPersistence({
    ...options,
    ready: editor !== null,
    getMarkdown: () => (editor && !editor.isDestroyed ? getEditorMarkdown(editor) : null),
    applyExternal: (markdown) => {
      if (editor) applyMarkdown(editor, markdown)
    },
  })
  notifyRef.current = persistence.notifyInput

  React.useEffect(() => {
    if (editor && !editor.isDestroyed && editor.isEditable !== editable)
      editor.setEditable(editable, false)
  }, [editor, editable])

  const mounted = React.useRef(true)
  React.useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const [uploadingImages, setUploadingImages] = React.useState(0)

  const uploadImages = React.useCallback((files: Iterable<File>, pos?: number) => {
    const current = editorRef.current
    const upload = optionsRef.current.onImageUpload
    if (!current || current.isDestroyed || !upload) return
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue
      const id = `upload-${++uploadSeq}`
      const preview =
        typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : undefined
      const { state } = current
      const tr = state.tr
      if (pos === undefined && !state.selection.empty) tr.deleteSelection()
      const at = pos ?? tr.selection.from
      current.view.dispatch(
        tr.setMeta(uploadKey, { add: { id, pos: at, preview } } satisfies UploadMeta)
      )
      setUploadingImages((n) => n + 1)

      const finish = () => {
        if (preview) URL.revokeObjectURL(preview)
        if (mounted.current) setUploadingImages((n) => Math.max(0, n - 1))
      }
      const removePlaceholder = (target: Editor) => {
        if (!target.isDestroyed)
          target.view.dispatch(
            target.state.tr.setMeta(uploadKey, { remove: id } satisfies UploadMeta)
          )
      }

      void (async () => {
        try {
          const intrinsic = await readIntrinsicSize(file).catch(() => null)
          const image = normalizeImageUpload(await upload(file), intrinsic)
          if (!image.src) throw new Error('Image upload returned no URL')
          if (current.isDestroyed) return
          const target = uploadPosition(current.state, id)
          // The placeholder disappears when the text around it was deleted; drop the image with it.
          if (target === null) return
          current
            .chain()
            .command(({ tr: chainTr }) => {
              chainTr.setMeta(uploadKey, { remove: id } satisfies UploadMeta)
              return true
            })
            .insertContentAt(target, {
              type: 'image',
              attrs: {
                src: buildImageFrag(
                  image.src,
                  image.naturalWidth,
                  image.naturalHeight,
                  0,
                  image.renditions
                ),
                alt: '',
              },
            })
            .run()
        } catch (error) {
          removePlaceholder(current)
          optionsRef.current.onImageUploadError?.(error, file)
        } finally {
          finish()
        }
      })()
    }
  }, [])
  uploadRef.current = uploadImages

  const pickImages = React.useCallback(async () => {
    if (!optionsRef.current.onImageUpload) return
    const files = await pickFiles('image/*', true)
    if (files.length > 0) uploadImages(files)
  }, [uploadImages])

  const { save } = persistence
  const handle = React.useMemo<EditorHandle>(
    () => ({
      getMarkdown: () => {
        const current = editorRef.current
        return current && !current.isDestroyed
          ? getEditorMarkdown(current)
          : (optionsRef.current.defaultValue ?? '')
      },
      getHTML: () => {
        const current = editorRef.current
        return current && !current.isDestroyed ? current.getHTML() : ''
      },
      save,
      focus: () => {
        editorRef.current?.commands.focus()
      },
    }),
    [save]
  )

  return {
    editor,
    handle,
    status: persistence.status,
    save,
    restoredDraft: persistence.restoredDraft,
    discardDraft: persistence.discardDraft,
    canUploadImages: typeof options.onImageUpload === 'function',
    uploadingImages,
    uploadImages,
    pickImages,
  }
}
