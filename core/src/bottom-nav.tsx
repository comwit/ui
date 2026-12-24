'use client'

/**
 * Headless bottom navigation: controlled/uncontrolled selection, aria-current, scroll-driven compact state, and immediate expansion on press or focus. Compose Root with Item; Item supports asChild links. Root exposes data-state="expanded | compact" and Item exposes data-state="active | inactive".
 *
 * Indicator is the liquid marker behind the active item. Place it at the active item with ordinary CSS; the
 * primitive springs it there from where it was, stretches it with its speed, lifts it under a finger, and lets the
 * finger slide along the bar to choose an item. A chosen item keeps the marker while `value` catches up (a router
 * changes it when the next page arrives), for up to two seconds.
 *
 * The motion is simulated when a finger or the selection changes it and played by the Web Animations API (the
 * engine behind Presence, see ./motion): `translate` and `scale` keyframes on the marker, which the compositor
 * keeps playing while the tap's own work, a route change, holds the main thread. Nothing runs per frame and React
 * never renders. `pose` turns the three values into a keyframe when the default look is not wanted:
 *   shift     px from its resting place
 *   stretch   0 at rest, up to 0.1 at speed
 *   lift      0 at rest, 1 while held or travelling
 * The marker carries data-lifted from the moment it lifts until it lands. Only the item under the finger, or the
 * chosen item until `value` follows, carries data-under.
 */

import * as React from 'react'

import { composeEventHandlers } from './internal/compose-event-handlers'
import { createContext } from './internal/context'
import { useComposedRefs } from './internal/compose-refs'
import { useLayoutEffect } from './internal/use-layout-effect'
import { prefersReducedMotion } from './motion/animate'
import { createDrive } from './motion/drive'
import { spring } from './motion/physics'
import { FRAME_MS, type Track } from './motion/simulate'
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

/** The marker mid-flight. */
interface BottomNavIndicatorPose {
  /** px from its resting place. */
  shift: number
  /** 0 at rest, up to 0.1 at speed. */
  stretch: number
  /** 0 at rest, 1 while held or travelling. */
  lift: number
}

interface BottomNavIndicatorProps extends React.ComponentPropsWithoutRef<typeof Primitive.span> {
  /**
   * The marker's style for one sample of its motion. Called while the motion is baked into keyframes, never
   * during playback. Return compositor properties (`translate`, `scale`, `transform`, `opacity`) to keep the
   * motion off the main thread. Defaults to a slide that widens with speed and swells a little while lifted.
   */
  pose?: (pose: BottomNavIndicatorPose) => Keyframe
}

/** Movement before a press becomes a slide, in px. */
const SLOP = 8
/** How long the marker waits on a chosen item for `value` to follow, in ms. Then it returns to where `value` is. */
const CHOSEN_WAIT = 2000
const DISABLED = ':disabled, [aria-disabled="true"]'

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
const round = (value: number) => Math.round(value * 1e3) / 1e3
const defaultPose = ({ shift, stretch, lift }: BottomNavIndicatorPose): Keyframe => ({
  translate: `${round(shift)}px 0`,
  scale: `${round(clamp(1 + stretch + lift * 0.04, 0.98, 1.12))} ${round(clamp(1 - stretch * 0.6 + lift * 0.06, 0.96, 1.06))}`,
})

