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
 * `in` and `out` transitions. A child that appears plays `in`. A child React removes stays on screen until `out`
 * has played. With `layout`, the children that remain spring to their new places: the rest of a grid closing a
 * gap, a reordered list, a flex container switching between row and column. The container's own size springs
 * along, so what comes after it does not jump either.
 *
 * - Presence renders a `display: contents` wrapper: it has no box, so the parent's grid or flex still lays the
 *   children out. Pass `asChild` to make your own element the host instead (a `ul`, or a container whose
 *   `> *`, `space-y-*` or `:first-child` styles must keep matching the children).
 * - Children are plain elements or components; each DOM child of the host is one animated item. They need no
 *   refs, no special component and no keys beyond React's own.
 * - A leaving child is the same DOM node, put back after React removed it: its component has unmounted, so it
 *   is inert while it plays out.
 * - If the same key returns while its child is still leaving (an undo, a filter switched back), the exit turns
 *   around: the new element continues from the leaving one's pose, position and speed, and the leaving one is
 *   dropped. Presence pairs keys with DOM children by order, which holds as long as each child renders one
 *   element; where it does not, the returning child simply plays `in`. A `data-presence-key` attribute on
 *   the element names it outright and takes precedence.
 * - Springs are integrated up front and played by the Web Animations API (see ./motion); nothing runs per frame
 *   in JS, and a change that arrives mid-flight continues from the current position and velocity.
 */

import * as React from 'react'

import { useComposedRefs } from './internal/compose-refs'
import { useLayoutEffect } from './internal/use-layout-effect'
import { createMotionGroup, type MotionGroup, type MotionGroupOptions } from './motion/group'
import type { Transition } from './motion/transition'
import { Slot } from './slot'

interface PresenceProps
  extends
    Omit<React.ComponentPropsWithoutRef<'div'>, 'in'>,
    Omit<MotionGroupOptions, 'container' | 'identity'> {
  /** Shorthand for the same transition as both `in` and `out`. */
  transition?: Transition
  /** Use the single child element as the host instead of rendering a `display: contents` wrapper. */
  asChild?: boolean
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

/** The keys of the children Presence animates: its own, or with asChild those of the host element. */
function childKeys(children: React.ReactNode, asChild: boolean | undefined) {
  const list =
    asChild && React.isValidElement<{ children?: React.ReactNode }>(children)
      ? children.props.children
      : children
  return React.Children.toArray(list).flatMap((child) =>
    React.isValidElement(child) && child.key !== null ? [child.key] : []
  )
}

const Presence = React.forwardRef<HTMLElement, PresenceProps>(function Presence(
  {
    in: enter,
    out,
    transition,
    layout,
    spring,
    initial,
    reducedMotion,
    onExitComplete,
    asChild,
    style,
    ...props
  },
  forwardedRef
) {
  const hostRef = React.useRef<HTMLElement | null>(null)
  const ref = useComposedRefs(forwardedRef, hostRef)
  const groupRef = React.useRef<{ host: HTMLElement; group: MotionGroup } | null>(null)
  // Which key each DOM child was rendered for. React does not say, so it is read off the order: the keys
  // added by a commit, against the children that commit put into the host.
  const keys = childKeys(props.children, asChild)
  const identityRef = React.useRef({
    keys: [] as string[],
    keyOf: new WeakMap<Element, string>(),
    nodeOf: new Map<string, Element>(),
    seen: new WeakSet<Element>(),
  })

  // After every commit: React has finished changing the DOM, and nothing has been painted yet.
  useLayoutEffect(() => {
    const host = hostRef.current
    if (!host) return
    const identity = identityRef.current
    const added = keys.filter((key) => !identity.keys.includes(key))
    const fresh = Array.from(host.children).filter((node) => !identity.seen.has(node))
    // One element per child, so the two lists line up. Otherwise this commit's children stay unidentified.
    if (added.length === fresh.length)
      fresh.forEach((node, index) => {
        identity.keyOf.set(node, added[index]!)
        identity.nodeOf.set(added[index]!, node)
      })
    for (const node of fresh) identity.seen.add(node)
    for (const key of identity.nodeOf.keys()) if (!keys.includes(key)) identity.nodeOf.delete(key)
    identity.keys = keys
    // Children that are paired correctly stand in the DOM in the order of their keys. If they do not, a
    // pairing was a wrong guess (one child rendered nothing while another rendered two elements): forget
    // them all rather than let an exit turn around into the wrong element.
    const placed = Array.from(host.children).flatMap((node) => {
      const key = identity.keyOf.get(node)
      return key !== undefined && identity.nodeOf.get(key) === node ? [key] : []
    })
    const expected = keys.filter((key) => placed.includes(key))
    if (placed.some((key, index) => key !== expected[index])) {
      for (const node of identity.nodeOf.values()) identity.keyOf.delete(node)
      identity.nodeOf.clear()
    }
    const options: MotionGroupOptions = {
      in: enter === undefined ? transition : enter,
      out: out === undefined ? transition : out,
      layout,
      spring,
      initial,
      reducedMotion,
      onExitComplete,
      identity: (element) => element.dataset.presenceKey ?? identity.keyOf.get(element),
      // A display: contents wrapper has no box; the element that lays the children out is its parent.
      container: asChild ? host : host.parentElement,
    }
    const current = groupRef.current
    if (current?.host === host) {
      current.group.configure(options)
      current.group.flush()
    } else {
      current?.group.destroy()
      groupRef.current = { host, group: createMotionGroup(host, options) }
    }
  })
  useLayoutEffect(
    () => () => {
      groupRef.current?.group.destroy()
      groupRef.current = null
    },
    []
  )

  const Host = asChild ? Slot : 'div'
  return (
    <>
      <BeforeCommit run={() => groupRef.current?.group.record()} />
      <Host
        {...props}
        ref={ref as React.Ref<HTMLDivElement>}
        style={asChild ? style : { display: 'contents', ...style }}
      />
    </>
  )
})

export { Presence }
export type { PresenceProps }
