'use client'

import * as React from 'react'
import { EditorContent, useEditorState } from '@tiptap/react'
import type { EditorCommonProps, EditorHandle } from '@comwit/ui/editor'
import {
  insertToggle,
  toggleCallout,
  useTiptapMarkdownEditor,
  type TiptapEditor,
} from '@comwit/ui/editor/tiptap'
import {
  BoldIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  Code2Icon,
  Columns3Icon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  ImageIcon,
  InfoIcon,
  ItalicIcon,
  Link2Icon,
  ListIcon,
  ListOrderedIcon,
  QuoteIcon,
  RedoIcon,
  StrikethroughIcon,
  UndoIcon,
} from '@comwit/ui/icons'

import { focusWithinField } from '../../lib/interaction'
import { editorFrame, editorNotice, markdownBody, tiptapContent } from '../../lib/markdown-styles'
import { uiText } from '../../lib/ui-text'
import { cn } from '../../lib/utils'
import { Button } from './button'
import { Input } from './input'
import { Popover, PopoverContent, PopoverTrigger } from './popover'
import { Separator } from './separator'

export type ToolbarItem =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'blockquote'
  | 'callout'
  | 'toggle'
  | 'codeBlock'
  | 'link'
  | 'image'
  | 'table'
  | 'undo'
  | 'redo'

/** Toolbar groups in display order; a separator sits between non-empty groups. */
const TOOLBAR_GROUPS: ToolbarItem[][] = [
  ['bold', 'italic', 'strike'],
  ['heading1', 'heading2', 'heading3'],
  ['bulletList', 'orderedList', 'taskList', 'toggle', 'blockquote', 'callout', 'codeBlock'],
  ['link', 'image', 'table'],
  ['undo', 'redo'],
]

type CommandItem = Exclude<ToolbarItem, 'link' | 'image'>

const COMMANDS: Record<
  CommandItem,
  {
    icon: React.ComponentType
    run: (editor: TiptapEditor) => void
    active?: (editor: TiptapEditor) => boolean
    enabled?: (editor: TiptapEditor) => boolean
  }
> = {
  bold: {
    icon: BoldIcon,
    run: (e) => e.chain().focus().toggleBold().run(),
    active: (e) => e.isActive('bold'),
  },
  italic: {
    icon: ItalicIcon,
    run: (e) => e.chain().focus().toggleItalic().run(),
    active: (e) => e.isActive('italic'),
  },
  strike: {
    icon: StrikethroughIcon,
    run: (e) => e.chain().focus().toggleStrike().run(),
    active: (e) => e.isActive('strike'),
  },
  heading1: {
    icon: Heading1Icon,
    run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run(),
    active: (e) => e.isActive('heading', { level: 1 }),
  },
  heading2: {
    icon: Heading2Icon,
    run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(),
    active: (e) => e.isActive('heading', { level: 2 }),
  },
  heading3: {
    icon: Heading3Icon,
    run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(),
    active: (e) => e.isActive('heading', { level: 3 }),
  },
  bulletList: {
    icon: ListIcon,
    run: (e) => e.chain().focus().toggleBulletList().run(),
    active: (e) => e.isActive('bulletList'),
  },
  orderedList: {
    icon: ListOrderedIcon,
    run: (e) => e.chain().focus().toggleOrderedList().run(),
    active: (e) => e.isActive('orderedList'),
  },
  taskList: {
    icon: CheckCircle2Icon,
    run: (e) => e.chain().focus().toggleTaskList().run(),
    active: (e) => e.isActive('taskList'),
  },
  blockquote: {
    icon: QuoteIcon,
    run: (e) => e.chain().focus().toggleBlockquote().run(),
    active: (e) => e.isActive('blockquote'),
  },
  callout: {
    icon: InfoIcon,
    run: (e) => toggleCallout(e),
    active: (e) => e.isActive('callout'),
  },
  toggle: {
    icon: ChevronRightIcon,
    run: (e) => insertToggle(e),
    active: (e) => e.isActive('toggle'),
  },
  codeBlock: {
    icon: Code2Icon,
    run: (e) => e.chain().focus().toggleCodeBlock().run(),
    active: (e) => e.isActive('codeBlock'),
  },
  table: {
    icon: Columns3Icon,
    run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    active: (e) => e.isActive('table'),
    enabled: (e) => e.can().insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
  },
  undo: {
    icon: UndoIcon,
    run: (e) => e.chain().focus().undo().run(),
    enabled: (e) => e.can().undo(),
  },
  redo: {
    icon: RedoIcon,
    run: (e) => e.chain().focus().redo().run(),
    enabled: (e) => e.can().redo(),
  },
}

