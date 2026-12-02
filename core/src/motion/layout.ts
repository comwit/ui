/**
 * Layout animation (FLIP). When an element's layout box changes, it is drawn at its old box and springs to the
 * new one with the `translate` and `scale` properties, leaving `transform` free for enter/exit transitions.
 *
 * Boxes are read from offsetLeft/Top/Width/Height. Those are layout values: transforms (ours, or a scaling
 * ancestor such as an opening dialog) and scrolling do not change them, so a running animation never disturbs
 * a measurement and nothing has to be reset to measure. The exception is a sticky element, whose offset follows
 * the scroll position while it is stuck; the group does not animate those.
 *
 * The keyframes are added to the element's own `translate` and `scale` (composite: add). They describe only
 * the difference from the new box and end at none, so a child that is already shifted or scaled by its own
 * styles, as Tailwind's translate and scale utilities do, keeps that while it moves.
 *
 * The spring runs on the box itself (left, top, width, height in px). If the layout changes again mid-flight,
 * the current box and its velocity become the start of the next animation.
 */

import { animateSpring, type SpringAnimation } from './animate'
import type { SpringConfig, SpringRest } from './spring'

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

/**
 * true moves the element to its new position and lets its size change at once. 'size' also scales it from its
 * old size, which stretches its content while it plays: use it for boxes without text.
 */
export type LayoutMode = boolean | 'size'

/** Rest thresholds in px. */
export const LAYOUT_REST: SpringRest = { delta: 0.25, speed: 2.5 }
/** Differences below this are subpixel rounding, not movement. */
const EPSILON = 0.5

const round = (value: number) => Math.round(value * 1000) / 1000

/**
 * The element's layout box. When the element and its container share an offsetParent, the box is relative to
 * the container, so a container that is pushed around by content elsewhere does not animate its children.
 */
export function measureBox(element: HTMLElement, container: Element | null): Box {
  let left = element.offsetLeft
  let top = element.offsetTop
  const parent = element.offsetParent
  if (
    container instanceof HTMLElement &&
    parent !== container &&
    container.offsetParent === parent
  ) {
    left -= container.offsetLeft
    top -= container.offsetTop
  }
  return { left, top, width: element.offsetWidth, height: element.offsetHeight }
}

export function sameBox(a: Box, b: Box): boolean {
  return (
    Math.abs(a.left - b.left) < EPSILON &&
    Math.abs(a.top - b.top) < EPSILON &&
    Math.abs(a.width - b.width) < EPSILON &&
    Math.abs(a.height - b.height) < EPSILON
  )
}

const toValues = ({ left, top, width, height }: Box) => [left, top, width, height]

/** Where the element is drawn right now and how fast it is moving: mid-animation values, or its layout box at rest. */
export function currentBox(
  box: Box,
  animation: SpringAnimation | undefined
): { position: number[]; velocity: number[] } {
  return animation?.sample() ?? { position: toValues(box), velocity: [0, 0, 0, 0] }
}

/** The transform-origin in px. Scaling pivots there, so the translation has to compensate for it. */
function transformOrigin(element: HTMLElement): [number, number] {
  const [x = '0', y = '0'] = getComputedStyle(element).transformOrigin.split(' ')
  return [parseFloat(x) || 0, parseFloat(y) || 0]
}

/**
 * Springs the element from the box it is drawn at (`from`, with `velocity`) to its new layout box `to`.
 * Returns undefined when the two are indistinguishable and nothing is moving. `advance` as in animateSpring.
 */
export function animateBox(
  element: HTMLElement,
  from: { position: readonly number[]; velocity: readonly number[] },
  to: Box,
  mode: LayoutMode,
  spring: SpringConfig,
  advance = false
): SpringAnimation | undefined {
  const target = toValues(to)
  const still = from.velocity.every((v) => Math.abs(v) < LAYOUT_REST.speed)
  const resize =
    mode === 'size' &&
    to.width > 0 &&
    to.height > 0 &&
    (Math.abs(from.position[2]! - to.width) >= EPSILON ||
      Math.abs(from.position[3]! - to.height) >= EPSILON ||
      Math.abs(from.velocity[2]!) >= LAYOUT_REST.speed ||
      Math.abs(from.velocity[3]!) >= LAYOUT_REST.speed)
  const moved =
    Math.abs(from.position[0]! - to.left) >= EPSILON ||
    Math.abs(from.position[1]! - to.top) >= EPSILON
  if (!moved && !resize && still) return undefined

  const [originX, originY] = resize ? transformOrigin(element) : [0, 0]
  // Without resizing, the size is not animated: keep its springs at rest so they cannot prolong the motion.
  const [left = 0, top = 0, width = 0, height = 0] = from.position
  const [vx = 0, vy = 0, vw = 0, vh = 0] = from.velocity
  return animateSpring(element, {
    spring,
    from: resize ? [left, top, width, height] : [left, top, to.width, to.height],
    to: target,
    velocity: resize ? [vx, vy, vw, vh] : [vx, vy, 0, 0],
    rest: LAYOUT_REST,
    composite: 'add',
    advance,
    frame: ([left = 0, top = 0, width = 0, height = 0]) => {
      if (!resize) return { translate: `${round(left - to.left)}px ${round(top - to.top)}px` }
      const scaleX = width / to.width
      const scaleY = height / to.height
      return {
        translate:
          `${round(left - to.left - originX * (1 - scaleX))}px ` +
          `${round(top - to.top - originY * (1 - scaleY))}px`,
        scale: `${round(scaleX)} ${round(scaleY)}`,
      }
    },
  })
}

/**
 * Taking a leaving element out of the flow, so its neighbours can move into its place while it plays its exit,
 * is split into a write and a later correction. Several elements can then leave together with one layout pass
 * between the two steps instead of one per element.
 *
 * takeOutOfFlow fixes the element's size and makes it absolutely positioned. `size` is its computed width and
 * height, read while it was still in the flow: those are the exact used values, where offsetWidth rounds to
 * whole pixels and a box one fraction too narrow wraps its text.
 */
/** Every inline property that takeOutOfFlow and pinAt write, by its longhand names. */
export const POPPED = [
  'position',
  'left',
  'top',
  'right',
  'bottom',
  'width',
  'height',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'grid-row-start',
  'grid-row-end',
  'grid-column-start',
  'grid-column-end',
] as const

export function takeOutOfFlow(element: HTMLElement, size: { width: string; height: string }): void {
  const set = (property: string, value: string) => element.style.setProperty(property, value)
  set('position', 'absolute')
  set('left', '0')
  set('top', '0')
  set('right', 'auto')
  set('bottom', 'auto')
  set('width', size.width)
  set('height', size.height)
  // Longhands, so that each can be put back on its own.
  for (const side of ['top', 'right', 'bottom', 'left']) set(`margin-${side}`, '0')
  // In a grid, an absolutely positioned child is placed inside its grid area unless the area is auto.
  for (const line of ['row-start', 'row-end', 'column-start', 'column-end'])
    set(`grid-${line}`, 'auto')
}

/**
 * Shifts an element that was taken out of the flow onto `box`, the layout box it last had. `landed` is where
 * it was measured after takeOutOfFlow. The nearest positioned ancestor is its reference box, as for any
 * absolutely positioned element; measuring where it landed makes this right wherever that turns out to be.
 */
export function pinAt(element: HTMLElement, box: Box, landed: Box): void {
  element.style.setProperty('left', `${box.left - landed.left}px`)
  element.style.setProperty('top', `${box.top - landed.top}px`)
}
