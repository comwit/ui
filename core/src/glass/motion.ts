'use client'

/**
 * Liquid response to touch: pressed glass swells, leans after the finger and catches light.
 *
 *   useGlassMotion(host)
 *
 * The host is the pressable element. Its direct children say what they are:
 *   data-glass-motion="surface"   the glass: swells when pressed and stretches toward the finger. Its ::after
 *                                 is the light gathered by hover and press, and is faded in and out.
 *   data-glass-motion="content"   what sits on the glass: follows at a smaller, even scale.
 * Where the light sits comes as variables on the host: --glass-light-x and --glass-light-y, in % of the host.
 *
 * Four springs answer the finger (press, lean x, lean y, light). Each change of target simulates them once and
 * the Web Animations API plays the result (the engine behind Presence, see ../motion): `scale`, `translate` and
 * `opacity` keyframes, which the compositor keeps playing while the press's own work, opening a dialog or
 * changing a route, holds the main thread. Nothing runs per frame, and at rest the elements are back on their
 * own styles.
 *
 * The press, hover and stretch constants are ported from panes.ts and element.ts of
 * liquid-glass (https://github.com/MuhammadaliMS/liquid-glass, commit 32cd7f8).
 * MIT License, Copyright (c) 2026 zerowing. The full notice is in core/LICENSE-liquid-glass.
 */

import * as React from 'react'

import { prefersReducedMotion } from '../motion/animate'
import { createDrive, type DrivePart } from '../motion/drive'
import { spring } from '../motion/physics'

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
const round = (value: number) => Math.round(value * 1e4) / 1e4

/** What a direct child of the host is. The class names are those of templates copied before 0.13. */
const role = (element: Element) =>
  element.getAttribute('data-glass-motion') ??
  (element.classList.contains('glass-live')
    ? 'surface'
    : element.classList.contains('glass-live-content')
      ? 'content'
      : null)

/** Make a pressable element respond like liquid glass. Pass null to switch it off. */
export function useGlassMotion(host: HTMLElement | null, { swell = 4 }: { swell?: number } = {}) {
  React.useEffect(() => {
    if (!host) return
    let pointer: number | null = null
    let width = 1
    let height = 1
    // Where the springs are heading: press, lean x, lean y, light.
    const target = [0, 0, 0, 0]

    const grow = ([press = 0, leanX = 0, leanY = 0]: readonly number[]) => {
      const swollen = press * swell * 2
      const reachX = Math.abs(leanX)
      const reachY = Math.abs(leanY)
      // Every edge moves out by the same distance, then the glass gives way across the pull.
      const x = (1 + (swollen + reachX) / width) * (1 - (reachY * 0.35) / height)
      const y = (1 + (swollen + reachY) / height) * (1 - (reachX * 0.35) / width)
      return { x, y, shift: `${round(leanX / 2)}px ${round(leanY / 2)}px` }
    }
    const surface = (values: readonly number[]): Keyframe => {
      const { x, y, shift } = grow(values)
      return { scale: `${round(x)} ${round(y)}`, translate: shift }
    }
    const content = (values: readonly number[]): Keyframe => {
      const { x, y, shift } = grow(values)
      return { scale: `${round(1 + (Math.min(x, y) - 1) * 0.8)}`, translate: shift }
    }
    const light = ([, , , amount = 0]: readonly number[]): Keyframe => ({
      opacity: round(clamp(amount, 0, 1)),
    })

    const drive = createDrive({
      values: [
        { physics: spring({ stiffness: 520, damping: 14 }), rest: { delta: 0.004, speed: 0.08 } },
        { physics: spring({ stiffness: 280, damping: 11 }), rest: { delta: 0.02, speed: 0.4 } },
        { physics: spring({ stiffness: 280, damping: 11 }), rest: { delta: 0.02, speed: 0.4 } },
        { physics: spring({ stiffness: 260, damping: 22 }), rest: { delta: 0.004, speed: 0.08 } },
      ],
      substeps: 4,
      parts: () =>
        Array.from(host.children).flatMap((element): DrivePart[] => {
          const kind = role(element)
          if (kind === 'surface')
            return [
              { element, frame: surface },
              { element, frame: light, pseudoElement: '::after' },
            ]
          return kind === 'content' ? [{ element, frame: content }] : []
        }),
      onRest: ([, , , amount = 0]) => {
        // At rest the styles go back to the stylesheet.
        if (amount !== 0) return
        host.style.removeProperty('--glass-light-x')
        host.style.removeProperty('--glass-light-y')
      },
    })
    let heading = ''
    const go = () => {
      // A hovering mouse reports far more often than its targets change.
      const next = target.join()
      if (next === heading) return
      heading = next
      drive.to(target)
    }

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
      target[1] = held ? pull(x * 2 - 1) : (clamp(x, 0, 1) * 2 - 1) * 1.2
      target[2] = held ? pull(y * 2 - 1) : (clamp(y, 0, 1) * 2 - 1) * 1.2
    }
    const settle = () => {
      target.fill(0)
      go()
    }
    const enter = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || pointer !== null) return
      target[3] = 0.35
      aim(event)
      go()
    }
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || host.matches(':disabled')) return
      pointer = event.pointerId
      target[3] = 1
      target[0] = prefersReducedMotion() ? 0 : 1
      aim(event)
      go()
      window.addEventListener('pointermove', move, { passive: true })
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', up)
    }
    const move = (event: PointerEvent) => {
      if (pointer !== null && event.pointerId !== pointer) return
      aim(event)
      go()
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
      drive.stop()
      host.style.removeProperty('--glass-light-x')
      host.style.removeProperty('--glass-light-y')
    }
  }, [host, swell])
}
