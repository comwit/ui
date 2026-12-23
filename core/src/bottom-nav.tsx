'use client'

/**
 * Headless bottom navigation: controlled/uncontrolled selection, aria-current, scroll-driven compact state, and immediate expansion on press or focus. Compose Root with Item; Item supports asChild links. Root exposes data-state="expanded | compact" and Item exposes data-state="active | inactive".
 *
 * Indicator is the liquid marker behind the active item. Place it at the active item with ordinary CSS; the
 * primitive springs it there from where it was, stretches it with its speed, lifts it under a finger, and lets the
 * finger slide along the bar to choose an item. A chosen item keeps the marker while `value` catches up (a router
 * changes it when the next page arrives), for up to two seconds. It writes CSS variables and never renders React:
 *   --indicator-shift      px from its resting place
 *   --indicator-stretch-x, --indicator-stretch-y
 *   --indicator-lift       0 at rest, 1 while held or travelling
 * and data-lifted from the moment it lifts until it lands. Only the item under a pointer-held marker, or the chosen
 * item until `value` follows, carries data-under.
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
/** How long the marker waits on a chosen item for `value` to follow, in ms. Then it returns to where `value` is. */
const CHOSEN_WAIT = 2000
const DISABLED = ':disabled, [aria-disabled="true"]'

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
      // The item a tap, a slide or a key chose, while `value` has yet to follow.
      let chosen: HTMLElement | null = null
      let chosenTimer = 0
      let swallowUntil = 0
      let lifted = false
      let under: HTMLElement | null = null
      let rest = indicator.offsetLeft
      // Layout is read when a gesture or a selection starts, never per frame.
      let home = 0
      let stops: { item: HTMLElement; center: number; half: number; enabled: boolean }[] = []

      const measure = () => {
        home = indicator.offsetLeft + indicator.offsetWidth / 2
        stops = Array.from(track.querySelectorAll<HTMLElement>('[data-bottom-nav-item]'), (item) => ({
          item,
          center: item.offsetLeft + item.offsetWidth / 2,
          half: item.offsetWidth / 2,
          enabled: !item.matches(DISABLED),
        }))
      }
      const stopOf = (item: HTMLElement) => stops.find((stop) => stop.item === item)
      const write = () => {
        const set = (name: string, amount: number, unit = '') =>
          indicator.style.setProperty(name, `${Math.round(amount * 1e3) / 1e3}${unit}`)
        set('--indicator-shift', shift.value, 'px')
        set('--indicator-stretch-x', 1 + stretch.value)
        set('--indicator-stretch-y', 1 - stretch.value * 0.6)
        set('--indicator-lift', Math.min(1, Math.max(0, lift.value)))
        const wasLifted = lifted
        lifted = lift.target === 1 ? lift.value > 0.01 : lifted && lift.value > 0.15
        if (lifted !== wasLifted) indicator.toggleAttribute('data-lifted', lifted)
        // Only the item under a held marker, or the chosen one, is highlighted. Travelling between distant tabs
        // must not flash the icons in between.
        const at = home + shift.value
        const next =
          chosen ??
          (lifted && held
            ? (stops.find((stop) => Math.abs(stop.center - at) < stop.half)?.item ?? null)
            : null)
        if (next === under) return
        under?.removeAttribute('data-under')
        next?.setAttribute('data-under', '')
        under = next
      }
      const loop = createGlassLoop((seconds) => {
        const sliding = advanceGlassSpring(shift, seconds, 0.05)
        stretch.target = Math.min(0.1, Math.abs(shift.velocity) / 6000)
        lift.target = held || Math.abs(shift.target - shift.value) > 3 ? 1 : 0
        const stretching = advanceGlassSpring(stretch, seconds)
        const lifting = advanceGlassSpring(lift, seconds)
        write()
        return sliding || stretching || lifting
      })

      /** Rest where `value` puts the marker. */
      const settle = () => {
        window.clearTimeout(chosenTimer)
        chosen = null
        shift.target = 0
        if (!prefersReducedMotion()) loop.wake()
      }
      /**
       * Stay on a chosen item instead of returning to the old one. A router changes `value` only when the next page
       * arrives, and the marker has to answer the finger at once.
       */
      const choose = (item: HTMLElement) => {
        window.clearTimeout(chosenTimer)
        measure()
        const stop = stopOf(item)
        if (prefersReducedMotion() || !stop?.enabled || Math.abs(stop.center - home) < 1)
          return settle()
        chosen = item
        shift.target = stop.center - home
        chosenTimer = window.setTimeout(settle, CHOSEN_WAIT)
        loop.wake()
      }

      const follow = (event: PointerEvent) => {
        const box = track.getBoundingClientRect()
        const x = ((event.clientX - box.left) * track.offsetWidth) / (box.width || 1)
        const all = stops.filter((stop) => stop.enabled)
        if (!all.length) return null
        const centers = all.map((stop) => stop.center)
        const clamped = Math.min(Math.max(...centers), Math.max(Math.min(...centers), x))
        if (!prefersReducedMotion()) shift.target = clamped - home
        return all.reduce((near, stop) =>
          Math.abs(stop.center - clamped) < Math.abs(near.center - clamped) ? stop : near
        ).item
      }

      const down = (event: PointerEvent) => {
        const item = (event.target as Element).closest<HTMLElement>('[data-bottom-nav-item]')
        if (held || event.button !== 0 || !item || !track.contains(item) || item.matches(DISABLED))
          return
        window.clearTimeout(chosenTimer)
        chosen = null
        measure()
        held = { id: event.pointerId, startX: event.clientX, from: item, slid: false }
        if (!prefersReducedMotion()) {
          shift.target = (stopOf(item)?.center ?? home) - home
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
      const release = (item: HTMLElement | null) => {
        held = null
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', cancel)
        if (item) choose(item)
        else settle()
      }
      const cancel = (event: PointerEvent) => {
        if (event.pointerId === held?.id) release(null)
      }
      const up = (event: PointerEvent) => {
        if (event.pointerId !== held?.id) return
        const { slid, from } = held
        // A touch keeps reporting the pressed item as its target, so ask what is under the finger.
        const over = document.elementFromPoint?.(event.clientX, event.clientY) ?? null
        const item = slid ? follow(event) : from.contains(over) ? from : null
        release(item)
        // A slide may or may not end in a native click depending on the browser, so it is replaced by one of ours.
        if (!slid || !item) return
        item.click()
        swallowUntil = performance.now() + 80
      }
      const click = (event: MouseEvent) => {
        if (event.isTrusted && performance.now() <= swallowUntil) {
          event.preventDefault()
          event.stopPropagation()
          return
        }
        // Also reached from the keyboard, where no pointer chose the item first.
        const item = (event.target as Element).closest<HTMLElement>('[data-bottom-nav-item]')
        if (item && track.contains(item) && !held) choose(item)
      }
      // Dragging a link would start native drag and drop and cancel the slide.
      const dragStart = (event: DragEvent) => event.preventDefault()

      retarget.current = () => {
        const next = indicator.offsetLeft
        const moved = rest - next
        if (!moved && !chosen) return
        window.clearTimeout(chosenTimer)
        chosen = null
        rest = next
        measure()
        if (prefersReducedMotion()) return
        // Same spot on screen, new resting place.
        shift.value += moved
        shift.target = held ? shift.target + moved : 0
        write()
        loop.wake()
      }
      const observer = new ResizeObserver(() => {
        rest = indicator.offsetLeft
        measure()
        const stop = chosen && stopOf(chosen)
        if (stop) shift.target = stop.center - home
      })
      observer.observe(track)
      measure()
      track.addEventListener('pointerdown', down)
      track.addEventListener('click', click, true)
      track.addEventListener('dragstart', dragStart)
      return () => {
        retarget.current = () => undefined
        observer.disconnect()
        loop.stop()
        window.clearTimeout(chosenTimer)
        under?.removeAttribute('data-under')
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
