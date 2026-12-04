'use client'

/**
 * Presence — enter, exit and layout transitions for a group of children.
 *
 *   <ul className="relative grid grid-cols-3 gap-3">
 *     <Presence preset="pop" layout>
 *       {cards.map((card) => <Card key={card.id} … />)}
 *     </Presence>
 *   </ul>
 *
 * The @comwit/ui Presence engine watches its children: one that appears plays `in`, one that is removed stays
 * mounted until `out` has played, and with `layout` the rest spring to their new places while the container
 * springs to its new size. If a key returns before its child has gone (an undo, a filter switched back), the
 * exit turns around and the child keeps its state. This file holds only the transitions and their physics;
 * edit PRESETS to tune them.
 *
 * - Presence renders a `display: contents` wrapper, so the parent's grid or flex still lays the children out.
 *   Pass `asChild` to put it on your own element (a `ul`, or a container styled with `space-y-*` / `divide-*`).
 * - `preset` names a pair of transitions. Pass `in` / `out` (or `transition` for both) for one-off
 *   transitions, built with the functions from `@comwit/ui/motion`: `in={fly({ x: 24 })}`.
 * - `layout` moves the remaining children, their siblings in the same container, and animates the container's
 *   size; `layout="size"` also scales the children from their old size (boxes without text). Give the
 *   container `relative` so a leaving child stays pinned inside it.
 * - `mode="wait"` holds new children back until the leaving ones have gone; `stagger` spaces out children that
 *   appear together.
 * - `collapse` is for one block whose neighbours are outside the container (an inline form error, a banner
 *   above the page): it opens and closes the block's own height, so real layout pushes everything after it.
 *   Lists and grids use `layout` instead.
 *
 * Physics are spring({ duration (perceived seconds), bounce (0 = no overshoot) }) here; doubleSpring() eases in
 * as well, and inertia() speeds up until it arrives, which suits an `out`. Transitions animate transform,
 * opacity and filter; layout uses the separate translate and scale properties, so both run on one element.
 */

import * as React from 'react'
import { Presence as PresencePrimitive, type Transition } from '@comwit/ui'
import { blur, collapse, fade, fly, scale, spring } from '@comwit/ui/motion'

type Preset = { in: Transition | false; out: Transition | false }

const PRESETS = {
  /** Opacity only. */
  fade: {
    in: fade({ physics: spring({ duration: 0.25 }) }),
    out: fade({ physics: spring({ duration: 0.18 }) }),
  },
  /** Cards, chips and tiles: grows in with a light bounce, shrinks away without one. */
  pop: {
    in: scale({ from: 0.88, physics: spring({ duration: 0.32, bounce: 0.22 }) }),
    out: scale({ from: 0.88, physics: spring({ duration: 0.18 }) }),
  },
  /** Toasts and banners: rises into place, sinks slightly as it fades. */
  rise: {
    in: fly({ y: 16, scale: 0.96, physics: spring({ duration: 0.34, bounce: 0.18 }) }),
    out: fly({ y: 8, scale: 0.96, physics: spring({ duration: 0.2 }) }),
  },
  /** Content swapped in place: sharpens in, blurs out. */
  blur: {
    in: blur({ amount: 6, physics: spring({ duration: 0.3 }) }),
    out: blur({ amount: 6, physics: spring({ duration: 0.2 }) }),
  },
  /** One block in the flow, such as an inline error or a banner: opens and closes its own height. */
  collapse: {
    in: collapse({ physics: spring({ duration: 0.3 }) }),
    out: collapse({ physics: spring({ duration: 0.24 }) }),
  },
  /** No enter or exit; use with `layout` to animate movement only. */
  none: { in: false, out: false },
} satisfies Record<string, Preset>

/** Children moving to a new place. */
const LAYOUT_PHYSICS = spring({ duration: 0.38, bounce: 0.12 })

type PresencePreset = keyof typeof PRESETS

type PresenceProps = React.ComponentProps<typeof PresencePrimitive> & {
  /** A named pair of transitions from PRESETS. `in`, `out` and `transition` override it. Defaults to 'fade'. */
  preset?: PresencePreset
}

function Presence({
  preset = 'fade',
  in: enter,
  out,
  transition,
  layoutPhysics = LAYOUT_PHYSICS,
  ...props
}: PresenceProps) {
  const transitions: Preset = PRESETS[preset]
  return (
    <PresencePrimitive
      in={enter ?? transition ?? transitions.in}
      out={out ?? transition ?? transitions.out}
      layoutPhysics={layoutPhysics}
      {...props}
    />
  )
}

export { Presence }
export type { PresencePreset, PresenceProps }
