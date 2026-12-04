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
 *   intact. Its inline styles and inert state are restored when it finally goes, so the node can be used again.
 *   A framework has already unmounted it: it no longer responds to anything.
 * - Return: a leaving child that is inserted again stops leaving and plays back in from where it is. With
 *   `identity`, so does a new element that stands for the same thing as a leaving one: it takes over the old
 *   element's pose, position and speed, and the old element goes at once.
 * - Move: after a change each remaining child is measured, and one whose layout box changed springs from where
 *   it was drawn to its new place. With `layout`, a leaving child is taken out of the flow at once, so the
 *   others move while it exits, and the container springs to its new size instead of jumping to it.
 *
 * Changes are noticed by a MutationObserver on the host's child list and on the container's class and style,
 * by a ResizeObserver on the container and the children, and by explicit flush() calls. All of them run before
 * the next paint, and handling a change twice does nothing the second time.
 *
 * What moves the children decides whether they animate. A change to the child list, to an attribute of the
 * container (a class, a style, a data-state), or one announced with flush(), animates. So does a container
 * that is resized from outside, alone or in its inline size (its width), once. A child that resizes on its
 * own (streaming text, a section opening inside a card) moves its neighbours directly: springing after a size
 * that changes every frame only makes them lag behind it and overlap.
 *
 * No script runs per frame. While a size is changing over and over, the layout does the moving and nothing
 * is measured: the group only notes that its boxes are stale and reads them once when things are quiet. That
 * goes for a window or splitter being dragged, and for the group's own doing: while it animates the
 * container's size, or plays a transition that changes a child's size, it stops watching sizes altogether.
 * Where a box is at such a moment is worked out from where the animation is.
 *
 * Children of a host that is itself removed do not play exits: the observer sees nothing, as it should.
 */

import {
  animate as animateValues,
  canAnimate,
  prefersReducedMotion,
  type MotionAnimation,
} from './animate'
import {
  LAYOUT_REST,
  animateBox,
  currentBox,
  POPPED,
  measureBox,
  pinAt,
  sameBox,
  takeOutOfFlow,
  type Box,
  type LayoutMode,
} from './layout'
import { spring, type Integrator } from './physics'
import { resolveTransition, type Transition, type TransitionConfig } from './transition'

export interface MotionGroupOptions {
  /** Transition for children that appear. */
  in?: Transition | false | null
  /** Transition for children that are removed. They stay in the DOM until it settles. */
  out?: Transition | false | null
  /**
   * Animate children whose layout box changes: siblings closing a gap, a reorder, a flex direction or grid
   * column change. true moves them, 'size' also scales them from their old size. The container's own width
   * and height are animated too when such a change alters them, so what follows the container moves along.
   */
  layout?: LayoutMode
  /**
   * What moves the children, and the container's size, to their new places. Defaults to
   * spring({ duration: 0.35 }). One for the whole group: the children close a gap together.
   */
  layoutPhysics?: Integrator
  /** Also play `in` for the children present when the group starts. */
  initial?: boolean
  /** 'user' (default) follows prefers-reduced-motion, 'always' never animates, 'never' always animates. */
  reducedMotion?: 'user' | 'always' | 'never'
  /** Seconds between children that appear in one change, so a list fills in one after another. */
  stagger?: number
  /** Called for each child when its exit has finished. */
  onExitComplete?: (element: HTMLElement) => void
  /** Called when the last child that was leaving has finished its exit. */
  onExitsComplete?: () => void
  /**
   * What an element stands for: a record id, a key. When a child appears whose identity equals that of
   * exactly one leaving child, it continues from that child's pose instead of entering beside it. Return
   * undefined for elements without one.
   */
  identity?: (element: HTMLElement) => unknown
  /**
   * The box that lays the children out. Defaults to the host. Where that is a `display: contents` element,
   * its nearest ancestor with a box is used. Layout is measured relative to it and its class and style are
   * watched.
   */
  container?: Element | null
}

