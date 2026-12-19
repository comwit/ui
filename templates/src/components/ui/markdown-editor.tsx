'use client'

import * as React from 'react'
import { EditorContent } from '@tiptap/react'
import type { EditorCommonProps, EditorHandle } from '@comwit/ui/editor'
import { useTiptapMarkdownEditor } from '@comwit/ui/editor/tiptap'

import { focusWithinField } from '../../lib/interaction'
import { editorFrame, editorNotice, markdownBody, tiptapContent } from '../../lib/markdown-styles'
import { uiText } from '../../lib/ui-text'
import { cn } from '../../lib/utils'
import { Button } from './button'

export interface MarkdownEditorProps extends EditorCommonProps {
  /** getMarkdown/getHTML/save/focus. */
  ref?: React.Ref<EditorHandle>
}

/**
 * WYSIWYG markdown editor without a toolbar: markdown shortcuts format as you type (`# `, `- `, `[ ] `, `> `,
 * ``` ``` ```, `**bold**`). Reads and writes markdown; `onSave` turns on autosave.
 */
function MarkdownEditor({
  ref,
  className,
  placeholder = uiText.editor.placeholder,
  editable = true,
  id,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-invalid': ariaInvalid,
  ...options
}: MarkdownEditorProps) {
  const attributes = Object.fromEntries(
    Object.entries({
      class: markdownBody,
      id,
      'aria-label': ariaLabel,
      'aria-labelledby': ariaLabelledBy,
      'aria-invalid': ariaInvalid ? 'true' : undefined,
    }).filter((entry): entry is [string, string] => entry[1] !== undefined)
  )
  const { editor, handle, restoredDraft, discardDraft, uploadingImages } = useTiptapMarkdownEditor({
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
      {restoredDraft && (
        <div data-slot="editor-notice" className={editorNotice}>
          <span>{uiText.editor.restoredDraft}</span>
          <Button type="button" variant="ghost" size="sm" className="h-7" onClick={discardDraft}>
            {uiText.editor.discardDraft}
          </Button>
        </div>
      )}
      <EditorContent editor={editor} className={cn('min-h-40', tiptapContent)} />
      <span role="status" className="sr-only">
        {uploadingImages > 0 ? uiText.editor.uploadingImages(uploadingImages) : ''}
      </span>
    </div>
  )
}

export { MarkdownEditor }
