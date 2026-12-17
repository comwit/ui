import { afterEach, describe, expect, it, vi } from 'vitest'
import { captureSend, playSend, sendFrame } from '../src/chat-motion'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('local chat sends', () => {
  it('opens a gap first and compresses only the messenger bubble', () => {
    const start = sendFrame('messenger', 0.08)
    expect(start.shift).toBeGreaterThan(start.rise)
    expect(sendFrame('messenger', 0.4).scale).toBeCloseTo(0.79)
    for (const mode of ['assistant', 'messenger'] as const) {
      expect(sendFrame(mode, 1)).toEqual({ rise: 1, shift: 1, narrow: 1, scale: 1 })
      let previous = 0
      for (let frame = 0; frame <= 30; frame++) {
        const { rise, shift, scale } = sendFrame(mode, frame / 30)
        expect(rise).toBeGreaterThanOrEqual(previous)
        expect(rise).toBeLessThanOrEqual(1)
        if (mode === 'assistant') {
          expect(scale).toBe(1)
          expect(shift).toBe(rise)
        }
        previous = rise
      }
    }
  })

  it('skips the entire flight under reduced motion', () => {
    const input = document.createElement('textarea')
    input.animate = vi.fn()
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const measure = vi.spyOn(input, 'getBoundingClientRect')
    expect(captureSend(input, null, 'hello')).toBeUndefined()
    expect(measure).not.toHaveBeenCalled()
  })

  it.each([
    ['assistant', 1000 / 3],
    ['messenger', 500],
  ] as const)(
    'restores the real %s row on interruption, even after replacement',
    async (mode, ms) => {
      let frame: FrameRequestCallback

      vi.stubGlobal('cancelAnimationFrame', vi.fn())
      vi.stubGlobal('matchMedia', () => ({ matches: false }))
      const root = document.createElement('div')
      document.body.append(root)
      root.innerHTML =
        '<div><div data-chat-row="0"><div data-chat-bubble data-align="end">hello</div></div></div>'
      const list = root.firstChild as HTMLElement
      const row = list.firstChild as HTMLElement
      const rect = new DOMRect(0, 0, 100, 34)
      list.getBoundingClientRect = () => new DOMRect(0, 0, 320, 400)
      const bubble = row.firstChild as HTMLElement
      bubble.getBoundingClientRect = () => rect
      const durations: number[] = []
      const animate = vi.fn((_, opts) => {
        durations.push(opts.duration)
        return { finished: new Promise(() => {}), cancel: vi.fn() }
      })
      vi.stubGlobal('requestAnimationFrame', (next: FrameRequestCallback) => {
        frame = next
        return 1
      })
      vi.spyOn(HTMLElement.prototype, 'animate').mockImplementation(
        animate as unknown as typeof HTMLElement.prototype.animate
      )
      const cancel = playSend(
        root,
        list,
        { from: new DOMRect(0, 400, 300, 35), text: 'hello', previous: new Map(), time: 0 },
        0,
        mode,
        0
      )
      frame!(0)
      expect(durations[0]).toBeCloseTo(ms)
      expect(root.querySelector('[data-chat-flight]')?.getAttribute('aria-hidden')).toBe('true')
      const replacement = row.cloneNode(true) as HTMLElement
      replacement.style.removeProperty('opacity')
      row.replaceWith(replacement)
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(replacement.style.opacity).toBe('0')
      list.dispatchEvent(new Event('wheel'))
      cancel()
      expect(root.querySelector('[data-chat-flight]')).toBeNull()
      expect(replacement.style.opacity).toBe('')
      expect(row.style.opacity).toBe('')
    }
  )
})
