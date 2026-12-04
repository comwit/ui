'use client'

/**
 * comwit-ui — Presence: local enter, exit and layout transitions with no animation library.
 *
 *   import { Presence } from '@comwit/ui'
 *   import { fade, fly } from '@comwit/ui/motion'
 *
 *   <ul className="grid grid-cols-3 gap-3">
 *     <Presence in={fly({ y: 12 })} out={fade()} layout>
 *       {items.map((item) => <Card key={item.id} … />)}
 *     </Presence>
 *   </ul>
 *
 * Wrap the children that come and go, the way AnimatePresence does, and describe how they do it with Svelte-style
 * `in` and `out` transitions. A child that appears plays `in`. A child that is removed stays mounted, with its
 * state, until `out` has played. With `layout`, the children that remain spring to their new places: the rest
 * of a grid closing a gap, a reordered list, a flex container switching between row and column. The container's
 * own size springs along, so what comes after it does not jump either.
 *
 * - Presence renders a `display: contents` wrapper: it has no box, so the parent's grid or flex still lays the
 *   children out. Pass `asChild` to make your own element the host instead (a `ul`, or a container whose
 *   `> *`, `space-y-*` or `:first-child` styles must keep matching the children).
 * - Children are plain elements or components, with no keys beyond React's own. Presence finds each child's
 *   DOM element itself: through a ref where the child takes one (an element such as `<li>`, a forwardRef
 *   component, any function component in React 19 that passes `ref` on), otherwise from the order the
 *   elements stand in. A child it cannot place still plays its exit, as a detached element without its state.
 * - A leaving child is kept rendered with the props it last had and made inert. If its key returns before it
 *   has gone (an undo, a filter switched back), it is the same component and the same DOM: the exit turns
 *   around from where it is, and what the user typed or scrolled inside it is still there.
 * - `in` and `out` are read when a child arrives or leaves, so they can depend on the current state (the
 *   direction of a carousel) without being passed down to the child.
 * - Motion is simulated up front (springs by default; `physics` on a transition and `layoutPhysics` here take
 *   doubleSpring(), inertia() or an integrator of your own) and played by the Web Animations API (see ./motion); nothing runs per frame
 *   in JS, and a change that arrives mid-flight continues from the current position and velocity.
 */

import * as React from 'react'

import { composeRefs, useComposedRefs } from './internal/compose-refs'
import { useLayoutEffect } from './internal/use-layout-effect'
import { createMotionGroup, type MotionGroup, type MotionGroupOptions } from './motion/group'
import type { Transition } from './motion/transition'
import { Slot } from './slot'

interface PresenceProps
  extends
    Omit<React.ComponentPropsWithoutRef<'div'>, 'in'>,
    Omit<MotionGroupOptions, 'container' | 'identity' | 'onExitComplete' | 'onExitsComplete'> {
  /** Shorthand for the same transition as both `in` and `out`. */
  transition?: Transition
  /**
   * 'sync' (default): children arrive while others leave. 'wait': children that arrive are held back until
   * the ones that are leaving have gone, for content that swaps in place.
   */
  mode?: 'sync' | 'wait'
  /** Use the single child element as the host instead of rendering a `display: contents` wrapper. */
  asChild?: boolean
  /** Called when the last child that was leaving has finished its exit. */
  onExitComplete?: () => void
}

/** One child of Presence: a keyed element, or text that is passed through as it is. */
type Entry = { key: string; node: React.ReactNode; element: boolean }
/** present: rendered because its parent renders it. leaving: kept for its exit. left: exit done, about to go. */
type Phase = 'present' | 'leaving' | 'left'

const PresentContext = React.createContext(true)

/**
 * Whether the component is still wanted. false while Presence keeps it rendered for its exit: a place to
 * stop timers or ignore input in a child that is on its way out.
 */
function useIsPresent(): boolean {
  return React.useContext(PresentContext)
}

/**
 * React's only hook that runs before a commit touches the DOM. The group uses it to see where the children
 * are right before they move.
 */