export interface ToolbarEditorProps extends EditorCommonProps {
  /** getMarkdown/getHTML/save/focus. */
  ref?: React.Ref<EditorHandle>
  /** Toolbar buttons to show, in the default order. Default: all. */
  toolbar?: ToolbarItem[]
}

function ToolbarButton({
  label,
  active,
  className,
  ...props
}: React.ComponentProps<typeof Button> & { label: string; active?: boolean }) {
  return (
    <Button
      type="button"
      variant={active ? 'secondary' : 'ghost'}
      size="icon"
      className={cn('size-8', className)}
      aria-label={label}
      aria-pressed={active}
      title={label}
      // Keep the editor selection while clicking.
      onMouseDown={(event) => event.preventDefault()}
      {...props}
    />
  )
}

/** URL field in a popover, for links and images inserted by address. */
function UrlPopover({
  label,
  icon,
  active,
  initial,
  onApply,
  onRemove,
  removeLabel,
}: {
  label: string
  icon: React.ReactNode
  active?: boolean
  initial: () => string
  onApply: (url: string) => void
  onRemove?: () => void
  removeLabel?: string
}) {
  const [open, setOpen] = React.useState(false)
  const [url, setUrl] = React.useState('')
  const inputId = React.useId()

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setUrl(initial())
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <ToolbarButton label={label} active={active}>
          {icon}
        </ToolbarButton>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-2">
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            // The popover is portaled, but React still bubbles submit to a form around the editor.
            event.preventDefault()
            event.stopPropagation()
            onApply(url.trim())
            setOpen(false)
          }}
        >
          <label htmlFor={inputId} className="sr-only">
            {label}
          </label>
          <Input
            id={inputId}
            type="url"
            inputMode="url"
            placeholder="https://"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            autoFocus
          />
          <Button type="submit" size="sm">
            {uiText.editor.apply}
          </Button>
        </form>
        {onRemove && removeLabel && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-1 w-full"
            onClick={() => {
              onRemove()
              setOpen(false)
            }}
          >
            {removeLabel}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}

