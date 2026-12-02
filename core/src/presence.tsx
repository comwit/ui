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
 * gap, a reordered list, a flex container switching between row and column.
 *
 * - Presence renders a `display: contents` wrapper: it has no box, so the parent's grid or flex still lays the
 *   children out. Pass `asChild` to make your own element the host instead (a `ul`, or a container whose
 *   `> *`, `space-y-*` or `:first-child` styles must keep matching the children).
 * - Children are plain elements or components; each DOM child of the host is one animated item. They need no
 *   refs, no special component and no keys beyond React's own.
 * - A leaving child is the same DOM node, put back after React removed it: its component has unmounted, so it
 *   is inert while it plays out. If the same key returns meanwhile, it is a new element that plays `in`.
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
  extends Omit<React.ComponentPropsWithoutRef<'div'>, 'in'>, Omit<MotionGroupOptions, 'container'> {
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

  // After every commit: React has finished changing the DOM, and nothing has been painted yet.
  useLayoutEffect(() => {
    const host = hostRef.current
    if (!host) return
    const options: MotionGroupOptions = {
      in: enter === undefined ? transition : enter,
      out: out === undefined ? transition : out,
      layout,
      spring,
      initial,
      reducedMotion,
      onExitComplete,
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