class BeforeCommit extends React.Component<{ run: () => void }> {
  getSnapshotBeforeUpdate() {
    this.props.run()
    return null
  }
  componentDidUpdate() {}
  render() {
    return null
  }
}

/** The children Presence animates: its own, or with asChild those of the host element. */
function entries(children: React.ReactNode, asChild: boolean | undefined): Entry[] {
  const list =
    asChild && React.isValidElement<{ children?: React.ReactNode }>(children)
      ? children.props.children
      : children
  return React.Children.toArray(list).map((node, index) =>
    React.isValidElement(node) && node.key !== null
      ? { key: node.key, node, element: true }
      : { key: `text:${index}`, node, element: false }
  )
}

/**
 * The next children, with the ones that are being kept for their exit put back where they stood: each before
 * the child it used to precede.
 */
function merge(previous: Entry[], next: Entry[], keep: (entry: Entry) => boolean): Entry[] {
  const wanted = new Set(next.map((entry) => entry.key))
  const before = new Map<string, Entry[]>()
  let pending: Entry[] = []
  for (const entry of previous) {
    if (!wanted.has(entry.key)) {
      if (keep(entry)) pending.push(entry)
    } else if (pending.length) {
      before.set(entry.key, pending)
      pending = []
    }
  }
  return [...next.flatMap((entry) => [...(before.get(entry.key) ?? []), entry]), ...pending]
}

/** The key as it was written: React.Children.toArray prefixes it. */
const written = (key: string) => key.replace(/^\.\$/, '')

interface Memory {
  /** What the last commit rendered, kept children included. */
  rendered: Entry[]
  phase: Map<string, Phase>
  /** The DOM elements each key rendered, and every host child that has been looked at. */
  nodes: Map<string, HTMLElement[]>
  owned: WeakSet<Element>
  seen: WeakSet<Element>
  /** What each child's own ref was last given, and the refs that record it alongside the child's own. */
  refs: Map<string, unknown>
  setters: Map<string, { own: React.Ref<unknown> | undefined; ref: React.Ref<unknown> }>
}

const FORWARD_REF = Symbol.for('react.forward_ref')
const MEMO = Symbol.for('react.memo')
const REACT_19 = parseInt(React.version, 10) >= 19

/**
 * Whether the element can be given a ref without React complaining: a DOM element, a forwardRef component,
 * or from React 19 on any function component, where `ref` is an ordinary prop. A class takes a ref too, but
 * it yields the instance, which is no use here.
 */
function takesRef(type: unknown): boolean {
  if (typeof type === 'string') return true
  if (typeof type === 'function')
    return REACT_19 && !(type.prototype as { isReactComponent?: unknown })?.isReactComponent
  const kind = (type as { $$typeof?: symbol } | null)?.$$typeof
  if (kind === FORWARD_REF) return true
  return kind === MEMO && takesRef((type as unknown as { type: unknown }).type)
}

/** The ref an element was written with. React 19 keeps it in props; before that, on the element. */
function refOf(element: React.ReactElement): React.Ref<unknown> | undefined {
  const props = element.props as { ref?: React.Ref<unknown> }
  const inProps = Object.getOwnPropertyDescriptor(props, 'ref')?.get
  if (inProps && 'isReactWarning' in inProps) return (element as { ref?: React.Ref<unknown> }).ref
  return props.ref ?? (REACT_19 ? undefined : (element as { ref?: React.Ref<unknown> }).ref)
}

/**
 * Finds the DOM elements of the keys that do not have any yet, from the most certain source down:
 * an element that names its key with `data-presence-key`; the element the child's own ref was given, when
 * that is a child of the host; then the order. The host's children stand in the order of their keys, the
 * elements of known keys mark the places, and the new elements between two marks belong to the new keys
 * between them: all of them to a single key, one each when there are exactly as many as keys. Anything else
 * would be a guess, and those keys stay unknown.
 */
