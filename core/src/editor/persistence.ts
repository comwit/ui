'use client'

/**
 * useEditorPersistence — the engine-independent save controller every markdown editor wrapper uses.
 *
 * The wrapper reports real user input with `notifyInput()` and gives the controller two engine callbacks:
 * `getMarkdown` (serialize now) and `applyExternal` (replace the content without an undo step and without
 * reporting input). The controller owns everything else: dirty tracking, debounce, serialized saves with
 * retries, reconciling what the server stored, flushing on hide/unmount, the leave warning and drafts.
 */

import * as React from 'react'

import { mergeConcurrentText } from './merge-concurrent-text'
import type { EditorCommonProps, EditorSaveStatus } from './types'

const DEFAULT_SAVE_DELAY = 800
const DEFAULT_SAVE_RETRY = 3
/** First retry delay; each further retry doubles it. */
const RETRY_BASE_MS = 500
/** Continuous typing never holds a save back longer than this. */
const MAX_SAVE_WAIT_MS = 10_000

export interface EditorPersistenceOptions extends Pick<
  EditorCommonProps,
  | 'defaultValue'
  | 'value'
  | 'onChange'
  | 'onSave'
  | 'autosave'
  | 'saveDelay'
  | 'saveRetry'
  | 'onSaveStatusChange'
  | 'warnOnLeave'
  | 'draftKey'
> {
  /** Serializes the current content. Return null (or throw) while the engine cannot. */
  getMarkdown: () => string | null | undefined
  /** Replaces the content without recording undo history and without reporting it as input. */
  applyExternal: (markdown: string) => void
  /** Whether the engine has mounted. External values and draft restore wait for it. Default true. */
  ready?: boolean
}

export interface EditorPersistence {
  status: EditorSaveStatus
  /** Report a real user change (typing, paste, drop, upload, toolbar command) after the engine applied it. */
  notifyInput: () => void
  /** Save pending input now; see `EditorHandle.save`. */
  save: () => Promise<void>
  /** Send a debounced save immediately. Runs on tab hide, pagehide and unmount by itself. */
  flush: () => void
  /** True after unsaved input from `draftKey` was restored, until `discardDraft()` or the next input. */
  restoredDraft: boolean
  /** Put back the content from before the restore and delete the stored draft. */
  discardDraft: () => void
}

interface StoredDraft {
  content: string
  /** The `defaultValue` the draft was typed over. */
  base: string
}

function readDraft(key: string): StoredDraft | null {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const draft = JSON.parse(raw) as Partial<StoredDraft> | null
    if (typeof draft?.content !== 'string' || typeof draft.base !== 'string') return null
    return { content: draft.content, base: draft.base }
  } catch {
    return null
  }
}

function writeDraft(key: string, draft: StoredDraft) {
  try {
    window.localStorage.setItem(key, JSON.stringify(draft))
  } catch {
    // Storage may be unavailable (private mode, quota, SSR); the draft is a best-effort copy.
  }
}

function removeDraft(key: string) {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // See writeDraft.
  }
}

const noop = () => {}

class PersistenceController {
  options: EditorPersistenceOptions
  onStatus: (status: EditorSaveStatus) => void = noop
  onRestored: (restored: boolean) => void = noop

  status: EditorSaveStatus = 'saved'
  disposed = false
  private attached = false
  /** Latest markdown the controller knows; updated by input and external application. */
  private current = ''
  /** What the server holds, in this editor's serialization where known. */
  private saved = ''
  private dirty = false
  private hasInput = false
  private applying = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private pendingSince = 0
  private inFlight: Promise<void> | null = null
  private draftKey: string | undefined
  private draftBase = ''
  private beforeDraft: string | null = null

  constructor(options: EditorPersistenceOptions) {
    this.options = options
  }

  /** Whether there is somewhere to save to. */
  private get saves() {
    return typeof this.options.onSave === 'function'
  }

  /** Whether saves start by themselves (debounce, tab hide, unmount) or only from `save()`. */
  private get automatic() {
    return this.options.autosave !== false
  }

  private read(): string | null {
    try {
      return this.options.getMarkdown() ?? null
    } catch {
      return null
    }
  }

  private setStatus(status: EditorSaveStatus) {
    if (this.status === status) return
    this.status = status
    this.onStatus(status)
    this.options.onSaveStatusChange?.(status)
  }

