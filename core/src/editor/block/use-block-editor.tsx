'use client'

import * as React from 'react'
import type { Crepe } from '@milkdown/crepe'
import { editorViewCtx, parserCtx } from '@milkdown/kit/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

import { DEFAULT_IMAGE_MAX_WIDTH } from '../image'
import { useEditorPersistence, type EditorPersistence } from '../persistence'
import type { EditorCommonProps, EditorHandle } from '../types'
import { applyDocument } from './apply'
import { createBlockEngine, insertFiles, resolveFeatures } from './engine'
import type { BlockEditorLabels } from './labels'
import { filterMentionOptions, findMentionMatch, type MentionOption } from './mention'
import { serializeHTML } from './plugins'
import { createBlockRuntime } from './runtime'
import type { BlockEditorFeatures, SlashItem } from './types'

export interface UseBlockEditorOptions<T extends MentionOption = MentionOption> extends Omit<
  EditorCommonProps,
  'className' | 'id' | 'aria-label' | 'aria-labelledby' | 'aria-invalid'
> {
  /** Text of the slash menu, toolbar, blocks and upload errors. */
  labels: BlockEditorLabels
  /** Optional parts; everything is on by default. Read on mount. */
  features?: BlockEditorFeatures
  /** Rebuilds the "/" menu from the default items: filter, reorder, relabel or add items. */
  slashItems?: (defaults: SlashItem[]) => SlashItem[]
  /** Uploads a pasted, dropped or picked non-image file and resolves with its URL. Without it attachments are not uploaded. */
  onFileUpload?: (file: File) => Promise<string>
  /** `@` mention candidates. Mentions are off while empty. */
  mentions?: readonly T[]
  /** Maximum display width of an image in px (upload default, resize limit). Default 672. */
  imageMaxWidth?: number
  /** Attachment limits; defaults are 25 MB and ALLOWED_ATTACHMENT_EXTENSIONS. */
  attachment?: { maxBytes?: number; allowedExtensions?: readonly string[] }
  /** Attributes for the editable element: id, aria-*. Read on mount. */
  attributes?: Record<string, string>
  /** Width (px) the mention menu is clamped to when positioned inside the editor. Default 288. */
  mentionMenuWidth?: number
}

/** The open mention menu: filtered options and where to draw it, relative to the root element. */
export interface BlockEditorMention<T extends MentionOption = MentionOption> {
  query: string
  options: T[]
  activeIndex: number
  left: number
  top: number
}

export interface BlockEditorController<T extends MentionOption = MentionOption> extends Pick<
  EditorPersistence,
  'status' | 'save' | 'restoredDraft' | 'discardDraft'
> {
  /** Put on the element the editor mounts into. Position the mention menu relative to it. */
  rootRef: React.RefObject<HTMLDivElement | null>
  /** True once the editor is created on the client. */
  ready: boolean
  /** getMarkdown/getHTML/save/focus, for `useImperativeHandle`. */
  handle: EditorHandle
  /** Image and file uploads in progress. */
  uploading: number
  /** The open mention menu, or null. */
  mention: BlockEditorMention<T> | null
  /** Inserts the mention for the open `@query`. */
  selectMention: (option: T) => void
  /** Moves the active mention option (hover). */
  setMentionIndex: (index: number) => void
}

interface MentionState {
  from: number
  to: number
  query: string
  signature: string
  left: number
  top: number
}

const NO_MENTIONS: readonly never[] = []
const DEFAULT_MENTION_MENU_WIDTH = 288

/** Markdown without blank lines at either end; they carry no meaning and come and go with trailing paragraphs. */
function trimMarkdown(markdown: string) {
  return markdown.replace(/^\n+|\n+$/g, '')
}

/**
 * Block editor engine: a Notion-style WYSIWYG markdown editor with a "/" menu, block handle, formatting bubble,
 * link tooltip, tables, code blocks, math, task lists, image and file blocks, file paste/drop and `@` mentions.
 *
 * Content is markdown. Saving, drafts and external values go through `useEditorPersistence`: input is reported
 * only after real user interaction (typing, IME, paste, cut, drop, keyboard and pointer edits, uploads, resize,
 * caption), never for mount-time parsing; external markdown is applied without an undo step.
 */