function locate(host: HTMLElement, rendered: Entry[], memory: Memory) {
  const dom = Array.from(host.children).filter(
    (node): node is HTMLElement => node instanceof HTMLElement
  )
  for (const [key, nodes] of memory.nodes) {
    const live = nodes.filter((node) => node.parentNode === host)
    if (live.length) memory.nodes.set(key, live)
    else memory.nodes.delete(key)
  }
  const give = (key: string, nodes: HTMLElement[]) => {
    memory.nodes.set(key, [...(memory.nodes.get(key) ?? []), ...nodes])
    for (const node of nodes) memory.owned.add(node)
  }
  const fresh = (node: HTMLElement) => !memory.owned.has(node) && !memory.seen.has(node)
  const unknown = rendered.filter((entry) => entry.element && !memory.nodes.has(entry.key))
  if (unknown.length) {
    for (const node of dom) {
      const named = node.dataset.presenceKey
      const entry = named === undefined ? undefined : unknown.find((e) => written(e.key) === named)
      if (entry && fresh(node)) give(entry.key, [node])
    }
    for (const { key } of unknown) {
      const node = memory.refs.get(key)
      if (node instanceof HTMLElement && node.parentNode === host && fresh(node)) give(key, [node])
    }
    let index = 0
    let keys: string[] = []
    const share = (until: number) => {
      const nodes: HTMLElement[] = []
      for (; index < until; index++) if (fresh(dom[index]!)) nodes.push(dom[index]!)
      const waiting = keys.filter((key) => !memory.nodes.has(key))
      if (waiting.length === 1 && keys.length === 1) give(waiting[0]!, nodes)
      else if (waiting.length === keys.length && nodes.length === keys.length)
        keys.forEach((key, i) => give(key, [nodes[i]!]))
      keys = []
    }
    for (const entry of rendered) {
      if (!entry.element) continue
      const own = memory.nodes.get(entry.key)
      if (!own) {
        keys.push(entry.key)
        continue
      }
      share(dom.indexOf(own[0]!))
      index = Math.max(index, dom.indexOf(own[own.length - 1]!) + 1)
    }
    share(dom.length)
  }
  for (const node of dom) memory.seen.add(node)
}

