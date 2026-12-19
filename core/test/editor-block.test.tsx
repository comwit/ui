import * as React from 'react'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import type { Crepe } from '@milkdown/crepe'
import { codeBlockConfig } from '@milkdown/kit/component/code-block'
import { editorViewCtx } from '@milkdown/kit/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { undo } from '@milkdown/kit/prose/history'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { EditorHandle } from '../src/editor'
import { filterMentionOptions, findMentionMatch, useBlockEditor } from '../src/editor/block'
import type {
  BlockEditorController,
  BlockEditorLabels,
  MentionOption,
  SlashItem,
  UseBlockEditorOptions,
} from '../src/editor/block'
import { lightCodeTheme } from '../src/editor/block/code-theme'
import { buildSlashMenu, createBlockEngine, resolveFeatures } from '../src/editor/block/engine'
import { createBlockRuntime } from '../src/editor/block/runtime'

// Every engine the hook creates, by root element, so tests can drive the document like the user would.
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

const labels: BlockEditorLabels = {
  slash: {
    textGroup: 'Text',
    listGroup: 'List',
    advancedGroup: 'Advanced',
    text: 'Text',
    heading1: 'Heading 1',
    heading2: 'Heading 2',
    heading3: 'Heading 3',
    heading4: 'Heading 4',
    heading5: 'Heading 5',
    heading6: 'Heading 6',
    quote: 'Quote',
    divider: 'Divider',
    bulletList: 'Bullet list',
    orderedList: 'Numbered list',
    taskList: 'Checklist',
    codeBlock: 'Code',
    table: 'Table',
    math: 'Math',
    image: 'Image',
    file: 'File',
    callout: 'Callout',
    toggle: 'Toggle',
  },
  toolbar: {
    bold: 'Bold',
    italic: 'Italic',
    strike: 'Strike',
    code: 'Code',
    link: 'Link',
    math: 'Math',
  },
  linkPlaceholder: 'Paste a link',
  codeBlock: {
    searchLanguage: 'Search',
    noResult: 'None',
    copy: 'Copy',
    edit: 'Edit',
    hide: 'Hide',
  },
  image: { caption: 'Caption', resize: 'Resize', onlyImages: 'Images only' },
  toggle: { summary: 'Toggle', toggle: 'Open or close' },
  attachment: {
    file: 'File',
    retry: 'Retry',
    remove: 'Remove',
    cancel: 'Cancel',
    uploadFailed: 'Upload failed',
    typeNotAllowed: 'Type not allowed',
    tooLarge: (max) => `Too large (max ${max})`,
  },
}

afterEach(() => cleanup())

// ── Markdown round trip through the engine ─────────────────────────────────

async function engine(markdown: string, options: { darkCode?: boolean } = {}) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const crepe = createBlockEngine({
    ...options,
    root,
    defaultValue: markdown,
    runtime: createBlockRuntime({ labels: () => labels }),
    features: resolveFeatures(),
    labels,
    placeholder: '',
    editable: true,
    attributes: {},
    slashItems: () => undefined,
  })
  await crepe.create()
  const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx))
  return {
    crepe,
    view,
    markdown: () => crepe.getMarkdown().replace(/^\n+|\n+$/g, ''),
    nodeNames: () => {
      const names: string[] = []
      view.state.doc.forEach((node) => names.push(node.type.name))
      return names
    },
    destroy: async () => {
      await crepe.destroy()
      root.remove()
    },
  }
}

