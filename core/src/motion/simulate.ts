/**
 * Simulation. Moves a vector of values toward a target with an integrator (see ./physics) and samples the
 * trajectory at a fixed frame interval. The samples become Web Animations API keyframes, so the browser plays
 * the motion and no frame loop runs here. When motion is interrupted, sample the position and velocity at the
 * animation's current time and simulate again toward the new target: velocity carries over, so nothing jumps
 * or hesitates.
 */

import type { Integrator, IntegratorState, Rest } from './physics'

/** A sampled trajectory: one row of positions and velocities (per second) for each frame. */
export interface Track {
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
const REST: Rest = { delta: 0.002, speed: 0.02 }

/**
 * Frames from the starting values and velocities until every value rests at its target. Each value is
 * integrated on its own with the same physics; under a spring, which is linear, they settle together.
 * Always returns at least two frames; the last one is exactly the target.
 */
export function simulate(
  physics: Integrator,
  from: readonly number[],
  to: readonly number[],
  velocity: readonly number[] = [],
  rest: Rest = REST
): Track {
  const h = FRAME_MS / 1000
  let states: IntegratorState[] = to.map((target, i) => ({
    position: from[i] ?? target,
    velocity: velocity[i] ?? 0,
  }))
  const positions = [states.map((state) => state.position)]
  const velocities = [states.map((state) => state.velocity)]
  const end = () => {
    positions.push([...to])
    velocities.push(to.map(() => 0))
    return { duration: (positions.length - 1) * FRAME_MS, positions, velocities }
  }
  for (let frame = 1; frame <= MAX_FRAMES; frame++) {
    const next = states.map((state, i) => physics.step(state, to[i]!, h))
    if (next.every((state, i) => physics.isSettled(state, to[i]!, rest))) return end()
    states = next
    positions.push(states.map((state) => state.position))
    velocities.push(states.map((state) => state.velocity))
  }
  return end()
}

/** One value of a system: its own physics, where it is, how fast it moves, and where it is going. */
export interface SystemValue {
  physics: Integrator
  from: number
  to: number
  /** Per second. Pass the sampled velocity of the motion being replaced. */
  velocity?: number
  rest?: Rest
}

export interface SystemOptions {
  /**
   * Called before every step with the values as they are. Write into `targets` the ones that follow other
   * values: a stretch that follows a speed, a lift that lasts while something is still far from its place.
   */
  couple?: (states: readonly IntegratorState[], targets: number[]) => void
  /**
   * Integration steps per frame. A stiff or bouncy spring keeps the feel of its constants with 4; the default
   * of 1 is what simulate() uses.
   */
  substeps?: number
}

/**
 * Frames of values that do not move alike: each has its own physics, and a target may depend on where the
 * others are. simulate() covers the common case of one physics for a whole vector; this is for a marker whose
 * stretch follows its speed, or a press, a lean and a light that answer one finger with three springs.
 * The last frame is exactly the targets, as they stand once everything is at rest.
 */
export function simulateSystem(
  values: readonly SystemValue[],
  { couple, substeps = 1 }: SystemOptions = {}
): Track {
  const steps = Math.max(1, Math.round(substeps))
  const h = FRAME_MS / 1000 / steps
  const targets = values.map((value) => value.to)
  let states: IntegratorState[] = values.map((value) => ({
    position: value.from,
    velocity: value.velocity ?? 0,
  }))
  const positions = [states.map((state) => state.position)]
  const velocities = [states.map((state) => state.velocity)]
  for (let frame = 1; frame <= MAX_FRAMES; frame++) {
    for (let step = 0; step < steps; step++) {
      couple?.(states, targets)
      states = states.map((state, i) => values[i]!.physics.step(state, targets[i]!, h))
    }
    couple?.(states, targets)
    if (
      states.every((state, i) =>
        values[i]!.physics.isSettled(state, targets[i]!, values[i]!.rest ?? REST)
      )
    )
      break
    positions.push(states.map((state) => state.position))
    velocities.push(states.map((state) => state.velocity))
  }
  // Twice, so a target that follows another followed value lands too.
  for (let pass = 0; pass < 2; pass++)
    couple?.(
      targets.map((target) => ({ position: target, velocity: 0 })),
      targets
    )
  positions.push([...targets])
  velocities.push(targets.map(() => 0))
  return { duration: (positions.length - 1) * FRAME_MS, positions, velocities }
}

/** Values and velocities at a playback time in ms, interpolated linearly between frames. */
export function sampleTrack(
  track: Track,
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