const Presence = React.forwardRef<HTMLElement, PresenceProps>(function Presence(
  {
    in: enter,
    out,
    transition,
    layout,
    layoutPhysics,
    initial,
    stagger,
    mode = 'sync',
    reducedMotion,
    onExitComplete,
    asChild,
    style,
    children,
    ...props
  },
  forwardedRef
) {
  const hostRef = React.useRef<HTMLElement | null>(null)
  const ref = useComposedRefs(forwardedRef, hostRef)
  const groupRef = React.useRef<{ host: HTMLElement; group: MotionGroup } | null>(null)
  const [, rerender] = React.useReducer((count: number) => count + 1, 0)
  const memory = React.useRef<Memory>({
    rendered: [],
    phase: new Map(),
    nodes: new Map(),
    owned: new WeakSet(),
    seen: new WeakSet(),
    refs: new Map(),
    setters: new Map(),
  }).current
  const onExitCompleteRef = React.useRef(onExitComplete)
  onExitCompleteRef.current = onExitComplete

  const leaves = out === undefined ? transition : out
  const next = entries(children, asChild)
  const wanted = new Set(next.map((entry) => entry.key))
  // A child that is no longer wanted is kept if its exit can be played on elements Presence knows.
  let rendered = merge(
    memory.rendered,
    next,
    (entry) =>
      entry.element &&
      !!leaves &&
      memory.nodes.has(entry.key) &&
      memory.phase.get(entry.key) !== 'left'
  )
  // Wait: nothing new appears while something is still on its way out.
  if (mode === 'wait' && rendered.some((entry) => !wanted.has(entry.key)))
    rendered = rendered.filter((entry) => !entry.element || memory.phase.has(entry.key))

  // After every commit: React has finished changing the DOM, and nothing has been painted yet.
  useLayoutEffect(() => {
    const host = hostRef.current
    if (!host) return
    const options: MotionGroupOptions = {
      in: enter === undefined ? transition : enter,
      out: leaves,
      layout,
      layoutPhysics,
      initial,
      stagger,
      reducedMotion,
      onExitsComplete: () => onExitCompleteRef.current?.(),
      // A display: contents wrapper has no box; the element that lays the children out is its parent.
      container: asChild ? host : host.parentElement,
    }
    let current = groupRef.current
    let revived = false
    if (current?.host === host) current.group.configure(options)
    else {
      current?.group.destroy()
      current = groupRef.current = { host, group: createMotionGroup(host, options) }
      // A group that was torn down mid-exit (a route hidden by <Activity>, StrictMode's second mount) never
      // reported those exits as done. Nothing is playing them any more: let the children go.
      for (const [key, phase] of memory.phase)
        if (phase === 'leaving') {
          memory.phase.set(key, 'left')
          revived = true
        }
    }
    const { group } = current

    locate(host, rendered, memory)
    const shown = new Set<string>()
    for (const { key, element } of rendered) {
      if (!element) continue
      shown.add(key)
      const phase = memory.phase.get(key)
      const nodes = memory.nodes.get(key) ?? []
      if (wanted.has(key)) {
        // Wanted again while leaving: the same component and the same elements carry on.
        if (phase === 'leaving' || phase === 'left') group.stay(nodes)
        memory.phase.set(key, 'present')
      } else if (phase === 'present') {
        memory.phase.set(key, 'leaving')
        group.leave(nodes, () => {
          if (memory.phase.get(key) !== 'leaving') return
          memory.phase.set(key, 'left')
          rerender()
        })
      }
    }
    for (const key of memory.phase.keys()) {
      if (shown.has(key)) continue
      // React has removed this child. If an element recorded as its own is still here, the pairing was
      // wrong and the exit was played on another child: bring that one back, and trust none of the pairings.
      const strays = (memory.nodes.get(key) ?? []).filter((node) => node.parentNode === host)
      if (memory.phase.get(key) !== 'present' && strays.length) {
        group.stay(strays)
        memory.nodes.clear()
        memory.owned = new WeakSet()
      }
      memory.phase.delete(key)
      memory.nodes.delete(key)
      memory.refs.delete(key)
      memory.setters.delete(key)
    }
    memory.rendered = rendered
    group.flush()
    if (revived) rerender()
  })
  useLayoutEffect(
    () => () => {
      groupRef.current?.group.destroy()
      groupRef.current = null
    },
    []
  )

  const list = rendered.map((entry) => {
    if (!entry.element) return entry.node
    let child = entry.node as React.ReactElement
    if (takesRef(child.type)) {
      // The same ref object for as long as the child's own ref is the same one: a new function on every
      // render would have React detach and attach it each time, and the child's own ref with it.
      const own = refOf(child)
      let setter = memory.setters.get(entry.key)
      if (!setter || setter.own !== own) {
        const key = entry.key
        setter = { own, ref: composeRefs(own, (node: unknown) => void memory.refs.set(key, node)) }
        memory.setters.set(key, setter)
      }
      child = React.cloneElement(child as React.ReactElement<{ ref?: React.Ref<unknown> }>, {
        ref: setter.ref,
      })
    }
    return (
      <PresentContext.Provider key={entry.key} value={wanted.has(entry.key)}>
        {child}
      </PresentContext.Provider>
    )
  })
  return (
    <>
      <BeforeCommit run={() => groupRef.current?.group.record()} />
      {asChild && React.isValidElement(children) ? (
        <Slot {...props} ref={ref} style={style}>
          {React.cloneElement(children, undefined, list)}
        </Slot>
      ) : (
        <div
          {...props}
          ref={ref as React.Ref<HTMLDivElement>}
          style={{ display: 'contents', ...style }}
        >
          {list}
        </div>
      )}
    </>
  )
})

export { Presence, useIsPresent }
export type { PresenceProps }
