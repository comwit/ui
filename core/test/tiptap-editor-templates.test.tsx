import * as React from 'react'
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import type { Editor } from '@tiptap/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { EditorHandle, EditorSaveStatus } from '../src/editor'
// Template source: its `@comwit/ui/*` imports resolve to core source through the alias in vitest.config.ts.
import { MarkdownEditor } from '../../templates/src/components/ui/markdown-editor'
import { ToolbarEditor } from '../../templates/src/components/ui/toolbar-editor'

/** In-memory Storage. Node 25 defines its own global localStorage without methods, which hides the DOM one. */
class MemoryStorage {
  private items = new Map<string, string>()
  get length() {
    return this.items.size
  }
  clear() {
    this.items.clear()
  }
  getItem(key: string) {
    return this.items.get(key) ?? null
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null
  }
  removeItem(key: string) {
    this.items.delete(key)
  }
  setItem(key: string, value: string) {
    this.items.set(key, String(value))
  }
}

let storage: MemoryStorage

beforeEach(() => {
  storage = new MemoryStorage()
  vi.stubGlobal('localStorage', storage)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** The Tiptap editor behind a rendered template, once it has mounted. */
async function tiptap(container: HTMLElement) {
  const dom = await waitFor(() => {
    const element = container.querySelector<HTMLElement & { editor?: Editor }>('.tiptap')
    expect(element?.editor).toBeDefined()
    return element!
  })
  return dom.editor!
}

/** Types at the end of the document the way an edit does: a plain transaction, not an external value. */
function typeAtEnd(editor: Editor, text: string) {
  act(() => {
    editor.commands.focus('end')
    editor.commands.insertContent(text)
  })
}

describe('ToolbarEditor template', () => {
  it('renders the chosen toolbar buttons and applies a format', async () => {
    const { container, getByRole } = render(
      <ToolbarEditor defaultValue="Release notes" toolbar={['bold', 'italic', 'link']} />
    )
    const editor = await tiptap(container)
    const toolbar = getByRole('toolbar', { name: 'Formatting' })
    expect(
      within(toolbar)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label'))
    ).toEqual(['Bold', 'Italic', 'Link'])

    act(() => {
      editor.commands.selectAll()
    })
    const bold = within(toolbar).getByRole('button', { name: 'Bold' })
    fireEvent.click(bold)
    expect(editor.getMarkdown()).toBe('**Release notes**')
    await waitFor(() => expect(bold.getAttribute('aria-pressed')).toBe('true'))
  })

  it('shows every button by default and none while read-only', async () => {
    const editable = render(<ToolbarEditor defaultValue="a" />)
    await tiptap(editable.container)
    const toolbar = within(editable.getByRole('toolbar'))
    expect(toolbar.getAllByRole('button')).toHaveLength(18)

    // The callout and toggle buttons insert their blocks.
    const editing = await tiptap(editable.container)
    act(() => void fireEvent.click(toolbar.getByRole('button', { name: 'Toggle' })))
    act(() => void editing.commands.insertContent('Title'))
    expect(editing.getMarkdown()).toContain('<details>\n<summary>Title</summary>')
    expect(editable.container.querySelector('[data-slot="editor-toggle"][data-open]')).not.toBeNull()
    editable.unmount()

    const readOnly = render(<ToolbarEditor defaultValue="a" editable={false} />)
    const editor = await tiptap(readOnly.container)
    expect(editor.isEditable).toBe(false)
    expect(readOnly.queryByRole('toolbar')).toBeNull()
  })

  it('offers a restored draft with an undo inside the notice', async () => {
    storage.setItem('post-1', JSON.stringify({ content: 'Hello edited', base: 'Hello' }))
    const ref = React.createRef<EditorHandle>()
    const { container } = render(
      <ToolbarEditor ref={ref} defaultValue="Hello" draftKey="post-1" onSave={vi.fn()} />
    )
    await tiptap(container)
    const notice = await waitFor(() => {
      const element = container.querySelector<HTMLElement>('[data-slot="editor-notice"]')
      expect(element).not.toBeNull()
      return element!
    })
    expect(notice.textContent).toContain('Restored your unsaved changes.')
    expect(ref.current!.getMarkdown()).toBe('Hello edited')

    fireEvent.click(within(notice).getByRole('button', { name: 'Undo' }))
    expect(container.querySelector('[data-slot="editor-notice"]')).toBeNull()
    expect(ref.current!.getMarkdown()).toBe('Hello')
    expect(storage.getItem('post-1')).toBeNull()
  })
})

describe('MarkdownEditor template', () => {
  it('renders without a toolbar and labels the editable area', async () => {
    const { container, queryByRole } = render(
      <MarkdownEditor defaultValue="# Title" aria-label="Body" />
    )
    const editor = await tiptap(container)
    expect(queryByRole('toolbar')).toBeNull()
    expect(editor.view.dom.getAttribute('aria-label')).toBe('Body')
    expect(editor.view.dom.getAttribute('role')).toBe('textbox')
    expect(container.querySelector('[data-slot="editor"] h1')?.textContent).toBe('Title')
  })

  it('autosaves typed markdown and reports the save status', async () => {
    const statuses: EditorSaveStatus[] = []
    const onSave = vi.fn(() => Promise.resolve())
    const onChange = vi.fn()
    const { container } = render(
      <MarkdownEditor
        defaultValue="Draft"
        onChange={onChange}
        onSave={onSave}
        saveDelay={10}
        onSaveStatusChange={(status) => statuses.push(status)}
      />
    )
    const editor = await tiptap(container)
    expect(onSave).not.toHaveBeenCalled()

    typeAtEnd(editor, ' ready')
    expect(onChange).toHaveBeenLastCalledWith('Draft ready')
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('Draft ready'))
    await waitFor(() => expect(statuses.at(-1)).toBe('saved'))
    expect(statuses).toEqual(['dirty', 'saving', 'saved'])
  })

  it('saves pending input through the ref and keeps a draft until then', async () => {
    const ref = React.createRef<EditorHandle>()
    const onSave = vi.fn()
    const { container } = render(
      <MarkdownEditor
        ref={ref}
        defaultValue="Hi"
        draftKey="note"
        onSave={onSave}
        saveDelay={60_000}
      />
    )
    const editor = await tiptap(container)
    typeAtEnd(editor, ' there')
    expect(JSON.parse(storage.getItem('note')!)).toEqual({ content: 'Hi there', base: 'Hi' })

    await act(() => ref.current!.save())
    expect(onSave).toHaveBeenCalledWith('Hi there')
    expect(storage.getItem('note')).toBeNull()
  })
})
