import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import * as BottomNav from '../src/bottom-nav'
import { glassProfile, traceGlass, traceOptics } from '../src/glass/optics'
import { useGlassMotion } from '../src/glass/motion'

describe('glass optics', () => {
  const pill = glassProfile(336, 56, 'pill')
  const panel = glassProfile(320, 400, 'panel')

  it('bends nothing in the middle of a text panel', () => {
    expect(traceGlass(0, 0, 160, 200, panel)).toMatchObject({ dx: 0, dy: 0 })
    expect(traceGlass(100, 150, 160, 200, panel)).toMatchObject({ dx: 0, dy: 0 })
  })

  it('pulls the rim toward the middle, more the closer it gets to the edge', () => {
    const at = (y: number) => traceGlass(0, y, 168, 28, pill)!.dy
    expect(at(26)).toBeLessThan(at(20))
    expect(at(20)).toBeLessThan(0)
    expect(traceGlass(0, -26, 168, 28, pill)!.dy).toBeCloseTo(-at(26), 5)
  })

  it('never samples the page outside the glass', () => {
    const { width, height, displacement, scale } = traceOptics(
      44,
      44,
      glassProfile(44, 44, 'circle')
    )
    for (let y = 0; y < height; y += 1)
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4
        const sx = ((x + 0.5) * 44) / width + (displacement[i]! / 255 - 0.5) * scale
        const sy = ((y + 0.5) * 44) / height + (displacement[i + 1]! / 255 - 0.5) * scale
        expect(sx).toBeGreaterThan(-0.5)
        expect(sx).toBeLessThan(44.5)
        expect(sy).toBeGreaterThan(-0.5)
        expect(sy).toBeLessThan(44.5)
      }
  })

  it('mirrors the bend and keeps textures small', () => {
    const { width, height, displacement } = traceOptics(336, 56, pill)
    const red = (x: number, y: number) => displacement[(y * width + x) * 4]! - 128
    expect(red(4, 28)).toBe(-red(width - 5, 28))
    const large = traceOptics(1200, 900, glassProfile(1200, 900, 'panel'))
    expect(Math.max(large.width, large.height)).toBeLessThanOrEqual(384)
    expect(height).toBe(56)
  })

  it('lights the side that faces the light', () => {
    const { width, height, shine } = traceOptics(56, 56, glassProfile(56, 56, 'circle'))
    const alpha = (x: number, y: number) => shine[(y * width + x) * 4] ?? 0
    expect(alpha(Math.round(width * 0.25), 6)).toBeGreaterThan(
      alpha(Math.round(width * 0.8), Math.round(height * 0.2))
    )
  })
})

/** A stand-in for the Web Animations API: records what was asked and lets the test move time. */
class FakeAnimation {
  effect: unknown = {}
  /** null until the browser has drawn a frame of it. */
  startTime: number | null = null
  cancelled = false
  currentTime = 0
  finished: Promise<unknown>
  private resolve!: (value: unknown) => void
  private reject!: (reason: unknown) => void
  constructor(
    readonly element: Element,
    readonly keyframes: Keyframe[],
    readonly options: KeyframeAnimationOptions
  ) {
    this.finished = new Promise((resolve, reject) => {
      this.resolve = resolve
      this.reject = reject
    })
  }
  get last() {
    return this.keyframes[this.keyframes.length - 1]!
  }
  cancel() {
    this.cancelled = true
    this.reject(new Error('AbortError'))
  }
  finish() {
    this.startTime = 0
    this.currentTime = Number(this.options.duration)
    this.resolve(this)
  }
}

