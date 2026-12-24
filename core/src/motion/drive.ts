/**
 * A drive: a few values that keep following input (a finger, a pointer, a selection) and are drawn on one or
 * more elements. Internal to @comwit/ui; BottomNav's marker and useGlassMotion are built on it.
 *
 *   const drive = createDrive({
 *     values: [{ physics: spring({ stiffness: 360, damping: 32 }) }],
 *     parts: () => [{ element, frame: ([x]) => ({ translate: `${x}px 0` }) }],
 *   })
 *   drive.to([240]) // from a pointer event: simulated once, played by the browser
 *   drive.to([0]) // mid-flight: continues from where it is, at the speed it has
 *
 * It is the engine's usual hand-over (see ./animate) kept in one place. Every change of target samples the
 * running animation's position and velocity, simulates the whole system again from there (./simulate) and
 * hands the browser new keyframes. No frame loop runs, so transform and opacity keyframes keep playing on the
 * compositor while the main thread is busy with whatever the same tap started.
 */

import { animateTrack, type MotionAnimation } from './animate'
import type { Integrator, Rest } from './physics'
import { simulateSystem, type SystemOptions, type Track } from './simulate'

export interface DriveValue {
  physics: Integrator
  rest?: Rest
  /** Where the value starts. Defaults to 0. */
  value?: number
}

export interface DrivePart {
  element: Element
  frame: (values: readonly number[], velocities: readonly number[]) => Keyframe
  pseudoElement?: string
}

export interface DriveOptions extends SystemOptions {
  values: readonly DriveValue[]
  /** What to draw on. Read each time motion starts, so parts may come and go. */
  parts: () => DrivePart[]
  /**
   * Whether values at rest are the elements' own styles. The animations are then removed; otherwise the last
   * frame is held until the next change. Defaults to every value being 0.
   */
  idle?: (values: readonly number[]) => boolean
  /** A new stretch of motion has been simulated and handed to the browser. */
  onPlay?: (track: Track) => void
  /** Everything has arrived. */
  onRest?: (values: readonly number[]) => void
}

export interface Drive {
  /**
   * Head for these targets from wherever the values are. `advance` as in animate(): leave it on from an event
   * handler, turn it off where the starting pose has not been painted yet (a ResizeObserver callback).
   */
  to(targets: readonly number[], options?: { advance?: boolean }): void
  /** Move a value without animating it, before the next to(): the same place on screen from a new origin. */
  offset(index: number, by: number): void
  /** The values and their velocities right now. */
  sample(): { position: number[]; velocity: number[] }
  /** Whether anything is moving. */
  moving(): boolean
  /** Stops playback and removes the animated styles. */
  stop(): void
}

export function createDrive(options: DriveOptions): Drive {
  const { values, parts, couple, substeps, onPlay, onRest } = options
  const idle = options.idle ?? ((at: readonly number[]) => at.every((value) => value === 0))
  let position = values.map((value) => value.value ?? 0)
  let velocity = values.map(() => 0)
  let pending = values.map(() => 0)
  let runs: MotionAnimation[] = []
  let moving = false

  const sample = () =>
    runs[0] ? runs[0].sample() : { position: [...position], velocity: [...velocity] }
  const cancel = () => {
    for (const run of runs.splice(0)) run.cancel()
  }
  const rest = (at: readonly number[]) => {
    moving = false
    position = [...at]
    velocity = at.map(() => 0)
    if (idle(at)) cancel()
    onRest?.(at)
  }

  return {
    to(targets, { advance = true } = {}) {
      const now = sample()
      const from = now.position.map((value, i) => value + pending[i]!)
      pending = values.map(() => 0)
      const track = simulateSystem(
        values.map((value, i) => ({
          physics: value.physics,
          rest: value.rest,
          from: from[i]!,
          velocity: now.velocity[i],
          to: targets[i] ?? from[i]!,
        })),
        { couple, substeps }
      )
      const end = track.positions[track.positions.length - 1]!
      const still =
        track.positions.length === 2 &&
        end.every((value, i) => value === from[i]) &&
        now.velocity.every((speed) => speed === 0)
      if (still) return rest(end)

      const previous = runs
      // The pose it starts from is on screen already, unless what it takes over from was never drawn.
      const painted = previous[0] ? previous[0].painted() : true
      runs = parts().map((part) =>
        animateTrack(part.element, track, {
          frame: part.frame,
          pseudoElement: part.pseudoElement,
          advance: advance && painted,
        })
      )
      for (const run of previous) run.cancel()
      position = from
      velocity = now.velocity
      moving = true
      onPlay?.(track)
      const current = runs
      const first = current[0]
      if (!first) return rest(end)
      void first.finished.then((done) => {
        if (done && runs === current) rest(end)
      })
    },
    offset(index, by) {
      pending[index] = (pending[index] ?? 0) + by
    },
    sample,
    moving: () => moving,
    stop() {
      moving = false
      const now = sample()
      position = now.position
      velocity = now.velocity.map(() => 0)
      cancel()
    },
  }
}