export interface MotionGroup {
  configure(options: MotionGroupOptions): void
  /**
   * Play the exit of children that stay in the DOM, for a framework that keeps a leaving component mounted.
   * Each is made inert and, with `layout`, taken out of the flow. When its exit has finished it is left as
   * it is, invisible, and `done` is called once for the whole set: removing the elements is the caller's job.
   * Call flush() afterwards so the others move.
   */
  leave(elements: readonly HTMLElement[], done?: () => void): void
  /** Children that were leaving are staying after all: they play back in from where they are. */
  stay(elements: readonly HTMLElement[]): void
  /**
   * Call right before changing the DOM, when you can: boxes that moved unnoticed since the last flush are
   * taken as they are, instead of being animated from where they used to be.
   */
  record(): void
  /**
   * Handle every pending change now. The observers call it too; calling it again is harmless. Call it from
   * the task that made the change, as an event handler or a framework commit does. From inside
   * requestAnimationFrame a move that is retargeted skips one frame ahead.
   */
  flush(): void
  /** Stop observing, remove leaving children and every animation. */
  destroy(): void
}

interface Item {
  exiting: boolean
  /** Enter/exit playback, the transition it is drawn with, and what that was resolved from. */
  presence?: { animation: MotionAnimation; config: TransitionConfig; source: Transition }
  /** The layout box the child was last seen at, and the animation that is taking it there. */
  box?: Box
  flip?: MotionAnimation
  /** Where the child will be laid out once the container has reached its new size, when that differs. */
  rest?: Box
  /** Where another element was drawn, and how fast it moved, when this one took over from it. */
  carried?: Pose
  /** How far the box has moved, without animating, since `flip` started. */
  drift?: number[]
  /** Out of the flow: its box no longer says anything about the layout. */
  popped?: boolean
  /** What leaving changed on the element, to put back when it goes or returns. */
  resting?: { inert: boolean; styles: [property: string, value: string, priority: string][] }
  /** The same properties as they stand after leaving, to tell later whether they are still this group's. */
  held?: Map<string, string>
  timer?: ReturnType<typeof setTimeout>
  /** Leaving but kept in the DOM by its owner; `finished` once its exit has played. */
  retained?: boolean
  finished?: boolean
  /** A sibling of the host inside the container: moved with the others, never entered or exited. */
  bystander?: boolean
}

/** What a run answers to. Nothing means a deliberate change: the child list, or flush(). */
type Cause = 'container' | 'children'
type Pose = { position: number[]; velocity: number[]; painted?: boolean }

const ENTER = spring({ duration: 0.3 })
const EXIT = spring({ duration: 0.2 })
const LAYOUT = spring({ duration: 0.35 })
/**
 * Two size changes this close together are one continuous resize (the window, a splitter, a sliding drawer).
 * Layout then follows directly instead of chasing every frame with a new spring.
 */
const RESIZE_QUIET_MS = 150
/**
 * A leaving child is removed this long after its exit should have ended even if the animation never reports
 * finishing (a throttled background tab, an element the browser stopped rendering).
 */
const EXIT_SLACK_MS = 400
/** The last child of a long staggered list starts no later than this many seconds after the first. */
const STAGGER_MAX = 0.8

/**
 * A container's computed width and height, and the animation that is taking them there. The container belongs
 * to whoever wrote it, not to one group: two groups under one parent share this state instead of each
 * animating the same element.
 */
interface Frame {
  size?: number[]
  animation?: MotionAnimation
  /** The size the animation started from, to tell how far along it is. */
  from?: number[]
  /** The groups under this container. They stop watching sizes while its own size is animated. */
  groups: Set<{ pause(): void; settle(progress: number): void }>
}
const frames = new WeakMap<Element, Frame>()
/** Which group tracks the other children of a container. */
const keepers = new WeakMap<Element, object>()

