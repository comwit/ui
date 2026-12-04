import * as React from 'react'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import type { Crepe } from '@milkdown/crepe'
import { editorViewCtx } from '@milkdown/kit/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { EditorHandle } from '../src/editor'
// Template source: its `@comwit/ui/editor/block` import needs the alias to core source in vitest.config.ts.
import { BlockEditor } from '../../templates/src/components/ui/block-editor'

const engines = vi.hoisted(() => new Map<HTMLElement, Crepe>())
vi.mock('../src/editor/block/engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/editor/block/engine')>()
  return {
    ...actual,
    createBlockEngine: (options: Parameters<typeof actual.createBlockEngine>[0]) => {
      const crepe = actual.createBlockEngine(options)
      engines.set(options.root, crepe)
      return crepe
    },
  }
})

afterEach(() => cleanup())

describe('BlockEditor template', () => {
  it('mounts in the shared frame and inserts a mention from its menu', async () => {
    const ref = React.createRef<EditorHandle>()
    const onChange = vi.fn()
    const { container, getByRole, getAllByRole } = render(
      <BlockEditor
        ref={ref}
        defaultValue="Hi"
        aria-label="Body"
        onChange={onChange}
        mentions={[
          { key: 'a', label: 'Alice', href: '/u/alice', kind: 'user' },
          { key: 't', label: 'Launch', href: '/t/1', kind: 'task', description: 'Due Friday' },
        ]}
      />
    )
    const root = container.querySelector<HTMLElement>('[data-slot="block-editor"]')!
    expect(root.closest('[data-slot="editor"]')).not.toBeNull()
    expect(root.hasAttribute('data-block-handle')).toBe(true)
    await waitFor(() => expect(root.querySelector('.ProseMirror')).not.toBeNull())
    const editable = root.querySelector('.ProseMirror')!
    expect(editable.getAttribute('aria-label')).toBe('Body')
    await waitFor(() => expect(ref.current?.getMarkdown()).toBe('Hi'))

    const view = engines.get(root)!.editor.action((ctx) => ctx.get(editorViewCtx))
    act(() => {
      editable.dispatchEvent(new Event('beforeinput', { bubbles: true }))
      const tr = view.state.tr.insertText(' @', 3)
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, 5)))
      editable.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const listbox = await waitFor(() => getByRole('listbox'))
    expect(listbox.getAttribute('aria-label')).toBe('Mention')
    const options = getAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual([
      '@AlicePerson',
      '@LaunchDue Friday',
    ])
    expect(options[0]!.getAttribute('aria-selected')).toBe('true')

    fireEvent.mouseEnter(options[1]!)
    expect(getAllByRole('option')[1]!.getAttribute('aria-selected')).toBe('true')
    fireEvent.click(getAllByRole('option')[1]!)
    expect(onChange).toHaveBeenLastCalledWith('Hi [@Launch](/t/1 "Due Friday") ')
  })

  it('hides the block handle room when the slash menu is off', async () => {
    const { container } = render(<BlockEditor defaultValue="" features={{ slashMenu: false }} />)
    const root = container.querySelector<HTMLElement>('[data-slot="block-editor"]')!
    await waitFor(() => expect(root.querySelector('.ProseMirror')).not.toBeNull())
    expect(root.hasAttribute('data-block-handle')).toBe(false)
    expect(root.querySelector('.milkdown-block-handle')).toBeNull()
  })
})
