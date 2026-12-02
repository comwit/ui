/**
 * A motion group animates the element children of one host: children that appear, children that are removed,
 * and children that stay but move.
 *
 *   const group = createMotionGroup(list, { in: fly({ y: 12 }), out: fade(), layout: true })
 *   list.append(item)   // springs in
 *   item.remove()       // stays until its exit has played, the others move into its place
 *
 * The group keeps everything it knows about a child (its last layout box, its running animations, whether it is
 * leaving) in its own state, keyed by DOM node. Children need no keys, refs or registration, and two groups
 * share nothing.
 *
 * - Appear: a child added after the group started plays the `in` transition.
 * - Leave: a child removed from the host is put back where it was, made inert, and removed for good when the
 *   `out` transition has played. It is the same node, not a clone, so its images, form values and canvases are
 *   intact. The framework has already unmounted it: it no longer responds to anything.
 * - Move: after every change each remaining child is measured, and one whose layout box changed springs from
 *   where it was drawn to its new place. With `layout`, a leaving child is taken out of the flow at once, so
 *   the others move while it exits.
 *
 * Changes are noticed by a MutationObserver on the host's child list and on the container's class and style,
 * by a ResizeObserver on the container and the children, and by explicit flush() calls. All of them run before
 * the next paint, and flush() is idempotent, so it does not matter how many of them report one change.
 *
 * Children of a host that is itself removed do not play exits: the observer sees nothing, as it should.
 */

import { animateSpring, canAnimate, prefersReducedMotion, type SpringAnimation } from './animate'
import {
  animateBox,
  currentBox,
  measureBox,
  popLayout,
  sameBox,
  type Box,
  type LayoutMode,
} from './layout'
import type { SpringConfig } from './spring'
import { resolveTransition, type Transition, type TransitionConfig } from './transition'

export interface MotionGroupOptions {
  /** Transition for children that appear. */
  in?: Transition | false | null
  /** Transition for children that are removed. They stay in the DOM until it settles. */
  out?: Transition | false | null
  /**
   * Animate children whose layout box changes: siblings closing a gap, a reorder, a flex direction or grid
   * column change. true moves them, 'size' also scales them from their old size.
   */
  layout?: LayoutMode
  /** Spring for layout animation. */
  spring?: SpringConfig
  /** Also play `in` for the children present when the group starts. */
  initial?: boolean
  /** 'user' (default) follows prefers-reduced-motion, 'always' never animates, 'never' always animates. */
  reducedMotion?: 'user' | 'always' | 'never'
  /** Called after a removed child has finished its exit and left the DOM. */
  onExitComplete?: (element: HTMLElement) => void
  /**
   * The box that lays the children out. Defaults to the host; pass the host's parent when the host is a
   * `display: contents` wrapper. Layout is measured relative to it and its class and style are watched.
   */
  container?: Element | null
}

export interface MotionGroup {
  configure(options: MotionGroupOptions): void
  /**
   * Call right before changing the DOM, when you can: boxes that moved unnoticed since the last flush are
   * taken as they are, instead of being animated from where they used to be.
   */
  record(): void
  /** Handle every pending change now. The observers call it too; calling it again is harmless. */
  flush(): void
  /** Stop observing, remove leaving children and every animation. */
  destroy(): void
}

interface Item {
  exiting: boolean
  /** Enter/exit playback and the transition it is drawn with. */
  presence?: { animation: SpringAnimation; config: TransitionConfig }
  /** The layout box the child was last seen at, and the animation that is taking it there. */
  box?: Box
  flip?: SpringAnimation
  /** Out of the flow: its box no longer says anything about the layout. */
  popped?: boolean
  timer?: ReturnType<typeof setTimeout>
}

const ENTER: SpringConfig = { duration: 0.3 }
const EXIT: SpringConfig = { duration: 0.2 }
const LAYOUT: SpringConfig = { duration: 0.35 }
/** While the window is being resized, layout follows the viewport directly instead of chasing it with springs. */
const RESIZE_QUIET_MS = 150
/**
 * A leaving child is removed this long after its exit should have ended even if the animation never reports
 * finishing (a throttled background tab, an element the browser stopped rendering).
 */
const EXIT_SLACK_MS = 400

