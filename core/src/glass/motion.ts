'use client'

/**
 * Liquid response to touch, as CSS variables on the host. No React render and no work while nothing moves.
 *
 *   useGlassMotion(host)
 *
 *   --glass-grow-x, --glass-grow-y    scale that swells when pressed and stretches toward the finger
 *   --glass-grow                      even scale for the content
 *   --glass-shift-x, --glass-shift-y  how far the glass leans toward the finger, px
 *   --glass-light                     0 to 1, light gathered by hover and press
 *   --glass-light-x, --glass-light-y  where that light sits, % of the host
 *
 * The damped spring and the press, hover and stretch constants are ported from panes.ts and element.ts of
 * liquid-glass (https://github.com/MuhammadaliMS/liquid-glass, commit 32cd7f8).
 * MIT License, Copyright (c) 2026 zerowing. The full notice is in core/LICENSE-liquid-glass.
 */

import * as React from 'react'

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** Integrate a damped spring in small fixed steps so it behaves the same at any frame rate. */
export function stepGlassSpring(
  value: number,
  velocity: number,
  target: number,
  seconds: number,
  stiffness = 420,
  damping = 18
): [number, number] {
  const duration = clamp(Number.isFinite(seconds) ? seconds : 0, 0, 1 / 15)
  const steps = Math.max(1, Math.ceil(duration / (1 / 240)))
  const dt = duration / steps
  let position = value
  let speed = velocity
  for (let index = 0; index < steps; index += 1) {
    speed += ((target - position) * stiffness - speed * damping) * dt
    position += speed * dt
  }
  return [position, speed]
}

export type GlassSpring = {
  value: number
  velocity: number
  target: number
  stiffness: number
  damping: number
}
export const glassSpring = (value: number, stiffness: number, damping: number): GlassSpring => ({
  value,
  velocity: 0,
  target: value,
  stiffness,
  damping,
})

/** Step a spring. Returns whether it is still moving, and lands exactly on its target once it is not. */
export function advanceGlassSpring(spring: GlassSpring, seconds: number, rest = 0.001) {
  ;[spring.value, spring.velocity] = stepGlassSpring(
    spring.value,
    spring.velocity,
    spring.target,
    seconds,
    spring.stiffness,
    spring.damping
  )
  if (Math.abs(spring.target - spring.value) > rest || Math.abs(spring.velocity) > rest * 20)
    return true
  spring.value = spring.target
  spring.velocity = 0
  return false
}

export const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** A frame loop that runs only while `frame` returns true. */
export function createGlassLoop(frame: (seconds: number) => boolean) {
  let id = 0
  let last = 0
  const tick = (now: number) => {
    const moving = frame(last ? (now - last) / 1000 : 1 / 60)
    last = now
    id = moving ? requestAnimationFrame(tick) : 0
  }
  return {
    wake() {
      if (id) return
      last = 0
      id = requestAnimationFrame(tick)
    },
    stop() {
      cancelAnimationFrame(id)
      id = 0
    },
  }
}

const VARIABLES = [
  '--glass-grow-x',
  '--glass-grow-y',
  '--glass-grow',
  '--glass-shift-x',
  '--glass-shift-y',
  '--glass-light',
  '--glass-light-x',
  '--glass-light-y',
]

/** Make a pressable element respond like liquid glass. Pass null to switch it off. */
export function useGlassMotion(host: HTMLElement | null, { swell = 4 }: { swell?: number } = {}) {
  React.useEffect(() => {
    if (!host) return
    const press = glassSpring(0, 520, 14)
    const leanX = glassSpring(0, 280, 11)
    const leanY = glassSpring(0, 280, 11)
    const light = glassSpring(0, 260, 22)
    let pointer: number | null = null
    let width = 1
    let height = 1

    const write = () => {
      const set = (name: string, value: number, unit = '') =>
        host.style.setProperty(name, `${Math.round(value * 1e4) / 1e4}${unit}`)
      const swollen = press.value * swell * 2
      const reachX = Math.abs(leanX.value)
      const reachY = Math.abs(leanY.value)
      // Every edge moves out by the same distance, then the glass gives way across the pull.
      const growX = (1 + (swollen + reachX) / width) * (1 - (reachY * 0.35) / height)
      const growY = (1 + (swollen + reachY) / height) * (1 - (reachX * 0.35) / width)
      set('--glass-grow-x', growX)
      set('--glass-grow-y', growY)
      set('--glass-grow', 1 + (Math.min(growX, growY) - 1) * 0.8)
      set('--glass-shift-x', leanX.value / 2, 'px')
      set('--glass-shift-y', leanY.value / 2, 'px')
      set('--glass-light', clamp(light.value, 0, 1))
    }
    const loop = createGlassLoop((seconds) => {
      const moving = [press, leanX, leanY, light].map((spring) =>
        advanceGlassSpring(spring, seconds)
      )
      write()
      const active = moving.some(Boolean)
      // At rest the styles go back to the stylesheet.
      if (!active && light.target === 0)
        for (const name of VARIABLES) host.style.removeProperty(name)
      return active
    })

    const aim = (event: PointerEvent) => {
      const box = host.getBoundingClientRect()
      width = host.offsetWidth || 1
      height = host.offsetHeight || 1
      const x = (event.clientX - box.left) / (box.width || 1)
      const y = (event.clientY - box.top) / (box.height || 1)
      host.style.setProperty('--glass-light-x', `${clamp(x, 0, 1) * 100}%`)
      host.style.setProperty('--glass-light-y', `${clamp(y, 0, 1) * 100}%`)
      if (prefersReducedMotion()) return
      // Follows the finger past the edge, ever more slowly.
      const pull = (amount: number) =>
        Math.sign(amount) * 12 * (1 - 1 / (1 + Math.abs(amount) * 0.5))
      const held = pointer !== null
      leanX.target = held ? pull(x * 2 - 1) : (clamp(x, 0, 1) * 2 - 1) * 1.2
      leanY.target = held ? pull(y * 2 - 1) : (clamp(y, 0, 1) * 2 - 1) * 1.2
    }
    const settle = () => {
      press.target = 0
      leanX.target = 0
      leanY.target = 0
      light.target = 0
      loop.wake()
    }
    const enter = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || pointer !== null) return
      light.target = 0.35
      aim(event)
      loop.wake()
    }
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || host.matches(':disabled')) return
      pointer = event.pointerId
      light.target = 1
      press.target = prefersReducedMotion() ? 0 : 1
      aim(event)
      loop.wake()
      window.addEventListener('pointermove', move, { passive: true })
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', up)
    }
    const move = (event: PointerEvent) => {
      if (pointer !== null && event.pointerId !== pointer) return
      aim(event)
      loop.wake()
    }
    const detach = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return
      pointer = null
      detach()
      settle()
    }
    const hover = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && pointer === null) move(event)
    }
    const leave = () => {
      if (pointer === null) settle()
    }

    host.addEventListener('pointerenter', enter)
    host.addEventListener('pointermove', hover, { passive: true })
    host.addEventListener('pointerleave', leave)
    host.addEventListener('pointerdown', down)
    return () => {
      host.removeEventListener('pointerenter', enter)
      host.removeEventListener('pointermove', hover)
      host.removeEventListener('pointerleave', leave)
      host.removeEventListener('pointerdown', down)
      detach()
      loop.stop()
      for (const name of VARIABLES) host.style.removeProperty(name)
    }
  }, [host, swell])
}
