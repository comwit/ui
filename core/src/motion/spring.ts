/**
 * Spring constants. A spring is the default physics of every motion here; ./physics wraps these in an
 * integrator, and the icons step them directly.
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
