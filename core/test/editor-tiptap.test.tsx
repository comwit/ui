import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { Editor } from '@tiptap/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseImageFrag } from '../src/editor'
import {
  applyMarkdown,
  createMarkdownExtensions,
  useTiptapMarkdownEditor,
} from '../src/editor/tiptap'

function headless(markdown: string) {
  return new Editor({
    extensions: createMarkdownExtensions(),
    content: markdown,
    contentType: 'markdown',
  })
}

function roundTrip(markdown: string) {
  const editor = headless(markdown)
  const out = editor.getMarkdown()
  editor.destroy()
  return out
}

afterEach(() => cleanup())

describe('markdown round trip', () => {
  // Written the way the serializer writes it, so parse → serialize must return it unchanged.
  const canonical = [
    '# Heading 1\n\n## Heading 2\n\n### Heading 3',
    'Some **bold**, *italic*, ~~strike~~ and `code`.',
    '- one\n- two\n  - nested',
    '1. one\n2. two',
    '3. starts at three\n4. four',
    '- [ ] todo\n- [x] done\n  - [ ] nested task',
    '> quote line\n> second line',
    '> - list in a quote\n> - second',
    '```ts\nconst a = 1\n```',
    '[link](https://example.com "title") and [plain](https://example.com/a_b)',
    '![](https://cdn.test/a.png#1200x800;srcset=440x293@https%3A%2F%2Fcdn.test%2F440.webp,880x587@https%3A%2F%2Fcdn.test%2F880.webp "Caption")',
    '[report.pdf](https://cdn.test/report.pdf "cw-file:application/pdf:52133")',
    '---',
    'line one  \nline two',
    '> [!NOTE]\n> Useful **information**.',
    '> [!WARNING]\n>\n> - one\n> - two',
    '> [!TIP]',
    '<details>\n<summary>Release notes &amp; fixes</summary>\n\nHidden **content**\n\n- a\n- b\n\n</details>',
    '<details>\n<summary>Outer</summary>\n\n<details>\n<summary>Inner</summary>\n\nDeep\n\n</details>\n\n</details>\n\nafter',
    'before\n\n<details>\n<summary>With code</summary>\n\n```html\n</details>\n```\n\n</details>',
  ]
  it.each(canonical)('keeps %j', (markdown) => {
    expect(roundTrip(markdown)).toBe(markdown)
  })

  it('keeps the image size fragment readable after a round trip', () => {
    const out = roundTrip('![](https://cdn.test/a.png#1200x800w672 "Caption")')
    const src = /!\[\]\((\S+) "Caption"\)/.exec(out)?.[1]
    expect(parseImageFrag(src!)).toMatchObject({
      src: 'https://cdn.test/a.png',
      naturalWidth: 1200,
      width: 672,
    })
  })

  it('keeps tables, padding the cells and surrounding them with blank lines', () => {
    const out = roundTrip('| a | b |\n| :- | -: |\n| **1** | `2` |')
    expect(out.trim()).toBe('| a     | b   |\n| :----- | ---: |\n| **1** | `2` |')
    expect(roundTrip(out)).toBe(out)
  })

  // Equivalent markdown that comes back in the serializer's own spelling.
  const normalized: [string, string][] = [
    ['* star\n+ plus', '- star\n\n- plus'],
    ['_it_ and __bo__', '*it* and **bo**'],
    ['Setext\n===', '# Setext'],
    ['1) paren', '1. paren'],
    ['***', '---'],
    ['a\\\nb', 'a  \nb'],
    ['- a\n\n- b', '- a\n- b'],
    ['snake_case', 'snake\\_case'],
    ['<https://auto.link>', '[https://auto.link](https://auto.link)'],
  ]
  it.each(normalized)('normalizes %j to %j', (input, output) => {
    expect(roundTrip(input)).toBe(output)
  })

  it('reads callouts and toggles as blocks', () => {
    const editor = headless(
      '> [!caution]\n> Careful.\n\n<details open>\n<summary>A &lt;b&gt; title</summary>\n\nBody\n\n</details>'
    )
    const [callout, toggle] = editor.getJSON().content!
    expect(callout).toMatchObject({ type: 'callout', attrs: { kind: 'caution' } })
    expect(toggle).toMatchObject({ type: 'toggle', attrs: { open: false } })
    expect(toggle!.content![0]).toEqual({
      type: 'toggleSummary',
      content: [{ type: 'text', text: 'A <b> title' }],
    })
    expect(editor.getMarkdown()).toBe(
      '> [!CAUTION]\n> Careful.\n\n<details>\n<summary>A &lt;b&gt; title</summary>\n\nBody\n\n</details>'
    )
    editor.destroy()
  })

  it('keeps a quote that only starts with marker text as a quote', () => {
    const editor = headless('> \\[!NOTE\\] is not a callout')
    expect(editor.getJSON().content![0]!.type).toBe('blockquote')
    expect(editor.getMarkdown()).toBe('> \\[!NOTE\\] is not a callout')
    editor.destroy()
  })

  it('drops raw HTML tags but keeps their text', () => {
    expect(roundTrip('<div>raw html</div>')).toBe('raw html')
  })

  it('shortens a longer code fence even when the code contains a fence (lossy)', () => {
    expect(roundTrip('````\n```inner\n````')).toBe('```\n```inner\n```')
  })
})