describe('block markdown round trip', () => {
  const canonical = [
    '![](https://cdn.test/a.png#1200x800w672 "Caption")',
    '![](https://cdn.test/a.png#1200x800;srcset=440x293@https%3A%2F%2Fcdn.test%2F440.webp,880x587@https%3A%2F%2Fcdn.test%2F880.webp)',
    '![](https://cdn.test/a.png#w320)',
    '[report.pdf](https://cdn.test/report.pdf "cw-file:application/pdf:52133")',
    '[notes.hwp](https://cdn.test/notes.hwp "cw-file::0")',
  ]
  it.each(canonical)('keeps %j as a block', async (markdown) => {
    const e = await engine(markdown)
    expect(e.nodeNames()).toEqual([markdown.startsWith('!') ? 'cw-image' : 'cw-file'])
    expect(e.markdown()).toBe(markdown)
    await e.destroy()
  })

  it('reads image fragments into attributes', async () => {
    const e = await engine('![](https://cdn.test/a.png#1200x800w672 "Caption")')
    expect(e.view.state.doc.firstChild!.attrs).toMatchObject({
      src: 'https://cdn.test/a.png',
      caption: 'Caption',
      width: 672,
      naturalWidth: 1200,
      naturalHeight: 800,
    })
    await e.destroy()
  })

  it('reads file titles into attributes', async () => {
    const e = await engine('[report.pdf](https://cdn.test/r.pdf "cw-file:application/pdf:52133")')
    expect(e.view.state.doc.firstChild!.attrs).toMatchObject({
      src: 'https://cdn.test/r.pdf',
      name: 'report.pdf',
      mime: 'application/pdf',
      size: 52133,
    })
    await e.destroy()
  })

  it('converts a legacy ratio alt into a px width', async () => {
    const e = await engine('![0.5](https://cdn.test/a.png#1200x800)')
    expect(e.markdown()).toBe('![](https://cdn.test/a.png#1200x800w600)')
    await e.destroy()
  })

  it('leaves images with a descriptive alt, inline images and ordinary links alone', async () => {
    const source = [
      '![Architecture diagram](https://cdn.test/a.png)',
      'Text with ![](https://cdn.test/inline.png) inside',
      '[a link](https://example.com "plain title")',
    ].join('\n\n')
    const e = await engine(source)
    expect(e.nodeNames()).toEqual(['paragraph', 'paragraph', 'paragraph'])
    expect(e.markdown()).toBe(source)
    await e.destroy()
  })

  it('omits blocks that are still uploading', async () => {
    const e = await engine('before')
    const type = e.view.state.schema.nodes['cw-image']!
    e.view.dispatch(
      e.view.state.tr.insert(e.view.state.doc.content.size, type.create({ uploadKey: 'k' }))
    )
    expect(e.markdown()).toBe('before')
    await e.destroy()
  })
})

describe('callout and toggle round trip', () => {
  const canonical: [string, string[]][] = [
    ['> [!NOTE]\n> Useful **information**.', ['blockquote']],
    ['> [!WARNING]\n>\n> * one\n> * two', ['blockquote']],
    ['> [!TIP]', ['blockquote']],
    ['> \\[!NOTE] is not a callout', ['blockquote']],
    [
      '<details>\n<summary>Release notes &amp; fixes</summary>\n\nHidden **content**\n\n* a\n* b\n\n</details>',
      ['toggle'],
    ],
    [
      '<details>\n<summary>Outer</summary>\n\n<details>\n<summary>Inner</summary>\n\nDeep\n\n</details>\n\n</details>\n\nafter',
      ['toggle', 'paragraph'],
    ],
  ]
  it.each(canonical)('keeps %j', async (markdown, names) => {
    const e = await engine(markdown)
    expect(e.nodeNames()).toEqual(names)
    expect(e.markdown()).toBe(markdown)
    await e.destroy()
  })

  it('reads the callout kind and leaves an escaped marker as text', async () => {
    const callout = await engine('> [!caution]\n> Careful.')
    expect(callout.view.state.doc.firstChild!.attrs.kind).toBe('caution')
    expect(callout.view.state.doc.textContent).toBe('Careful.')
    expect(callout.markdown()).toBe('> [!CAUTION]\n> Careful.')
    await callout.destroy()

    const quote = await engine('> \\[!NOTE] is not a callout')
    expect(quote.view.state.doc.firstChild!.attrs.kind).toBeNull()
    await quote.destroy()
  })

  it('reads a toggle closed, with its summary as plain text, and normalizes `open`', async () => {
    const e = await engine('<details open>\n<summary>A &lt;b&gt; title</summary>\n\nBody\n\n</details>')
    const toggle = e.view.state.doc.firstChild!
    expect(toggle.attrs.open).toBe(false)
    expect(toggle.firstChild!.textContent).toBe('A <b> title')
    expect(e.markdown()).toBe('<details>\n<summary>A &lt;b&gt; title</summary>\n\nBody\n\n</details>')
    await e.destroy()
  })

  it('leaves other details markup as raw HTML', async () => {
    const markdown = '<details class="x">\n<summary>Styled</summary>\n\nBody\n\n</details>'
    const e = await engine(markdown)
    expect(e.nodeNames()).not.toContain('toggle')
    expect(e.markdown()).toBe(markdown)
    await e.destroy()
  })
})

