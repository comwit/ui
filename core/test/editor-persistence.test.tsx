import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEditorPersistence, type EditorPersistenceOptions } from '../src/editor/persistence'

type Props = Omit<EditorPersistenceOptions, 'getMarkdown' | 'applyExternal'>

/** A stand-in engine: a string document that the hook reads and replaces. */
function setup(initialProps: Props = {}) {
  const engine = { doc: initialProps.defaultValue ?? '', applied: [] as string[] }
  const hook = renderHook(
    (props: Props) =>
      useEditorPersistence({
        ...props,
        getMarkdown: () => engine.doc,
        applyExternal: (markdown) => {
          engine.applied.push(markdown)
          engine.doc = markdown
        },
      }),
    { initialProps }
  )
  const type = (markdown: string) =>
    act(() => {
      engine.doc = markdown
      hook.result.current.notifyInput()
    })
  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  return { engine, hook, type, advance }
}

function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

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

let localStorage: MemoryStorage

beforeEach(() => {
  vi.useFakeTimers()
  localStorage = new MemoryStorage()
  vi.stubGlobal('localStorage', localStorage)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useEditorPersistence', () => {
  it('does nothing when the document is only opened', async () => {
    const onSave = vi.fn()
    const onChange = vi.fn()
    const { hook, advance } = setup({ defaultValue: '# Doc', onSave, onChange })
    await advance(20_000)
    cleanup()
    expect(onSave).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
    expect(hook.result.current.status).toBe('saved')
  })

  it('debounces real input into one save of the latest markdown', async () => {
    const onSave = vi.fn()
    const onChange = vi.fn()
    const statuses: string[] = []
    const { hook, type, advance } = setup({
      defaultValue: 'a',
      onSave,
      onChange,
      onSaveStatusChange: (status) => statuses.push(status),
    })
    await type('ab')
    expect(onChange).toHaveBeenLastCalledWith('ab')
    expect(hook.result.current.status).toBe('dirty')
    await advance(500)
    await type('abc')
    await advance(799)
    expect(onSave).not.toHaveBeenCalled()
    await advance(1)
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledWith('abc')
    expect(hook.result.current.status).toBe('saved')
    expect(statuses).toEqual(['dirty', 'saving', 'saved'])
  })

  it('does not hold a save back longer than the maximum wait while typing continues', async () => {
    const onSave = vi.fn()
    const { type, advance } = setup({ defaultValue: '', onSave })
    for (let i = 1; i <= 30; i += 1) {
      await type('x'.repeat(i))
      await advance(500)
    }
    expect(onSave).toHaveBeenCalled()
    expect(onSave.mock.calls[0]![0].length).toBeLessThanOrEqual(21)
  })

  it('treats typing back to the saved content as clean', async () => {
    const onSave = vi.fn()
    const { hook, type, advance } = setup({ defaultValue: 'a', onSave })
    await type('ab')
    await type('a')
    expect(hook.result.current.status).toBe('saved')
    await advance(2000)
    expect(onSave).not.toHaveBeenCalled()
  })

  it('retries with exponential backoff, then reports an error until the next input', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('offline'))
    const { hook, type, advance } = setup({
      defaultValue: '',
      onSave,
      saveDelay: 100,
      saveRetry: 2,
    })
    await type('a')
    await advance(100)
    expect(onSave).toHaveBeenCalledTimes(1)
    await advance(499)
    expect(onSave).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(onSave).toHaveBeenCalledTimes(2)
    await advance(1000)
    expect(onSave).toHaveBeenCalledTimes(3)
    expect(hook.result.current.status).toBe('error')
    await advance(10_000)
    expect(onSave).toHaveBeenCalledTimes(3)

    onSave.mockResolvedValue(undefined)
    await type('ab')
    expect(hook.result.current.status).toBe('dirty')
    await advance(100)
    expect(onSave).toHaveBeenLastCalledWith('ab')
    expect(hook.result.current.status).toBe('saved')
  })

  it('rejects save() when every retry fails', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('offline'))
    const { hook, type, advance } = setup({ onSave, saveRetry: 0 })
    await type('a')
    let error: unknown
    await act(async () => {
      await hook.result.current.save().catch((e: unknown) => (error = e))
    })
    expect((error as Error).message).toBe('offline')
    expect(hook.result.current.status).toBe('error')
    await advance(1000)
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('keeps one request in flight and saves input typed meanwhile right after it', async () => {
    const first = deferred()
    const onSave = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined)
    const { hook, type, advance } = setup({ defaultValue: '', onSave, saveDelay: 100 })
    await type('a')
    await advance(100)
    expect(onSave).toHaveBeenCalledTimes(1)
    await type('ab')
    await advance(100)
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(hook.result.current.status).toBe('saving')
    await act(async () => first.resolve())
    expect(onSave).toHaveBeenCalledTimes(2)
    expect(onSave).toHaveBeenLastCalledWith('ab')
    await advance(0)
    expect(hook.result.current.status).toBe('saved')
  })

  it('shows what the server stored when nothing was typed during the request', async () => {
    const onSave = vi.fn().mockResolvedValue('server: a')
    const onChange = vi.fn()
    const { engine, hook, type, advance } = setup({
      defaultValue: '',
      onSave,
      onChange,
      saveDelay: 10,
    })
    await type('a')
    await advance(10)
    expect(engine.applied).toEqual(['server: a'])
    expect(engine.doc).toBe('server: a')
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(hook.result.current.status).toBe('saved')
  })

  it('does not touch the editor when the server stored exactly what was sent', async () => {
    const onSave = vi.fn(async (markdown: string) => markdown)
    const { engine, type, advance } = setup({ defaultValue: '', onSave, saveDelay: 10 })
    await type('a')
    await advance(10)
    expect(engine.applied).toEqual([])
  })

  it('merges input typed during the request with the stored content', async () => {
    const request = deferred<string>()
    const onSave = vi
      .fn()
      .mockReturnValueOnce(request.promise)
      .mockImplementation(async (markdown: string) => markdown)
    const base = '# Doc\n\nfirst\n\nsecond'
    const { engine, hook, type, advance } = setup({ defaultValue: base, onSave, saveDelay: 10 })
    await type('# Doc\n\nfirst local\n\nsecond')
    await advance(10)
    await type('# Doc\n\nfirst local\n\nsecond more')
    await act(async () => request.resolve('# Doc\n\nfirst local\n\nsecond\n\nremote'))
    expect(engine.doc).toBe('# Doc\n\nfirst local\n\nsecond more\n\nremote')
    await advance(10)
    expect(onSave).toHaveBeenLastCalledWith('# Doc\n\nfirst local\n\nsecond more\n\nremote')
    expect(hook.result.current.status).toBe('saved')
  })

  it('flushes a pending save when the tab hides, on pagehide and on unmount', async () => {
    const onSave = vi.fn()
    const { hook, type } = setup({ defaultValue: '', onSave, saveDelay: 5000 })

    await type('a')
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    expect(onSave).toHaveBeenLastCalledWith('a')

    await type('ab')
    await act(async () => void window.dispatchEvent(new Event('pagehide')))
    expect(onSave).toHaveBeenLastCalledWith('ab')

    await type('abc')
    hook.unmount()
    expect(onSave).toHaveBeenLastCalledWith('abc')
    expect(onSave).toHaveBeenCalledTimes(3)
  })

  it('saves only on save() when autosave is off, and still tracks unsaved input', async () => {
    const first = deferred()
    const onSave = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined)
    const { hook, type, advance } = setup({
      defaultValue: '',
      onSave,
      autosave: false,
      draftKey: 'doc',
      warnOnLeave: true,
    })

    await type('a')
    await advance(60_000)
    await act(async () => void window.dispatchEvent(new Event('pagehide')))
    expect(onSave).not.toHaveBeenCalled()
    expect(hook.result.current.status).toBe('dirty')
    expect(JSON.parse(localStorage.getItem('doc')!).content).toBe('a')
    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(true)

    // Input typed while the manual save is in flight waits for the next save().
    let saving!: Promise<void>
    act(() => void (saving = hook.result.current.save()))
    expect(hook.result.current.status).toBe('saving')
    await type('ab')
    await act(async () => {
      first.resolve()
      await saving
    })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenLastCalledWith('a')
    expect(hook.result.current.status).toBe('dirty')

    await act(() => hook.result.current.save())
    expect(onSave).toHaveBeenLastCalledWith('ab')
    expect(hook.result.current.status).toBe('saved')
    expect(localStorage.getItem('doc')).toBeNull()

    await type('abc')
    hook.unmount()
    expect(onSave).toHaveBeenCalledTimes(2)
  })

  it('applies an external value only while nothing is unsaved', async () => {
    const onSave = vi.fn()
    const { engine, hook, type, advance } = setup({ defaultValue: 'a', onSave, saveDelay: 10 })
    hook.rerender({ defaultValue: 'a', onSave, saveDelay: 10, value: 'remote 1' })
    expect(engine.doc).toBe('remote 1')
    expect(onSave).not.toHaveBeenCalled()

    await type('remote 1 local')
    hook.rerender({ defaultValue: 'a', onSave, saveDelay: 10, value: 'remote 2' })
    expect(engine.doc).toBe('remote 1 local')
    await advance(10)
    expect(onSave).toHaveBeenCalledWith('remote 1 local')

    hook.rerender({ defaultValue: 'a', onSave, saveDelay: 10, value: 'remote 3' })
    expect(engine.doc).toBe('remote 3')
  })

  it('waits for the engine before applying values or drafts', async () => {
    const onSave = vi.fn()
    const { engine, hook } = setup({ defaultValue: 'a', onSave, value: 'b', ready: false })
    expect(engine.applied).toEqual([])
    hook.rerender({ defaultValue: 'a', onSave, value: 'b', ready: true })
    expect(engine.applied).toEqual(['b'])
  })

  it('warns before unload while input is unsaved', async () => {
    const { type, advance } = setup({
      defaultValue: '',
      onSave: vi.fn(),
      warnOnLeave: true,
      saveDelay: 10,
    })
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(unload()).toBe(false)
    await type('a')
    expect(unload()).toBe(true)
    await advance(10)
    expect(unload()).toBe(false)
  })

  it('runs onChange only, with a constant saved status, without onSave', async () => {
    const onChange = vi.fn()
    const { hook, type, advance } = setup({ defaultValue: '', onChange, draftKey: 'draft' })
    await type('a')
    await advance(5000)
    expect(onChange).toHaveBeenCalledWith('a')
    expect(hook.result.current.status).toBe('saved')
    expect(localStorage.getItem('draft')).toBeNull()
  })

  describe('drafts', () => {
    it('keeps unsaved input in storage until it is saved', async () => {
      const save = deferred()
      const onSave = vi.fn().mockReturnValue(save.promise)
      const { type, advance } = setup({
        defaultValue: 'base',
        onSave,
        draftKey: 'doc-1',
        saveDelay: 10,
      })
      await type('base edited')
      expect(JSON.parse(localStorage.getItem('doc-1')!)).toEqual({
        content: 'base edited',
        base: 'base',
      })
      await advance(10)
      expect(localStorage.getItem('doc-1')).not.toBeNull()
      await act(async () => save.resolve())
      expect(localStorage.getItem('doc-1')).toBeNull()
    })

    it('restores a draft typed over the same base and lets the user discard it', async () => {
      localStorage.setItem('doc-1', JSON.stringify({ content: 'base edited', base: 'base' }))
      const onSave = vi.fn()
      const onChange = vi.fn()
      const { engine, hook, advance } = setup({
        defaultValue: 'base',
        onSave,
        onChange,
        draftKey: 'doc-1',
      })
      expect(engine.doc).toBe('base edited')
      expect(hook.result.current.restoredDraft).toBe(true)
      expect(hook.result.current.status).toBe('dirty')
      expect(onChange).toHaveBeenCalledWith('base edited')

      act(() => hook.result.current.discardDraft())
      expect(engine.doc).toBe('base')
      expect(hook.result.current.restoredDraft).toBe(false)
      expect(hook.result.current.status).toBe('saved')
      expect(localStorage.getItem('doc-1')).toBeNull()
      await advance(2000)
      expect(onSave).not.toHaveBeenCalled()
    })

    it('saves a restored draft once its debounce passes', async () => {
      localStorage.setItem('doc-1', JSON.stringify({ content: 'base edited', base: 'base' }))
      const onSave = vi.fn()
      const { hook, advance } = setup({ defaultValue: 'base', onSave, draftKey: 'doc-1' })
      await advance(800)
      expect(onSave).toHaveBeenCalledWith('base edited')
      expect(localStorage.getItem('doc-1')).toBeNull()
      expect(hook.result.current.status).toBe('saved')
    })

    it('drops a draft whose base no longer matches the server copy', () => {
      localStorage.setItem('doc-1', JSON.stringify({ content: 'old edited', base: 'old' }))
      const { engine, hook } = setup({ defaultValue: 'new', onSave: vi.fn(), draftKey: 'doc-1' })
      expect(engine.doc).toBe('new')
      expect(hook.result.current.restoredDraft).toBe(false)
      expect(localStorage.getItem('doc-1')).toBeNull()
    })

    it('ignores storage that throws', async () => {
      const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw new Error('quota')
      })
      const onSave = vi.fn()
      const { type, advance } = setup({
        defaultValue: '',
        onSave,
        draftKey: 'doc-1',
        saveDelay: 10,
      })
      await type('a')
      await advance(10)
      expect(onSave).toHaveBeenCalledWith('a')
      spy.mockRestore()
    })
  })
})
