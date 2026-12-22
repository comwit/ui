'use client'

/**
 * Headless bottom navigation: controlled/uncontrolled selection, aria-current, scroll-driven compact state, and immediate expansion on press or focus. Compose Root with Item; Item supports asChild links. Root exposes data-state="expanded | compact" and Item exposes data-state="active | inactive".
 *
 * Indicator is the liquid marker behind the active item. Place it at the active item with ordinary CSS; the
 * primitive springs it there from where it was, stretches it with its speed, lifts it under a finger, and lets the
 * finger slide along the bar to choose an item. It writes CSS variables and never renders React:
 *   --indicator-shift      px from its resting place
 *   --indicator-stretch-x, --indicator-stretch-y
 *   --indicator-lift       0 at rest, 1 while held or travelling
 * and data-lifted from the moment it lifts until it lands. Only the item under a pointer-held marker carries data-under.
 */

import * as React from 'react'

import { composeEventHandlers } from './internal/compose-event-handlers'
import { createContext } from './internal/context'
import { useComposedRefs } from './internal/compose-refs'
import { useLayoutEffect } from './internal/use-layout-effect'
import {
  advanceGlassSpring,
  createGlassLoop,
  glassSpring,
  prefersReducedMotion,
} from './glass/motion'
import { Primitive } from './internal/primitive'
import { useControllableState } from './internal/use-controllable-state'
import { useScrollChrome } from './scroll-chrome'

const ROOT_NAME = 'BottomNav'

type BottomNavContextValue = {
  value: string
  onValueChange: (value: string) => void
  compact: boolean
}
const [BottomNavProvider, useBottomNavContext] = createContext<BottomNavContextValue>(ROOT_NAME)

type PrimitiveNavProps = React.ComponentPropsWithoutRef<typeof Primitive.nav>

interface BottomNavRootProps extends Omit<PrimitiveNavProps, 'defaultValue'> {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  /** Override scroll intent to control compact state directly. */
  compact?: boolean
}

const BottomNavRoot = React.forwardRef<HTMLElement, BottomNavRootProps>((props, forwardedRef) => {
  const { value: valueProp, defaultValue, onValueChange, compact: compactProp, ...navProps } = props
  const chrome = useScrollChrome()
  const compact = compactProp ?? chrome.compact
  const [value, setValue] = useControllableState({
    prop: valueProp,
    defaultProp: defaultValue ?? '',
    onChange: onValueChange,
    caller: ROOT_NAME,
  })
  const expand = () => {
    if (compact) chrome.expand()
  }

  return (
    <BottomNavProvider value={value} onValueChange={setValue} compact={compact}>
      <Primitive.nav
        data-state={compact ? 'compact' : 'expanded'}
        {...navProps}
        ref={forwardedRef}
        onPointerDownCapture={composeEventHandlers(props.onPointerDownCapture, expand)}
        onFocusCapture={composeEventHandlers(props.onFocusCapture, expand)}
      />
    </BottomNavProvider>
  )
})
BottomNavRoot.displayName = ROOT_NAME

const ITEM_NAME = 'BottomNavItem'

type PrimitiveButtonProps = React.ComponentPropsWithoutRef<typeof Primitive.button>

interface BottomNavItemProps extends Omit<PrimitiveButtonProps, 'value'> {
  value: string
}

const BottomNavItem = React.forwardRef<HTMLButtonElement, BottomNavItemProps>(
  (props, forwardedRef) => {
    const { value, ...itemProps } = props
    const context = useBottomNavContext(ITEM_NAME)
    const active = context.value === value
    return (
      <Primitive.button
        type="button"
        aria-current={active ? 'page' : undefined}
        data-state={active ? 'active' : 'inactive'}
        data-bottom-nav-item=""
        {...itemProps}
        ref={forwardedRef}
        onClick={composeEventHandlers(props.onClick, () => context.onValueChange(value))}
      />
    )
  }
)
BottomNavItem.displayName = ITEM_NAME

const INDICATOR_NAME = 'BottomNavIndicator'

type BottomNavIndicatorProps = React.ComponentPropsWithoutRef<typeof Primitive.span>

/** Movement before a press becomes a slide, in px. */
const SLOP = 8

