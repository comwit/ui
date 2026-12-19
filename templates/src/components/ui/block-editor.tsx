'use client'

import * as React from 'react'
import type { EditorCommonProps, EditorHandle } from '@comwit/ui/editor'
import {
  useBlockEditor,
  type BlockEditorFeatures,
  type BlockEditorMention,
  type MentionOption as BlockMentionOption,
  type SlashItem,
} from '@comwit/ui/editor/block'
import { FileTextIcon, SquareKanbanIcon, UserRoundIcon } from '@comwit/ui/icons'

import { focusWithinField } from '../../lib/interaction'
import { editorFrame, editorNotice } from '../../lib/markdown-styles'
import { uiText } from '../../lib/ui-text'
import { cn } from '../../lib/utils'
import { Button } from './button'
// Engine structure first, then the token theme that overrides it.
import '@milkdown/crepe/theme/common/style.css'
import './block-editor.css'

export type { BlockEditorFeatures, SlashItem }
export type { SlashItemActions } from '@comwit/ui/editor/block'

/** An `@` mention candidate. Choosing it inserts `[@label](href "description")`. */
export interface MentionOption extends BlockMentionOption {
  /** Icon in the menu; by default chosen from `kind` (user, doc/document, task). */
  icon?: React.ReactNode
}

export interface BlockEditorProps extends EditorCommonProps {
  /** getMarkdown/getHTML/save/focus. */
  ref?: React.Ref<EditorHandle>
  /** Optional parts; everything is on by default. Read on mount. */
  features?: BlockEditorFeatures
  /** Rebuilds the "/" menu from the default items: filter, reorder, relabel or add items. */
  slashItems?: (defaults: SlashItem[]) => SlashItem[]
  /**
   * Uploads a pasted, dropped or picked non-image file and resolves with its URL; the file becomes an attachment
   * card. Without it the "File" slash item is hidden and pasted files are left alone.
   */
  onFileUpload?: (file: File) => Promise<string>
  /** `@` mention candidates. Mentions are off while empty. */
  mentions?: readonly MentionOption[]
  /** Maximum display width of an image in px (default width after upload, resize limit). Default 672. */
  imageMaxWidth?: number
  /** Attachment limits. Defaults: 25 MB and ALLOWED_ATTACHMENT_EXTENSIONS from @comwit/ui/editor. */
  attachment?: { maxBytes?: number; allowedExtensions?: readonly string[] }
}

const KIND_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  user: UserRoundIcon,
  doc: FileTextIcon,
  document: FileTextIcon,
  task: SquareKanbanIcon,
}

/** The `@` suggestion list, drawn inside the editor under the caret. Focus stays in the editor. */
function MentionMenu({
  mention,
  onSelect,
  onActiveIndexChange,
}: {
  mention: BlockEditorMention<MentionOption>
  onSelect: (option: MentionOption) => void
  onActiveIndexChange: (index: number) => void
}) {
  const style = { left: mention.left, top: mention.top }
  const surface =
    'absolute z-dropdown w-72 max-w-[calc(100vw-2rem)] rounded-card border border-border bg-popover text-popover-foreground shadow-card-hover'

  if (mention.options.length === 0) {
    return (
      <div
        role="status"
        data-slot="block-editor-mention"
        className={cn(surface, 'px-3 py-2 text-label text-muted-foreground')}
        style={style}
      >
        {uiText.blockEditor.mention.empty}
      </div>
    )
  }

  return (
    <div
      role="listbox"
      aria-label={uiText.blockEditor.mention.label}
      data-slot="block-editor-mention"
      className={cn(surface, 'p-1')}
      style={style}
    >
      {mention.options.map((option, index) => {
        const Icon = KIND_ICONS[option.kind ?? '']
        const active = index === mention.activeIndex
        const secondary =
          option.description || (option.kind && uiText.blockEditor.mention.kinds[option.kind])
        return (
          <Button
            key={option.key}
            type="button"
            role="option"
            aria-selected={active}
            variant="plain"
            data-active={active || undefined}
            // Keep the editor focused while choosing.
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => onActiveIndexChange(index)}
            onClick={() => onSelect(option)}
            className="flex h-auto w-full items-center justify-start gap-2.5 rounded-control px-2.5 py-2 text-left whitespace-normal data-[active]:bg-accent data-[active]:text-accent-foreground"
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-control bg-muted text-muted-foreground">
              {option.icon ?? (Icon ? <Icon className="size-3.5" /> : '@')}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-label font-semibold text-foreground">
                @{option.label}
              </span>
              {secondary && (
                <span className="block truncate text-label font-normal text-muted-foreground">
                  {secondary}
                </span>
              )}
            </span>
          </Button>
        )
      })}
    </div>
  )
}

/**
 * Notion-style markdown editor: "/" menu with a block handle to add and drag blocks, a formatting bubble, link
 * tooltip, tables, code blocks, math, checklists, image blocks (upload skeleton, retry, resize, caption) and file
 * cards, file paste/drop, and `@` mentions. Reads and writes markdown; `onSave` turns on autosave.
 */
function BlockEditor({
  ref,
  className,
  placeholder = uiText.editor.placeholder,
  editable = true,
  id,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-invalid': ariaInvalid,
  features,
  ...options
}: BlockEditorProps) {
  const attributes = Object.fromEntries(
    Object.entries({
      id,
      'aria-label': ariaLabel,
      'aria-labelledby': ariaLabelledBy,
      'aria-invalid': ariaInvalid ? 'true' : undefined,
    }).filter((entry): entry is [string, string] => entry[1] !== undefined)
  )
  const editor = useBlockEditor<MentionOption>({
    ...options,
    features,
    placeholder,
    editable,
    attributes,
    labels: uiText.blockEditor,
  })
  React.useImperativeHandle(ref, () => editor.handle, [editor.handle])

  return (
    <div
      data-slot="editor"
      data-invalid={ariaInvalid || undefined}
      className={cn(editorFrame, focusWithinField, className)}
    >
      {editor.restoredDraft && (
        <div data-slot="editor-notice" className={editorNotice}>
          <span>{uiText.editor.restoredDraft}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7"
            onClick={editor.discardDraft}
          >
            {uiText.editor.discardDraft}
          </Button>
        </div>
      )}
      <div className="relative">
        <div
          ref={editor.rootRef}
          data-slot="block-editor"
          data-block-handle={features?.slashMenu === false ? undefined : ''}
        />
        {editor.mention && (
          <MentionMenu
            mention={editor.mention}
            onSelect={editor.selectMention}
            onActiveIndexChange={editor.setMentionIndex}
          />
        )}
      </div>
      <span role="status" className="sr-only">
        {editor.uploading > 0 ? uiText.blockEditor.uploading(editor.uploading) : ''}
      </span>
    </div>
  )
}

export { BlockEditor }