export function createMotionGroup(
  host: HTMLElement,
  initial: MotionGroupOptions = {}
): MotionGroup {
  let options = initial
  let started = false
  let destroyed = false
  /** When a size, or the container's inline style, last changed; and whether boxes went unread since. */
  let lastObserved = -Infinity
  let lastStyled = -Infinity
  let stale = false
  let quiet: ReturnType<typeof setTimeout> | undefined
  /** How many things are changing sizes on the group's own account. While any is, sizes are not watched. */
  let paused = 0
  /** Inside a ResizeObserver callback the frame is being drawn now: a sampled pose has not been painted yet. */
  let drawing = false
  /** The element whose box lays the children out, and its inline size as the ResizeObserver last reported it. */
  let container: Element | null = null
  let inlineSize: number | undefined
  const idle: Frame = { groups: new Set() }
  const frameOf = () => {
    if (!container) return idle
    let frame = frames.get(container)
    if (!frame) frames.set(container, (frame = { groups: new Set() }))
    return frame
  }
  const track = (element: Element) => {
    if (!paused) resizeObserver?.observe(element)
  }
  const watch = () => {
    inlineSize = undefined
    if (container) resizeObserver?.observe(container)
    for (const element of items.keys()) resizeObserver?.observe(element)
  }
  const pause = () => {
    if (paused++ === 0) resizeObserver?.disconnect()
  }
  const resume = () => {
    if (paused > 0 && --paused === 0 && !destroyed) watch()
  }
  /**
   * The container's size animation has got `progress` of the way and is over, or is being replaced. A child
   * whose place depends on the container's size has travelled that share of the way from the box it was
   * measured at to the one it was headed for; a move drawn against the first box carries on from there.
   */
  const self = {
    pause,
    settle(progress: number) {
      for (const item of items.values()) {
        const { box, rest } = item
        item.rest = undefined
        if (!box || !rest) continue
        const step = [
          rest.left - box.left,
          rest.top - box.top,
          rest.width - box.width,
          rest.height - box.height,
        ].map((value) => value * progress)
        item.box = {
          left: box.left + step[0]!,
          top: box.top + step[1]!,
          width: box.width + step[2]!,
          height: box.height + step[3]!,
        }
        if (item.flip) item.drift = step.map((value, index) => value + (item.drift?.[index] ?? 0))
      }
      resume()
    },
  }
  /** Ends the container's size animation where it is, for every group under the container. */
  const stopFrame = (frame: Frame) => {
    const { animation, from } = frame
    if (!animation) return
    const now = animation.sample().position
    // Both dimensions run on one spring: the one that changes most says how far along it is.
    const axis =
      Math.abs(animation.to[0]! - from![0]!) >= Math.abs(animation.to[1]! - from![1]!) ? 0 : 1
    const span = animation.to[axis]! - from![axis]!
    const progress = span ? Math.min(1, Math.max(0, (now[axis]! - from![axis]!) / span)) : 1
    animation.cancel()
    frame.animation = frame.from = undefined
    for (const group of frame.groups) group.settle(progress)
  }
  /** The host's element children as of the last flush, leaving ones included. */
  let order: HTMLElement[] = []
  const items = new Map<HTMLElement, Item>()

  const allowed = () =>
    options.reducedMotion === 'never' ||
    (options.reducedMotion !== 'always' && !prefersReducedMotion())
  /** Inside display: none (a hidden route, a closed tab panel) nothing is laid out: nothing can be measured or seen. */
  const rendered = () => !!container && container.getClientRects().length > 0
  const children = () =>
    Array.from(host.children).filter((node): node is HTMLElement => node instanceof HTMLElement)

  /** The physics a direction asks for: `in`'s on the way in, `out`'s on the way out. */
  const physicsFor = (to: 0 | 1, config: TransitionConfig) => {
    const own = to === 1 ? options.in : options.out
    return (
      (own && typeof own !== 'function' ? own.physics : config.physics) ?? (to === 1 ? ENTER : EXIT)
    )
  }

  /**
   * Springs presence toward `to`. A running transition continues from where it is and keeps its look, so an
   * exit that turns around does not switch to the `in` transition's styles; only the physics are the
   * direction's own. Otherwise the transition is `resolved`, or resolved from `source` now, and starts at
   * `start` or at the far end.
   */
  const play = (
    element: HTMLElement,
    item: Item,
    source: Transition,
    to: 0 | 1,
    start?: Pose,
    resolved?: TransitionConfig,
    delay = 0
  ) => {
    const running = item.presence
    const config = running?.config ?? resolved ?? resolveTransition(source, element)
    const from = running?.animation.sample() ?? start ?? { position: [1 - to], velocity: [0] }
    running?.animation.cancel()
    const animation = animateValues(element, {
      physics: physicsFor(to, config),
      from: from.position,
      to: [to],
      velocity: from.velocity,
      advance: (running ? running.animation.painted() : !!start) && !drawing,
      delay,
      frame: ([t = 0]) => config.style(t),
    })
    item.presence = { animation, config, source: running?.source ?? source }
    // This transition changes the element's size on every frame. The layout moves what has to move.
    if (config.resizes) {
      pause()
      void animation.finished.then(resume)
    }
    return animation
  }

  /** Plays to fully present, then hands the element back to its own styles. */
  const playIn = (
    element: HTMLElement,
    item: Item,
    source: Transition,
    start?: Pose,
    resolved?: TransitionConfig,
    delay = 0
  ) => {
    const animation = play(element, item, source, 1, start, resolved, delay)
    void animation.finished.then((settled) => {
      if (!settled || item.presence?.animation !== animation) return
      animation.cancel()
      item.presence = undefined
    })
  }

  /**
   * Puts back what leaving changed, one property at a time and only where the value is still the one this
   * group wrote. An element that stays mounted may have had its style rewritten by its owner in the meantime
   * (a child that returns with new props); a snapshot of the whole style attribute would undo that.
   */
  const restore = (element: HTMLElement, item: Item) => {
    if (!item.resting) return
    const style = element.style
    for (const [property, value, priority] of item.resting.styles) {
      if (style.getPropertyValue(property) !== item.held?.get(property)) continue
      if (value) style.setProperty(property, value, priority)
      else style.removeProperty(property)
    }
    if (element.inert) element.inert = item.resting.inert
    item.resting = item.held = undefined
    item.popped = false
  }

  /** Stops tracking the element. `remove` also takes a leaving child out of the DOM, as it was before it left. */
  const forget = (element: HTMLElement, remove = false) => {
    const item = items.get(element)
    if (!item) return
    if (remove && element.parentNode === host) host.removeChild(element)
    item.presence?.animation.cancel()
    item.flip?.cancel()
    clearTimeout(item.timer)
    restore(element, item)
    resizeObserver?.unobserve(element)
    items.delete(element)
  }

  const enter = (element: HTMLElement, animate: boolean, delay = 0) => {
    const item: Item = { exiting: false }
    items.set(element, item)
    track(element)
    if (animate && options.in && allowed())
      playIn(element, item, options.in, undefined, undefined, delay)
  }

  /** A leaving child was inserted again: it stays, and plays back in from wherever its exit got to. */
  const revive = (element: HTMLElement, item: Item) => {
    item.exiting = item.retained = item.finished = false
    clearTimeout(item.timer)
    restore(element, item)
    if (item.presence) playIn(element, item, item.presence.source)
  }

  /**
   * The one leaving child that stands for the same thing as `element`. Both sides have to be unique: with two
   * leaving children of that identity, or two `arriving` ones, there is no telling which continues which.
   */
  const counterpart = (element: HTMLElement, arriving: HTMLElement[]) => {
    const identity = options.identity
    const id = identity?.(element)
    if (!identity || id === undefined || id === null) return
    if (arriving.filter((other) => identity(other) === id).length !== 1) return
    const same = [...items].filter(([other, item]) => item.exiting && identity(other) === id)
    return same.length === 1 ? same[0] : undefined
  }

  /**
   * `element` appeared while `old`, which stands for the same thing, was still leaving. It carries on from
   * where the old one is: the same transition from the same progress and speed, and a move that starts at the
   * box the old one was drawn at. The old element goes at once; on screen the exit simply turns around.
   */
  const takeOver = (element: HTMLElement, [old, from]: [HTMLElement, Item]) => {
    const item: Item = { exiting: false }
    items.set(element, item)
    track(element)
    if (from.box) {
      item.box = from.box
      item.carried = currentBox(from.box, from.flip)
      if (from.flip && from.drift)
        item.carried.position = item.carried.position.map((v, i) => v + from.drift![i]!)
    }
    const presence = from.presence
    const start = presence?.animation.sample()
    forget(old, true)
    // A transition that measured the old element (collapse) measures this one; the others are as they were.
    if (presence)
      playIn(
        element,
        item,
        presence.source,
        start,
        typeof presence.source === 'function' ? undefined : presence.config
      )
  }

  /**
   * Plays the exits of leaving children. One with an `anchor` was removed from the DOM and is put back before
   * it (null: at the end); one without is still there, kept by its owner, and stays where it is. Writes and
   * reads are grouped across all of them, so clearing a whole list costs two layout passes, not two per
   * child. `done` is called once, when the last of them has finished.
   */
  const leave = (leaving: [HTMLElement, Item, (HTMLElement | null)?][], done?: () => void) => {
    const out = options.out
    if (!out || !leaving.length) return done?.()
    for (const [element, item, anchor] of leaving) {
      item.resting = {
        inert: element.inert,
        styles: POPPED.map((property) => [
          property,
          element.style.getPropertyValue(property),
          element.style.getPropertyPriority(property),
        ]),
      }
      item.exiting = true
      if (anchor === undefined) item.retained = true
      else host.insertBefore(element, anchor)
      element.inert = true
    }
    // Read while they are in the flow: what the transition needs, and the exact size to hold.
    const plans = leaving.map(([element, item]) => {
      const computed = getComputedStyle(element)
      // No box of its own: there is nothing to draw an exit with.
      if (computed.display === 'contents' || computed.display === 'none') return null
      // Leaving mid-entrance plays that entrance backwards; otherwise the exit starts fresh.
      const config = item.presence ? undefined : resolveTransition(out, element)
      const inFlow = computed.position !== 'absolute' && computed.position !== 'fixed'
      const size =
        options.layout && item.box && inFlow
          ? { width: computed.width, height: computed.height }
          : null
      return { config, size }
    })
    let pending = leaving.length
    const settle = (element: HTMLElement, item: Item) => {
      // A retained child stays as its exit left it, invisible, until its owner removes it.
      if (item.retained) {
        item.finished = true
        clearTimeout(item.timer)
      } else forget(element, true)
      options.onExitComplete?.(element)
      if (--pending === 0) done?.()
      if (![...items.values()].some((other) => other.exiting && !other.finished))
        options.onExitsComplete?.()
    }
    leaving.forEach(([element, item], index) => {
      const plan = plans[index]
      if (!plan) return settle(element, item)
      const animation = play(element, item, out, 0, undefined, plan.config)
      if (plan.size) {
        takeOutOfFlow(element, plan.size)
        item.popped = true
      }
      const finish = () => {
        if (items.get(element) !== item || item.presence?.animation !== animation) return
        if (item.finished) return
        settle(element, item)
        flush()
      }
      void animation.finished.then((settled) => settled && finish())
      item.timer = setTimeout(finish, animation.duration + EXIT_SLACK_MS)
    })
    const popped = leaving.filter(([element, item]) => item.popped && items.get(element) === item)
    const landed = popped.map(([element]) => measureBox(element, container))
    popped.forEach(([element, item], index) => {
      pinAt(element, item.box!, landed[index]!)
      item.held = new Map(POPPED.map((name) => [name, element.style.getPropertyValue(name)]))
    })
  }

  /**
   * The container's other children: siblings of the host when the host is a wrapper without a box. A change
   * to the host's children moves them as well, so they are tracked for layout, and only for layout.
   */
  const bystanders = () => {
    const around = new Set<HTMLElement>()
    // One group per container looks after them: two would each add their own movement to the same sibling.
    if (container && !keepers.has(container)) keepers.set(container, items)
    if (options.layout && container && container !== host && keepers.get(container) === items)
      for (const node of container.children)
        if (node instanceof HTMLElement && !node.contains(host) && node.getClientRects().length)
          around.add(node)
    for (const [element, item] of [...items])
      if (item.bystander && !around.has(element)) forget(element)
    for (const element of around)
      if (!items.has(element)) {
        items.set(element, { exiting: false, bystander: true })
        track(element)
      }
  }

  /** Measures the children and, with `animate`, springs the ones that moved; without, they follow directly. */
  const sync = (visible: boolean, animate: boolean) => {
    const mode = options.layout
    if (!mode) return
    if (!visible) {
      // Boxes measured before hiding are stale by the time the tree shows again: start over then.
      for (const item of items.values()) {
        item.flip?.cancel()
        item.flip = item.box = item.drift = undefined
      }
      return
    }
    // Read every box first, then start animations, so measuring never interleaves with style writes.
    const changes: [HTMLElement, Item, Box, boolean][] = []
    for (const [element, item] of items) {
      if (item.popped) continue
      const next = measureBox(element, container)
      if (!item.box) item.box = next
      else if (item.carried || !sameBox(item.box, next)) {
        const { position, display } = getComputedStyle(element)
        // A stuck sticky box reports where scrolling put it, and transforms do nothing on an inline box.
        const movable = position !== 'sticky' && position !== 'fixed' && display !== 'inline'
        changes.push([element, item, next, animate && movable])
      }
    }
    for (const [element, item, next, animated] of changes) {
      const previous = item.box!
      const running = item.flip
      item.box = next
      if (!animated) {
        item.carried = undefined
        // Followed directly. A running animation is a difference from the box, so it carries on from the
        // new one; remember the step for the next time its position is sampled.
        if (running) {
          const step = [
            next.left - previous.left,
            next.top - previous.top,
            next.width - previous.width,
            next.height - previous.height,
          ]
          item.drift = step.map((value, index) => value + (item.drift?.[index] ?? 0))
        }
        continue
      }
      const from = item.carried ?? currentBox(previous, running)
      if (running && item.drift)
        from.position = from.position.map((value, index) => value + item.drift![index]!)
      const moving = running ? running.painted() : !!item.carried
      running?.cancel()
      item.drift = item.carried = undefined
      const flip = animateBox(
        element,
        from,
        next,
        mode,
        options.layoutPhysics ?? LAYOUT,
        moving && !drawing
      )
      item.flip = flip
      void flip?.finished.then((settled) => {
        if (!settled || item.flip !== flip) return
        flip.cancel()
        item.flip = item.drift = undefined
      })
    }
  }

  /** The container's computed width and height in px, which are what `width` and `height` keyframes set. */
  const measureFrame = () => {
    if (!(container instanceof HTMLElement)) return
    const { width, height } = getComputedStyle(container)
    const size = [parseFloat(width), parseFloat(height)]
    return size.every(Number.isFinite) ? size : undefined
  }

  /**
   * Springs the container from the size it was drawn at to the size its content now gives it, so whatever
   * follows the container moves along instead of jumping. `from` is where a size animation that was stopped
   * for this change had got to. Only the dimension that changed is animated, and the animation is removed
   * when it settles: the container is never left with a fixed size.
   *
   * This runs before the children are measured. Their new boxes have to be read with the container still at
   * its starting size: where a child's place depends on the container's size (centred or end-aligned content,
   * stretched or wrapping items), the container's own animation already carries the child from there to its
   * final place, and a box read at the final size would count that part of the move twice.
   */
  const syncFrame = (visible: boolean, animate: boolean, from?: Pose) => {
    const frame = frameOf()
    if (!options.layout || !visible) {
      stopFrame(frame)
      frame.size = undefined
      return
    }
    if (frame.animation) return
    const next = measureFrame()
    const previous = from?.position ?? frame.size
    frame.size = next
    if (!animate || !next || !previous || !container) return
    const velocity = from?.velocity ?? [0, 0]
    let axes = next.map(
      (value, index) =>
        Math.abs(value - previous[index]!) >= 0.5 || Math.abs(velocity[index]!) >= LAYOUT_REST.speed
    )
    if (!axes.some(Boolean)) return
    // Where the children end up, read now, at the size the content gives the container. Once the container
    // is held at its starting size they are read again: the two differ where a child's place depends on it.
    const rests = new Map<Item, Box>()
    for (const [element, item] of items)
      if (!item.popped) rests.set(item, measureBox(element, container))
    const start = (advance: boolean) =>
      animateValues(container!, {
        physics: options.layoutPhysics ?? LAYOUT,
        from: previous,
        to: next,
        velocity,
        rest: LAYOUT_REST,
        advance,
        frame: ([width = 0, height = 0]) => ({
          ...(axes[0] ? { width: `${Math.max(0, width)}px` } : null),
          ...(axes[1] ? { height: `${Math.max(0, height)}px` } : null),
        }),
      })
    const advance = !!from && from.painted !== false && !drawing
    let animation = start(advance)
    // Not every box obeys: a flex item with a flex-basis keeps its size whatever `width` says. Where the
    // first keyframe did not take, that dimension is left alone.
    const drawn = measureFrame()
    const meant = animation.sample().position
    const obeyed = axes.map(
      (animated, index) => animated && !!drawn && Math.abs(drawn[index]! - meant[index]!) < 1
    )
    if (obeyed.some((took, index) => took !== axes[index])) {
      animation.cancel()
      axes = obeyed
      if (!axes.some(Boolean)) return
      animation = start(advance)
    }
    frame.animation = animation
    frame.from = previous
    // Sizes change on every frame from here on, and all of it is this animation's doing.
    for (const group of frame.groups) group.pause()
    void animation.finished.then((settled) => {
      if (!settled || frame.animation !== animation) return
      stopFrame(frame)
      // The content may have changed size on its own while this played (text streaming in). Then the
      // container is not where its content now puts it: carry on to there instead of jumping.
      if (destroyed || !container || !rendered()) return
      const rests = syncFrame(true, allowed(), { position: next, velocity: [0, 0] })
      sync(true, false)
      heading(rests)
    })
    return rests
  }

  /** Remembers where each child is headed, for those the container's size animation will carry there. */
  const heading = (rests: Map<Item, Box> | undefined) => {
    if (!rests) return
    for (const [item, rest] of rests)
      item.rest = item.box && !sameBox(item.box, rest) ? rest : undefined
  }

  const run = (records: MutationRecord[], cause?: Cause) => {
    if (destroyed) return
    stale = false
    // Our own insertions are discarded at the end of every run, so a leaving child among the added nodes
    // was inserted by someone else: it is wanted again.
    for (const record of records)
      for (const node of record.addedNodes) {
        const item = items.get(node as HTMLElement)
        if (item?.exiting && node.parentNode === host) revive(node as HTMLElement, item)
      }

    // A deliberate change decides the container's size anew: stop the size animation, remembering where it
    // was, so that everything below is measured against the size the content really has.
    const frame = frameOf()
    let resizing: Pose | undefined
    if (!cause && frame.animation) {
      resizing = { ...frame.animation.sample(), painted: frame.animation.painted() }
      stopFrame(frame)
    }

    const visible = rendered()
    const current = children()
    const present = new Set(current)
    const leaving: [HTMLElement, Item, HTMLElement | null][] = []
    const leaves = !!options.out && visible && allowed()
    order.forEach((element, index) => {
      const item = items.get(element)
      if (!item || present.has(element)) return
      // Removed. Its place is before the next child that is still there.
      const anchor = order.slice(index + 1).find((next) => present.has(next)) ?? null
      if (leaves && !item.exiting && canAnimate(element)) leaving.push([element, item, anchor])
      else forget(element)
    })
    leave(leaving)
    const arriving = current.filter((element) => !items.has(element))
    const appears = visible && (started || !!options.initial)
    let entered = 0
    for (const element of arriving) {
      const old = visible ? counterpart(element, arriving) : undefined
      if (old) takeOver(element, old)
      else enter(element, appears, Math.min((options.stagger ?? 0) * entered++, STAGGER_MAX) * 1000)
    }
    started = true
    order = children()
    bystanders()

    // A resize animates the children when it is the container's; one that is the children's own is followed.
    // Only a deliberate change animates the container's size.
    const rests = syncFrame(visible, allowed() && !cause, resizing)
    sync(visible, allowed() && cause !== 'children')
    heading(rests)
    mutationObserver?.takeRecords()
  }

  function flush() {
    run(mutationObserver?.takeRecords() ?? [])
  }

  /**
   * Sizes are changing over and over. Nothing is read while they do: the boxes are marked stale and read
   * once, without animating, when no change has come for a while.
   */
  const settleLater = () => {
    stale = true
    clearTimeout(quiet)
    const check = () => {
      if (destroyed || !stale) return
      const wait = RESIZE_QUIET_MS - (performance.now() - Math.max(lastObserved, lastStyled))
      if (wait > 0) quiet = setTimeout(check, wait)
      else run(mutationObserver?.takeRecords() ?? [], 'children')
    }
    quiet = setTimeout(check, RESIZE_QUIET_MS)
  }

  const resizeObserver =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver((entries) => {
          // Who resized? The container alone: something outside did it (an ancestor's layout switched, a
          // sibling of the container grew). The container together with children: its inline size is set
          // from outside while its block size follows its content, so a change of inline size is the
          // container's doing, unless a single child changed with it, which is then that child growing
          // inside a container that fits its content. Anything else is the children's own.
          const own = entries.find((entry) => entry.target === container)
          const others = entries.length - (own ? 1 : 0)
          const size = own
            ? (own.contentBoxSize?.[0]?.inlineSize ?? own.contentRect.width)
            : inlineSize
          const first = inlineSize === undefined
          const widened = !first && size !== inlineSize
          inlineSize = size
          const now = performance.now()
          // The report that comes with starting to watch says nothing has changed; the next one may.
          const continuing = !first && now - lastObserved <= RESIZE_QUIET_MS
          if (!first) lastObserved = now
          if (continuing) return settleLater()
          const outside = !!own && !first && (others === 0 || (widened && others !== 1))
          drawing = true
          run(mutationObserver?.takeRecords() ?? [], outside ? 'container' : 'children')
          drawing = false
        })
      : null
  const mutationObserver =
    typeof MutationObserver === 'function'
      ? new MutationObserver((records) => {
          // The container's inline style written over and over (a width dragged by its handle) is a resize
          // by another name. The first write is a deliberate change; the ones that follow at once are not
          // answered one by one, and the container's size is left to whoever is writing it.
          const styled = records.every(
            (record) => record.type === 'attributes' && record.attributeName === 'style'
          )
          const now = performance.now()
          const dragging = styled && now - lastStyled <= RESIZE_QUIET_MS
          if (styled) lastStyled = now
          if (!dragging) return run(records)
          stopFrame(frameOf())
          settleLater()
        })
      : null
  const observe = () => {
    resizeObserver?.disconnect()
    mutationObserver?.disconnect()
    if (container && keepers.get(container) === items) keepers.delete(container)
    frameOf().groups.delete(self)
    inlineSize = undefined
    container = options.container === undefined ? host : options.container
    // A display: contents element has no box. Its children are laid out by the nearest ancestor that has one.
    while (container && getComputedStyle(container).display === 'contents')
      container = container.parentElement
    // An attribute change on the container (a class, a style, a data-state the styles key on) re-lays-out its
    // children without any of them, or the container, necessarily changing size.
    const attributes = { attributes: true }
    mutationObserver?.observe(host, {
      childList: true,
      ...(container === host ? attributes : null),
    })
    if (container && container !== host) mutationObserver?.observe(container, attributes)
    const frame = frameOf()
    frame.groups.add(self)
    // A group that joins while the container's size is being animated waits like the others.
    paused = frame.animation ? 1 : 0
    if (!paused) watch()
  }
  // A window resize reaches the container as a change of size. It is never the first of its kind.
  const onResize = () => {
    lastObserved = performance.now()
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

    leave(elements, done) {
      const leaving: [HTMLElement, Item][] = []
      if (options.out && allowed() && rendered())
        for (const element of elements) {
          const item = items.get(element)
          if (item && !item.exiting && !item.bystander && canAnimate(element))
            leaving.push([element, item])
        }
      leave(leaving, done)
    },

    stay(elements) {
      for (const element of elements) {
        const item = items.get(element)
        if (item?.exiting) revive(element, item)
      }
    },

    record() {
      if (destroyed || !options.layout || !rendered()) return
      const frame = frameOf()
      if (!frame.animation) frame.size = measureFrame()
      const measured: [Item, Box][] = []
      for (const [element, item] of items)
        if (!item.popped) measured.push([item, measureBox(element, container)])
      // Mid-flight, an animation is drawn against the old box: hand everything over to a regular sync.
      if (measured.some(([item, next]) => item.flip && item.box && !sameBox(item.box, next)))
        return void sync(true, allowed())
      for (const [item, next] of measured) item.box = next
    },

    flush,

    destroy() {
      destroyed = true
      // A leaving child that its owner keeps mounted is the owner's to remove.
      for (const [element, item] of [...items]) forget(element, item.exiting && !item.retained)
      if (container && keepers.get(container) === items) keepers.delete(container)
      // The container's state is shared with any other group under it: leave nothing stale behind.
      const frame = frameOf()
      stopFrame(frame)
      frame.groups.delete(self)
      clearTimeout(quiet)
      order = []
      resizeObserver?.disconnect()
      mutationObserver?.disconnect()
      if (typeof window !== 'undefined') window.removeEventListener('resize', onResize)
    },
  }
}
