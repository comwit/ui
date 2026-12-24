/**
 * Playback through the Web Animations API. The motion is simulated up front, each frame's values are
 * turned into a keyframe, and the browser plays the keyframes with linear timing. WAAPI picks the start time
 * (pending play), so playback begins with the first painted frame, and transform/opacity keyframes run on the
 * compositor while the main thread is busy.
 */

import type { Integrator, Rest } from './physics'
import { FRAME_MS, sampleTrack, simulate, type Track } from './simulate'

export interface PlaybackOptions {
  /**
   * Style for one sample of the values, and their velocities per second. Called once per frame while baking;
   * nothing runs during playback.
   */
  frame: (values: readonly number[], velocities: readonly number[]) => Keyframe
  /** Defaults to 'both': the first frame applies before playback starts and the last one stays until cancel(). */
  fill?: FillMode
  /** 'add' draws the keyframes on top of the element's own value of each property instead of replacing it. */
  composite?: CompositeOperation
  /**
   * Start one frame in. Pass true when `from` is a pose that has already been painted, as when taking over a
   * running animation from an event handler or a commit: the first keyframe would otherwise show that pose a
   * second time and the motion would stall for a frame. Leave it off inside a ResizeObserver or
   * requestAnimationFrame callback, where the pose has not been painted yet.
   */
  advance?: boolean
  /** Hold the first frame for this many ms before playing, as for the later children of a staggered entrance. */
  delay?: number
  /** Animate a pseudo-element of the element, such as '::after', instead of the element. */
  pseudoElement?: string
}

export interface AnimateOptions extends PlaybackOptions {
  /** What moves the values: spring(), doubleSpring(), inertia(), or an integrator of your own. */
  physics: Integrator
  from: readonly number[]
  to: readonly number[]
  /** Starting velocity per second, in the units of the values. Pass the sampled velocity of the motion being replaced. */
  velocity?: readonly number[]
  rest?: Rest
}

export interface MotionAnimation {
  /** The values this animation settles on. */
  readonly to: readonly number[]
  /** Playback length in ms. */
  readonly duration: number
  /** Values and velocities right now. Feed them to the next animate() to continue the motion elsewhere. */
  sample(): { position: number[]; velocity: number[] }
  /**
   * Whether a frame of it has been on screen. An animation made in this very task has not been painted, and
   * one that takes over from it has no pose to skip past.
   */
  painted(): boolean
  /** Resolves true once the motion has played to rest, false if it was cancelled first. */
  readonly finished: Promise<boolean>
  /** Stops playback and removes the animated styles. */
  cancel(): void
}

export function canAnimate(element: Element): boolean {
  return typeof element.animate === 'function'
}

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Where the values end up, for environments without element.animate. */
function settled(to: readonly number[]): MotionAnimation {
  return {
    to,
    duration: 0,
    sample: () => ({ position: [...to], velocity: to.map(() => 0) }),
    painted: () => true,
    finished: Promise.resolve(true),
    cancel() {},
  }
}

export function animate(element: Element, options: AnimateOptions): MotionAnimation {
  const { physics, from, to, velocity, rest, ...playback } = options
  if (!canAnimate(element)) return settled(to)
  return animateTrack(element, simulate(physics, from, to, velocity, rest), playback)
}

/**
 * Plays a track that is already simulated. animate() is this after simulate(); use it directly for a track from
 * simulateSystem(), and to play one track on several elements, each with its own `frame`, in step.
 */
export function animateTrack(
  element: Element,
  track: Track,
  options: PlaybackOptions
): MotionAnimation {
  const { frame, fill = 'both', composite, advance, pseudoElement } = options
  const delay = Math.max(0, options.delay ?? 0)
  const last = track.positions.length - 1
  const to = track.positions[last]!
  if (!canAnimate(element)) return settled(to)

  const keyframes = track.positions.map((values, index) => ({
    ...frame(values, track.velocities[index]!),
    offset: index / last,
  }))
  const animation = element.animate(keyframes, {
    duration: track.duration,
    easing: 'linear',
    fill,
    ...(composite ? { composite } : null),
    ...(delay ? { delay } : null),
    ...(pseudoElement ? { pseudoElement } : null),
  })
  if (advance) animation.currentTime = Math.min(FRAME_MS, track.duration)
  let cancelled = false
  return {
    to,
    duration: track.duration + delay,
    sample: () =>
      cancelled
        ? { position: [...to], velocity: to.map(() => 0) }
        : sampleTrack(track, Number(animation.currentTime ?? 0) - delay),
    // The start time is set when the browser first draws it; until then it is only pending.
    painted: () => cancelled || animation.startTime !== null,
    finished: animation.finished.then(
      () => true,
      () => false
    ),
    cancel() {
      if (cancelled) return
      cancelled = true
      animation.cancel()
      // WebKit keeps a cancelled Animation, and through its effect the target element, alive.
      animation.effect = null
    },
  }
}
