import { StrictMode, useEffect, useState } from 'react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LayoutScope, useLayoutId } from '../src/layout-id'
import { Presence, useIsPresent } from '../src/presence'
import {
  animateBox,
  animate,
  animateTrack,
  blur,
  collapse,
  createMotionGroup,
  fade,
  fly,
  resolveTransition,
  sampleTrack,
  shareLayout,
  scale,
  simulate,
  simulateSystem,
  spring,
  doubleSpring,
  inertia,
  FRAME_MS,
  type Box,
} from '../src/motion'

/**
 * The size an element has by its own styles while a width or height animation overrides it. A test changes it
 * here to say that the content changed size mid-animation.
 */
const natural = new WeakMap<Element, Record<string, string>>()

/** A stand-in for the Web Animations API: records what was asked and lets the test move time. */
class FakeAnimation {
  effect: unknown = {}
  /** null until the browser has drawn a frame of it. A test that moves time has it drawn. */
  startTime: number | null = null
  cancelled = false
  finished: Promise<unknown>
  private time = 0
  private resolve!: (value: unknown) => void
  private reject!: (reason: unknown) => void
  private sized: string[]
  private drawn = false
  constructor(
    readonly element: Element,
    readonly keyframes: Keyframe[],
    readonly options: KeyframeAnimationOptions
  ) {
    this.finished = new Promise((resolve, reject) => {
      this.resolve = resolve
      this.reject = reject
    })
    const style = (element as HTMLElement).style
    this.sized = ['width', 'height'].filter((property) => property in keyframes[0]!)
    if (this.sized.length && !natural.has(element))
      natural.set(element, {
        width: style.getPropertyValue('width'),
        height: style.getPropertyValue('height'),
      })
    this.draw()
    // Whatever is set from here on comes from a test, after the code under test made the animation.
    queueMicrotask(() => (this.drawn = true))
  }
  get currentTime() {
    return this.time
  }
  set currentTime(value: number) {
    if (this.drawn) this.startTime = 0
    this.time = value
    this.draw()
  }
  /** Width and height keyframes change layout, which the code reads back: apply them as a browser would. */
  private draw() {
    const last = this.keyframes.length - 1
    const index = Math.round((this.time / Number(this.options.duration)) * last)
    const keyframe = this.keyframes[Math.min(Math.max(index, 0), last)]!
    for (const property of this.sized)
      (this.element as HTMLElement).style.setProperty(property, String(keyframe[property]))
  }
  cancel() {
    this.cancelled = true
    if (this.sized.length) {
      for (const [property, value] of Object.entries(natural.get(this.element) ?? {}))
        (this.element as HTMLElement).style.setProperty(property, value)
      natural.delete(this.element)
    }
    this.reject(new Error('AbortError'))
  }
  finish() {
    this.currentTime = Number(this.options.duration)
    this.resolve(this)
  }
}

let animations: FakeAnimation[]
let reduced: boolean
let resizeObservers: ResizeObserverCallback[]
/** How often any group started and stopped watching sizes. */
const watching = { observed: 0, disconnected: 0 }
/** Reports resized elements, each with its new width, to every group, as the browser's ResizeObserver would. */
const resize = (...targets: [Element, number][]) => {
  const entries = targets.map(([target, width]) => ({
    target,
    contentRect: { width },
  })) as unknown as ResizeObserverEntry[]
  for (const callback of resizeObservers) callback(entries, {} as ResizeObserver)
}
const boxes = new WeakMap<Element, Box | (() => Box)>()
const hidden = new WeakSet<Element>()

const running = (element: Element) =>
  animations.filter((animation) => animation.element === element && !animation.cancelled)
const settle = async (element?: Element) => {
  for (const animation of animations)
    if (!animation.cancelled && (!element || animation.element === element)) animation.finish()
  await act(async () => {
    await Promise.resolve()
  })
}
const place = (element: Element, left: number, top: number, width = 100, height = 40) =>
  boxes.set(element, { left, top, width, height })
/** Lays the element out like a row of a list: below the siblings before it that are still in the flow. */
const stack = (element: HTMLElement) =>
  boxes.set(element, () => {
    const before = Array.from(element.parentElement?.children ?? [])
      .slice(0, Array.from(element.parentElement?.children ?? []).indexOf(element))
      .filter((sibling) => (sibling as HTMLElement).style.position !== 'absolute')
    return { left: 0, top: before.length * 50, width: 100, height: 40 }
  })
const item = (id: string) => Object.assign(document.createElement('div'), { id })

beforeEach(() => {
  animations = []
  reduced = false
  resizeObservers = []
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: ResizeObserverCallback) {
        resizeObservers.push(callback)
      }
      observe() {
        watching.observed++
      }
      unobserve() {}
      disconnect() {
        watching.disconnected++
      }
    }
  )
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    value(this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
      const animation = new FakeAnimation(this, keyframes, options)
      animations.push(animation)
      return animation
    },
  })
  // happy-dom has no layout: boxes come from place(), and everything not marked hidden is rendered.
  Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: Element) {
      const box = boxes.get(this)
      return (typeof box === 'function' ? box() : box) ?? { left: 0, top: 0, width: 0, height: 0 }
    },
  })
  Object.defineProperty(Element.prototype, 'getClientRects', {
    configurable: true,
    value(this: Element) {
      return hidden.has(this) ? [] : [{}]
    },
  })
  for (const [property, key] of [
    ['offsetLeft', 'left'],
    ['offsetTop', 'top'],
    ['offsetWidth', 'width'],
    ['offsetHeight', 'height'],
  ] as const)
    Object.defineProperty(HTMLElement.prototype, property, {
      configurable: true,
      get(this: HTMLElement) {
        const box = boxes.get(this)
        return (typeof box === 'function' ? box() : box)?.[key] ?? 0
      },
    })
})
afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('spring integrator', () => {
  it('ends exactly on the target, at rest', () => {
    const track = simulate(spring({ duration: 0.3 }), [0], [1])
    expect(track.positions.length).toBeGreaterThan(2)
    expect(track.positions.at(-1)).toEqual([1])
    expect(track.velocities.at(-1)).toEqual([0])
    expect(track.duration).toBeCloseTo((track.positions.length - 1) * FRAME_MS)
  })
  it('overshoots only when it bounces', () => {
    const peak = (bounce: number) =>
      Math.max(...simulate(spring({ duration: 0.4, bounce }), [0], [1]).positions.map(([p]) => p!))
    expect(peak(0)).toBeLessThanOrEqual(1)
    expect(peak(0.4)).toBeGreaterThan(1.02)
  })
  it('moves every value of a vector on one clock', () => {
    const track = simulate(spring({ duration: 0.3 }), [0, 200], [1, -50])
    expect(track.positions.at(-1)).toEqual([1, -50])
    // The same spring acts on each value, so they are the same curve at different scales.
    const [progress, px] = track.positions[5]!
    expect((200 - px!) / 250).toBeCloseTo(progress!, 6)
  })
  it('accepts physical constants', () => {
    const light = simulate(spring({ stiffness: 400, damping: 40 }), [0], [1])
    const heavy = simulate(spring({ stiffness: 400, damping: 40, mass: 4 }), [0], [1])
    expect(heavy.duration).toBeGreaterThan(light.duration)
  })
  it('carries velocity into a reversal instead of stopping dead', () => {
    const opening = simulate(spring({ duration: 0.3 }), [0], [1])
    const mid = sampleTrack(opening, 80)
    expect(mid.velocity[0]).toBeGreaterThan(0)
    const closing = simulate(spring({ duration: 0.3 }), mid.position, [0], mid.velocity)
    const fromRest = simulate(spring({ duration: 0.3 }), mid.position, [0])
    // The forward momentum is still there one frame later: it has turned back less than a start from rest.
    expect(closing.velocities[0]).toEqual(mid.velocity)
    expect(closing.positions[1]![0]).toBeGreaterThan(fromRest.positions[1]![0]!)
    expect(closing.positions.at(-1)).toEqual([0])
  })
  it('samples between frames and clamps outside the track', () => {
    const track = simulate(spring({ duration: 0.3 }), [0], [1])
    const between = sampleTrack(track, FRAME_MS * 2.5).position[0]!
    expect(between).toBeCloseTo((track.positions[2]![0]! + track.positions[3]![0]!) / 2, 10)
    expect(sampleTrack(track, -5).position).toEqual([0])
    expect(sampleTrack(track, 1e6).position).toEqual([1])
  })
})