describe('code block theme', () => {
  const extensions = (e: Awaited<ReturnType<typeof engine>>) =>
    e.crepe.editor.action((ctx) => ctx.get(codeBlockConfig.key).extensions)

  it('highlights with the kit token theme on a light page', async () => {
    const e = await engine('```ts\nconst a = 1\n```')
    expect(extensions(e)).toContain(lightCodeTheme)
    await e.destroy()
  })

  it("keeps the engine's dark theme on a dark page", async () => {
    const e = await engine('```ts\nconst a = 1\n```', { darkCode: true })
    expect(extensions(e)).not.toContain(lightCodeTheme)
    await e.destroy()
  })
})

// ── Slash menu ─────────────────────────────────────────────────────────────

type Group = {
  key: string
  label: string
  items: { key: string; label: string; icon: string; onRun?: () => void }[]
}

function fakeBuilder(groups: Group[]) {
  let current = groups
  const instance = (group: Group) => {
    const api = {
      group,
      addItem: (key: string, item: Omit<Group['items'][number], 'key'>) => {
        group.items.push({ ...item, key })
        return api
      },
      clear: () => api,
    }
    return api
  }
  return {
    build: () => current,
    clear: () => {
      current = []
    },
    addGroup: (key: string, label: string) => {
      const group: Group = { key, label, items: [] }
      current.push(group)
      return instance(group)
    },
    getGroup: (key: string) => instance(current.find((group) => group.key === key)!),
  }
}

function slashOptions(overrides: Partial<Parameters<typeof buildSlashMenu>[1]> = {}) {
  return {
    root: document.createElement('div'),
    defaultValue: '',
    runtime: createBlockRuntime({
      labels: () => labels,
      imageUpload: () => async () => 'x',
      fileUpload: () => async () => 'x',
    }),
    features: resolveFeatures(),
    labels,
    placeholder: '',
    editable: true,
    attributes: {},
    slashItems: () => undefined,
    ...overrides,
  }
}

