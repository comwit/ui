import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import * as BottomNav from '../src/bottom-nav'
import { glassProfile, traceGlass, traceOptics } from '../src/glass/optics'
import { stepGlassSpring, useGlassMotion } from '../src/glass/motion'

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

describe('glass motion', () => {
  let frames: FrameRequestCallback[] = []
  let now = 0
  const run = (count: number) =>
    act(() => {
      for (let i = 0; i < count && frames.length; i += 1) {
        const batch = frames
        frames = []
        now += 16
        for (const frame of batch) frame(now)
      }
    })
  beforeEach(() => {
    frames = []
    now = 1000
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
    vi.stubGlobal('cancelAnimationFrame', () => (frames = []))
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('reaches the same place at any frame rate', () => {
    const walk = (dt: number) => {
      let state: [number, number] = [0, 0]
      for (let t = 0; t < 0.2 - 1e-9; t += dt) state = stepGlassSpring(state[0], state[1], 1, dt)
      return state[0]
    }
    expect(walk(1 / 60)).toBeCloseTo(walk(1 / 120), 2)
  })

  function Press() {
    const [host, setHost] = useState<HTMLElement | null>(null)
    useGlassMotion(host)
    return <button ref={setHost}>Press</button>
  }

  it('swells while pressed, then returns the styles and stops its loop', () => {
    const { getByText } = render(<Press />)
    const button = getByText('Press')
    Object.defineProperties(button, { offsetWidth: { value: 56 }, offsetHeight: { value: 56 } })
    fireEvent.pointerDown(button, { pointerId: 1, button: 0 })
    run(20)
    expect(Number(button.style.getPropertyValue('--glass-grow-x'))).toBeGreaterThan(1)
    fireEvent.pointerUp(window, { pointerId: 1 })
    run(400)
    expect(button.style.getPropertyValue('--glass-grow-x')).toBe('')
    expect(frames).toHaveLength(0)
  })

  it('does not move with reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const { getByText } = render(<Press />)
    const button = getByText('Press')
    fireEvent.pointerDown(button, { pointerId: 1, button: 0 })
    run(20)
    expect(button.style.getPropertyValue('--glass-grow-x')).toBe('1')
    expect(Number(button.style.getPropertyValue('--glass-light'))).toBeGreaterThan(0)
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

    function Nav({ onChange }: { onChange?: (value: string) => void }) {
      const [value, setValue] = useState('a')
      const values = ['a', 'b', 'c']
      return (
        <BottomNav.Root
          value={value}
          onValueChange={(next) => {
            setValue(next)
            onChange?.(next)
          }}
        >
          <div data-track="">
            {values.map((item, index) => (
              <BottomNav.Item key={item} value={item} data-left={index * WIDTH}>
                {item}
              </BottomNav.Item>
            ))}
            <BottomNav.Indicator
              data-testid="indicator"
              data-left={values.indexOf(value) * WIDTH}
            />
          </div>
        </BottomNav.Root>
      )
    }

    it('starts a selection change from where it was and lands at rest', () => {
      const { getByText, getByTestId } = render(<Nav />)
      fireEvent.click(getByText('c'))
      const indicator = getByTestId('indicator')
      expect(indicator.style.getPropertyValue('--indicator-shift')).toBe('-200px')
      run(400)
      expect(indicator.style.getPropertyValue('--indicator-shift')).toBe('0px')
      expect(indicator.hasAttribute('data-lifted')).toBe(false)
      expect(frames).toHaveLength(0)
    })

    it('travels between distant tabs without highlighting the middle icon or bouncing past the capsule', () => {
      const { getByText, getByTestId } = render(<Nav />)
      const indicator = getByTestId('indicator')
      fireEvent.click(getByText('c'))
      for (let frame = 0; frame < 90; frame++) {
        run(1)
        expect(getByText('b').hasAttribute('data-under')).toBe(false)
        expect(parseFloat(indicator.style.getPropertyValue('--indicator-shift'))).toBeLessThan(2)
        expect(Number(indicator.style.getPropertyValue('--indicator-lift'))).toBeLessThanOrEqual(1)
        expect(Number(indicator.style.getPropertyValue('--indicator-stretch-x'))).toBeLessThanOrEqual(1.11)
      }
      expect(indicator.style.getPropertyValue('--indicator-shift')).toBe('0px')
    })

    it('preserves selection and drag targeting without animation under reduced motion', () => {
      vi.stubGlobal('matchMedia', () => ({ matches: true }))
      const onChange = vi.fn()
      const { getByText, getByTestId } = render(<Nav onChange={onChange} />)
      fireEvent.pointerDown(getByText('a'), { pointerId: 1, button: 0, clientX: 50 })
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 240 })
      run(10)
      expect(getByTestId('indicator').hasAttribute('data-lifted')).toBe(false)
      fireEvent.pointerUp(window, { pointerId: 1, clientX: 240 })
      expect(onChange.mock.calls).toEqual([['c']])
    })

    it('selects the item a slide is released on, once', () => {
      const onChange = vi.fn()
      const { getByText, getByTestId } = render(<Nav onChange={onChange} />)
      fireEvent.pointerDown(getByText('a'), { pointerId: 1, button: 0, clientX: 50 })
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 240 })
      run(30)
      expect(getByTestId('indicator').hasAttribute('data-lifted')).toBe(true)
      expect(getByText('c').hasAttribute('data-under')).toBe(true)
      expect(onChange).not.toHaveBeenCalled()
      fireEvent.pointerUp(window, { pointerId: 1, clientX: 240 })
      expect(onChange.mock.calls).toEqual([['c']])
    })

    it('stays on a tapped item until a router moves the value, and returns if it never does', () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      // A router changes the value later, when the next page arrives.
      const routed = (value: string) => (
        <BottomNav.Root value={value}>
          <div data-track="">
            {['a', 'b', 'c'].map((item, index) => (
              <BottomNav.Item key={item} value={item} data-left={index * WIDTH}>
                {item}
              </BottomNav.Item>
            ))}
            <BottomNav.Indicator
              data-testid="indicator"
              data-left={['a', 'b', 'c'].indexOf(value) * WIDTH}
            />
          </div>
        </BottomNav.Root>
      )
      const { getByText, getByTestId, rerender } = render(routed('a'))
      const indicator = getByTestId('indicator')
      const shift = () => indicator.style.getPropertyValue('--indicator-shift')

      fireEvent.pointerDown(getByText('c'), { pointerId: 1, button: 0, clientX: 250 })
      fireEvent.pointerUp(window, { pointerId: 1, clientX: 250 })
      fireEvent.click(getByText('c'))
      run(90)
      expect(shift()).toBe('200px')
      expect(indicator.hasAttribute('data-lifted')).toBe(false)
      expect(getByText('c').hasAttribute('data-under')).toBe(true)

      rerender(routed('c'))
      expect(shift()).toBe('0px')
      expect(getByText('c').hasAttribute('data-under')).toBe(false)
      run(5)

      fireEvent.click(getByText('a'))
      run(90)
      expect(shift()).toBe('-200px')
      act(() => void vi.advanceTimersByTime(2000))
      run(90)
      expect(shift()).toBe('0px')
      expect(getByText('a').hasAttribute('data-under')).toBe(false)
      vi.useRealTimers()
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