describe('physics', () => {
  const run = (
    physics: Parameters<typeof simulate>[0],
    from = [0],
    to = [1],
    velocity?: number[]
  ) => simulate(physics, from, to, velocity).positions.map(([p]) => p!)

  it('a double spring starts more gently than a spring and still arrives', () => {
    const single = run(spring({ duration: 0.3 }))
    const double = run(doubleSpring({ duration: 0.3 }))
    expect(double[2]!).toBeLessThan(single[2]! / 2)
    expect(double.at(-1)).toBe(1)
    expect(Math.max(...double)).toBeLessThanOrEqual(1.001)
    expect(double.length).toBeGreaterThan(single.length)
  })

  it('a softer follower starts later still', () => {
    const same = run(doubleSpring({ duration: 0.3 }))
    const soft = run(doubleSpring({ duration: 0.3, follower: 0.4 }))
    expect(soft[6]!).toBeLessThan(same[6]!)
  })

  it('a double spring taken over mid-flight keeps its position and speed', () => {
    const opening = simulate(doubleSpring({ duration: 0.3 }), [0], [1])
    const mid = sampleTrack(opening, 100)
    const closing = simulate(doubleSpring({ duration: 0.3 }), mid.position, [0], mid.velocity)
    expect(closing.positions[0]).toEqual(mid.position)
    // Still moving the way it was going: nothing stops dead, and nothing jumps.
    expect(closing.positions[1]![0]!).toBeGreaterThan(mid.position[0]!)
    expect(closing.positions.at(-1)).toEqual([0])
  })

  it('inertia speeds up all the way and stops on the target', () => {
    const track = simulate(inertia({ acceleration: 30 }), [0], [1])
    const steps = track.positions.slice(1, -1).map(([p], i) => p! - track.positions[i]![0]!)
    steps.forEach((step, i) => i && expect(step).toBeGreaterThan(steps[i - 1]!))
    expect(Math.max(...track.positions.map(([p]) => p!))).toBe(1)
    expect(track.positions.at(-1)).toEqual([1])
  })

  it('inertia runs toward a lower target too, and drag caps its speed', () => {
    expect(run(inertia({ acceleration: 30 }), [1], [0]).at(-1)).toBe(0)
    const free = simulate(inertia({ acceleration: 30 }), [0], [1])
    const dragged = simulate(inertia({ acceleration: 30, resistance: 4 }), [0], [1])
    expect(dragged.duration).toBeGreaterThan(free.duration)
    const top = Math.max(...dragged.velocities.map(([v]) => v!))
    expect(top).toBeLessThan(Math.sqrt(30 / 4) + 0.01)
  })

  it('takes any integrator with step and isSettled', () => {
    const linear = {
      step: ({ position }: { position: number }, target: number, dt: number) => ({
        position: Math.min(target, position + 4 * dt),
        velocity: 4,
      }),
      isSettled: ({ position }: { position: number }, target: number) => position >= target,
    }
    const track = simulate(linear, [0], [1])
    // A quarter of a second at 4 per second, give or take the frame it lands in.
    expect(Math.abs(track.duration - 250)).toBeLessThanOrEqual(FRAME_MS + 0.01)
    expect(track.positions.at(-1)).toEqual([1])
    expect(track.positions[3]![0]).toBeCloseTo(0.2)
  })

  it('a transition plays with the physics it names', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const group = createMotionGroup(host, { in: fade({ physics: inertia({ acceleration: 30 }) }) })
    const added = item('a')
    host.append(added)
    group.flush()
    const opacities = running(added)[0]!.keyframes.map((frame) => Number(frame.opacity))
    // Accelerating: halfway through the frames it has covered less than half the way.
    expect(opacities[Math.floor(opacities.length / 2)]!).toBeLessThan(0.5)
    expect(opacities.at(-1)).toBe(1)
    group.destroy()
  })
})

describe('animate', () => {
  it('bakes one keyframe per frame and plays them linearly', () => {
    const element = item('a')
    const playback = animate(element, {
      physics: spring({ duration: 0.3 }),
      from: [0],
      to: [1],
      frame: ([t = 0]) => ({ opacity: t }),
    })
    const [animation] = animations
    expect(animation!.options).toMatchObject({ easing: 'linear', fill: 'both' })
    expect(animation!.options.duration).toBe(playback.duration)
    expect(animation!.keyframes[0]).toEqual({ opacity: 0, offset: 0 })
    expect(animation!.keyframes.at(-1)).toEqual({ opacity: 1, offset: 1 })
    animation!.currentTime = 50
    expect(playback.sample().position[0]).toBeGreaterThan(0)
    expect(playback.sample().velocity[0]).toBeGreaterThan(0)
  })
  it('reports how it ended and releases the element on cancel', async () => {
    const element = item('a')
    const options = { physics: spring({ duration: 0.2 }), from: [0], to: [1], frame: () => ({}) }
    const played = animate(element, options)
    animations[0]!.finish()
    await expect(played.finished).resolves.toBe(true)
    const stopped = animate(element, options)
    stopped.cancel()
    await expect(stopped.finished).resolves.toBe(false)
    expect(animations[1]!.effect).toBeNull()
  })
  it('starts one frame in when it takes over a pose that is already on screen', () => {
    const options = { physics: spring({ duration: 0.3 }), from: [0], to: [1], frame: () => ({}) }
    animate(item('a'), options)
    animate(item('b'), { ...options, advance: true })
    expect(animations[0]!.currentTime).toBe(0)
    expect(animations[1]!.currentTime).toBeCloseTo(FRAME_MS)
  })
  it('settles at once where the browser cannot animate', async () => {
    const element = item('a')
    Object.defineProperty(element, 'animate', { value: undefined })
    const playback = animate(element, {
      physics: spring({ duration: 0.2 }),
      from: [0],
      to: [1],
      frame: () => ({}),
    })
    expect(playback.sample().position).toEqual([1])
    await expect(playback.finished).resolves.toBe(true)
  })
})

describe('transitions', () => {
  it('describe the absent look at 0 and the resting look at 1', () => {
    expect(fade().style(0)).toEqual({ opacity: 0 })
    expect(fade().style(1)).toEqual({ opacity: 1 })
    expect(fly({ y: 12 }).style(0)).toEqual({ opacity: 0, transform: 'translate3d(0px, 12px, 0)' })
    expect(fly({ y: 12 }).style(1)).toEqual({ opacity: 1, transform: 'translate3d(0px, 0px, 0)' })
    expect(scale({ from: 0.8 }).style(0).transform).toBe('scale(0.8)')
    expect(scale({ from: 0.8 }).style(1).transform).toBe('scale(1)')
    expect(blur({ amount: 6 }).style(0).filter).toBe('blur(6px)')
    expect(blur().style(1).filter).toBe('blur(0px)')
  })
  it('let a bounce overshoot motion but never opacity', () => {
    const style = fly({ y: 10 }).style(1.1)
    expect(style.opacity).toBe(1)
    expect(style.transform).toBe('translate3d(0px, -1px, 0)')
  })
  it('collapse measures the element and cancels the parent gap', () => {
    const list = document.createElement('div')
    list.style.cssText = 'display: flex; flex-direction: column; row-gap: 8px'
    const row = item('row')
    row.style.cssText = 'height: 40px; padding-top: 4px; padding-bottom: 4px; margin-bottom: 2px'
    list.append(row)
    document.body.append(list)
    const config = resolveTransition(collapse(), row)
    expect(config.style(1)).toMatchObject({
      height: '40px',
      paddingTop: '4px',
      marginBottom: '2px',
    })
    expect(config.style(0)).toMatchObject({
      height: '0px',
      paddingTop: '0px',
      marginBottom: '-8px',
      opacity: 0,
      overflow: 'hidden',
    })
  })
})

