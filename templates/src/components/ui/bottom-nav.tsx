'use client'

/**
 * BottomNav — floating glass capsule tab bar.
 *
 * - Clear glass capsule. The marker springs to the active tab and stretches on the way; under a finger it lifts into a
 *   lens, follows the finger along the bar, and picks the tab it is released on.
 * - Scales to 0.86 on downward scroll (ScrollChrome compact), expanding immediately on press or focus.
 * - Icons only by default, with labels in aria-label. Touch targets are at least 44px; adds safe-area-inset-bottom.
 *
 * The @comwit/ui BottomNav primitive owns selection, compact mode, expansion, and the marker's springs and gesture.
 * This layer draws the capsule, the marker, and the labels.
 *
 *   <BottomNav value={tab} onValueChange={setTab}>
 *     <BottomNavItem value="home" label="Home" icon={<House />} />
 *     <BottomNavItem value="feed" label="Feed" icon={<Compass />} asChild>
 *       <Link href="/feed" />
 *     </BottomNavItem>
 *   </BottomNav>
 */

import * as React from 'react'
import { BottomNav as BottomNavPrimitive, Slottable } from '@comwit/ui'

import { Glass } from './glass'
import { focusRing, pressable } from '../../lib/interaction'
import { cn } from '../../lib/utils'
import { uiText } from '../../lib/ui-text'

type BottomNavProps = Omit<React.ComponentProps<typeof BottomNavPrimitive.Root>, 'children'> & {
  value?: string
  /** Show a small label below each icon. Defaults to icons only. */
  showLabels?: boolean
  /** sticky: bottom of the scroller; fixed: bottom of the viewport. */
  position?: 'sticky' | 'fixed'
  children: React.ReactNode
}

/** Spring of the compact scale (stiffness 390, damping 30, mass 0.72) sampled into a CSS curve. */
const SPRING = {
  '--nav-scale-duration': '395ms',
  '--nav-scale-ease':
    'linear(0, 0.0596, 0.1942, 0.3408, 0.4902, 0.613, 0.7201, 0.7991, 0.8628, 0.9067, 0.9401, 0.9619, 0.9768, 0.9872, 0.9934, 0.9974, 0.9995, 1.0007, 1.0011, 1.0013, 1.0012, 1.001, 1.0008, 1.0007, 1)',
} as React.CSSProperties

function BottomNav({
  value,
  showLabels = false,
  position = 'sticky',
  compact: compactProp,
  className,
  style,
  children,
  'aria-label': ariaLabel = uiText.bottomNav,
  ...props
}: BottomNavProps) {
  const items = React.Children.toArray(children).filter(
    React.isValidElement
  ) as React.ReactElement<{ value: string }>[]
  const count = Math.max(1, items.length)
  const activeIndex = items.findIndex((item) => item.props.value === value)

  return (
    <BottomNavPrimitive.Root
      value={value}
      compact={compactProp}
      data-slot="bottom-nav"
      data-labels={showLabels ? '' : undefined}
      aria-label={ariaLabel}
      className={cn(
        'group/nav bottom-0 z-appbar px-[max(0.75rem,env(safe-area-inset-left))] pt-2 pb-[max(0.625rem,env(safe-area-inset-bottom))] shrink-0',
        position === 'fixed' ? 'fixed inset-x-0' : 'sticky',
        className
      )}
      style={{ ...SPRING, ...style }}
      {...props}
    >
      {/*
       * Glass capsule scales to 0.86 when the primitive exposes compact data-state.
       * Same rule as AppBar: while a parent page is transformed during a drill transition, WebKit cannot separate
       * the backdrop-filter layer and foreground using z-index alone, so blur disappears. Isolate the capsule
       * and put the tabs on their own compositing layers with transform-gpu.
       */}
      <div
        className={cn(
          'relative isolate mx-auto grid h-14 w-full max-w-[336px] origin-bottom touch-pan-y rounded-pill p-1',
          'transition-[scale] duration-(--nav-scale-duration) ease-(--nav-scale-ease)',
          'group-data-[state=compact]/nav:scale-[0.86]',
          // The whole bar gives a little while the droplet is up.
          'has-[[data-lifted]]:scale-[1.025]'
        )}
        style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
      >
        <Glass />
        {items}
        {activeIndex >= 0 ? (
          // Above the icons, so the lifted lens can bend them.
          <BottomNavPrimitive.Indicator
            data-slot="bottom-nav-indicator"
            className="nav-indicator pointer-events-none absolute inset-y-1 z-raised rounded-pill"
            style={{
              width: `calc((100% - 0.5rem) / ${count})`,
              left: `calc(0.25rem + (100% - 0.5rem) / ${count} * ${activeIndex})`,
            }}
          >
            <span className="nav-indicator-pill floating-tab-indicator absolute inset-0 rounded-pill" />
            <Glass className="nav-indicator-lens" opacity={0} blur={0} bend={0.5} />
          </BottomNavPrimitive.Indicator>
        ) : null}
      </div>
    </BottomNavPrimitive.Root>
  )
}

type BottomNavItemProps = React.ComponentProps<typeof BottomNavPrimitive.Item> & {
  /** Accessible name. Also displayed below the icon when showLabels is enabled. */
  label: string
  icon: React.ReactNode
  /** Render the child (a or Link) as the tab, injecting its icon and label inside. */
  asChild?: boolean
}

function BottomNavItem({
  label,
  icon,
  asChild = false,
  className,
  children,
  ...props
}: BottomNavItemProps) {
  const content = (
    <>
      {icon}
      <span
        className="hidden text-micro font-semibold group-data-[labels]/nav:block"
        aria-hidden="true"
      >
        {label}
      </span>
    </>
  )
  return (
    <BottomNavPrimitive.Item
      asChild={asChild}
      data-slot="bottom-nav-item"
      aria-label={label}
      className={cn(
        'relative z-raised flex min-w-0 transform-gpu flex-col items-center justify-center gap-0.5 rounded-pill',
        focusRing,
        pressable,
        'active:scale-100',
        '[&_svg]:size-6 [&_svg]:shrink-0 [&_img]:size-7 [&_img]:object-contain',
        // Magnified by the droplet above, with a spring.
        '[&_svg]:transition-[scale,opacity] [&_svg]:duration-(--nav-scale-duration) [&_svg]:ease-(--glass-spring) data-[under]:[&_svg]:scale-125 data-[under]:text-foreground',
        '[&_img]:transition-[scale,filter,opacity] [&_img]:duration-base data-[under]:[&_img]:scale-125',
        'text-foreground/75 hover:text-foreground [&_img]:opacity-65 [&_img]:grayscale-[0.72]',
        'data-[state=active]:text-foreground data-[state=active]:[&_img]:opacity-100 data-[state=active]:[&_img]:grayscale-0',
        className
      )}
      {...props}
    >
      {asChild ? <Slottable child={children}>{() => content}</Slottable> : content}
    </BottomNavPrimitive.Item>
  )
}

export { BottomNav, BottomNavItem }
