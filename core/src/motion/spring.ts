/**
 * Spring integrator. Moves a vector of values toward a target with a damped spring and samples the trajectory
 * at a fixed frame interval. The samples become Web Animations API keyframes, so the browser plays the motion
 * and no frame loop runs here. When motion is interrupted, sample the position and velocity at the animation's
 * current time and simulate again toward the new target: velocity carries over, so nothing jumps or hesitates.
 *
 * Integration uses semi-implicit Euler (Allen Chou), the same formula as ssgoi's SpringIntegrator.
 */

/**
 * Spring settings accept either form:
 * - { duration, bounce }: perceived duration in seconds and bounce (-1 to 1; 0 means no overshoot), using Apple's WWDC23 parameterization.
 * - { stiffness, damping, mass }: physical constants directly.
 */
export type SpringConfig =
  { duration: number; bounce?: number } | { stiffness: number; damping: number; mass?: number }

/** Stiffness and damping divided by mass: acceleration = stiffness × (target − position) − damping × velocity. */
export interface SpringConstants {
  stiffness: number
  damping: number
}

/** When every value is within `delta` of its target and slower than `speed` per second, the spring is at rest. */
export interface SpringRest {
  delta: number
  speed: number
}

/** A sampled trajectory: one row of positions and velocities (per second) for each frame. */
export interface SpringTrack {
  /** Total length in ms. */
  duration: number
  positions: number[][]
  velocities: number[][]
}

/** Sampling interval in ms. Keyframes are interpolated linearly between samples, so 60 per second is enough at any refresh rate. */
export const FRAME_MS = 1000 / 60
const MAX_FRAMES = 600
/**
 * Default rest thresholds, sized for a progress value of 0–1: at 240px, 0.2% is 0.5px. Tighter thresholds keep
 * exiting elements mounted, and blocking clicks, through an invisible animation tail.
 */
const REST: SpringRest = { delta: 0.002, speed: 0.02 }

export function springConstants(config: SpringConfig): SpringConstants {
  if ('stiffness' in config) {
    const mass = config.mass ?? 1
    return { stiffness: config.stiffness / mass, damping: config.damping / mass }
  }
  const duration = Math.max(config.duration, 0.01)
  const bounce = Math.min(Math.max(config.bounce ?? 0, -0.99), 0.99)
  return {
    stiffness: ((2 * Math.PI) / duration) ** 2,
    damping:
      bounce >= 0
        ? (4 * Math.PI * (1 - bounce)) / duration
        : (4 * Math.PI) / (duration * (1 + bounce)),
  }
}

/** Velocity after one step of `h` seconds. Advance the position by `h` times the returned velocity. */
export function springStep(
  { stiffness, damping }: SpringConstants,
  h: number,
  position: number,
  velocity: number,
  target: number
): number {
  return velocity + h * (stiffness * (target - position) - damping * velocity)
}

/**
 * Frames from the starting values and velocities until every value rests at its target. All values share one
 * spring, so they settle together. Always returns at least two frames; the last one is exactly the target.
 */
export function simulateSpring(
  config: SpringConfig,
  from: readonly number[],
  to: readonly number[],
  velocity: readonly number[] = [],
  rest: SpringRest = REST
): SpringTrack {
  const constants = springConstants(config)
  const h = FRAME_MS / 1000
  const size = to.length
  let position = to.map((target, i) => from[i] ?? target)
  let speed = to.map((_, i) => velocity[i] ?? 0)
  const positions = [position]
  const velocities = [speed]
  const end = () => {
    positions.push([...to])
    velocities.push(to.map(() => 0))
    return { duration: (positions.length - 1) * FRAME_MS, positions, velocities }
  }
  for (let frame = 1; frame <= MAX_FRAMES; frame++) {
    const nextPosition = new Array<number>(size)
    const nextSpeed = new Array<number>(size)
    let settled = true
    for (let i = 0; i < size; i++) {
      const v = springStep(constants, h, position[i]!, speed[i]!, to[i]!)
      const p = position[i]! + h * v
      nextSpeed[i] = v
      nextPosition[i] = p
      if (Math.abs(to[i]! - p) >= rest.delta || Math.abs(v) >= rest.speed) settled = false
    }
    if (settled) return end()
    position = nextPosition
    speed = nextSpeed
    positions.push(position)
    velocities.push(speed)
  }
  return end()
}

/** Values and velocities at a playback time in ms, interpolated linearly between frames. */
export function sampleSpring(
  track: SpringTrack,
  elapsed: number
): { position: number[]; velocity: number[] } {
  const last = track.positions.length - 1
  const at = Math.min(Math.max(elapsed / FRAME_MS, 0), last)
  const index = Math.min(Math.floor(at), Math.max(last - 1, 0))
  const ratio = at - index
  const mix = (rows: number[][]) => {
    const a = rows[index]!
    const b = rows[Math.min(index + 1, last)]!
    return a.map((value, i) => value + (b[i]! - value) * ratio)
  }
  return { position: mix(track.positions), velocity: mix(track.velocities) }
}