describe('layout animation', () => {
  const at = (box: Box) => ({
    position: [box.left, box.top, box.width, box.height],
    velocity: [0, 0, 0, 0],
  })
  const old: Box = { left: 0, top: 0, width: 100, height: 40 }

  it('draws the element at its old box and springs it home with translate', () => {
    const element = item('a')
    animateBox(element, at(old), { ...old, left: 120, top: 30 }, true, spring({ duration: 0.3 }))
    const { keyframes } = animations[0]!
    expect(keyframes[0]!.translate).toBe('-120px -30px')
    expect(keyframes.at(-1)!.translate).toBe('0px 0px')
    expect(keyframes[0]!.scale).toBeUndefined()
    expect(keyframes[0]!.transform).toBeUndefined()
  })
  it("adds to the element's own translate and scale instead of replacing them", () => {
    animateBox(item('a'), at(old), { ...old, left: 120 }, true, spring({ duration: 0.3 }))
    expect(animations[0]!.options.composite).toBe('add')
  })
  it('does nothing when the box did not move', () => {
    expect(animateBox(item('a'), at(old), old, true, spring({ duration: 0.3 }))).toBeUndefined()
    expect(animations).toHaveLength(0)
  })
  it("scales from the old size only in 'size' mode", () => {
    const next: Box = { left: 0, top: 0, width: 200, height: 40 }
    animateBox(item('a'), at(old), next, true, spring({ duration: 0.3 }))
    expect(animations[0]).toBeUndefined()
    animateBox(item('b'), at(old), next, 'size', spring({ duration: 0.3 }))
    expect(animations[0]!.keyframes[0]).toMatchObject({ scale: '0.5 1', translate: '0px 0px' })
    expect(animations[0]!.keyframes.at(-1)).toMatchObject({ scale: '1 1' })
  })
  it('continues from the sampled box and velocity when retargeted mid-flight', () => {
    const element = item('a')
    const first = animateBox(
      element,
      at(old),
      { ...old, left: 200 },
      true,
      spring({ duration: 0.4 })
    )!
    animations[0]!.currentTime = 100
    const mid = first.sample()
    expect(mid.position[0]).toBeGreaterThan(0)
    expect(mid.position[0]).toBeLessThan(200)
    animateBox(element, mid, { ...old, left: 0, top: 80 }, true, spring({ duration: 0.4 }), true)
    expect(animations[1]!.currentTime).toBeCloseTo(FRAME_MS)
    const { keyframes } = animations[1]!
    const [x, y] = String(keyframes[0]!.translate).split(' ').map(parseFloat)
    expect(x).toBeCloseTo(mid.position[0]!, 2)
    expect(y).toBe(-80)
    // It was moving right, and keeps doing so for a moment after being sent back left.
    expect(parseFloat(String(keyframes[1]!.translate))).toBeGreaterThan(x!)
  })
})