  private setRestored(restored: boolean) {
    if (!restored) this.beforeDraft = null
    this.onRestored(restored)
  }

  attach() {
    if (this.attached) return
    this.attached = true
    const initial = this.read() ?? this.options.defaultValue ?? ''
    this.current = initial
    this.saved = initial
    this.draftKey = this.options.draftKey
    this.draftBase = this.options.defaultValue ?? ''
    this.restoreDraft()
  }

  /** Replaces the content from outside the user's typing. */
  private apply(markdown: string) {
    if (this.disposed) {
      this.current = markdown
      return
    }
    this.applying = true
    try {
      this.options.applyExternal(markdown)
    } catch {
      // A failed application leaves the editor as it was; read back whatever it now holds.
    } finally {
      this.applying = false
    }
    this.current = this.read() ?? markdown
  }

  applyValue(value: string) {
    if (!this.attached) return
    if (this.saves && (this.dirty || this.inFlight)) return
    this.apply(value)
    this.saved = this.current
  }

  notifyInput = () => {
    if (!this.attached || this.disposed || this.applying) return
    const markdown = this.read()
    if (markdown === null || markdown === this.current) return
    this.acceptInput(markdown, true)
  }

  private acceptInput(markdown: string, schedule: boolean) {
    this.current = markdown
    this.hasInput = true
    if (this.beforeDraft !== null) this.setRestored(false)
    this.options.onChange?.(markdown)
    // Without onSave there is nothing to save: status stays 'saved' and drafts/leave warnings are inactive.
    if (!this.saves) return
    this.dirty = this.current !== this.saved
    this.storeDraft()
    if (!this.dirty) {
      this.cancelTimer()
      if (!this.inFlight) this.setStatus('saved')
      return
    }
    if (!this.inFlight) this.setStatus('dirty')
    if (schedule) this.schedule()
  }

  private storeDraft() {
    if (!this.draftKey) return
    if (this.dirty) writeDraft(this.draftKey, { content: this.current, base: this.draftBase })
    else removeDraft(this.draftKey)
  }