describe('applyMarkdown', () => {
  it('replaces only the changed range, keeps the cursor and adds no undo step', () => {
    const editor = headless('first paragraph\n\nsecond paragraph')
    editor.commands.setTextSelection(3)
    editor.commands.insertContent('X')
    const before = editor.state.selection.from
    applyMarkdown(editor, 'fiXrst paragraph\n\nsecond paragraph changed')
    expect(editor.getMarkdown()).toBe('fiXrst paragraph\n\nsecond paragraph changed')
    expect(editor.state.selection.from).toBe(before)
    editor.commands.undo()
    // Undo removes the typed X only; the external change stays.
    expect(editor.getMarkdown()).toBe('first paragraph\n\nsecond paragraph changed')
    editor.destroy()
  })

  it('handles an empty document', () => {
    const editor = headless('text')
    applyMarkdown(editor, '')
    expect(editor.getMarkdown()).toBe('')
    editor.destroy()
  })
})

describe('useTiptapMarkdownEditor', () => {
  async function mount(options: Parameters<typeof useTiptapMarkdownEditor>[0]) {
    const hook = renderHook(() => useTiptapMarkdownEditor(options))
    await waitFor(() => expect(hook.result.current.editor).not.toBeNull())
    return hook
  }

  it('reports user edits but not mount-time parsing or external values', async () => {
    const onChange = vi.fn()
    const onSave = vi.fn()
    const hook = await mount({ defaultValue: '* item', onChange, onSave, saveDelay: 10_000 })
    const editor = hook.result.current.editor!
    expect(onChange).not.toHaveBeenCalled()
    expect(hook.result.current.status).toBe('saved')

    act(() => {
      // After "ite": the list, item and paragraph open at 0, 1 and 2, so the text starts at 3.
      editor.commands.setTextSelection(6)
      editor.commands.insertContent('!')
    })
    // The bullet comes back as "-" (normalized); the trailing empty paragraph is not serialized.
    expect(onChange).toHaveBeenLastCalledWith('- ite!m')
    expect(hook.result.current.status).toBe('dirty')

    act(() => applyMarkdown(editor, '- external'))
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('exposes the handle and the contenteditable attributes', async () => {
    const onSave = vi.fn()
    const hook = await mount({
      defaultValue: '**hi**',
      onSave,
      attributes: { 'aria-label': 'Body' },
    })
    const { handle, editor } = hook.result.current
    expect(handle.getMarkdown()).toBe('**hi**')
    expect(handle.getHTML()).toBe('<p><strong>hi</strong></p>')
    expect(editor!.view.dom.getAttribute('aria-label')).toBe('Body')
    expect(editor!.view.dom.getAttribute('role')).toBe('textbox')
    expect(editor!.view.dom.className).not.toMatch(/prose/)
    await act(() => handle.save())
    expect(onSave).not.toHaveBeenCalled()
  })

  it('does not report toggling editable as input', async () => {
    const onChange = vi.fn()
    let editable = true
    const hook = renderHook(() =>
      useTiptapMarkdownEditor({ defaultValue: 'a', onChange, editable })
    )
    await waitFor(() => expect(hook.result.current.editor).not.toBeNull())
    editable = false
    hook.rerender()
    expect(hook.result.current.editor!.isEditable).toBe(false)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('uploads images behind a placeholder and inserts the fragment URL', async () => {
    let finish!: (url: string) => void
    const onImageUpload = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)))
    const onChange = vi.fn()
    const hook = await mount({ defaultValue: 'text', onImageUpload, onChange })
    const file = new File(['x'], 'a.png', { type: 'image/png' })

    act(() =>
      hook.result.current.uploadImages([file, new File(['x'], 'a.txt', { type: 'text/plain' })])
    )
    await waitFor(() => expect(onImageUpload).toHaveBeenCalledTimes(1))
    expect(hook.result.current.uploadingImages).toBe(1)
    expect(hook.result.current.editor!.getMarkdown()).toBe('text')
    expect(
      hook.result.current.editor!.view.dom.querySelector('[data-slot="editor-image-upload"]')
    ).not.toBeNull()

    await act(async () => finish('https://cdn.test/a.png#300x200'))
    await waitFor(() => expect(hook.result.current.uploadingImages).toBe(0))
    expect(hook.result.current.editor!.getMarkdown()).toContain(
      '![](https://cdn.test/a.png#300x200)'
    )
    expect(
      hook.result.current.editor!.view.dom.querySelector('[data-slot="editor-image-upload"]')
    ).toBeNull()
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('removes the placeholder and reports a failed upload', async () => {
    const error = new Error('denied')
    const onImageUpload = vi.fn().mockRejectedValue(error)
    const onImageUploadError = vi.fn()
    const onChange = vi.fn()
    const hook = await mount({ defaultValue: 'text', onImageUpload, onImageUploadError, onChange })
    const file = new File(['x'], 'a.png', { type: 'image/png' })

    act(() => hook.result.current.uploadImages([file]))
    await waitFor(() => expect(onImageUploadError).toHaveBeenCalledWith(error, file))
    await waitFor(() => expect(hook.result.current.uploadingImages).toBe(0))
    expect(
      hook.result.current.editor!.view.dom.querySelector('[data-slot="editor-image-upload"]')
    ).toBeNull()
    expect(hook.result.current.editor!.getMarkdown()).toBe('text')
    expect(onChange).not.toHaveBeenCalled()
  })
})