describe('slash menu', () => {
  const defaults = (): Group[] => [
    {
      key: 'text',
      label: 'Text',
      items: [{ key: 'h1', label: 'Heading 1', icon: '<svg/>', onRun: vi.fn() }],
    },
    { key: 'advanced', label: 'Advanced', items: [{ key: 'code', label: 'Code', icon: '<svg/>' }] },
  ]

  it('adds image and file items to the advanced group when uploads are set', () => {
    const builder = fakeBuilder(defaults())
    buildSlashMenu(builder as never, slashOptions())
    expect(builder.build().map((g) => [g.key, g.items.map((i) => i.key)])).toEqual([
      ['text', ['h1']],
      ['advanced', ['code', 'image', 'file']],
    ])
  })

  it('places callout after quote and toggle after the checklist', () => {
    const builder = fakeBuilder([
      {
        key: 'text',
        label: 'Text',
        items: [
          { key: 'quote', label: 'Quote', icon: '<svg/>' },
          { key: 'divider', label: 'Divider', icon: '<svg/>' },
        ],
      },
      { key: 'list', label: 'List', items: [{ key: 'task-list', label: 'Checklist', icon: '<svg/>' }] },
    ])
    buildSlashMenu(
      builder as never,
      slashOptions({ runtime: createBlockRuntime({ labels: () => labels }) })
    )
    expect(builder.build().map((g) => [g.key, g.items.map((i) => i.key)])).toEqual([
      ['text', ['quote', 'callout', 'divider']],
      ['list', ['task-list', 'toggle']],
    ])
  })

  it('hides the upload items without the upload callbacks', () => {
    const builder = fakeBuilder(defaults())
    buildSlashMenu(
      builder as never,
      slashOptions({ runtime: createBlockRuntime({ labels: () => labels }) })
    )
    expect(builder.build()[1]!.items.map((i) => i.key)).toEqual(['code'])
  })

  it('lets slashItems filter, reorder and add items, keeping built-in actions', () => {
    const original = defaults()
    const h1Run = original[0]!.items[0]!.onRun
    const builder = fakeBuilder(original)
    const onSelect = vi.fn()
    buildSlashMenu(
      builder as never,
      slashOptions({
        slashItems: () => (items: SlashItem[]) => [
          {
            key: 'today',
            group: 'custom',
            groupLabel: 'Custom',
            label: 'Today',
            icon: '',
            onSelect,
          },
          ...items.filter((item) => item.key !== 'file').reverse(),
        ],
      })
    )
    const built = builder.build()
    expect(built.map((g) => [g.key, g.items.map((i) => i.key)])).toEqual([
      ['custom', ['today']],
      ['advanced', ['image', 'code']],
      ['text', ['h1']],
    ])
    expect(built[2]!.items[0]!.onRun).toBe(h1Run)
    expect(typeof built[0]!.items[0]!.onRun).toBe('function')
  })
})

// ── Mentions (pure) ────────────────────────────────────────────────────────

describe('mention matching', () => {
  it('finds an open @query and closes at whitespace', () => {
    expect(findMentionMatch('hi @al', 6)).toEqual({ from: 3, to: 6, query: 'al' })
    expect(findMentionMatch('(@', 2)).toEqual({ from: 1, to: 2, query: '' })
    expect(findMentionMatch('mail@host', 9)).toBeNull()
    expect(findMentionMatch('@al done', 8)).toBeNull()
  })

  it('ranks label prefix matches first', () => {
    const options = [
      { key: '1', label: 'Sally', href: '/1' },
      { key: '2', label: 'Alice', href: '/2' },
      { key: '3', label: 'Bob', href: '/3', description: 'pals' },
    ]
    expect(filterMentionOptions(options, 'al').map((o) => o.key)).toEqual(['2', '1', '3'])
  })
})

// ── Hook ───────────────────────────────────────────────────────────────────

type Props = Partial<UseBlockEditorOptions>

function mountEditor(props: Props) {
  const controller: { current: BlockEditorController | null } = { current: null }
  const handleRef = React.createRef<EditorHandle>()
  function Editor(p: Props) {
    const editor = useBlockEditor({ labels, ...p })
    controller.current = editor
    React.useImperativeHandle(handleRef, () => editor.handle, [editor.handle])
    return <div ref={editor.rootRef} />
  }
  const result = render(<Editor {...props} />)
  const root = () => result.container.firstElementChild as HTMLElement
  const view = (): EditorView => engines.get(root())!.editor.action((ctx) => ctx.get(editorViewCtx))
  return {
    controller: () => controller.current!,
    handle: () => handleRef.current!,
    root,
    view,
    rerender: (next: Props) => result.rerender(<Editor {...next} />),
    ready: () => waitFor(() => expect(controller.current?.ready).toBe(true)),
  }
}