  private schedule() {
    if (!this.automatic) return
    const now = Date.now()
    if (!this.pendingSince) this.pendingSince = now
    const delay = Math.max(
      0,
      Math.min(
        this.options.saveDelay ?? DEFAULT_SAVE_DELAY,
        this.pendingSince + MAX_SAVE_WAIT_MS - now
      )
    )
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.run().catch(noop)
    }, delay)
  }

  private cancelTimer() {
    clearTimeout(this.timer)
    this.timer = undefined
  }

  /** Starts a save if input is pending; resolves once nothing is left to save. */
  private run(): Promise<void> {
    this.cancelTimer()
    if (!this.saves) return Promise.resolve()
    if (this.inFlight) return this.inFlight.then(() => (this.dirty ? this.run() : undefined))

    // Pick up changes the engine applied without reporting them.
    if (this.hasInput && !this.applying) {
      const markdown = this.read()
      if (markdown !== null && markdown !== this.current) this.acceptInput(markdown, false)
    }
    if (!this.dirty) {
      this.setStatus('saved')
      return Promise.resolve()
    }

    this.pendingSince = 0
    const flight: Promise<void> = this.saveWithRetry().finally(() => {
      if (this.inFlight === flight) this.inFlight = null
    })
    this.inFlight = flight
    // Input that arrived during the request is saved right after it, unless its own debounce is still running
    // or saving is manual (then it waits for the next `save()`).
    return flight.then(() => (this.dirty && !this.timer && this.automatic ? this.run() : undefined))
  }

  private async saveWithRetry(): Promise<void> {
    this.setStatus('saving')
    const retries = Math.max(0, this.options.saveRetry ?? DEFAULT_SAVE_RETRY)
    for (let attempt = 0; ; attempt += 1) {
      // Each attempt sends the latest content, so a retry also carries input typed while waiting.
      const sent = this.current
      try {
        const result = await this.options.onSave!(sent)
        this.settle(sent, result)
        return
      } catch (error) {
        if (attempt >= retries) {
          this.dirty = true
          this.setStatus(this.timer ? 'dirty' : 'error')
          throw error
        }
        await new Promise((resolve) => setTimeout(resolve, RETRY_BASE_MS * 2 ** attempt))
      }
    }
  }

  private settle(sent: string, result: void | string) {
    if (typeof result === 'string') {
      if (this.current === sent) {
        // No input since the request: show what the server stored if it differs.
        if (result !== sent) this.apply(result)
        this.saved = this.current
      } else {
        // Input arrived meanwhile: replay it on top of what the server stored.
        const merged = mergeConcurrentText(sent, this.current, result).text
        if (merged !== this.current) this.apply(merged)
        this.saved = result
      }
    } else {
      this.saved = sent
    }
    this.dirty = this.current !== this.saved
    this.storeDraft()
    // Input typed during the request: its debounce is still running, a manual save waits for `save()`, and
    // otherwise the follow-up save starts right away.
    this.setStatus(this.dirty ? (this.timer || !this.automatic ? 'dirty' : 'saving') : 'saved')
  }

  private restoreDraft() {
    const key = this.draftKey
    if (!key || !this.saves) return
    const draft = readDraft(key)
    if (!draft) return
    // A different base means the server copy changed since the draft was typed: the draft is stale.
    if (
      draft.base !== this.draftBase ||
      draft.content === this.current ||
      draft.content === this.draftBase
    ) {
      removeDraft(key)
      return
    }
    const before = this.current
    this.apply(draft.content)
    if (this.current === this.saved) {
      removeDraft(key)
      return
    }
    this.beforeDraft = before
    this.hasInput = true
    this.dirty = true
    this.onRestored(true)
    // The draft is the user's own unsaved input, so the parent hears about it like any input.
    this.options.onChange?.(this.current)
    this.setStatus('dirty')
    this.schedule()
  }

  discardDraft = () => {
    if (this.beforeDraft === null || this.disposed) return
    const previous = this.beforeDraft
    this.setRestored(false)
    this.apply(previous)
    this.options.onChange?.(this.current)
    this.dirty = this.current !== this.saved
    if (this.draftKey) removeDraft(this.draftKey)
    if (this.dirty) {
      // The draft may already be saved; saving the previous content puts it back on the server too.
      this.storeDraft()
      if (!this.inFlight) this.setStatus('dirty')
      this.schedule()
    } else {
      this.cancelTimer()
      if (!this.inFlight) this.setStatus('saved')
    }
  }

  save = (): Promise<void> => this.run()

  flush = () => {
    if (this.timer !== undefined) this.run().catch(noop)
  }

  /** Whether leaving now could lose input: unsaved (including failed) or saving. */
  get atRisk() {
    return this.saves && (this.dirty || this.inFlight !== null)
  }
}

const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? React.useEffect : React.useLayoutEffect

export function useEditorPersistence(options: EditorPersistenceOptions): EditorPersistence {
  const [status, setStatus] = React.useState<EditorSaveStatus>('saved')
  const [restoredDraft, setRestoredDraft] = React.useState(false)
  const [controller] = React.useState(() => new PersistenceController(options))
  const ready = options.ready ?? true

  useIsomorphicLayoutEffect(() => {
    controller.options = options
  })

  React.useEffect(() => {
    controller.disposed = false
    controller.onStatus = setStatus
    controller.onRestored = setRestoredDraft
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') controller.flush()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', controller.flush)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', controller.flush)
      // A save still in flight (and its retries) finishes after unmount; it no longer touches React state.
      controller.flush()
      controller.disposed = true
      controller.onStatus = noop
      controller.onRestored = noop
    }
  }, [controller])

  React.useEffect(() => {
    if (ready) controller.attach()
  }, [controller, ready])

  React.useEffect(() => {
    if (ready && options.value !== undefined) controller.applyValue(options.value)
  }, [controller, ready, options.value])

  const warn = options.warnOnLeave === true
  React.useEffect(() => {
    if (!warn) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!controller.atRisk) return
      event.preventDefault()
      // Older browsers show the prompt only when returnValue is set.
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [controller, warn])

  return React.useMemo(
    () => ({
      status,
      restoredDraft,
      notifyInput: controller.notifyInput,
      save: controller.save,
      flush: controller.flush,
      discardDraft: controller.discardDraft,
    }),
    [controller, status, restoredDraft]
  )
}