describe('glass motion', () => {
  let animations: FakeAnimation[] = []
  let reduced = false
  /** What is playing on an element, or on one of its pseudo-elements. */
  const playing = (element: Element, pseudoElement?: string) =>
    animations.filter(
      (animation) =>
        animation.element === element &&
        !animation.cancelled &&
        animation.options.pseudoElement === pseudoElement
    )
  /** Lets everything that is playing reach its end, as the browser would in time. */
  const settle = async () => {
    for (const animation of animations) if (!animation.cancelled) animation.finish()
    await act(async () => {
      await Promise.resolve()
    })
  }
  const numbers = (value: unknown) => String(value).split(' ').map(parseFloat)

  beforeEach(() => {
    animations = []
    reduced = false
    vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
    // A frame loop would be a regression: all of this is handed to the browser as keyframes.
    vi.stubGlobal('requestAnimationFrame', () => {
      throw new Error('glass motion must not run per frame')
    })
    Element.prototype.animate = function (
      this: Element,
      keyframes: Keyframe[],
      options: KeyframeAnimationOptions
    ) {
      const animation = new FakeAnimation(this, keyframes, options)
      animations.push(animation)
      return animation
    } as unknown as Element['animate']
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    Reflect.deleteProperty(Element.prototype, 'animate')
  })

  function Press({ legacy = false }: { legacy?: boolean }) {
    const [host, setHost] = useState<HTMLElement | null>(null)
    useGlassMotion(host)
    return (
      <button ref={setHost} data-testid="host">
        {legacy ? (
          <>
            <span data-testid="surface" className="glass-live" />
            <span data-testid="content" className="glass-live-content" />
          </>
        ) : (
          <>
            <span data-testid="surface" data-glass-motion="surface" />
            <span data-testid="content" data-glass-motion="content" />
          </>
        )}
        <span data-testid="badge" />
      </button>
    )
  }
  const press = (legacy = false) => {
    const result = render(<Press legacy={legacy} />)
    const host = result.getByTestId('host')
    Object.defineProperties(host, { offsetWidth: { value: 56 }, offsetHeight: { value: 56 } })
    return {
      host,
      surface: result.getByTestId('surface'),
      content: result.getByTestId('content'),
      badge: result.getByTestId('badge'),
    }
  }

  it('swells the surface, moves the content less and gathers light while pressed', () => {
    const { host, surface, content, badge } = press()
    fireEvent.pointerDown(host, { pointerId: 1, button: 0 })
    const [swell] = playing(surface)
    const [light] = playing(surface, '::after')
    const [follow] = playing(content)
    expect(numbers(swell!.last.scale)[0]).toBeGreaterThan(1.1)
    expect(numbers(follow!.last.scale)[0]).toBeGreaterThan(1)
    expect(numbers(follow!.last.scale)[0]).toBeLessThan(numbers(swell!.last.scale)[0]!)
    expect(light!.last.opacity).toBe(1)
    expect(playing(badge)).toHaveLength(0)
    // Only what the compositor can play on its own.
    for (const animation of animations)
      for (const keyframe of animation.keyframes)
        expect(Object.keys(keyframe).filter((key) => key !== 'offset')).toEqual(
          animation === light ? ['opacity'] : ['scale', 'translate']
        )
  })

  it('returns to its own styles once released and at rest', async () => {
    const { host, surface, content } = press()
    fireEvent.pointerDown(host, { pointerId: 1, button: 0, clientX: 10, clientY: 10 })
    expect(host.style.getPropertyValue('--glass-light-x')).not.toBe('')
    await settle()
    // Held: the swollen pose stays until the finger lifts.
    expect(playing(surface)).toHaveLength(1)
    fireEvent.pointerUp(window, { pointerId: 1 })
    expect(numbers(playing(surface)[0]!.last.scale)).toEqual([1, 1])
    expect(playing(surface, '::after')[0]!.last.opacity).toBe(0)
    await settle()
    expect(playing(surface)).toHaveLength(0)
    expect(playing(surface, '::after')).toHaveLength(0)
    expect(playing(content)).toHaveLength(0)
    expect(host.style.getPropertyValue('--glass-light-x')).toBe('')
  })

  it('continues from where it is when the finger lifts mid-swell', () => {
    const { host, surface } = press()
    fireEvent.pointerDown(host, { pointerId: 1, button: 0 })
    const swelling = playing(surface)[0]!
    swelling.startTime = 0
    swelling.currentTime = 60
    fireEvent.pointerUp(window, { pointerId: 1 })
    expect(swelling.cancelled).toBe(true)
    const back = playing(surface)[0]!
    // It picks up mid-swell, still growing, before it turns around.
    expect(numbers(back.keyframes[0]!.scale)[0]).toBeGreaterThan(1.02)
    expect(numbers(back.keyframes[2]!.scale)[0]).toBeGreaterThan(
      numbers(back.keyframes[0]!.scale)[0]!
    )
    expect(numbers(back.last.scale)).toEqual([1, 1])
  })

  it('gathers light but does not move with reduced motion', () => {
    reduced = true
    const { host, surface } = press()
    fireEvent.pointerDown(host, { pointerId: 1, button: 0 })
    for (const keyframe of playing(surface)[0]!.keyframes) {
      expect(numbers(keyframe.scale)).toEqual([1, 1])
      expect(numbers(keyframe.translate)).toEqual([0, 0])
    }
    expect(playing(surface, '::after')[0]!.last.opacity).toBe(1)
  })

  it('still finds the parts of a template copied before 0.13 by their class names', () => {
    const { host, surface, content } = press(true)
    fireEvent.pointerDown(host, { pointerId: 1, button: 0 })
    expect(numbers(playing(surface)[0]!.last.scale)[0]).toBeGreaterThan(1.1)
    expect(playing(content)).toHaveLength(1)
  })

  describe('bottom navigation indicator', () => {
    const WIDTH = 100
    beforeEach(() => {
      const left = (element: HTMLElement) => Number(element.dataset.left ?? 0)
      vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (
        this: HTMLElement
      ) {
        return left(this)
      })
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
        this: HTMLElement
      ) {
        return this.dataset.track === undefined ? WIDTH : WIDTH * 3
      })
      // happy-dom has no layout, so offsetParent does not exist there.
      Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
        configurable: true,
        get(this: HTMLElement) {
          return this.parentElement
        },
      })
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(0, 0, WIDTH * 3, 56)
      )
    })
    afterEach(() => {
      vi.restoreAllMocks()
      Reflect.deleteProperty(HTMLElement.prototype, 'offsetParent')
    })

    const track = (value: string, pose?: BottomNav.BottomNavIndicatorProps['pose']) => (
      <div data-track="">
        {['a', 'b', 'c'].map((item, index) => (
          <BottomNav.Item key={item} value={item} data-left={index * WIDTH}>
            {item}
          </BottomNav.Item>
        ))}
        <BottomNav.Indicator
          data-testid="indicator"
          data-left={['a', 'b', 'c'].indexOf(value) * WIDTH}
          pose={pose}
        />
      </div>
    )
    function Nav({ onChange }: { onChange?: (value: string) => void }) {
      const [value, setValue] = useState('a')
      return (
        <BottomNav.Root
          value={value}
          onValueChange={(next) => {
            setValue(next)
            onChange?.(next)
          }}
        >
          {track(value)}
        </BottomNav.Root>
      )
    }
    /** A router changes the value later, when the next page arrives. */
    const routed = (value: string, pose?: BottomNav.BottomNavIndicatorProps['pose']) => (
      <BottomNav.Root value={value}>{track(value, pose)}</BottomNav.Root>
    )
    const shift = (keyframe: Keyframe) => numbers(keyframe.translate)[0]!

    it('starts a selection change from where it was and lands on its own styles', async () => {
      const { getByText, getByTestId } = render(<Nav />)
      fireEvent.click(getByText('c'))
      const indicator = getByTestId('indicator')
      const [travel, ...others] = playing(indicator)
      expect(others).toHaveLength(0)
      // Its resting place moved 200px to the right, so it starts 200px to the left of it, one frame on its way:
      // the pose at rest is on screen already.
      expect(shift(travel!.keyframes[0]!)).toBeGreaterThan(-200)
      expect(shift(travel!.keyframes[0]!)).toBeLessThan(-185)
      expect(shift(travel!.last)).toBe(0)
      expect(numbers(travel!.last.scale)).toEqual([1, 1])
      expect(indicator.hasAttribute('data-lifted')).toBe(true)
      await settle()
      expect(playing(indicator)).toHaveLength(0)
      expect(indicator.hasAttribute('data-lifted')).toBe(false)
    })

    it('plays only what the compositor can play on its own', () => {
      const { getByText, getByTestId } = render(<Nav />)
      fireEvent.click(getByText('c'))
      for (const keyframe of playing(getByTestId('indicator'))[0]!.keyframes)
        expect(Object.keys(keyframe).sort()).toEqual(['offset', 'scale', 'translate'])
    })

    it('travels between distant tabs without highlighting the middle icon or bouncing past the capsule', async () => {
      const { getByText, getByTestId } = render(<Nav />)
      fireEvent.click(getByText('c'))
      expect(getByText('b').hasAttribute('data-under')).toBe(false)
      const { keyframes } = playing(getByTestId('indicator'))[0]!
      expect(keyframes.length).toBeGreaterThan(10)
      for (const keyframe of keyframes) {
        expect(shift(keyframe)).toBeLessThan(2)
        const [x, y] = numbers(keyframe.scale)
        expect(x).toBeLessThanOrEqual(1.12)
        expect(x).toBeGreaterThanOrEqual(1)
        expect(y).toBeLessThanOrEqual(1.06)
      }
      // It widens on the way.
      expect(Math.max(...keyframes.map((keyframe) => numbers(keyframe.scale)[0]!))).toBeGreaterThan(
        1.05
      )
      await settle()
      expect(getByText('b').hasAttribute('data-under')).toBe(false)
    })

    it('preserves selection and drag targeting without animation under reduced motion', () => {
      reduced = true
      const onChange = vi.fn()
      const { getByText, getByTestId } = render(<Nav onChange={onChange} />)
      fireEvent.pointerDown(getByText('a'), { pointerId: 1, button: 0, clientX: 50 })
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 240 })
      expect(getByTestId('indicator').hasAttribute('data-lifted')).toBe(false)
      expect(getByText('c').hasAttribute('data-under')).toBe(false)
      fireEvent.pointerUp(window, { pointerId: 1, clientX: 240 })
      expect(onChange.mock.calls).toEqual([['c']])
      expect(animations).toHaveLength(0)
    })

    it('follows a finger along the bar and selects the item it is released on, once', async () => {
      const onChange = vi.fn()
      const { getByText, getByTestId } = render(<Nav onChange={onChange} />)
      const indicator = getByTestId('indicator')
      fireEvent.pointerDown(getByText('a'), { pointerId: 1, button: 0, clientX: 50 })
      expect(indicator.hasAttribute('data-lifted')).toBe(true)
      expect(getByText('a').hasAttribute('data-under')).toBe(true)
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 240 })
      expect(shift(playing(indicator)[0]!.last)).toBe(190)
      expect(indicator.hasAttribute('data-lifted')).toBe(true)
      expect(getByText('a').hasAttribute('data-under')).toBe(false)
      expect(getByText('c').hasAttribute('data-under')).toBe(true)
      await settle()
      // Under the finger it stays up, swollen, where the finger is.
      expect(playing(indicator)).toHaveLength(1)
      expect(indicator.hasAttribute('data-lifted')).toBe(true)
      expect(numbers(playing(indicator)[0]!.last.scale)[0]).toBeGreaterThan(1)
      expect(onChange).not.toHaveBeenCalled()
      fireEvent.pointerUp(window, { pointerId: 1, clientX: 240 })
      expect(onChange.mock.calls).toEqual([['c']])
    })

    it('stays on a tapped item until a router moves the value, and returns if it never does', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { getByText, getByTestId, rerender } = render(routed('a'))
      const indicator = getByTestId('indicator')

      fireEvent.pointerDown(getByText('c'), { pointerId: 1, button: 0, clientX: 250 })
      fireEvent.pointerUp(window, { pointerId: 1, clientX: 250 })
      fireEvent.click(getByText('c'))
      expect(shift(playing(indicator)[0]!.last)).toBe(200)
      await settle()
      // It waits there, off its resting place, so the keyframes stay.
      expect(playing(indicator)).toHaveLength(1)
      expect(indicator.hasAttribute('data-lifted')).toBe(false)
      expect(getByText('c').hasAttribute('data-under')).toBe(true)

      rerender(routed('c'))
      expect(playing(indicator)).toHaveLength(0)
      expect(getByText('c').hasAttribute('data-under')).toBe(false)

      fireEvent.click(getByText('a'))
      expect(shift(playing(indicator)[0]!.last)).toBe(-200)
      await settle()
      act(() => void vi.advanceTimersByTime(2000))
      expect(shift(playing(indicator)[0]!.last)).toBe(0)
      expect(getByText('a').hasAttribute('data-under')).toBe(false)
      await settle()
      expect(playing(indicator)).toHaveLength(0)
      vi.useRealTimers()
    })

    it('keeps its speed when the value arrives while it is still on the way', () => {
      const { getByText, getByTestId, rerender } = render(routed('a'))
      const indicator = getByTestId('indicator')
      fireEvent.click(getByText('c'))
      const first = playing(indicator)[0]!
      first.startTime = 0
      first.currentTime = 100
      const at = shift(first.keyframes[6]!)
      rerender(routed('c'))
      expect(first.cancelled).toBe(true)
      const second = playing(indicator)[0]!
      // The same spot on screen, measured from the new resting place 200px further on, still moving right.
      expect(shift(second.keyframes[0]!)).toBeCloseTo(at - 200, 0)
      expect(shift(second.keyframes[1]!)).toBeGreaterThan(shift(second.keyframes[0]!) + 5)
      expect(shift(second.last)).toBe(0)
    })

    it('draws the marker with a pose of its own', () => {
      const { getByText, getByTestId } = render(
        routed('a', ({ shift: x, lift }) => ({
          transform: `translateX(${x}px)`,
          opacity: 1 - lift / 2,
        }))
      )
      fireEvent.click(getByText('c'))
      const { last } = playing(getByTestId('indicator'))[0]!
      expect(last.transform).toBe('translateX(200px)')
      expect(last.opacity).toBe(1)
    })

    it('leaves the selection alone when the browser takes the gesture', () => {
      const onChange = vi.fn()
      const { getByText } = render(<Nav onChange={onChange} />)
      fireEvent.pointerDown(getByText('a'), { pointerId: 1, button: 0, clientX: 50 })
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 240 })
      fireEvent.pointerCancel(window, { pointerId: 1 })
      expect(onChange).not.toHaveBeenCalled()
    })
  })
})
