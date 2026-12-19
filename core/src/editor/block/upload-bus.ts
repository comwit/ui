/**
 * Upload progress for image and file blocks, one bus per editor instance.
 *
 * Progress never goes through ProseMirror transactions, so the markdown does not move while a file uploads: the
 * node view subscribes here, and the document changes once, when the upload finishes. The upload callbacks
 * report no percentage, so progress is indeterminate; image uploads also carry the intrinsic size so the
 * skeleton reserves the final box.
 */

export type UploadState =
  | { phase: 'uploading'; naturalWidth?: number; naturalHeight?: number }
  | { phase: 'error'; message: string; retriable: boolean }

type Listener = (state: UploadState) => void

let keySeq = 0

/** A key unique within the page, so blocks pasted between editors never collide. */
export function newUploadKey(): string {
  const crypto = globalThis.crypto
  if (crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  keySeq += 1
  return `upload-${Date.now().toString(36)}-${keySeq}`
}

export class UploadBus {
  private listeners = new Map<string, Set<Listener>>()
  private last = new Map<string, UploadState>()
  private files = new Map<string, File>()
  private active = new Set<string>()
  /** Called when the number of uploads in progress changes. */
  onActiveChange: (count: number) => void = () => {}

  emit(key: string, state: UploadState) {
    this.last.set(key, state)
    this.setActive(key, state.phase === 'uploading')
    this.listeners.get(key)?.forEach((listener) => listener(state))
  }

  /** Replays the last state at once, for node views that remount. */
  subscribe(key: string, listener: Listener): () => void {
    let set = this.listeners.get(key)
    if (!set) {
      set = new Set()
      this.listeners.set(key, set)
    }
    set.add(listener)
    const current = this.last.get(key)
    if (current) listener(current)
    return () => {
      const target = this.listeners.get(key)
      if (!target) return
      target.delete(listener)
      if (target.size === 0) this.listeners.delete(key)
    }
  }

  setFile(key: string, file: File) {
    this.files.set(key, file)
  }

  getFile(key: string): File | undefined {
    return this.files.get(key)
  }

  /** Forgets an upload: finished, removed, or its block is gone. */
  clear(key: string) {
    this.last.delete(key)
    this.listeners.delete(key)
    this.files.delete(key)
    this.setActive(key, false)
  }

  get activeCount() {
    return this.active.size
  }

  private setActive(key: string, active: boolean) {
    const had = this.active.has(key)
    if (active === had) return
    if (active) this.active.add(key)
    else this.active.delete(key)
    this.onActiveChange(this.active.size)
  }
}
