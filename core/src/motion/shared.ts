/**
 * Shared layout: one thing drawn by different elements in different places, such as the underline under the
 * active tab or the highlight behind the selected row. When the element that stood for it goes and another
 * appears in its stead, the new one starts at the box the old one was drawn at and springs to its own.
 *
 *   const release = shareLayout(underline, 'tabs-underline')   // when the element is attached
 *   release()                                                  // right before it is removed
 *
 * Unlike a group, the two elements can sit anywhere in the document, so boxes are read in viewport
 * coordinates with getBoundingClientRect. A running move is sampled for its velocity, so switching again
 * mid-flight continues instead of restarting.
 */

import { canAnimate, prefersReducedMotion, type SpringAnimation } from './animate'
import { animateBox } from './layout'
import type { SpringConfig } from './spring'

export interface SharedLayoutOptions {
  spring?: SpringConfig
  /** Also scale from the old element's size. Defaults to true; pass false to only move. */
  size?: boolean
  /** 'user' (default) follows prefers-reduced-motion, 'always' never animates, 'never' always animates. */
  reducedMotion?: 'user' | 'always' | 'never'
}

type Pose = { position: number[]; velocity: number[] }
interface Shared {
  element?: HTMLElement
  animation?: SpringAnimation
  /** Where the last element was drawn when it was released, and when. */
  left?: Pose & { at: number }
}

const SPRING: SpringConfig = { duration: 0.35 }
/** A released box is taken up by an element attached in the same change, not by one that appears later. */
const HANDOVER_MS = 100
const shared = new Map<string, Shared>()

/** Where the element is drawn right now, and how fast its running move is going. */
function drawn(element: HTMLElement, animation?: SpringAnimation): Pose {
  const { left, top, width, height } = element.getBoundingClientRect()
  return {
    position: [left, top, width, height],
    velocity: animation?.sample().velocity ?? [0, 0, 0, 0],
  }
}

/**
 * Registers `element` as the one that now stands for `id`. If another element stood for it until just now, or
 * still does elsewhere, this one springs from that element's box to its own. Returns the function to call
 * right before the element is removed, while it is still in the document.
 */
export function shareLayout(
  element: HTMLElement,
  id: string,
  options: SharedLayoutOptions = {}
): () => void {
  let entry = shared.get(id)
  if (!entry) shared.set(id, (entry = {}))
  const other = entry.element !== element && entry.element?.isConnected ? entry.element : undefined
  const recent =
    entry.left && performance.now() - entry.left.at < HANDOVER_MS ? entry.left : undefined
  const from = other ? drawn(other, entry.animation) : recent
  entry.element = element
  entry.left = undefined

  const allowed =
    options.reducedMotion === 'never' ||
    (options.reducedMotion !== 'always' && !prefersReducedMotion())
  if (from && allowed && canAnimate(element)) {
    const { left, top, width, height } = element.getBoundingClientRect()
    const animation = animateBox(
      element,
      from,
      { left, top, width, height },
      options.size === false ? true : 'size',
      options.spring ?? SPRING,
      true
    )
    entry.animation = animation
    void animation?.finished.then((settled) => {
      if (!settled || entry.animation !== animation) return
      animation.cancel()
      entry.animation = undefined
    })
  }

  const state = entry
  return () => {
    if (state.element !== element) return
    state.left = { ...drawn(element, state.animation), at: performance.now() }
    state.animation?.cancel()
    state.element = state.animation = undefined
  }
}
