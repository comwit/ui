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
