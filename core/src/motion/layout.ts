/**
 * Layout animation (FLIP). When an element's layout box changes, it is drawn at its old box and springs to the
 * new one with the `translate` and `scale` properties, leaving `transform` free for enter/exit transitions.
 *
 * Boxes are read from offsetLeft/Top/Width/Height. Those are layout values: transforms (ours, or a scaling
 * ancestor such as an opening dialog) and scrolling do not change them, so a running animation never disturbs
 * a measurement and nothing has to be reset to measure.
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
const LAYOUT_REST: SpringRest = { delta: 0.25, speed: 2.5 }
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
 * Returns undefined when the two are indistinguishable and nothing is moving.
 */
export function animateBox(
  element: HTMLElement,
  from: { position: readonly number[]; velocity: readonly number[] },
  to: Box,
  mode: LayoutMode,
  spring: SpringConfig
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
 * Takes a leaving element out of the flow and pins it at `box`, the layout box it last had, so its neighbours
 * can move into its place while it plays its exit. Returns false when the element is already out of flow.
 *
 * The nearest positioned ancestor is its reference box, as for any absolutely positioned element. Wherever
 * that turns out to be, the element is measured after pinning and shifted until it sits on `box`.
 */
export function popLayout(element: HTMLElement, box: Box, container: Element | null): boolean {
  const position = getComputedStyle(element).position
  if (position === 'absolute' || position === 'fixed') return false
  const style = element.style
  const set = (property: string, value: string) => style.setProperty(property, value)
  set('position', 'absolute')
  set('left', '0')
  set('top', '0')
  set('right', 'auto')
  set('bottom', 'auto')
  set('width', `${box.width}px`)
  set('height', `${box.height}px`)
  set('margin', '0')
  set('box-sizing', 'border-box')
  // In a grid, an absolutely positioned child is placed inside its grid area unless the area is auto.
  set('grid-area', 'auto')
  const landed = measureBox(element, container)
  set('left', `${box.left - landed.left}px`)
  set('top', `${box.top - landed.top}px`)
  return true
}