const BottomNavIndicator = React.forwardRef<HTMLSpanElement, BottomNavIndicatorProps>(
  (props, forwardedRef) => {
    const { pose, ...indicatorProps } = props
    const { value } = useBottomNavContext(INDICATOR_NAME)
    const ref = React.useRef<HTMLSpanElement>(null)
    const composedRef = useComposedRefs(forwardedRef, ref)
    const retarget = React.useRef<() => void>(() => undefined)
    const poseRef = React.useRef(pose)
    useLayoutEffect(() => {
      poseRef.current = pose
    })

    useLayoutEffect(() => {
      const indicator = ref.current
      const track = indicator?.offsetParent
      if (!indicator || !(track instanceof HTMLElement)) return
      let held: {
        id: number
        startX: number
        from: HTMLElement
        over: HTMLElement
        slid: boolean
      } | null = null
      // The item a tap, a slide or a key chose, while `value` has yet to follow.
      let chosen: HTMLElement | null = null
      let chosenTimer = 0
      let landTimer = 0
      let swallowUntil = 0
      let lifted = false
      let under: HTMLElement | null = null
      let rest = indicator.offsetLeft
      /** Where the marker is heading, in px from its resting place. */
      let target = 0
      // Layout is read when a gesture or a selection starts, never per frame.
      let home = 0
      let stops: { item: HTMLElement; center: number; half: number; enabled: boolean }[] = []

      const measure = () => {
        home = indicator.offsetLeft + indicator.offsetWidth / 2
        stops = Array.from(
          track.querySelectorAll<HTMLElement>('[data-bottom-nav-item]'),
          (item) => ({
            item,
            center: item.offsetLeft + item.offsetWidth / 2,
            half: item.offsetWidth / 2,
            enabled: !item.matches(DISABLED),
          })
        )
      }
      const stopOf = (item: HTMLElement) => stops.find((stop) => stop.item === item)
      const setLifted = (next: boolean) => {
        if (next === lifted) return
        lifted = next
        indicator.toggleAttribute('data-lifted', next)
      }
      /**
       * Only the item under the finger, or the chosen one, is highlighted. The marker passing over the icons
       * between two distant tabs must not flash them.
       */
      const mark = () => {
        const next = chosen ?? (held && !prefersReducedMotion() ? held.over : null)
        if (next === under) return
        under?.removeAttribute('data-under')
        next?.setAttribute('data-under', '')
        under = next
      }
      /** data-lifted follows the lift of the motion that was just handed to the browser. */
      const showLift = (baked: Track) => {
        window.clearTimeout(landTimer)
        const lifts = baked.positions.map((row) => row[2] ?? 0)
        // Held under a finger, it stays up when the motion ends.
        if ((lifts[lifts.length - 1] ?? 0) >= 0.5) {
          if (lifts.some((amount) => amount > 0.01)) setLifted(true)
          return
        }
        let last = lifts.length - 1
        while (last >= 0 && lifts[last]! <= 0.15) last -= 1
        if (last < 0) return setLifted(false)
        setLifted(true)
        landTimer = window.setTimeout(() => setLifted(false), (last + 1) * FRAME_MS)
      }
      // The lens ported in glass/motion eases with these constants; stretch follows the marker's speed.
      const drive = createDrive({
        values: [
          { physics: spring({ stiffness: 360, damping: 32 }), rest: { delta: 0.05, speed: 1 } },
          { physics: spring({ stiffness: 300, damping: 32 }), rest: { delta: 0.001, speed: 0.02 } },
          { physics: spring({ stiffness: 360, damping: 34 }), rest: { delta: 0.001, speed: 0.02 } },
        ],
        substeps: 4,
        couple([shift], targets) {
          targets[1] = Math.min(0.1, Math.abs(shift!.velocity) / 6000)
          targets[2] = held || Math.abs(targets[0]! - shift!.position) > 3 ? 1 : 0
        },
        parts: () => [
          {
            element: indicator,
            frame: ([shift = 0, stretch = 0, lift = 0]) =>
              (poseRef.current ?? defaultPose)({ shift, stretch, lift: clamp(lift, 0, 1) }),
          },
        ],
        onPlay: showLift,
        onRest: ([, , lift = 0]) => {
          if (lift >= 0.5) return
          window.clearTimeout(landTimer)
          setLifted(false)
        },
      })
      const head = (to: number, advance = true) => {
        target = to
        mark()
        if (!prefersReducedMotion()) drive.to([to, 0, 0], { advance })
      }

      /** Rest where `value` puts the marker. */
      const settle = () => {
        window.clearTimeout(chosenTimer)
        chosen = null
        head(0)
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
        chosenTimer = window.setTimeout(settle, CHOSEN_WAIT)
        head(stop.center - home)
      }

      /** The enabled item nearest the finger, and where along the bar the marker follows it to. */
      const follow = (event: PointerEvent) => {
        const box = track.getBoundingClientRect()
        const x = ((event.clientX - box.left) * track.offsetWidth) / (box.width || 1)
        const all = stops.filter((stop) => stop.enabled)
        if (!all.length) return null
        const centers = all.map((stop) => stop.center)
        const clamped = Math.min(Math.max(...centers), Math.max(Math.min(...centers), x))
        const item = all.reduce((near, stop) =>
          Math.abs(stop.center - clamped) < Math.abs(near.center - clamped) ? stop : near
        ).item
        return { item, to: clamped - home }
      }

      const down = (event: PointerEvent) => {
        const item = (event.target as Element).closest<HTMLElement>('[data-bottom-nav-item]')
        if (held || event.button !== 0 || !item || !track.contains(item) || item.matches(DISABLED))
          return
        window.clearTimeout(chosenTimer)
        chosen = null
        measure()
        held = { id: event.pointerId, startX: event.clientX, from: item, over: item, slid: false }
        head((stopOf(item)?.center ?? home) - home)
        window.addEventListener('pointermove', move, { passive: true })
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', cancel)
      }
      const move = (event: PointerEvent) => {
        if (event.pointerId !== held?.id) return
        if (Math.abs(event.clientX - held.startX) > SLOP) held.slid = true
        if (!held.slid) return
        const followed = follow(event)
        if (!followed) return
        held.over = followed.item
        head(followed.to)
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
        const item = slid ? (follow(event)?.item ?? null) : from.contains(over) ? from : null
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
        // Same spot on screen, new resting place.
        if (!prefersReducedMotion()) drive.offset(0, moved)
        head(held ? target + moved : 0)
      }
      const observer = new ResizeObserver(() => {
        rest = indicator.offsetLeft
        measure()
        const stop = chosen && stopOf(chosen)
        // The new layout has not been painted, so there is no pose on screen to skip past.
        if (stop && stop.center - home !== target) head(stop.center - home, false)
      })
      observer.observe(track)
      measure()
      track.addEventListener('pointerdown', down)
      track.addEventListener('click', click, true)
      track.addEventListener('dragstart', dragStart)
      return () => {
        retarget.current = () => undefined
        observer.disconnect()
        drive.stop()
        window.clearTimeout(chosenTimer)
        window.clearTimeout(landTimer)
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

    return <Primitive.span aria-hidden="true" {...indicatorProps} ref={composedRef} />
  }
)
BottomNavIndicator.displayName = INDICATOR_NAME

/* ---------------------------------------------------------------------------------------------- */

const Root = BottomNavRoot
const Item = BottomNavItem
const Indicator = BottomNavIndicator

export { BottomNavRoot, BottomNavItem, BottomNavIndicator, Root, Item, Indicator }
export type {
  BottomNavRootProps,
  BottomNavItemProps,
  BottomNavIndicatorProps,
  BottomNavIndicatorPose,
}
