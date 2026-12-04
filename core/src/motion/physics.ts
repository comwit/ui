/**
 * Physics: what moves a value toward its target. An integrator advances one value by one time step, and the
 * engine runs it up front, frame by frame, into a track (see ./simulate). Nothing here knows about elements.
 *
 *   spring({ duration: 0.3 })                           a damped spring: the default everywhere
 *   doubleSpring({ duration: 0.3 })                     a spring chasing a spring: eases in as well as out
 *   inertia({ acceleration: 30, resistance: 1.5 })      speeds up until it arrives: for things that leave
 *
 * An integrator is stateless between runs. A run starts from a position and a velocity and nothing else, so
 * any motion can take over from any other: an exit that turns around, one element continuing from another,
 * a spring picking up where an inertia left off. Whatever else an integrator keeps while it runs (the leader
 * of a double spring) lives in the state it returns from `step`, and starts over with the next run.
 *
 * The shape is that of ssgoi's Integrator, so an integrator written for one works in the other.
 */

import { springConstants, springStep, type SpringConfig, type SpringConstants } from './spring'

/** One value mid-flight. An integrator may return an object with more on it; it is handed back on the next step. */
export interface IntegratorState {
  position: number
  /** Per second. */
  velocity: number
}

/** When a value is within `delta` of its target and slower than `speed` per second, it is at rest. */
export interface Rest {
  delta: number
  speed: number
}

export interface Integrator {
  /** The state `dt` seconds later, on the way to `target`. */
  step(state: IntegratorState, target: number, dt: number): IntegratorState
  /**
   * Whether the value has arrived. `rest` is in the units of the value being animated (0.002 for a progress
   * of 0–1, a quarter of a pixel for a layout box); an integrator with thresholds of its own may ignore it.
   */
  isSettled(state: IntegratorState, target: number, rest: Rest): boolean
}

const near = ({ position, velocity }: IntegratorState, target: number, rest: Rest) =>
  Math.abs(target - position) < rest.delta && Math.abs(velocity) < rest.speed

const springFrom = (constants: SpringConstants): Integrator => ({
  step({ position, velocity }, target, dt) {
    const next = springStep(constants, dt, position, velocity, target)
    return { position: position + dt * next, velocity: next }
  },
  isSettled: near,
})

/**
 * A damped spring. `{ duration, bounce }` is the perceived duration in seconds and the overshoot (-1 to 1,
 * 0 for none); `{ stiffness, damping, mass }` are the physical constants. A spring is linear: it traces the
 * same curve over 1 unit and over 400px, so one setting serves a transition and a layout move alike.
 */
export function spring(config: SpringConfig): Integrator {
  return springFrom(springConstants(config))
}

export type DoubleSpringConfig = SpringConfig & {
  /**
   * The spring that is drawn, following the leader. A number scales the leader's stiffness (below 1 starts
   * more slowly); a config sets it outright. Defaults to the leader's own spring.
   */
  follower?: number | SpringConfig
}

interface DoubleSpringState extends IntegratorState {
  leader?: IntegratorState
}

/**
 * Two springs in a chain: a leader heads for the target, and the value that is drawn follows the leader. The
 * drawn value starts gently, because at first the leader has not gone anywhere, and still settles like a
 * spring. The motion takes longer than a single spring with the same settings.
 *
 * Taking over mid-flight starts the leader at the drawn value with its velocity: the position and the speed
 * carry over, the leader's own lead does not.
 */
export function doubleSpring({ follower, ...config }: DoubleSpringConfig): Integrator {
  const leading = springConstants(config as SpringConfig)
  const lead = springFrom(leading)
  const follow = springFrom(
    typeof follower === 'number'
      ? { stiffness: leading.stiffness * follower, damping: leading.damping }
      : follower
        ? springConstants(follower)
        : leading
  )
  return {
    step(state: DoubleSpringState, target, dt) {
      const leader = lead.step(
        state.leader ?? { position: state.position, velocity: state.velocity },
        target,
        dt
      )
      const next: DoubleSpringState = { ...follow.step(state, leader.position, dt), leader }
      return next
    },
    isSettled(state: DoubleSpringState, target, rest) {
      return near(state, target, rest) && (!state.leader || near(state.leader, target, rest))
    },
  }
}

export interface InertiaConfig {
  /**
   * Push toward the target, in units per second squared of the value being animated. A transition's
   * progress runs from 0 to 1, so 30 arrives in about a quarter of a second; a layout box is in px.
   */
  acceleration: number
  /** Drag, which caps the speed. Defaults to 0: the value keeps speeding up until it arrives. */
  resistance?: number
  /** Whether the drag grows with the speed ('linear') or with its square ('quadratic', the default). */
  resistanceType?: 'linear' | 'quadratic'
}

/**
 * Constant push against drag: the value starts slowly, gathers speed, and stops when it arrives. There is no
 * overshoot and no easing out, which suits what is going away (an exit, a dismissed card) and looks abrupt
 * on what is arriving. Unlike a spring it is not linear: the same setting is quicker over a short distance.
 */
export function inertia({
  acceleration,
  resistance = 0,
  resistanceType = 'quadratic',
}: InertiaConfig): Integrator {
  return {
    step({ position, velocity }, target, dt) {
      const direction = target > position ? 1 : -1
      const drag = resistance * velocity * (resistanceType === 'linear' ? 1 : Math.abs(velocity))
      const next = velocity + dt * (direction * acceleration - drag)
      const moved = position + dt * next
      // Arriving is the end of it: the value does not swing past and come back.
      return (target - moved) * direction <= 0
        ? { position: target, velocity: 0 }
        : { position: moved, velocity: next }
    },
    isSettled: ({ position }, target, rest) => Math.abs(target - position) < rest.delta,
  }
}

/** Spring settings as they were written before integrators could be passed, or an integrator. */
export type Physics = SpringConfig | Integrator

export function toIntegrator(physics: Physics): Integrator {
  return 'step' in physics ? physics : spring(physics)
}