export function createMotionGroup(
  host: HTMLElement,
  initial: MotionGroupOptions = {}
): MotionGroup {
  let options = initial
  let started = false
  let destroyed = false
  let lastResize = -Infinity
  /** The host's element children as of the last flush, leaving ones included. */
  let order: HTMLElement[] = []
  const items = new Map<HTMLElement, Item>()
  const container = () => (options.container === undefined ? host : options.container)

  const allowed = () =>
    options.reducedMotion === 'never' ||
    (options.reducedMotion !== 'always' && !prefersReducedMotion())
  /** Inside display: none (a hidden route, a closed tab panel) nothing is laid out: nothing can be measured or seen. */
  const rendered = () => (container() ?? host).getClientRects().length > 0
  const children = () =>
    Array.from(host.children).filter((node): node is HTMLElement => node instanceof HTMLElement)

  /** Springs presence toward `to`, continuing from the running transition when there is one. */
  const play = (
    element: HTMLElement,
    item: Item,
    config: TransitionConfig,
    to: 0 | 1,
    fallback: SpringConfig
  ) => {
    const from = item.presence?.animation.sample() ?? { position: [1 - to], velocity: [0] }
    item.presence?.animation.cancel()
    const animation = animateSpring(element, {
      spring: config.spring ?? fallback,
      from: from.position,
      to: [to],
      velocity: from.velocity,
      frame: ([t = 0]) => config.style(t),
    })
    item.presence = { animation, config }
    return animation
  }

  const forget = (element: HTMLElement) => {
    const item = items.get(element)
    if (!item) return
    item.presence?.animation.cancel()
    item.flip?.cancel()
    clearTimeout(item.timer)
    resizeObserver?.unobserve(element)
    items.delete(element)
  }

  const enter = (element: HTMLElement, animate: boolean) => {
    const item: Item = { exiting: false }
    items.set(element, item)
    resizeObserver?.observe(element)
    if (!animate || !options.in || !allowed()) return
    const animation = play(element, item, resolveTransition(options.in, element), 1, ENTER)
    // Fully present: hand the element back to its own styles.
    void animation.finished.then((settled) => {
      if (!settled || item.presence?.animation !== animation) return
      animation.cancel()
      item.presence = undefined
    })
  }

  /** Puts a removed child back before `anchor` and plays its exit. Returns false when there is nothing to play. */
  const leave = (element: HTMLElement, item: Item, anchor: HTMLElement | null) => {
    if (!options.out || !allowed() || !canAnimate(element)) return false
    host.insertBefore(element, anchor)
    item.exiting = true
    element.inert = true
    // Leaving mid-entrance plays that entrance backwards; otherwise the exit starts fresh, measured in the flow.
    const config = item.presence?.config ?? resolveTransition(options.out, element)
    const animation = play(element, item, config, 0, EXIT)
    if (options.layout && item.box) item.popped = popLayout(element, item.box, container())
    const finish = () => {
      if (items.get(element) !== item || item.presence?.animation !== animation) return
      if (element.parentNode === host) host.removeChild(element)
      forget(element)
      options.onExitComplete?.(element)
      flush()
    }
    void animation.finished.then((settled) => settled && finish())
    item.timer = setTimeout(finish, animation.duration + EXIT_SLACK_MS)
    return true
  }

  const sync = (visible: boolean) => {
    const mode = options.layout
    if (!mode) return
    if (!visible) {
      // Boxes measured before hiding are stale by the time the tree shows again: start over then.
      for (const item of items.values()) {
        item.flip?.cancel()
        item.flip = item.box = undefined
      }
      return
    }
    const animate = allowed() && performance.now() - lastResize > RESIZE_QUIET_MS
    // Read every box first, then start animations, so measuring never interleaves with style writes.
    const changes: [HTMLElement, Item, Box, ReturnType<typeof currentBox>][] = []
    for (const [element, item] of items) {
      if (item.popped) continue
      const next = measureBox(element, container())
      if (!item.box) item.box = next
      else if (!sameBox(item.box, next))
        changes.push([element, item, next, currentBox(item.box, item.flip)])
    }
    for (const [element, item, next, from] of changes) {
      item.flip?.cancel()
      item.box = next
      const flip = animate
        ? animateBox(element, from, next, mode, options.spring ?? LAYOUT)
        : undefined
      item.flip = flip
      void flip?.finished.then((settled) => {
        if (!settled || item.flip !== flip) return
        flip.cancel()
        item.flip = undefined
      })
    }
  }

  function flush() {
    if (destroyed) return
    const visible = rendered()
    const current = children()
    const present = new Set(current)
    order.forEach((element, index) => {
      const item = items.get(element)
      if (!item || present.has(element)) return
      // Removed. Its place is before the next child that is still there.
      const anchor = order.slice(index + 1).find((next) => present.has(next)) ?? null
      if (item.exiting || !visible || !leave(element, item, anchor)) forget(element)
    })
    for (const element of current)
      if (!items.has(element)) enter(element, visible && (started || !!options.initial))
    started = true
    order = children()
    sync(visible)
  }

  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(flush) : null
  const mutationObserver =
    typeof MutationObserver === 'function' ? new MutationObserver(flush) : null
  const observe = () => {
    resizeObserver?.disconnect()
    mutationObserver?.disconnect()
    const box = container()
    const attributes = { attributes: true, attributeFilter: ['class', 'style'] }
    // A class or style change on the container (flex direction, grid columns) re-lays-out its children
    // without any of them, or the container, necessarily changing size.
    mutationObserver?.observe(host, { childList: true, ...(box === host ? attributes : null) })
    if (box && box !== host) mutationObserver?.observe(box, attributes)
    if (box) resizeObserver?.observe(box)
    for (const element of items.keys()) resizeObserver?.observe(element)
  }
  const onResize = () => {
    lastResize = performance.now()
  }
  if (typeof window !== 'undefined') window.addEventListener('resize', onResize)
  observe()
  flush()

  return {
    configure(next) {
      const moved = next.container !== options.container
      options = next
      if (moved) observe()
    },

    record() {
      if (destroyed || !options.layout || !rendered()) return
      for (const [element, item] of items) {
        if (item.popped) continue
        const next = measureBox(element, container())
        // Mid-flight, the animation is drawn against the old box: hand over to a regular sync.
        if (item.box && !sameBox(item.box, next) && item.flip) return sync(true)
        item.box = next
      }
    },

    flush,

    destroy() {
      destroyed = true
      for (const [element, item] of [...items]) {
        if (item.exiting && element.parentNode === host) host.removeChild(element)
        forget(element)
      }
      order = []
      resizeObserver?.disconnect()
      mutationObserver?.disconnect()
      if (typeof window !== 'undefined') window.removeEventListener('resize', onResize)
    },
  }
}