function Toolbar({
  editor,
  items,
  canUploadImages,
  pickImages,
  uploadingImages,
}: {
  editor: TiptapEditor
  items: ToolbarItem[]
  canUploadImages: boolean
  pickImages: () => void
  uploadingImages: number
}) {
  const shown = new Set(items)
  // Re-render on selection/content changes only with the values the buttons show.
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const result: Record<string, { active: boolean; enabled: boolean }> = {}
      for (const [name, command] of Object.entries(COMMANDS)) {
        result[name] = {
          active: command.active?.(e) ?? false,
          enabled: command.enabled?.(e) ?? true,
        }
      }
      result.link = { active: e.isActive('link'), enabled: true }
      return result
    },
  })

  const groups = TOOLBAR_GROUPS.map((group) => group.filter((item) => shown.has(item))).filter(
    (group) => group.length > 0
  )

  const renderItem = (item: ToolbarItem) => {
    const label = uiText.editor[item]
    if (item === 'link') {
      return (
        <UrlPopover
          key={item}
          label={label}
          icon={<Link2Icon />}
          active={state.link?.active}
          initial={() => (editor.getAttributes('link').href as string | undefined) ?? ''}
          onApply={(href) => {
            const chain = editor.chain().focus().extendMarkRange('link')
            if (href) chain.setLink({ href }).run()
            else chain.unsetLink().run()
          }}
          onRemove={
            state.link?.active
              ? () => editor.chain().focus().extendMarkRange('link').unsetLink().run()
              : undefined
          }
          removeLabel={uiText.editor.removeLink}
        />
      )
    }
    if (item === 'image') {
      if (canUploadImages) {
        return (
          <ToolbarButton key={item} label={label} onClick={pickImages}>
            <ImageIcon />
          </ToolbarButton>
        )
      }
      return (
        <UrlPopover
          key={item}
          label={uiText.editor.imageUrl}
          icon={<ImageIcon />}
          initial={() => ''}
          onApply={(src) => {
            if (src) editor.chain().focus().setImage({ src, alt: '' }).run()
          }}
        />
      )
    }
    const command = COMMANDS[item]
    const Icon = command.icon
    return (
      <ToolbarButton
        key={item}
        label={label}
        active={state[item]?.active}
        disabled={!state[item]?.enabled}
        onClick={() => command.run(editor)}
      >
        <Icon />
      </ToolbarButton>
    )
  }

  return (
    <div
      role="toolbar"
      aria-label={uiText.editor.toolbar}
      data-slot="editor-toolbar"
      className="flex flex-wrap items-center gap-0.5 border-b border-border p-1"
    >
      {groups.map((group, index) => (
        <React.Fragment key={group[0]}>
          {index > 0 && <Separator orientation="vertical" className="mx-1 h-6" />}
          {group.map(renderItem)}
        </React.Fragment>
      ))}
      <span role="status" className="ml-auto px-2 text-caption text-muted-foreground empty:hidden">
        {uploadingImages > 0 ? uiText.editor.uploadingImages(uploadingImages) : ''}
      </span>
    </div>
  )
}

const ALL_ITEMS = TOOLBAR_GROUPS.flat()

/** Markdown editor with a formatting toolbar. Reads and writes markdown; `onSave` turns on autosave. */
function ToolbarEditor({
  ref,
  toolbar = ALL_ITEMS,
  className,
  placeholder = uiText.editor.placeholder,
  editable = true,
  id,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-invalid': ariaInvalid,
  ...options
}: ToolbarEditorProps) {
  const attributes = Object.fromEntries(
    Object.entries({
      class: markdownBody,
      id,
      'aria-label': ariaLabel,
      'aria-labelledby': ariaLabelledBy,
      'aria-invalid': ariaInvalid ? 'true' : undefined,
    }).filter((entry): entry is [string, string] => entry[1] !== undefined)
  )
  const {
    editor,
    handle,
    restoredDraft,
    discardDraft,
    canUploadImages,
    uploadingImages,
    pickImages,
  } = useTiptapMarkdownEditor({
    ...options,
    placeholder,
    editable,
    attributes,
    toggle: uiText.editor.toggleBlock,
  })
  React.useImperativeHandle(ref, () => handle, [handle])

  return (
    <div
      data-slot="editor"
      data-invalid={ariaInvalid || undefined}
      className={cn(editorFrame, focusWithinField, className)}
    >
      {editor && editable && (
        <Toolbar
          editor={editor}
          items={toolbar}
          canUploadImages={canUploadImages}
          pickImages={() => void pickImages()}
          uploadingImages={uploadingImages}
        />
      )}
      {restoredDraft && (
        <div data-slot="editor-notice" className={editorNotice}>
          <span>{uiText.editor.restoredDraft}</span>
          <Button type="button" variant="ghost" size="sm" className="h-7" onClick={discardDraft}>
            {uiText.editor.discardDraft}
          </Button>
        </div>
      )}
      <EditorContent editor={editor} className={cn('min-h-40', tiptapContent)} />
    </div>
  )
}

export { ToolbarEditor }
