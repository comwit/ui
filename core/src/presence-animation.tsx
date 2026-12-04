'use client'

/**
 * comwit-ui — headless usePresenceAnimation with no library dependencies.
 *
 * Animates entry/exit of overlay parts (Dialog, Popover, DropdownMenu, Select, and BottomSheet Content/Overlay)
 * with springs played through the browser's Web Animations API (element.animate). Runs from the first opening;
 * Presence keeps closing parts mounted until the exit spring settles. Only this hook is public; integration and playback are internal.
 *
 *   const ref = usePresenceAnimation<HTMLDivElement>({
 *     // Progress t: 0 = closed, 1 = open. The spring moves t; each frame's style becomes a keyframe.
 *     // Glass parts animate transform only: opacity on a backdrop-filter element or its ancestor removes the blur.
 *     style: (t) => ({ transform: `scale(${0.9 + 0.1 * t})` }),
 *     enter: { duration: 0.28, bounce: 0.1 },
 *     exit: { duration: 0.2 },
 *   })
 *   <Popover.Content asChild><div ref={ref}>…</div></Popover.Content>
 *
 * - The spring is integrated and played by the motion engine (./motion): progress is sampled at 60fps into
 *   keyframes and the compositor plays them, so motion stays smooth while the main thread is busy (for example,
 *   generating a lens map). No separate frame loop.
 * - On a direction change, the current position and velocity are sampled and the spring is simulated again toward
 *   the opposite target. Continuous velocity prevents hesitation when reopening during exit.
 * - Keep the final appearance with fill: both; place the part using individual properties such as translate.
 * - Consumers (templates) own styles and spring values; this engine supplies neither.
 */

import * as React from 'react'

import { usePresenceExit } from './internal/presence'
import { useLayoutEffect } from './internal/use-layout-effect'
import { animate, canAnimate, type MotionAnimation } from './motion/animate'
import { toIntegrator, type Integrator, type Physics } from './motion/physics'
import type { SpringConfig } from './motion/spring'

interface PresenceAnimationOptions {
  /** Style at progress t (0 = closed, 1 = open). A bouncing spring may briefly push t above 1. */
  style: (t: number) => Keyframe
  /**
   * Enter physics: spring settings, or an integrator from @comwit/ui/motion (spring(), doubleSpring(),
   * inertia()). Defaults to { duration: 0.28 }.
   */
  enter?: Physics
  /** Exit physics, as `enter`. Defaults to { duration: 0.2 }. */
  exit?: Physics
  /** Called just before the part disappears after exit settles (for example, overlay-kit unmount). */
  onExitComplete?: () => void
}

const ENTER: Physics = { duration: 0.28 }
const EXIT: Physics = { duration: 0.2 }

function usePresenceAnimation<T extends Element = HTMLElement>(
  options: PresenceAnimationOptions
): React.RefCallback<T> {
  const { present, onExitComplete } = usePresenceExit()
  const [node, setNode] = React.useState<T | null>(null)
  const optionsRef = React.useRef(options)
  optionsRef.current = options
  const exitRef = React.useRef(onExitComplete)
  exitRef.current = onExitComplete
  const runRef = React.useRef<MotionAnimation | null>(null)

  // Start during layout so the closed appearance is applied before the first paint, avoiding a flash.
  useLayoutEffect(() => {
    const finishExit = () => {
      optionsRef.current.onExitComplete?.()
      exitRef.current()
    }
    if (!node || !canAnimate(node)) {
      if (node && !present) finishExit()
      return
    }
    const { style, enter = ENTER, exit = EXIT } = optionsRef.current

    // Current progress and velocity: begin closed on first entry, or continue from the active animation.
    const previous = runRef.current
    const from = previous?.sample() ?? { position: [0], velocity: [0] }
    previous?.cancel()

    const animation = animate(node, {
      physics: toIntegrator(present ? enter : exit),
      from: from.position,
      to: [present ? 1 : 0],
      velocity: from.velocity,
      // Reversing mid-flight: the current pose is already on screen, so do not show it for a second frame.
      advance: !!previous,
      frame: ([t = 0]) => style(t),
    })
    runRef.current = animation

    if (!present) {
      // Resolves false when the part reopened first; the new playback takes over.
      void animation.finished.then((settled) => {
        if (settled && runRef.current === animation) finishExit()
      })
    }
  }, [node, present])

  return setNode as React.RefCallback<T>
}

export { usePresenceAnimation }
export type { Integrator, Physics, PresenceAnimationOptions, SpringConfig }