describe('motion group', () => {
  const list = (...ids: string[]) => {
    const host = document.createElement('div')
    host.append(...ids.map(item))
    document.body.append(host)
    return host
  }

  it('plays `in` for children that appear later, not for the ones it started with', async () => {
    const host = list('a', 'b')
    const group = createMotionGroup(host, { in: fade() })
    expect(animations).toHaveLength(0)
    const added = item('c')
    host.append(added)
    group.flush()
    expect(running(added)).toHaveLength(1)
    expect(running(added)[0]!.keyframes[0]).toMatchObject({ opacity: 0 })
    // Settled: the animation is removed so the element's own styles apply again.
    await settle()
    expect(running(added)).toHaveLength(0)
  })
  it('plays `in` for the first children too when asked', () => {
    const host = list('a', 'b')
    createMotionGroup(host, { in: fade(), initial: true })
    expect(animations).toHaveLength(2)
  })
  it('keeps a removed child in its place, inert, until `out` has played', async () => {
    const host = list('a', 'b', 'c')
    const onExitComplete = vi.fn()
    const group = createMotionGroup(host, { out: fade(), onExitComplete })
    const [, b] = Array.from(host.children) as HTMLElement[]
    b!.remove()
    group.flush()
    expect(Array.from(host.children).map((child) => child.id)).toEqual(['a', 'b', 'c'])
    expect(b!.inert).toBe(true)
    expect(running(b!)[0]!.keyframes.at(-1)).toMatchObject({ opacity: 0 })
    group.flush()
    expect(running(b!)).toHaveLength(1)
    await settle()
    expect(Array.from(host.children).map((child) => child.id)).toEqual(['a', 'c'])
    expect(onExitComplete).toHaveBeenCalledWith(b)
  })
  it('notices changes by itself', async () => {
    const host = list('a', 'b')
    createMotionGroup(host, { out: fade() })
    const a = host.firstElementChild as HTMLElement
    a.remove()
    await vi.waitFor(() => expect(a.parentNode).toBe(host))
    expect(host.firstElementChild).toBe(a)
  })
  it('reverses an entrance that is interrupted by removal', () => {
    const host = list('a')
    const group = createMotionGroup(host, { in: fly({ y: 20 }), out: fade() })
    const added = item('b')
    host.append(added)
    group.flush()
    running(added)[0]!.currentTime = 60
    added.remove()
    group.flush()
    const [exit] = running(added)
    // Same transition, played back from where it was: no jump to the `out` look.
    expect(exit!.keyframes[0]!.transform).toMatch(/^translate3d\(0px, \d/)
    expect(exit!.keyframes.at(-1)).toMatchObject({
      opacity: 0,
      transform: 'translate3d(0px, 20px, 0)',
    })
  })
  it('removes a leaving child even if its animation never reports finishing', () => {
    vi.useFakeTimers()
    const host = list('a')
    const group = createMotionGroup(host, { out: fade() })
    const a = host.firstElementChild as HTMLElement
    a.remove()
    group.flush()
    expect(a.parentNode).toBe(host)
    vi.advanceTimersByTime(5000)
    expect(a.parentNode).toBeNull()
  })
  it('respects reduced motion', () => {
    reduced = true
    const host = list('a', 'b')
    const group = createMotionGroup(host, { in: fade(), out: fade(), layout: true })
    host.firstElementChild!.remove()
    host.append(item('c'))
    group.flush()
    expect(animations).toHaveLength(0)
    expect(Array.from(host.children).map((child) => child.id)).toEqual(['b', 'c'])
  })
  it('leaves a hidden tree alone', () => {
    const host = list('a', 'b')
    const group = createMotionGroup(host, { in: fade(), out: fade(), layout: true })
    hidden.add(host)
    host.firstElementChild!.remove()
    host.append(item('c'))
    group.flush()
    expect(animations).toHaveLength(0)
    expect(host.children).toHaveLength(2)
  })
  it('moves the remaining children while a removed one exits out of the flow', async () => {
    const host = list('a', 'b', 'c')
    const [a, b, c] = Array.from(host.children) as HTMLElement[]
    place(a!, 0, 0)
    place(b!, 0, 50)
    place(c!, 0, 100)
    const group = createMotionGroup(host, { out: fade(), layout: true })
    a!.remove()
    place(b!, 0, 0)
    place(c!, 0, 50)
    group.flush()
    // The leaving child is out of the flow.
    expect(a!.style.position).toBe('absolute')
    // The others start where they were drawn and spring up.
    for (const moved of [b!, c!]) {
      const [flip] = running(moved)
      expect(flip!.keyframes[0]!.translate).toBe('0px 50px')
      expect(flip!.keyframes.at(-1)!.translate).toBe('0px 0px')
    }
    group.flush()
    expect(running(b!)).toHaveLength(1)
    await settle()
    expect(running(b!)).toHaveLength(0)
    expect(a!.parentNode).toBeNull()
  })
  it('holds a leaving child at its exact size and gives its styles back when it goes', async () => {
    const host = list('a', 'b')
    const a = host.firstElementChild as HTMLElement
    a.style.cssText = 'width: 100.09px; height: 27.5px; color: red;'
    place(a, 0, 0)
    const group = createMotionGroup(host, { out: fade(), layout: true })
    a.remove()
    group.flush()
    // offsetWidth would have said 100, and the text would wrap.
    expect(a.style.width).toBe('100.09px')
    expect(a.style.height).toBe('27.5px')
    expect(a.style.boxSizing).toBe('')
    await settle()
    expect(a.parentNode).toBeNull()
    expect(a.style.cssText).toBe('width: 100.09px; height: 27.5px; color: red;')
    expect(a.inert).toBe(false)
  })
  it('lets a leaving child return when it is inserted again', async () => {
    const host = list('a', 'b')
    const a = host.firstElementChild as HTMLElement
    place(a, 0, 0)
    const group = createMotionGroup(host, { out: fade(), layout: true })
    a.remove()
    group.flush()
    expect(a.inert).toBe(true)
    const [exit] = running(a)
    exit!.currentTime = 50
    host.append(a)
    group.flush()
    expect(a.inert).toBe(false)
    expect(a.style.position).toBe('')
    const back = running(a).find((animation) => 'opacity' in animation.keyframes[0]!)!
    expect(back.keyframes.at(-1)).toMatchObject({ opacity: 1 })
    expect(Number(back.keyframes[0]!.opacity)).toBeLessThan(1)
    await settle()
    expect(a.parentNode).toBe(host)
    expect(running(a)).toHaveLength(0)
  })
  it('does not animate a sticky child, whose offset follows scrolling', () => {
    const host = list('a', 'b')
    const [a, b] = Array.from(host.children) as HTMLElement[]
    a!.style.position = 'sticky'
    place(a!, 0, 0)
    place(b!, 0, 50)
    const group = createMotionGroup(host, { layout: true })
    place(a!, 0, 300)
    place(b!, 0, 80)
    group.flush()
    expect(running(a!)).toHaveLength(0)
    expect(running(b!)).toHaveLength(1)
  })
  it('animates under a display: contents container by measuring against the box above it', () => {
    const outer = document.createElement('section')
    const wrapper = document.createElement('div')
    wrapper.style.display = 'contents'
    const host = document.createElement('div')
    host.style.display = 'contents'
    host.append(item('a'))
    wrapper.append(host)
    outer.append(wrapper)
    document.body.append(outer)
    hidden.add(wrapper)
    hidden.add(host)
    const group = createMotionGroup(host, { in: fade(), container: wrapper })
    const added = item('b')
    host.append(added)
    group.flush()
    expect(running(added)).toHaveLength(1)
  })
  it('follows a child that resizes on its own instead of springing after it', () => {
    const host = list('a', 'b')
    const [a, b] = Array.from(host.children) as HTMLElement[]
    place(a!, 0, 0)
    place(b!, 0, 50)
    createMotionGroup(host, { layout: true })
    resize([host, 300], [a!, 100], [b!, 100])
    // a grows by itself: b is pushed down and the container grows taller, but no wider.
    place(a!, 0, 0, 100, 60)
    place(b!, 0, 70)
    resize([a!, 100], [host, 300])
    expect(animations).toHaveLength(0)
    // The new place was taken as it is: nothing is left to animate later.
    resize([host, 320])
    expect(animations).toHaveLength(0)
  })
  it('keeps a running move when a child then resizes, and continues it from the shifted box', () => {
    const host = list('a', 'b')
    const [a, b] = Array.from(host.children) as HTMLElement[]
    place(a!, 0, 0)
    place(b!, 0, 50)
    const group = createMotionGroup(host, { layout: true })
    place(b!, 200, 50)
    group.flush()
    const [flip] = running(b!)
    // A frame later the browser reports that a is one pixel taller, which pushes b down by one.
    place(a!, 0, 0, 100, 41)
    place(b!, 200, 51)
    resize([a!, 100])
    expect(running(b!)).toEqual([flip])
    // The next move starts from where b is drawn: still at the left, one pixel lower.
    place(b!, 400, 51)
    group.flush()
    expect(running(b!)[0]!.keyframes[0]!.translate).toBe('-400px 0px')
  })
  it('animates when the container alone was resized, as when an ancestor switches layout', () => {
    const host = list('a', 'b')
    const [a, b] = Array.from(host.children) as HTMLElement[]
    place(b!, 0, 50)
    createMotionGroup(host, { layout: true })
    resize([host, 300], [a!, 100], [b!, 100])
    // Same width, fixed-size children: only the container's entry arrives.
    place(b!, 110, 0)
    resize([host, 300])
    expect(running(b!)[0]!.keyframes[0]!.translate).toBe('-110px 50px')
  })
  it('follows a single child that widens a container fitted to its content', () => {
    const host = list('a', 'b')
    const [a, b] = Array.from(host.children) as HTMLElement[]
    place(b!, 110, 0)
    createMotionGroup(host, { layout: true })
    resize([host, 210], [a!, 100], [b!, 100])
    place(a!, 0, 0, 300, 40)
    place(b!, 310, 0)
    resize([host, 410], [a!, 300])
    expect(animations).toHaveLength(0)
  })
  it('notices a data attribute on the container that its styles key on', async () => {
    const host = list('a', 'b')
    const [, b] = Array.from(host.children) as HTMLElement[]
    place(b!, 0, 50)
    createMotionGroup(host, { layout: true })
    place(b!, 110, 0)
    host.dataset.orientation = 'horizontal'
    await vi.waitFor(() => expect(running(b!)).toHaveLength(1))
  })
  it('springs once when the container changes width, then follows while it keeps changing', () => {
    const host = list('a', 'b')
    const [, b] = Array.from(host.children) as HTMLElement[]
    place(b!, 0, 50)
    createMotionGroup(host, { layout: true })
    resize([host, 300], [b!, 100])
    place(b!, 200, 0)
    resize([host, 500], [host.firstElementChild!, 100], [b!, 100])
    const [first] = running(b!)
    expect(first!.keyframes[0]!.translate).toBe('-200px 50px')
    // The next step of the same resize starts no new spring; the first one settles on the moving box.
    place(b!, 210, 0)
    resize([host, 510], [host.firstElementChild!, 100], [b!, 100])
    expect(running(b!)).toEqual([first])
  })
  it('animates a layout switch on the container, with no child added or removed', async () => {
    const host = list('a', 'b')
    const [a, b] = Array.from(host.children) as HTMLElement[]
    place(a!, 0, 0)
    place(b!, 0, 50)
    createMotionGroup(host, { layout: true })
    // flex-direction: column → row
    place(b!, 110, 0)
    host.className = 'row'
    await vi.waitFor(() => expect(running(b!)).toHaveLength(1))
    expect(running(b!)[0]!.keyframes[0]!.translate).toBe('-110px 50px')
    expect(running(a!)).toHaveLength(0)
  })
  it('takes unnoticed moves as they are when told a change is coming', () => {
    const host = list('a', 'b')
    const [a, b] = Array.from(host.children) as HTMLElement[]
    place(a!, 0, 0)
    place(b!, 0, 50)
    const group = createMotionGroup(host, { layout: true })
    // Something outside moved b without the group hearing of it.
    place(b!, 0, 300)
    group.record()
    a!.remove()
    place(b!, 0, 250)
    group.flush()
    expect(running(b!)[0]!.keyframes[0]!.translate).toBe('0px 50px')
  })
  it('turns an exit around when a new element with the same identity appears', async () => {
    const host = list('a', 'b')
    const [a, b] = Array.from(host.children) as HTMLElement[]
    const stack = () => {
      const flow = Array.from(host.children).filter(
        (child) => (child as HTMLElement).style.position !== 'absolute'
      )
      flow.forEach((child, index) => place(child, 0, index * 50))
    }
    stack()
    const onExitComplete = vi.fn()
    const group = createMotionGroup(host, {
      out: fade(),
      in: fly({ y: 20 }),
      layout: true,
      identity: (element) => element.dataset.id,
      onExitComplete,
    })
    a!.dataset.id = 'one'
    a!.remove()
    stack()
    group.flush()
    running(a!).find((animation) => 'opacity' in animation.keyframes[0]!)!.currentTime = 60
    running(b!)[0]!.currentTime = 60
    // The same record comes back as a new element, at the end of the list this time.
    const again = item('a2')
    again.dataset.id = 'one'
    host.append(again)
    stack()
    group.flush()
    // The old element is gone at once, and its exit did not complete.
    expect(a!.parentNode).toBeNull()
    expect(a!.inert).toBe(false)
    expect(onExitComplete).not.toHaveBeenCalled()
    // The new one continues the fade from where it was, not the `in` transition from nothing.
    const [back] = running(again).filter((animation) => 'opacity' in animation.keyframes[0]!)
    expect(Number(back!.keyframes[0]!.opacity)).toBeGreaterThan(0)
    expect(Number(back!.keyframes[0]!.opacity)).toBeLessThan(1)
    expect(back!.keyframes[0]!.transform).toBeUndefined()
    expect(back!.keyframes.at(-1)).toMatchObject({ opacity: 1 })
    // And it travels from where the old one was drawn, at the top, to its new place below b.
    const [move] = running(again).filter((animation) => 'translate' in animation.keyframes[0]!)
    expect(move!.keyframes[0]!.translate).toBe('0px -50px')
    await settle()
    expect(running(again)).toHaveLength(0)
  })
  it('does not guess when two leaving children share an identity', () => {
    const host = list('a', 'b', 'c')
    const [a, b] = Array.from(host.children) as HTMLElement[]
    const group = createMotionGroup(host, {
      out: fade(),
      in: fly({ y: 20 }),
      identity: (element) => element.dataset.id,
    })
    a!.dataset.id = b!.dataset.id = 'same'
    a!.remove()
    b!.remove()
    group.flush()
    const again = item('d')
    again.dataset.id = 'same'
    host.append(again)
    group.flush()
    expect(a!.parentNode).toBe(host)
    expect(b!.parentNode).toBe(host)
    expect(running(again)[0]!.keyframes[0]).toMatchObject({ opacity: 0 })
  })
  it("springs the container's own size when a change alters it", async () => {
    const host = list('a', 'b')
    host.style.cssText = 'width: 200px; height: 100px'
    const group = createMotionGroup(host, { layout: true })
    // A child is gone and the container, sized by its content, is shorter.
    host.firstElementChild!.remove()
    host.style.height = '50px'
    group.flush()
    const [size] = running(host)
    expect(size!.keyframes[0]).toEqual({ height: '100px', offset: 0 })
    expect(size!.keyframes.at(-1)).toEqual({ height: '50px', offset: 1 })
    // Settled: the animation is removed and the container is sized by its content again.
    await settle()
    expect(running(host)).toHaveLength(0)
  })
  it("continues the container's size from where it is when the content changes again", () => {
    const host = list('a', 'b', 'c')
    host.style.cssText = 'width: 200px; height: 150px'
    const group = createMotionGroup(host, { layout: true })
    host.firstElementChild!.remove()
    host.style.height = '100px'
    group.flush()
    running(host)[0]!.currentTime = 80
    host.firstElementChild!.remove()
    natural.get(host)!.height = '50px'
    group.flush()
    const [size] = running(host)
    const start = parseFloat(String(size!.keyframes[0]!.height))
    expect(start).toBeLessThan(150)
    expect(start).toBeGreaterThan(100)
    expect(size!.keyframes.at(-1)!.height).toBe('50px')
  })
  it('swaps at once when an element is replaced by another with the same identity', () => {
    const host = list('a', 'b')
    const a = host.firstElementChild as HTMLElement
    a.dataset.id = 'one'
    const group = createMotionGroup(host, {
      in: fly({ y: 20 }),
      out: fade(),
      identity: (element) => element.dataset.id,
    })
    const other = item('a2')
    other.dataset.id = 'one'
    a.replaceWith(other)
    group.flush()
    expect(a.parentNode).toBeNull()
    // Nothing to see: the new element is fully present from its first frame.
    for (const animation of running(other))
      for (const keyframe of animation.keyframes) expect(keyframe).toMatchObject({ opacity: 1 })
  })
  it('does not guess when two arriving children share an identity', () => {
    const host = list('a', 'b')
    const a = host.firstElementChild as HTMLElement
    a.dataset.id = 'one'
    const group = createMotionGroup(host, {
      in: fly({ y: 20 }),
      out: fade(),
      identity: (element) => element.dataset.id,
    })
    a.remove()
    group.flush()
    const [first, second] = [item('c'), item('d')]
    first.dataset.id = second.dataset.id = 'one'
    host.append(first, second)
    group.flush()
    expect(a.parentNode).toBe(host)
    expect(running(first)[0]!.keyframes[0]).toMatchObject({ opacity: 0 })
    expect(running(second)[0]!.keyframes[0]).toMatchObject({ opacity: 0 })
  })
  it('measures the children with the container still at its starting size', () => {
    const host = list('a', 'b')
    const [, b] = Array.from(host.children) as HTMLElement[]
    host.style.cssText = 'width: 200px; height: 100px'
    // b is end-aligned: where it sits depends on how wide the container is drawn.
    boxes.set(b!, () => ({
      left: parseFloat(host.style.width) - 100,
      top: 0,
      width: 100,
      height: 40,
    }))
    const group = createMotionGroup(host, { layout: true })
    host.firstElementChild!.remove()
    host.style.width = '100px'
    group.flush()
    expect(running(host)[0]!.keyframes[0]).toEqual({ width: '200px', offset: 0 })
    // The container is still drawn 200px wide, so b has not moved yet: its own animation has nothing to
    // add, and the container's will carry it the rest of the way.
    expect(running(b!)).toHaveLength(0)
  })
  it("leaves the container's size alone when it is resized from outside", () => {
    const host = list('a')
    host.style.cssText = 'width: 200px; height: 100px'
    createMotionGroup(host, { layout: true })
    resize([host, 200])
    host.style.width = '300px'
    resize([host, 300])
    expect(running(host)).toHaveLength(0)
  })
  it('leaves the shared container free for another group when it is destroyed mid-animation', () => {
    const container = document.createElement('section')
    container.style.cssText = 'width: 200px; height: 100px'
    const hosts = [0, 1].map(() => {
      const host = document.createElement('div')
      host.style.display = 'contents'
      hidden.add(host)
      host.append(item('x'), item('y'))
      container.append(host)
      return host
    })
    document.body.append(container)
    const [first, second] = hosts.map((host) =>
      createMotionGroup(host, { layout: true, container })
    )
    hosts[0]!.firstElementChild!.remove()
    container.style.height = '50px'
    first!.flush()
    expect(running(container)).toHaveLength(1)
    first!.destroy()
    expect(running(container)).toHaveLength(0)
    // The other group is not left believing that the container is still being animated.
    const moved = hosts[1]!.lastElementChild as HTMLElement
    resize([container, 200], [moved, 100])
    place(moved, 60, 0)
    resize([container, 200])
    expect(running(moved)).toHaveLength(1)
    second!.destroy()
  })
  it('removes leaving children and animations when destroyed', () => {
    const host = list('a', 'b')
    const group = createMotionGroup(host, { out: fade() })
    const a = host.firstElementChild as HTMLElement
    a.remove()
    group.flush()
    group.destroy()
    expect(a.parentNode).toBeNull()
    expect(running(a)).toHaveLength(0)
  })
})

describe('motion group, driven by a framework', () => {
  const list = (...ids: string[]) => {
    const host = document.createElement('div')
    host.append(...ids.map(item))
    document.body.append(host)
    return host
  }

  it('plays the exit of a child that stays in the DOM, and leaves removing it to the caller', async () => {
    const host = list('a', 'b')
    const [a, b] = Array.from(host.children) as HTMLElement[]
    place(a!, 0, 0)
    place(b!, 0, 50)
    const done = vi.fn()
    const onExitsComplete = vi.fn()
    const group = createMotionGroup(host, { out: fade(), layout: true, onExitsComplete })
    group.leave([a!], done)
    place(b!, 0, 0)
    group.flush()
    expect(a!.inert).toBe(true)
    expect(a!.style.position).toBe('absolute')
    expect(running(b!)[0]!.keyframes[0]!.translate).toBe('0px 50px')
    await settle()
    // Finished, invisible, and still there: its owner removes it.
    expect(done).toHaveBeenCalledTimes(1)
    expect(onExitsComplete).toHaveBeenCalledTimes(1)
    expect(a!.parentNode).toBe(host)
    expect(running(a!).some((animation) => animation.keyframes.at(-1)!.opacity === 0)).toBe(true)
    a!.remove()
    group.flush()
    expect(a!.parentNode).toBeNull()
    expect(running(a!)).toHaveLength(0)
  })
  it('does not remove a kept child when the group is destroyed', () => {
    const host = list('a', 'b')
    const a = host.firstElementChild as HTMLElement
    place(a, 0, 0)
    const group = createMotionGroup(host, { out: fade(), layout: true })
    group.leave([a])
    group.flush()
    group.destroy()
    // Still its owner's to remove, and as it was before it left.
    expect(a.parentNode).toBe(host)
    expect(a.inert).toBe(false)
    expect(a.style.position).toBe('')
  })
  it('gives back only the styles it wrote, and only where they are still its own', () => {
    const host = list('a', 'b')
    const a = host.firstElementChild as HTMLElement
    a.style.cssText = 'width: 80px; color: blue'
    place(a, 0, 0)
    const group = createMotionGroup(host, { out: fade(), layout: true })
    group.leave([a])
    group.flush()
    // Its owner rewrites the style while it is leaving, as a child returning with new props would.
    a.style.color = 'red'
    a.style.top = '12px'
    group.stay([a])
    expect(a.style.color).toBe('red')
    expect(a.style.top).toBe('12px')
    expect(a.style.width).toBe('80px')
    expect(a.style.position).toBe('')
  })
  it('lets a kept child stay, from wherever its exit had got to', () => {
    const host = list('a')
    const a = host.firstElementChild as HTMLElement
    const done = vi.fn()
    const group = createMotionGroup(host, { out: fade() })
    group.leave([a], done)
    running(a)[0]!.currentTime = 60
    group.stay([a])
    expect(a.inert).toBe(false)
    const [back] = running(a)
    expect(Number(back!.keyframes[0]!.opacity)).toBeLessThan(1)
    expect(back!.keyframes.at(-1)).toMatchObject({ opacity: 1 })
    expect(done).not.toHaveBeenCalled()
  })
  it('staggers children that appear together', () => {
    const host = list()
    const group = createMotionGroup(host, { in: fade(), stagger: 0.05 })
    host.append(item('a'), item('b'), item('c'))
    group.flush()
    expect(animations.map((animation) => animation.options.delay ?? 0)).toEqual([0, 50, 100])
  })
  it('moves the siblings of a wrapper host that share its container', () => {
    const container = document.createElement('section')
    const host = document.createElement('div')
    host.style.display = 'contents'
    hidden.add(host)
    const footer = item('footer')
    host.append(item('a'), item('b'))
    container.append(host, footer)
    document.body.append(container)
    const [a, b] = Array.from(host.children) as HTMLElement[]
    place(a!, 0, 0)
    place(b!, 0, 50)
    place(footer, 0, 100)
    const group = createMotionGroup(host, { layout: true, container })
    a!.remove()
    place(b!, 0, 0)
    place(footer, 0, 50)
    group.flush()
    expect(running(footer)[0]!.keyframes[0]!.translate).toBe('0px 50px')
  })
  it('follows a container whose inline style is written over and over', async () => {
    const host = list('a', 'b')
    const [, b] = Array.from(host.children) as HTMLElement[]
    place(b!, 0, 50)
    createMotionGroup(host, { layout: true })
    place(b!, 10, 50)
    host.style.setProperty('--width', '1')
    await vi.waitFor(() => expect(running(b!)).toHaveLength(1))
    const [first] = running(b!)
    // The next step of the same drag, right away: not answered with another spring.
    place(b!, 20, 50)
    host.style.setProperty('--width', '2')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(running(b!)).toEqual([first])
  })
  it('answers every change of a state attribute, however close together', async () => {
    const host = list('a', 'b')
    const [, b] = Array.from(host.children) as HTMLElement[]
    place(b!, 0, 50)
    createMotionGroup(host, { layout: true })
    place(b!, 10, 50)
    host.dataset.pressed = ''
    await vi.waitFor(() => expect(running(b!)).toHaveLength(1))
    const [first] = running(b!)
    place(b!, 110, 0)
    host.dataset.state = 'open'
    await vi.waitFor(() => expect(running(b!)[0]).not.toBe(first))
  })
  it('reads nothing while sizes keep changing, and once when they have stopped', async () => {
    const host = list('a', 'b')
    const [a, b] = Array.from(host.children) as HTMLElement[]
    place(b!, 0, 50)
    const group = createMotionGroup(host, { layout: true })
    resize([host, 300], [a!, 100], [b!, 100])
    let reads = 0
    boxes.set(b!, () => (reads++, { left: 0, top: 50 + reads, width: 100, height: 40 }))
    resize([a!, 100])
    const afterFirst = reads
    for (let step = 0; step < 5; step++) resize([a!, 100])
    expect(reads).toBe(afterFirst)
    await new Promise((resolve) => setTimeout(resolve, 220))
    expect(reads).toBeGreaterThan(afterFirst)
    expect(animations).toHaveLength(0)
    group.destroy()
  })
  it("stops watching sizes while the container's own size is animated", async () => {
    const host = list('a', 'b')
    host.style.cssText = 'width: 200px; height: 100px'
    const group = createMotionGroup(host, { layout: true })
    const before = { ...watching }
    host.firstElementChild!.remove()
    host.style.height = '50px'
    group.flush()
    expect(running(host)).toHaveLength(1)
    expect(watching.disconnected).toBe(before.disconnected + 1)
    const observed = watching.observed
    await settle()
    // Watching again, container and child.
    expect(watching.observed).toBe(observed + 2)
    group.destroy()
  })
  it('works out where a child is from how far the container has got', () => {
    const host = list('a', 'b')
    const [, b] = Array.from(host.children) as HTMLElement[]
    host.style.cssText = 'width: 200px; height: 100px'
    // b is end-aligned: where it sits depends on how wide the container is drawn.
    boxes.set(b!, () => ({
      left: parseFloat(host.style.width) - 100,
      top: 0,
      width: 100,
      height: 40,
    }))
    const group = createMotionGroup(host, { layout: true })
    host.firstElementChild!.remove()
    host.style.width = '100px'
    group.flush()
    const size = running(host)[0]!
    size.currentTime = Number(size.options.duration) / 2
    const width = parseFloat(host.style.width)
    expect(width).toBeLessThan(200)
    expect(width).toBeGreaterThan(100)
    // Mid-way, something else moves b down. It starts from where it is drawn now, not from either end.
    boxes.set(b!, () => ({ left: 0, top: 60, width: 100, height: 40 }))
    natural.get(host)!.width = '100px'
    group.flush()
    const [x, y] = String(running(b!)[0]!.keyframes[0]!.translate).split(' ').map(parseFloat)
    expect(x).toBeCloseTo(width - 100, 0)
    expect(y).toBe(-60)
  })
})

describe('shared layout', () => {
  const at = (element: HTMLElement, left: number, top: number, width = 40, height = 4) => {
    place(element, left, top, width, height)
    document.body.append(element)
    return element
  }

  it('starts the new element at the box the old one was drawn at', async () => {
    const first = at(item('one'), 0, 30)
    const release = shareLayout(first, 'underline')
    expect(animations).toHaveLength(0)
    release()
    first.remove()
    const second = at(item('two'), 100, 30, 80)
    shareLayout(second, 'underline')
    const [move] = running(second)
    expect(move!.keyframes[0]).toMatchObject({ translate: '-100px 0px', scale: '0.5 1' })
    expect(move!.keyframes.at(-1)).toMatchObject({ translate: '0px 0px', scale: '1 1' })
    expect(move!.options.composite).toBe('add')
    await settle()
    expect(running(second)).toHaveLength(0)
  })
  it('does not connect elements that were not there together', async () => {
    const first = at(item('one'), 0, 30)
    shareLayout(first, 'underline')()
    first.remove()
    await new Promise((resolve) => setTimeout(resolve, 150))
    shareLayout(at(item('two'), 100, 30), 'underline')
    expect(animations).toHaveLength(0)
  })
  it('keeps ids apart', () => {
    shareLayout(at(item('one'), 0, 30), 'a')()
    shareLayout(at(item('two'), 100, 30), 'b')
    expect(animations).toHaveLength(0)
  })
  it('hides the element it took over from, and gives the place back when it goes', async () => {
    const card = at(item('card'), 0, 200, 100, 60)
    shareLayout(card, 'hero')
    const dialog = at(item('dialog'), 300, 40, 200, 120)
    const release = shareLayout(dialog, 'hero')
    // The dialog starts on the card, and the card is unseen while the dialog stands in for it.
    expect(running(dialog)[0]!.keyframes[0]).toMatchObject({
      translate: '-300px 160px',
      scale: '0.5 0.5',
    })
    const hidden = running(card).find((animation) => animation.keyframes[0]!.opacity === 0)
    expect(hidden).toBeDefined()
    await settle(dialog)
    release()
    dialog.remove()
    // The card is seen again and comes back from where the dialog was.
    expect(running(card).some((animation) => animation.keyframes[0]!.opacity === 0)).toBe(false)
    const [back] = running(card)
    expect(back!.keyframes[0]).toMatchObject({ translate: '300px -160px', scale: '2 2' })
    expect(back!.keyframes.at(-1)).toMatchObject({ translate: '0px 0px', scale: '1 1' })
  })
  it('keeps the same id apart in different scopes', () => {
    function Tabs() {
      const [active, setActive] = useState('one')
      const underline = useLayoutId('tabs')
      return (
        <nav>
          {['one', 'two'].map((tab) => (
            <button key={tab} onClick={() => setActive(tab)}>
              {tab === active && <span ref={underline} className="line" />}
            </button>
          ))}
        </nav>
      )
    }
    const { container } = render(
      <>
        <LayoutScope>
          <Tabs />
        </LayoutScope>
        <LayoutScope>
          <Tabs />
        </LayoutScope>
      </>
    )
    const [first, second] = Array.from(container.querySelectorAll('.line'))
    place(first!, 0, 30)
    place(second!, 500, 30)
    // Two lines under one id would be a stack: the second would start on the first and hide it.
    expect(running(first!)).toHaveLength(0)
    expect(running(second!)).toHaveLength(0)
  })
  it('moves a React ref from one element to the next', () => {
    function Tabs() {
      const [active, setActive] = useState('one')
      const underline = useLayoutId('tabs')
      return (
        <nav>
          {['one', 'two'].map((tab) => (
            <button key={tab} onClick={() => setActive(tab)}>
              {tab}
              {tab === active && <span ref={underline} className="line" />}
            </button>
          ))}
        </nav>
      )
    }
    const { container } = render(<Tabs />)
    place(container.querySelector('.line')!, 0, 30)
    act(() => container.querySelectorAll('button')[1]!.click())
    const line = container.querySelector('.line')!
    expect(line.parentElement!.textContent).toBe('two')
    // The old line was drawn 30px down; the new one starts there and springs to its own place.
    expect(running(line)[0]!.keyframes[0]!.translate).toBe('0px 30px')
  })
})

describe('Presence', () => {
  function List({
    strict = false,
    ...props
  }: Partial<React.ComponentProps<typeof Presence>> & { strict?: boolean }) {
    const [ids, setIds] = useState(['a', 'b', 'c'])
    const tree = (
      <section>
        <button onClick={() => setIds((current) => current.slice(1))}>remove</button>
        <button onClick={() => setIds((current) => [...current, `n${current.length}`])}>add</button>
        <Presence in={fade()} out={fade()} {...props}>
          {ids.map((id) => (
            <p key={id} id={id}>
              {id}
            </p>
          ))}
        </Presence>
      </section>
    )
    return strict ? <StrictMode>{tree}</StrictMode> : tree
  }
  const ids = (container: Element) => Array.from(container.querySelectorAll('p')).map((p) => p.id)
  const click = (container: Element, label: string) =>
    act(() => {
      Array.from(container.querySelectorAll('button'))
        .find((button) => button.textContent === label)!
        .click()
    })

  it('wraps its children without taking a box', () => {
    const { container } = render(<List />)
    const wrapper = container.querySelector('p')!.parentElement!
    expect(wrapper.style.display).toBe('contents')
    expect(animations).toHaveLength(0)
  })
  it('keeps a child React removed until its exit has played', async () => {
    const { container } = render(<List />)
    const a = container.querySelector('#a')!
    click(container, 'remove')
    expect(ids(container)).toEqual(['a', 'b', 'c'])
    expect(running(a)).toHaveLength(1)
    await settle()
    expect(ids(container)).toEqual(['b', 'c'])
  })
  it('plays `in` for children React adds', () => {
    const { container } = render(<List />)
    click(container, 'add')
    expect(running(container.querySelector('#n3')!)).toHaveLength(1)
  })
  it('survives StrictMode without animating the first render', async () => {
    const { container } = render(<List strict />)
    expect(animations).toHaveLength(0)
    click(container, 'remove')
    expect(ids(container)).toEqual(['a', 'b', 'c'])
    await settle()
    expect(ids(container)).toEqual(['b', 'c'])
  })
  it('uses the child as host with asChild', () => {
    const { container } = render(
      <Presence asChild in={fade()}>
        <ul className="grid">
          <li>one</li>
        </ul>
      </Presence>
    )
    expect(container.firstElementChild!.tagName).toBe('UL')
    expect(container.querySelector('ul')!.style.display).toBe('')
  })
  it('moves siblings when React removes one', () => {
    const { container } = render(<List layout />)
    const [a, b, c] = Array.from(container.querySelectorAll('p'))
    for (const row of [a!, b!, c!]) stack(row)
    // The group first sees these boxes right before React's next commit.
    click(container, 'remove')
    expect(a!.style.position).toBe('absolute')
    expect(a!.style.top).toBe('0px')
    for (const moved of [b!, c!])
      expect(running(moved).map((flip) => flip.keyframes[0]!.translate)).toEqual(['0px 50px'])
  })
  it('keeps a leaving child mounted, and turns its exit around with its state intact', async () => {
    function Note() {
      const [text, setText] = useState('')
      return <input className="note" value={text} onChange={(e) => setText(e.target.value)} />
    }
    function Undo() {
      const [shown, setShown] = useState(true)
      return (
        <section>
          <button onClick={() => setShown((value) => !value)}>toggle</button>
          <Presence in={fly({ y: 20 })} out={fade()}>
            <p key="first" id="first" />
            {shown && <Note key="note" />}
          </Presence>
        </section>
      )
    }
    const { container } = render(<Undo />)
    const note = container.querySelector<HTMLInputElement>('.note')!
    fireEvent.change(note, { target: { value: 'draft' } })
    click(container, 'toggle')
    expect(note.inert).toBe(true)
    running(note)[0]!.currentTime = 60
    click(container, 'toggle')
    // The same element, still holding what was typed, and usable again.
    expect(container.querySelectorAll('.note')).toHaveLength(1)
    expect(container.querySelector('.note')).toBe(note)
    expect(note.value).toBe('draft')
    expect(note.inert).toBe(false)
    const [back] = running(note)
    expect(Number(back!.keyframes[0]!.opacity)).toBeGreaterThan(0)
    expect(Number(back!.keyframes[0]!.opacity)).toBeLessThan(1)
    expect(back!.keyframes[0]!.transform).toBeUndefined()
    expect(back!.keyframes.at(-1)).toMatchObject({ opacity: 1 })
    await settle()
    expect(container.querySelector('.note')).toBe(note)
    expect(running(note)).toHaveLength(0)
  })
  it('finds an element through its ref even when the order says nothing', async () => {
    // Two keys, three elements: the order alone cannot tell which is whose.
    function Mixed() {
      const [shown, setShown] = useState(true)
      return (
        <section>
          <button onClick={() => setShown((value) => !value)}>toggle</button>
          <Presence out={fade()}>
            {shown && <input key="field" className="field" defaultValue="" />}
            <Pair key="pair" />
          </Presence>
        </section>
      )
    }
    function Pair() {
      return (
        <>
          <i />
          <b />
        </>
      )
    }
    const { container } = render(<Mixed />)
    const field = container.querySelector<HTMLInputElement>('.field')!
    fireEvent.change(field, { target: { value: 'kept' } })
    click(container, 'toggle')
    running(field)[0]!.currentTime = 40
    click(container, 'toggle')
    expect(container.querySelector('.field')).toBe(field)
    expect(field.value).toBe('kept')
    await settle()
  })
  it('unmounts a leaving child only when its exit has finished', async () => {
    const unmounted = vi.fn()
    function Row() {
      useEffect(() => unmounted, [])
      return <p className="row" />
    }
    function Rows() {
      const [shown, setShown] = useState(true)
      return (
        <section>
          <button onClick={() => setShown(false)}>remove</button>
          <Presence out={fade()}>{shown && <Row key="row" />}</Presence>
        </section>
      )
    }
    const { container } = render(<Rows />)
    click(container, 'remove')
    expect(unmounted).not.toHaveBeenCalled()
    expect(container.querySelector('.row')).not.toBeNull()
    await settle()
    expect(unmounted).toHaveBeenCalledTimes(1)
    expect(container.querySelector('.row')).toBeNull()
  })
  it('tells a child that it is on its way out', () => {
    function Row() {
      return <p className="row">{useIsPresent() ? 'here' : 'leaving'}</p>
    }
    function Rows() {
      const [shown, setShown] = useState(true)
      return (
        <section>
          <button onClick={() => setShown(false)}>remove</button>
          <Presence out={fade()}>{shown && <Row key="row" />}</Presence>
        </section>
      )
    }
    const { container } = render(<Rows />)
    expect(container.querySelector('.row')!.textContent).toBe('here')
    click(container, 'remove')
    expect(container.querySelector('.row')!.textContent).toBe('leaving')
  })
  it('animates every element of a child that renders several', async () => {
    function Pair({ id }: { id: string }) {
      return (
        <>
          <dt className={id} />
          <dd className={id} />
        </>
      )
    }
    function Terms() {
      const [ids, setIds] = useState(['a', 'b'])
      return (
        <section>
          <button onClick={() => setIds(['b'])}>remove</button>
          <button onClick={() => setIds((list) => [...list, 'c'])}>add</button>
          <Presence in={fade()} out={fade()}>
            {ids.map((id) => (
              <Pair key={id} id={id} />
            ))}
          </Presence>
        </section>
      )
    }
    const { container } = render(<Terms />)
    click(container, 'add')
    expect(
      Array.from(container.querySelectorAll('.c')).map((node) => running(node).length)
    ).toEqual([1, 1])
    const pair = Array.from(container.querySelectorAll('.a'))
    click(container, 'remove')
    expect(pair.map((node) => running(node).length)).toEqual([1, 1])
    expect(container.querySelectorAll('.a')).toHaveLength(2)
    await settle()
    expect(container.querySelectorAll('.a')).toHaveLength(0)
    expect(container.querySelectorAll('.b')).toHaveLength(2)
  })
  it("holds new children back in mode='wait' until the leaving ones have gone", async () => {
    const onExitComplete = vi.fn()
    function Steps() {
      const [step, setStep] = useState(1)
      return (
        <section>
          <button onClick={() => setStep((value) => value + 1)}>next</button>
          <Presence mode="wait" in={fade()} out={fade()} onExitComplete={onExitComplete}>
            <p key={step} className="step">
              {step}
            </p>
          </Presence>
        </section>
      )
    }
    const { container } = render(<Steps />)
    click(container, 'next')
    // Only the old step is on screen while it leaves.
    expect(Array.from(container.querySelectorAll('.step')).map((p) => p.textContent)).toEqual(['1'])
    expect(onExitComplete).not.toHaveBeenCalled()
    await settle()
    expect(Array.from(container.querySelectorAll('.step')).map((p) => p.textContent)).toEqual(['2'])
    expect(onExitComplete).toHaveBeenCalledTimes(1)
    expect(running(container.querySelector('.step')!)[0]!.keyframes[0]).toMatchObject({
      opacity: 0,
    })
  })
  it('reads `out` when the child leaves, so it can depend on the current state', () => {
    function Carousel() {
      const [state, setState] = useState({ page: 0, direction: 1 })
      return (
        <section>
          <button onClick={() => setState({ page: state.page - 1, direction: -1 })}>back</button>
          <Presence out={fly({ x: -100 * state.direction })}>
            <p key={state.page} className="page" />
          </Presence>
        </section>
      )
    }
    const { container } = render(<Carousel />)
    const page = container.querySelector('.page')!
    click(container, 'back')
    // Going back: the page that leaves exits to the right, though it was rendered with direction 1.
    expect(running(page)[0]!.keyframes.at(-1)!.transform).toBe('translate3d(100px, 0px, 0)')
  })
  it('removes leaving children when it unmounts', () => {
    const { container, unmount } = render(<List />)
    click(container, 'remove')
    unmount()
    expect(document.querySelector('#a')).toBeNull()
  })
})

describe('systems', () => {
  const follow = spring({ stiffness: 300, damping: 32 })
  it('lets a target follow another value, and lands on the targets as they stand at rest', () => {
    const track = simulateSystem(
      [
        { physics: spring({ stiffness: 360, damping: 32 }), from: 0, to: 200 },
        { physics: follow, from: 0, to: 0 },
      ],
      {
        substeps: 4,
        // The second value follows the speed of the first.
        couple: ([lead], targets) => (targets[1] = Math.min(0.1, Math.abs(lead!.velocity) / 6000)),
      }
    )
    const stretch = track.positions.map((row) => row[1]!)
    expect(Math.max(...stretch)).toBeGreaterThan(0.05)
    expect(Math.max(...stretch)).toBeLessThanOrEqual(0.1)
    expect(track.positions.at(-1)).toEqual([200, 0])
    expect(track.velocities.at(-1)).toEqual([0, 0])
    expect(track.duration).toBeCloseTo((track.positions.length - 1) * FRAME_MS)
  })

  it('gives each value its own physics and carries its velocity in', () => {
    const track = simulateSystem([
      { physics: spring({ duration: 0.2 }), from: 0, to: 1 },
      { physics: spring({ duration: 0.6 }), from: 0, to: 1, velocity: -4 },
    ])
    expect(track.positions[6]![0]).toBeGreaterThan(track.positions[6]![1]!)
    // Thrown backwards, the second one goes below where it started before it comes round.
    expect(track.positions[1]![1]).toBeLessThan(0)
  })

  it('plays one track on several elements in step, each with its own frame', () => {
    const a = item('a')
    const b = item('b')
    const track = simulateSystem([{ physics: spring({ duration: 0.3 }), from: 0, to: 100 }])
    const first = animateTrack(a, track, { frame: ([x]) => ({ translate: `${x}px 0` }) })
    const second = animateTrack(b, track, {
      frame: ([x], [speed]) => ({ opacity: x! / 100, scale: `${1 + Math.abs(speed!) / 1e4}` }),
      pseudoElement: '::after',
    })
    const [one, two] = animations.slice(-2)
    expect(one!.options.duration).toBe(two!.options.duration)
    expect(one!.keyframes).toHaveLength(two!.keyframes.length)
    expect(two!.options.pseudoElement).toBe('::after')
    expect(one!.keyframes.at(-1)!.translate).toBe('100px 0')
    expect(two!.keyframes.at(-1)).toMatchObject({ opacity: 1, scale: '1' })
    expect(first.to).toEqual([100])
    expect(second.duration).toBe(track.duration)
  })
})
