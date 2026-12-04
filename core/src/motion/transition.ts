/**
 * Enter/exit transitions in the Svelte style: a transition describes how an element looks at presence `t`
 * (0 = absent, 1 = present), and physics move `t`: a spring unless the transition names another. Entering plays 0 → 1, exiting plays the current value → 0,
 * so one definition serves both directions and a reversal continues from where the element is.
 *
 * `style(1)` must be the element's resting look: when an enter settles, the animation is removed and the
 * element's own styles take over again.
 *
 * Presets animate `transform`, `opacity` and `filter`. Layout animation uses the separate `translate` and
 * `scale` properties, so both can run on one element at the same time.
 */

import type { Integrator } from './physics'

export interface TransitionConfig {
  /** Style at presence t. A bouncing spring briefly pushes t past 1. */
  style: (t: number) => Keyframe
  /**
   * What moves t: spring(), doubleSpring(), inertia(), or an integrator of your own. Defaults to a short
   * spring without bounce.
   */
  physics?: Integrator
  /**
   * The styles change the element's size, so its neighbours are moved by the layout on every frame. A group
   * then leaves them to it and does not watch sizes while the transition plays.
   */
  resizes?: boolean
}

/** A config, or a function that reads the element first (its size, its parent's gap) and returns one. */
export type Transition = TransitionConfig | ((element: HTMLElement) => TransitionConfig)

export function resolveTransition(transition: Transition, element: HTMLElement): TransitionConfig {
  return typeof transition === 'function' ? transition(element) : transition
}

const clamp = (t: number) => Math.min(1, Math.max(0, t))
const round = (value: number) => Math.round(value * 10000) / 10000
const mix = (from: number, t: number) => round(from + (1 - from) * t)

interface Fade {
  /** Opacity when absent. Defaults to 0. */
  opacity?: number
  physics?: Integrator
}

export function fade({ opacity = 0, physics }: Fade = {}): TransitionConfig {
  return { style: (t) => ({ opacity: mix(opacity, clamp(t)) }), physics }
}

interface Fly extends Fade {
  /** Offset when absent, in px. */
  x?: number
  y?: number
  /** Scale when absent. Defaults to 1 (no scaling). */
  scale?: number
}

/** Travels in from an offset while fading, optionally growing from `scale`. */
export function fly({ x = 0, y = 0, scale = 1, opacity = 0, physics }: Fly = {}): TransitionConfig {
  return {
    style: (t) => ({
      opacity: mix(opacity, clamp(t)),
      transform:
        `translate3d(${round(x * (1 - t))}px, ${round(y * (1 - t))}px, 0)` +
        (scale === 1 ? '' : ` scale(${mix(scale, t)})`),
    }),
    physics,
  }
}

interface Scale extends Fade {
  /** Scale when absent. Defaults to 0.9. */
  from?: number
}

/** Grows from `from` around the element's transform-origin while fading. */
export function scale({ from = 0.9, opacity = 0, physics }: Scale = {}): TransitionConfig {
  return {
    style: (t) => ({ opacity: mix(opacity, clamp(t)), transform: `scale(${mix(from, t)})` }),
    physics,
  }
}

interface Blur extends Fade {
  /** Blur radius when absent, in px. Defaults to 8. */
  amount?: number
}

export function blur({ amount = 8, opacity = 0, physics }: Blur = {}): TransitionConfig {
  return {
    style: (t) => ({
      opacity: mix(opacity, clamp(t)),
      filter: `blur(${round(amount * (1 - clamp(t)))}px)`,
    }),
    physics,
  }
}

interface Collapse extends Fade {
  /** 'y' collapses height (rows in a list), 'x' collapses width (chips in a row). Defaults to 'y'. */
  axis?: 'x' | 'y'
}

/**
 * Collapses the element's own box along one axis: size, padding, border and margin shrink to nothing, and the
 * parent's flex/grid gap is cancelled with a negative margin, so the neighbours close up smoothly and nothing
 * jumps when the element is finally removed. The box is measured when the transition starts.
 *
 * This animates layout properties, so the browser lays out on every frame. Use it for one block whose
 * neighbours are not children of the same group, such as an inline error under a field or a banner above a
 * page: real layout then moves whatever follows. Lists and grids use `layout`, which moves the group's own
 * children with transforms and springs the container's size.
 */
export function collapse({ axis = 'y', opacity = 0, physics }: Collapse = {}): Transition {
  return (element) => {
    const computed = getComputedStyle(element)
    const px = (value: string) => parseFloat(value) || 0
    const [size, start, end, gapProperty] =
      axis === 'y'
        ? (['height', 'Top', 'Bottom', 'rowGap'] as const)
        : (['width', 'Left', 'Right', 'columnGap'] as const)
    // getComputedStyle reports the used size, including padding and border under border-box.
    const extent = px(computed[size])
    const edges = {
      [`padding${start}`]: px(computed[`padding${start}`]),
      [`padding${end}`]: px(computed[`padding${end}`]),
      [`border${start}Width`]: px(computed[`border${start}Width`]),
      [`border${end}Width`]: px(computed[`border${end}Width`]),
      [`margin${start}`]: px(computed[`margin${start}`]),
    }
    const marginEnd = px(computed[`margin${end}`])
    const parent = element.parentElement ? getComputedStyle(element.parentElement) : null
    const gap = parent && /flex|grid/.test(parent.display) ? px(parent[gapProperty]) : 0
    return {
      style: (t) => {
        const shown = clamp(t)
        const frame: Keyframe = {
          opacity: mix(opacity, shown),
          overflow: 'hidden',
          [size]: `${round(extent * shown)}px`,
          // Flex items would otherwise refuse to go below their content size.
          [axis === 'y' ? 'minHeight' : 'minWidth']: '0px',
          [`margin${end}`]: `${round(marginEnd * shown - gap * (1 - shown))}px`,
        }
        for (const [property, value] of Object.entries(edges))
          frame[property] = `${round(value * shown)}px`
        return frame
      },
      physics,
      resizes: true,
    }
  }
}