export function useBlockEditor<T extends MentionOption = MentionOption>(
  options: UseBlockEditorOptions<T>
): BlockEditorController<T> {
  const optionsRef = React.useRef(options)
  optionsRef.current = options
  const rootRef = React.useRef<HTMLDivElement | null>(null)
  const crepeRef = React.useRef<Crepe | null>(null)
  const viewRef = React.useRef<EditorView | null>(null)
  const persistenceRef = React.useRef<EditorPersistence | null>(null)
  /** Whether the user interacted with the content; document changes before that are not input. */
  const hasInputRef = React.useRef(false)

  const [ready, setReady] = React.useState(false)
  const [uploading, setUploading] = React.useState(0)
  const [features] = React.useState(() => resolveFeatures(options.features))
  const [initialValue] = React.useState(options.defaultValue ?? '')

  const [runtime] = React.useState(() =>
    createBlockRuntime({
      labels: () => optionsRef.current.labels,
      imageUpload: () => optionsRef.current.onImageUpload,
      onImageUploadError: (error, file) => optionsRef.current.onImageUploadError?.(error, file),
      fileUpload: () => optionsRef.current.onFileUpload,
      imageMaxWidth: () => optionsRef.current.imageMaxWidth ?? DEFAULT_IMAGE_MAX_WIDTH,
      attachment: () => optionsRef.current.attachment ?? {},
      markInput: () => {
        hasInputRef.current = true
      },
      onDocumentChange: () => {
        if (hasInputRef.current) persistenceRef.current?.notifyInput()
      },
    })
  )

  /** Commits edits node views hold back (a caption being typed) so the markdown includes them. */
  const commitPending = React.useCallback(() => {
    for (const commit of Array.from(runtime.pending)) commit()
  }, [runtime])

  // ── Mentions ──
  const [mentionState, setMentionState] = React.useState<MentionState | null>(null)
  const mentionRef = React.useRef<MentionState | null>(null)
  const [activeIndex, setActiveIndex] = React.useState(0)
  const activeIndexRef = React.useRef(0)
  const insertMentionRef = React.useRef<(option: T) => void>(() => {})

  const setMentionIndex = React.useCallback((index: number) => {
    activeIndexRef.current = index
    setActiveIndex(index)
  }, [])

  // Declared before useEditorPersistence: on unmount this cleanup runs first, so the last input is committed and
  // flushed while the engine still exists.
  React.useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const initial = optionsRef.current
    let disposed = false

    const crepe = createBlockEngine({
      root,
      defaultValue: initialValue,
      runtime,
      features,
      labels: initial.labels,
      placeholder: initial.placeholder ?? '',
      editable: initial.editable ?? true,
      attributes: initial.attributes ?? {},
      slashItems: () => optionsRef.current.slashItems,
      darkCode: /dark/.test(getComputedStyle(root).colorScheme || ''),
    })
    crepeRef.current = crepe
    runtime.bus.onActiveChange = setUploading

    // Real user interaction: from here on, document changes are the user's input.
    const markInput = () => {
      hasInputRef.current = true
    }
    const inputEvents = [
      'beforeinput',
      'compositionstart',
      'paste',
      'cut',
      'drop',
      'keydown',
      'pointerdown',
    ] as const
    for (const type of inputEvents) root.addEventListener(type, markInput, true)

    // Pasted and dropped files become image or attachment blocks.
    const onDrop = (event: DragEvent) => {
      const files = Array.from(event.dataTransfer?.files ?? [])
      const view = viewRef.current
      if (files.length === 0 || !view) return
      const at =
        view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ??
        view.state.selection.to
      if (insertFiles(crepe, runtime, features, files, at)) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    const onPaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? [])
      if (files.length === 0 || !viewRef.current) return
      if (insertFiles(crepe, runtime, features, files)) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    root.addEventListener('drop', onDrop, true)
    root.addEventListener('paste', onPaste, true)

    // `@` mentions.
    let dismissedSignature: string | null = null
    const closeMention = () => {
      if (mentionRef.current === null) return
      mentionRef.current = null
      setMentionState(null)
    }
    const updateMention = () => {
      const view = viewRef.current
      if (!view || !features.mention || !(optionsRef.current.mentions?.length ?? 0)) {
        closeMention()
        return
      }
      const { selection } = view.state
      if (!selection.empty || selection.$from.parent.type.spec.code) {
        closeMention()
        return
      }
      const before = selection.$from.parent.textBetween(
        0,
        selection.$from.parentOffset,
        undefined,
        '￼'
      )
      const match = findMentionMatch(before, before.length)
      if (!match) {
        dismissedSignature = null
        closeMention()
        return
      }
      const from = selection.$from.start() + match.from
      const signature = `${from}:${selection.from}:${match.query}`
      if (dismissedSignature === signature) {
        closeMention()
        return
      }

      let left = 0
      let top = 0
      try {
        const caret = view.coordsAtPos(selection.from)
        const rect = root.getBoundingClientRect()
        const menuWidth = Math.min(
          optionsRef.current.mentionMenuWidth ?? DEFAULT_MENTION_MENU_WIDTH,
          Math.max(0, root.clientWidth)
        )
        left = Math.max(0, Math.min(caret.left - rect.left, root.clientWidth - menuWidth))
        top = caret.bottom - rect.top + 6
      } catch {
        // No layout (e.g. a hidden editor): keep the menu at the top left.
      }
      if (mentionRef.current?.signature !== signature) setMentionIndex(0)
      const next = { from, to: selection.from, query: match.query, signature, left, top }
      mentionRef.current = next
      setMentionState(next)
    }

    const insertMention = (option: T) => {
      const view = viewRef.current
      const mention = mentionRef.current
      const link = view?.state.schema.marks.link
      if (!view || !mention || !link) return
      hasInputRef.current = true
      const text = view.state.schema.text(`@${option.label}`, [
        link.create({ href: option.href, title: option.description ?? null }),
      ])
      const space = view.state.schema.text(' ')
      const tr = view.state.tr.replaceWith(mention.from, mention.to, [text, space])
      tr.setSelection(
        TextSelection.create(tr.doc, mention.from + text.nodeSize + space.nodeSize)
      ).scrollIntoView()
      view.dispatch(tr)
      closeMention()
      view.focus()
    }
    insertMentionRef.current = insertMention

    const onMentionKeyDown = (event: KeyboardEvent) => {
      const mention = mentionRef.current
      if (!mention || event.isComposing) return
      const matches = filterMentionOptions(
        optionsRef.current.mentions ?? NO_MENTIONS,
        mention.query
      )
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (matches.length === 0) return
        event.preventDefault()
        event.stopPropagation()
        const step = event.key === 'ArrowDown' ? 1 : -1
        setMentionIndex((activeIndexRef.current + step + matches.length) % matches.length)
        return
      }
      if (
        (event.key === 'Enter' || event.key === 'Tab') &&
        !event.metaKey &&
        !event.ctrlKey &&
        matches.length > 0
      ) {
        event.preventDefault()
        event.stopPropagation()
        insertMention(matches[Math.min(activeIndexRef.current, matches.length - 1)]!)
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        dismissedSignature = mention.signature
        closeMention()
      }
    }
    const onMentionBlur = () => {
      setTimeout(() => {
        if (!root.contains(document.activeElement)) closeMention()
      }, 0)
    }
    const mentionEvents = ['input', 'keyup', 'mouseup', 'compositionend'] as const
    for (const type of mentionEvents) root.addEventListener(type, updateMention)
    root.addEventListener('keydown', onMentionKeyDown, true)
    root.addEventListener('focusout', onMentionBlur)

    // Commit held-back edits before the save controller flushes on tab hide / page hide. Capture listeners run
    // before the controller's own.
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') commitPending()
    }
    document.addEventListener('visibilitychange', onVisibility, true)
    window.addEventListener('pagehide', commitPending, true)

    crepe
      .create()
      .then(() => {
        if (disposed) return
        crepe.editor.action((ctx) => {
          viewRef.current = ctx.get(editorViewCtx)
        })
        setReady(true)
      })
      .catch(() => {
        // Creation failed or the editor was destroyed while creating; it stays not ready.
      })

    return () => {
      disposed = true
      for (const type of inputEvents) root.removeEventListener(type, markInput, true)
      root.removeEventListener('drop', onDrop, true)
      root.removeEventListener('paste', onPaste, true)
      for (const type of mentionEvents) root.removeEventListener(type, updateMention)
      root.removeEventListener('keydown', onMentionKeyDown, true)
      root.removeEventListener('focusout', onMentionBlur)
      document.removeEventListener('visibilitychange', onVisibility, true)
      window.removeEventListener('pagehide', commitPending, true)
      insertMentionRef.current = () => {}
      runtime.bus.onActiveChange = () => {}

      commitPending()
      persistenceRef.current?.flush()
      crepeRef.current = null
      viewRef.current = null
      setReady(false)
      mentionRef.current = null
      setMentionState(null)
      void crepe.destroy().catch(() => {})
    }
    // Mount-time options are read once; later changes go through refs.
  }, [runtime, features, initialValue, commitPending, setMentionIndex])

  const getMarkdown = React.useCallback(() => {
    const crepe = crepeRef.current
    if (!crepe || !viewRef.current) return null
    return trimMarkdown(crepe.getMarkdown())
  }, [])

  const applyExternal = React.useCallback((markdown: string) => {
    const crepe = crepeRef.current
    if (!crepe || !viewRef.current) return
    crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx)
      let next = ctx.get(parserCtx)(markdown)
      if (next.content.size === 0) next = view.state.schema.topNodeType.createAndFill() ?? next
      applyDocument(view, next)
    })
  }, [])

  const persistence = useEditorPersistence({ ...options, ready, getMarkdown, applyExternal })
  persistenceRef.current = persistence

  const editable = options.editable ?? true
  React.useEffect(() => {
    if (ready) crepeRef.current?.setReadonly(!editable)
  }, [ready, editable])

  const { save: saveNow } = persistence
  const save = React.useCallback(() => {
    commitPending()
    return saveNow()
  }, [commitPending, saveNow])

  const handle = React.useMemo<EditorHandle>(
    () => ({
      getMarkdown: () => getMarkdown() ?? optionsRef.current.defaultValue ?? '',
      getHTML: () => {
        const view = viewRef.current
        return view && !view.isDestroyed
          ? serializeHTML(view, optionsRef.current.imageMaxWidth ?? DEFAULT_IMAGE_MAX_WIDTH)
          : ''
      },
      save,
      focus: () => viewRef.current?.focus(),
    }),
    [getMarkdown, save]
  )

  const mentions = options.mentions ?? NO_MENTIONS
  const mentionOptions = React.useMemo(
    () => (mentionState ? filterMentionOptions(mentions, mentionState.query) : []),
    [mentions, mentionState]
  )
  const mention = React.useMemo<BlockEditorMention<T> | null>(
    () =>
      mentionState
        ? {
            query: mentionState.query,
            options: mentionOptions,
            activeIndex: Math.min(activeIndex, Math.max(0, mentionOptions.length - 1)),
            left: mentionState.left,
            top: mentionState.top,
          }
        : null,
    [mentionState, mentionOptions, activeIndex]
  )
  const selectMention = React.useCallback((option: T) => insertMentionRef.current(option), [])

  return {
    rootRef,
    ready,
    handle,
    status: persistence.status,
    save,
    restoredDraft: persistence.restoredDraft,
    discardDraft: persistence.discardDraft,
    uploading,
    mention,
    selectMention,
    setMentionIndex,
  }
}