const BottomNavIndicator = React.forwardRef<HTMLSpanElement, BottomNavIndicatorProps>(
  (props, forwardedRef) => {
    const { value } = useBottomNavContext(INDICATOR_NAME)
    const ref = React.useRef<HTMLSpanElement>(null)
    const composedRef = useComposedRefs(forwardedRef, ref)
    const retarget = React.useRef<() => void>(() => undefined)

    useLayoutEffect(() => {
      const indicator = ref.current
      const track = indicator?.offsetParent
      if (!indicator || !(track instanceof HTMLElement)) return
      // The lens ported in glass/motion eases with these constants; stretch follows its drag.
      const shift = glassSpring(0, 360, 32)
      const stretch = glassSpring(0, 300, 32)
      const lift = glassSpring(0, 360, 34)
      let held: { id: number; startX: number; from: HTMLElement; slid: boolean } | null = null
      let swallowUntil = 0
      let lifted = false
      let rest = indicator.offsetLeft

      const center = (item: HTMLElement) => item.offsetLeft + item.offsetWidth / 2
      const write = () => {
        const set = (name: string, amount: number, unit = '') =>
          indicator.style.setProperty(name, `${Math.round(amount * 1e3) / 1e3}${unit}`)
        set('--indicator-shift', shift.value, 'px')
        set('--indicator-stretch-x', 1 + stretch.value)
        set('--indicator-stretch-y', 1 - stretch.value * 0.6)
        set('--indicator-lift', Math.min(1, Math.max(0, lift.value)))
        // Only highlight the item under an active gesture. Travelling between distant tabs must not flash intermediate icons.
        lifted = lift.target === 1 ? lift.value > 0.01 : lifted && lift.value > 0.15
        indicator.toggleAttribute('data-lifted', lifted)
        const at = indicator.offsetLeft + indicator.offsetWidth / 2 + shift.value
        for (const item of track.querySelectorAll<HTMLElement>('[data-bottom-nav-item]'))
          item.toggleAttribute(
            'data-under',
            lifted && held !== null && Math.abs(center(item) - at) < item.offsetWidth / 2
          )
      }
      const loop = createGlassLoop((seconds) => {
        const sliding = advanceGlassSpring(shift, seconds, 0.05)
        stretch.target = Math.min(0.1, Math.abs(shift.velocity) / 6000)
        lift.target = held || Math.abs(shift.value) > 3 ? 1 : 0
        const stretching = advanceGlassSpring(stretch, seconds)
        const lifting = advanceGlassSpring(lift, seconds)
        write()
        return sliding || stretching || lifting
      })

      const items = () =>
        Array.from(track.querySelectorAll<HTMLElement>('[data-bottom-nav-item]')).filter(
          (item) => !item.matches(':disabled, [aria-disabled="true"]')
        )
      const follow = (event: PointerEvent) => {
        const box = track.getBoundingClientRect()
        const x = ((event.clientX - box.left) * track.offsetWidth) / (box.width || 1)
        const all = items()
        if (!all.length) return null
        const centers = all.map(center)
        const clamped = Math.min(Math.max(...centers), Math.max(Math.min(...centers), x))
        if (!prefersReducedMotion())
          shift.target = clamped - (indicator.offsetLeft + indicator.offsetWidth / 2)
        return all.reduce((near, item) =>
          Math.abs(center(item) - clamped) < Math.abs(center(near) - clamped) ? item : near
        )
      }

      const down = (event: PointerEvent) => {
        const item = (event.target as Element).closest<HTMLElement>('[data-bottom-nav-item]')
        if (held || event.button !== 0 || !item || !track.contains(item)) return
        held = { id: event.pointerId, startX: event.clientX, from: item, slid: false }
        if (!prefersReducedMotion()) {
          shift.target = center(item) - (indicator.offsetLeft + indicator.offsetWidth / 2)
          loop.wake()
        }
        window.addEventListener('pointermove', move, { passive: true })
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', cancel)
      }
      const move = (event: PointerEvent) => {
        if (event.pointerId !== held?.id) return
        if (Math.abs(event.clientX - held.startX) > SLOP) held.slid = true
        if (!held.slid) return
        if (!prefersReducedMotion()) {
          follow(event)
          loop.wake()
        }
      }
      const release = () => {
        held = null
        shift.target = 0
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', cancel)
        if (!prefersReducedMotion()) loop.wake()
      }
      const cancel = (event: PointerEvent) => {
        if (event.pointerId === held?.id) release()
      }
      const up = (event: PointerEvent) => {
        if (event.pointerId !== held?.id) return
        const chosen = held.slid ? follow(event) : null
        release()
        // A slide may or may not end in a native click depending on the browser, so it is replaced by one of ours.
        if (!chosen) return
        chosen.click()
        swallowUntil = performance.now() + 80
      }
      const click = (event: MouseEvent) => {
        if (!event.isTrusted || performance.now() > swallowUntil) return
        event.preventDefault()
        event.stopPropagation()
      }
      // Dragging a link would start native drag and drop and cancel the slide.
      const dragStart = (event: DragEvent) => event.preventDefault()

      retarget.current = () => {
        const next = indicator.offsetLeft
        if (next === rest) return
        if (!prefersReducedMotion()) {
          // Same spot on screen, new resting place.
          shift.value += rest - next
          write()
          loop.wake()
        }
        rest = next
      }
      const observer = new ResizeObserver(() => {
        rest = indicator.offsetLeft
      })
      observer.observe(track)
      track.addEventListener('pointerdown', down)
      track.addEventListener('click', click, true)
      track.addEventListener('dragstart', dragStart)
      return () => {
        retarget.current = () => undefined
        observer.disconnect()
        loop.stop()
        track.removeEventListener('pointerdown', down)
        track.removeEventListener('click', click, true)
        track.removeEventListener('dragstart', dragStart)
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', cancel)
      }
    }, [])

    useLayoutEffect(() => retarget.current(), [value])

    return <Primitive.span aria-hidden="true" {...props} ref={composedRef} />
  }
)
BottomNavIndicator.displayName = INDICATOR_NAME

/* ---------------------------------------------------------------------------------------------- */

const Root = BottomNavRoot
const Item = BottomNavItem
const Indicator = BottomNavIndicator

export { BottomNavRoot, BottomNavItem, BottomNavIndicator, Root, Item, Indicator }
export type { BottomNavRootProps, BottomNavItemProps, BottomNavIndicatorProps }