/** Types text at the end of the first paragraph the way the user would: an input event, then the change. */
function typeAtEnd(view: EditorView, root: HTMLElement, text: string) {
  root.querySelector('.ProseMirror')!.dispatchEvent(new Event('beforeinput', { bubbles: true }))
  const end = view.state.doc.firstChild!.nodeSize - 1
  const tr = view.state.tr.insertText(text, end)
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + text.length)))
}

function pasteFiles(root: HTMLElement, files: File[]) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { files, getData: () => '', types: [] } })
  root.querySelector('.ProseMirror')!.dispatchEvent(event)
  return event
}

describe('useBlockEditor', () => {
  it('mounts with the markdown and reports nothing until the user types', async () => {
    const onChange = vi.fn()
    const onSave = vi.fn()
    const e = mountEditor({ defaultValue: '# Title\n\nBody', onChange, onSave, saveDelay: 10_000 })
    await e.ready()
    expect(e.handle().getMarkdown()).toBe('# Title\n\nBody')
    expect(e.view().dom.getAttribute('role')).toBe('textbox')

    // A change without any user interaction (an engine normalization) is not input.
    act(() => e.view().dispatch(e.view().state.tr.insertText('!', 3)))
    expect(onChange).not.toHaveBeenCalled()
    expect(e.controller().status).toBe('saved')

    act(() => typeAtEnd(e.view(), e.root(), ' more'))
    expect(onChange).toHaveBeenLastCalledWith('# Ti!tle more\n\nBody')
    expect(e.controller().status).toBe('dirty')
  })

  it('applies an external value without reporting it or adding an undo step', async () => {
    const onChange = vi.fn()
    const e = mountEditor({ defaultValue: 'first\n\nsecond', onChange })
    await e.ready()
    act(() => typeAtEnd(e.view(), e.root(), 'X'))
    expect(onChange).toHaveBeenCalledTimes(1)

    e.rerender({ defaultValue: 'first\n\nsecond', onChange, value: 'firstX\n\nsecond changed' })
    await waitFor(() => expect(e.handle().getMarkdown()).toBe('firstX\n\nsecond changed'))
    expect(onChange).toHaveBeenCalledTimes(1)

    act(() => {
      undo(e.view().state, e.view().dispatch)
    })
    // Undo removes the typed X only; the external change stays.
    expect(e.handle().getMarkdown()).toBe('first\n\nsecond changed')
  })

  it('uploads a pasted image behind a skeleton and stores the fragment URL', async () => {
    let finish!: (url: string) => void
    const onImageUpload = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)))
    const onChange = vi.fn()
    const e = mountEditor({ defaultValue: 'text', onImageUpload, onChange, imageMaxWidth: 600 })
    await e.ready()

    const event = pasteFiles(e.root(), [new File(['x'], 'a.png', { type: 'image/png' })])
    expect(event.defaultPrevented).toBe(true)
    await waitFor(() => expect(onImageUpload).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(e.controller().uploading).toBe(1))
    expect(e.root().querySelector('[data-slot="editor-image-skeleton"]')).not.toBeNull()
    expect(e.handle().getMarkdown()).toBe('text')

    await act(async () => finish('https://cdn.test/a.png#1200x800'))
    await waitFor(() => expect(e.controller().uploading).toBe(0))
    // Display width defaults to the intrinsic width capped by imageMaxWidth.
    expect(e.handle().getMarkdown()).toContain('![](https://cdn.test/a.png#1200x800w600)')
    expect(onChange).toHaveBeenLastCalledWith(e.handle().getMarkdown())
    const img = e.root().querySelector<HTMLImageElement>('[data-slot="editor-image-img"]')
    expect(img?.getAttribute('src')).toBe('https://cdn.test/a.png')
    expect(e.handle().getHTML()).toContain('<img src="https://cdn.test/a.png"')
  })

  it('keeps a failed upload as an error block with retry and remove', async () => {
    const error = new Error('Network down')
    const onImageUpload = vi
      .fn<(file: File) => Promise<string>>()
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce('https://cdn.test/b.png')
    const onImageUploadError = vi.fn()
    const e = mountEditor({ defaultValue: 'text', onImageUpload, onImageUploadError })
    await e.ready()
    const file = new File(['x'], 'b.png', { type: 'image/png' })
    pasteFiles(e.root(), [file])

    await waitFor(() => expect(onImageUploadError).toHaveBeenCalledWith(error, file))
    await waitFor(() =>
      expect(e.root().querySelector('[data-slot="editor-image-error-text"]')?.textContent).toBe(
        'Network down'
      )
    )
    const retry = [...e.root().querySelectorAll('button')].find((b) => b.textContent === 'Retry')!
    act(() => retry.click())
    await waitFor(() => expect(e.handle().getMarkdown()).toContain('![](https://cdn.test/b.png)'))
  })

  it('validates attachments and uploads files as cards', async () => {
    const onFileUpload = vi.fn(async () => 'https://cdn.test/report.pdf')
    const e = mountEditor({
      defaultValue: 'text',
      onFileUpload,
      attachment: { maxBytes: 4, allowedExtensions: ['pdf'] },
    })
    await e.ready()
    pasteFiles(e.root(), [
      new File(['x'], 'tool.exe', { type: 'application/x-msdownload' }),
      new File(['12345'], 'big.pdf', { type: 'application/pdf' }),
      new File(['12'], 'report.pdf', { type: 'application/pdf' }),
    ])
    await waitFor(() =>
      expect(e.handle().getMarkdown()).toContain(
        '[report.pdf](https://cdn.test/report.pdf "cw-file:application/pdf:2")'
      )
    )
    expect(onFileUpload).toHaveBeenCalledTimes(1)
    const errors = [...e.root().querySelectorAll('[data-slot="editor-file-error"]')].map(
      (el) => el.textContent
    )
    expect(errors).toEqual(['Type not allowed', 'Too large (max 4 B)'])
    expect(e.root().querySelector('[data-slot="editor-file-card"]')?.getAttribute('href')).toBe(
      'https://cdn.test/report.pdf'
    )
  })

  it('does not take pasted files it cannot upload', async () => {
    const e = mountEditor({ defaultValue: 'text' })
    await e.ready()
    const event = pasteFiles(e.root(), [new File(['x'], 'a.png', { type: 'image/png' })])
    expect(event.defaultPrevented).toBe(false)
    // The engine handles the paste itself on a timer; let it finish before unmounting.
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)))
    expect(e.handle().getMarkdown()).toBe('text')
  })

  it('keeps editors on one page apart', async () => {
    let finishA!: (url: string) => void
    const a = mountEditor({
      defaultValue: 'a',
      onImageUpload: () => new Promise<string>((resolve) => (finishA = resolve)),
    })
    const b = mountEditor({
      defaultValue: 'b',
      onImageUpload: async () => 'https://cdn.test/b.png',
    })
    await a.ready()
    await b.ready()
    pasteFiles(a.root(), [new File(['x'], 'a.png', { type: 'image/png' })])
    pasteFiles(b.root(), [new File(['x'], 'b.png', { type: 'image/png' })])
    await waitFor(() => expect(b.handle().getMarkdown()).toContain('b.png'))
    expect(a.controller().uploading).toBe(1)
    expect(b.controller().uploading).toBe(0)
    await act(async () => finishA('https://cdn.test/a.png'))
    await waitFor(() => expect(a.handle().getMarkdown()).toContain('a.png'))
    expect(b.handle().getMarkdown()).not.toContain('a.png')
  })

  it('opens the mention menu on @ and inserts a link', async () => {
    const onChange = vi.fn()
    const mentions: MentionOption[] = [
      { key: 'b', label: 'Bob', href: '/u/bob' },
      { key: 'a', label: 'Alice', href: '/u/alice', description: 'Designer' },
      { key: 'l', label: 'Alan', href: '/u/alan' },
    ]
    const e = mountEditor({ defaultValue: 'Hi', mentions, onChange })
    await e.ready()
    const editable = e.root().querySelector('.ProseMirror')!
    act(() => {
      typeAtEnd(e.view(), e.root(), ' @al')
      editable.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await waitFor(() =>
      expect(e.controller().mention?.options.map((o) => o.key)).toEqual(['a', 'l'])
    )

    act(() => {
      editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
      editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
      editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(e.controller().mention).toBeNull()
    // The mention is followed by a space, so typing continues after the link.
    expect(onChange).toHaveBeenLastCalledWith('Hi [@Alice](/u/alice "Designer") ')
  })

  it('closes the mention menu on Escape until the query changes', async () => {
    const mentions: MentionOption[] = [{ key: 'a', label: 'Alice', href: '/u/alice' }]
    const e = mountEditor({ defaultValue: 'Hi', mentions })
    await e.ready()
    const editable = e.root().querySelector('.ProseMirror')!
    const input = () => editable.dispatchEvent(new Event('input', { bubbles: true }))
    act(() => {
      typeAtEnd(e.view(), e.root(), ' @')
      input()
    })
    await waitFor(() => expect(e.controller().mention).not.toBeNull())
    act(() =>
      editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    )
    expect(e.controller().mention).toBeNull()
    act(() => input())
    expect(e.controller().mention).toBeNull()
    act(() => {
      typeAtEnd(e.view(), e.root(), 'a')
      input()
    })
    await waitFor(() => expect(e.controller().mention?.query).toBe('a'))
  })

  it('flushes a caption still being typed when saving', async () => {
    const onSave = vi.fn()
    const e = mountEditor({ defaultValue: '![](https://cdn.test/a.png#1200x800)', onSave })
    await e.ready()
    const caption = e.root().querySelector<HTMLInputElement>('[data-slot="editor-image-caption"]')!
    act(() => {
      caption.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      caption.value = 'A cat'
      caption.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(e.handle().getMarkdown()).toBe('![](https://cdn.test/a.png#1200x800)')
    await act(() => e.handle().save())
    expect(onSave).toHaveBeenCalledWith('![](https://cdn.test/a.png#1200x800 "A cat")')
  })

  it('resizes an image from either edge and stores the width in the fragment', async () => {
    const e = mountEditor({ defaultValue: '![](https://cdn.test/a.png#1200x800w400)' })
    await e.ready()
    const drag = (side: 'left' | 'right', dx: number) => {
      const handle = e
        .root()
        .querySelector(`[data-slot="editor-image-handle"][data-side="${side}"]`)!
      act(() => {
        handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 100 }))
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 100 + dx }))
        window.dispatchEvent(new MouseEvent('pointerup'))
      })
    }
    expect(e.root().querySelectorAll('[data-slot="editor-image-handle"]')).toHaveLength(2)

    // The image is centered: dragging an edge outward by 50px widens it by 100px.
    drag('right', 50)
    expect(e.handle().getMarkdown()).toBe('![](https://cdn.test/a.png#1200x800w500)')
    drag('left', 50)
    expect(e.handle().getMarkdown()).toBe('![](https://cdn.test/a.png#1200x800w400)')
    // A press without a drag changes nothing.
    drag('left', 0)
    expect(e.handle().getMarkdown()).toBe('![](https://cdn.test/a.png#1200x800w400)')
  })

  it('opens a toggle by its button without reporting an edit, and by moving the caret into it', async () => {
    const onChange = vi.fn()
    const e = mountEditor({
      defaultValue: '<details>\n<summary>Title</summary>\n\nBody\n\n</details>',
      onChange,
    })
    await e.ready()
    const toggle = () => e.root().querySelector('[data-slot="editor-toggle"]')!
    const button = () => e.root().querySelector<HTMLElement>('[data-slot="editor-toggle-button"]')!
    expect(toggle().hasAttribute('data-open')).toBe(false)
    expect(button().getAttribute('aria-label')).toBe('Open or close')

    act(() => void button().dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(toggle().hasAttribute('data-open')).toBe(true)
    expect(button().getAttribute('aria-expanded')).toBe('true')
    act(() => void button().dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(toggle().hasAttribute('data-open')).toBe(false)

    // The caret entering the hidden content opens the toggle.
    const view = e.view()
    act(() => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 10))))
    expect(toggle().hasAttribute('data-open')).toBe(true)
    expect(onChange).not.toHaveBeenCalled()
    expect(undo(view.state, view.dispatch)).toBe(false)
  })

  it('handles Enter and Backspace around a toggle summary', async () => {
    const e = mountEditor({
      defaultValue: '<details>\n<summary>Title</summary>\n\n</details>',
    })
    await e.ready()
    const view = e.view()
    const press = (key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      let handled = false
      act(() => {
        handled = view.someProp('handleKeyDown', (handler) => handler(view, event)) ?? false
      })
      return handled
    }
    const caret = (pos: number) =>
      act(() => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))))

    // doc: toggle(0) > summary(1..7) "Title" > paragraph(8)
    caret(7)
    expect(press('Enter')).toBe(true)
    expect(view.state.selection.from).toBe(9)
    expect(view.state.doc.firstChild!.childCount).toBe(2)

    // Backspace at the start of the first block goes back to the summary.
    expect(press('Backspace')).toBe(true)
    expect(view.state.selection.from).toBe(7)

    // Backspace at the start of the summary unwraps the toggle.
    caret(2)
    expect(press('Backspace')).toBe(true)
    expect(e.handle().getMarkdown()).toBe('Title')
  })

  it('turns a quote into a callout from a typed marker and switches its kind', async () => {
    const e = mountEditor({ defaultValue: '> [!NOTE]\n> Careful.' })
    await e.ready()
    const view = e.view()
    act(() => view.dispatch(view.state.tr.setNodeAttribute(0, 'kind', 'warning')))
    expect(e.root().querySelector('blockquote')!.getAttribute('data-callout')).toBe('warning')
    expect(e.handle().getMarkdown()).toBe('> [!WARNING]\n> Careful.')
    expect(e.handle().getHTML()).toContain('<blockquote data-callout="warning">')
  })

  it('restores a draft and discards it back', async () => {
    // Node 25 defines a global localStorage without methods, which hides the DOM one.
    const items = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    })
    items.set('draft-key', JSON.stringify({ content: 'draft body', base: 'server body' }))
    const onSave = vi.fn()
    const e = mountEditor({
      defaultValue: 'server body',
      draftKey: 'draft-key',
      onSave,
      saveDelay: 10_000,
    })
    await e.ready()
    await waitFor(() => expect(e.controller().restoredDraft).toBe(true))
    expect(e.handle().getMarkdown()).toBe('draft body')
    act(() => e.controller().discardDraft())
    expect(e.handle().getMarkdown()).toBe('server body')
    expect(items.has('draft-key')).toBe(false)
    vi.unstubAllGlobals()
  })

  it('serializes HTML from the editor document', async () => {
    const e = mountEditor({
      defaultValue:
        '**bold**\n\n![](https://cdn.test/a.png#1200x800w300 "Cap")\n\n[r.pdf](https://cdn.test/r.pdf "cw-file:application/pdf:10")',
    })
    await e.ready()
    const html = e.handle().getHTML()
    expect(html).toContain('<strong>bold</strong>')
    expect(html).toContain('<figure><img src="https://cdn.test/a.png" alt="Cap"')
    expect(html).toContain('<figcaption>Cap</figcaption>')
    expect(html).toContain('<a href="https://cdn.test/r.pdf" download="r.pdf"')
  })
})
