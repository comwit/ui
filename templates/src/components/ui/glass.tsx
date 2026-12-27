'use client'

/**
 * Glass — liquid glass shared by app bars, bottom navigation, menus, sheets, toasts, and floating buttons.
 *
 * - Glass: absolutely positioned layer inside any container. Parent uses relative isolate and a radius;
 *   content is a sibling with relative z-raised.
 * - GlassSurface: makes the child DOM itself glass, without an extra layer (menu/popover/sheet content).
 * - GlassButton: circular/pill button with a glass layer by default (app-bar back/floating action). It swells under
 *   the finger and leans after it.
 *
 * Variants: morphing (a solid slab that bends the page at its rim, default), blur (strong blur, flat; the app-bar back
 * button), frosted (dense film), and fade (downward fade for app bars). shape="panel" is for surfaces that hold text: thinner, with more blur.
 *
 * styles.css .glass* owns color, blur and shadow: --glass-blur for small controls, --glass-panel-blur for panels.
 * @comwit/ui useGlassLens traces the rim for the element's size and radius. Its reflections show in every browser;
 * the page bends behind the rim only in Chromium, the one engine that applies SVG filters to a backdrop.
 */

import {
  useId,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react'
import { Slot, useGlassLens, useGlassMotion, type GlassLensTexture } from '@comwit/ui'
import { Button } from './button'
import { cn } from '../../lib/utils'

export type GlassVariant = 'morphing' | 'blur' | 'frosted' | 'fade'
/** Finishes suitable for readable floating content. */
export type GlassPanelVariant = Extract<GlassVariant, 'morphing' | 'frosted'>
export type GlassShape = 'pill' | 'circle' | 'panel'

type GlassOptions = {
  className?: string
  /** CSS color mixed into the glass surface. Defaults to the --glass-tint token. */
  tint?: string
  /** Tint opacity (0–1), without affecting inner content. */
  opacity?: number
  /** Backdrop blur in px. Defaults to --glass-blur, or --glass-panel-blur for panels. */
  blur?: number
  pressed?: boolean
  /** Glass-layer shadow. Disable for buttons attached to an app bar. */
  shadow?: boolean
  /**
   * Surface above a scrim (dialogs, sheets, popups). The darkened backdrop calls for the overlay surface
   * color (--popover) and higher tint opacity for readable text (.glass-dense). Edge refraction and blur remain.
   */
  dense?: boolean
  shape?: GlassShape
  variant?: GlassVariant
}

const VARIANT_CLASS: Record<GlassVariant, string> = {
  morphing: 'glass-morphing',
  blur: 'glass-blur',
  frosted: 'glass-frosted',
  fade: 'glass-fade',
}

/** Visual glass layer for any container, including buttons, app bars, and tab bars. */
function Glass({
  className,
  interactive = false,
  bend = 1,
  tint,
  opacity,
  blur,
  pressed,
  shadow = true,
  dense,
  shape = 'pill',
  variant = 'morphing',
}: GlassOptions & {
  /** Respond to presses on the parent element: the glass swells, leans toward the finger and catches light. */
  interactive?: boolean
  /** How far the page bends, as a multiple of the natural amount. Chromium only. */
  bend?: number
}) {
  const { attach, element, filterId, lens, style } = useGlassVisual({
    blur,
    opacity,
    shape,
    tint,
    variant,
  })
  useGlassMotion(interactive ? (element?.parentElement ?? null) : null)

  return (
    <span
      ref={attach}
      aria-hidden="true"
      data-slot="glass"
      data-glass={variant}
      // useGlassMotion swells this layer and fades the light on it.
      data-glass-motion={interactive ? 'surface' : undefined}
      className={cn(
        'glass pointer-events-none absolute inset-0 z-0 rounded-[inherit]',
        VARIANT_CLASS[variant],
        (variant === 'morphing' || variant === 'frosted') && shape === 'panel' && 'glass-panel',
        lens && 'glass-lens',
        pressed && 'glass-pressed',
        !shadow && 'glass-shadowless',
        dense && 'glass-dense',
        className
      )}
      style={style}
    >
      {lens ? <GlassFilter filterId={filterId} lens={lens} bend={bend} /> : null}
    </span>
  )
}

type GlassSurfaceProps = Omit<GlassOptions, 'shape'> & {
  shape?: GlassShape
  children: ReactElement<{
    children?: ReactNode
    className?: string
    style?: CSSProperties
  }>
}

/** Make the child DOM itself glass without an extra layer. */
function GlassSurface({
  children,
  className,
  tint,
  opacity,
  blur,
  pressed,
  shadow = true,
  dense,
  shape = 'panel',
  variant = 'morphing',
}: GlassSurfaceProps) {
  const { attach, element, filterId, lens, style } = useGlassVisual({
    blur,
    opacity,
    shape,
    tint,
    variant,
  })

  return (
    <>
      {/* Slot preserves the child's ref while merging ours, generating the lens when popover/dialog content mounts on each opening. */}
      <Slot
        ref={attach}
        data-glass={variant}
        className={cn(
          'glass',
          VARIANT_CLASS[variant],
          (variant === 'morphing' || variant === 'frosted') && shape === 'panel' && 'glass-panel',
          lens && 'glass-lens',
          pressed && 'glass-pressed',
          !shadow && 'glass-shadowless',
          dense && 'glass-dense',
          className
        )}
        style={style}
      >
        {children}
      </Slot>
      {/*
       * Keep the lens filter as a sibling of the surface so parts merged into one element with asChild (overlay Content)
       * still have exactly one child. url(#id) can reference a filter anywhere in the document. Render no filter
       * when the surface is absent, such as a closed submenu.
       */}
      {lens && element ? <GlassFilter filterId={filterId} lens={lens} /> : null}
    </>
  )
}

type GlassButtonProps = Omit<ComponentProps<typeof Button>, 'variant' | 'size' | 'children'> & {
  children: ReactNode
  contentClassName?: string
  /** Element overlapping the button corner, such as a count badge. Rendered outside the content layer. */
  indicator?: ReactNode
  shape?: Exclude<GlassShape, 'panel'>
  glassVariant?: GlassVariant
  shadow?: boolean
  tint?: string
  opacity?: number
  blur?: number
}

/** Button with a glass layer by default. aria-pressed=true switches to the pressed border. */
function GlassButton({
  children,
  className,
  contentClassName,
  indicator,
  shape = 'pill',
  glassVariant = 'morphing',
  shadow = true,
  tint,
  opacity,
  blur,
  ...props
}: GlassButtonProps) {
  const isPressed = props['aria-pressed'] === true

  return (
    <Button
      variant="plain"
      size="none"
      // Opacity on the button would sit above the glass layer and cut off its backdrop, so disabled dimming
      // moves to the layers beside the glass.
      className={cn(
        // The glass swells instead of the whole button shrinking, so the hit area stays put.
        'group/glass relative isolate rounded-pill bg-transparent active:scale-100 disabled:opacity-100 disabled:[&>:not([data-slot=glass])]:opacity-disabled',
        className
      )}
      {...props}
    >
      <Glass
        interactive
        variant={glassVariant}
        shape={shape}
        tint={tint}
        opacity={opacity}
        blur={blur}
        pressed={isPressed}
        shadow={shadow}
      />
      {/*
       * When a parent is transformed, WebKit cannot separate the backdrop-filter layer and foreground with
       * z-index alone. Put the foreground on its own compositing layer using transform-gpu.
       */}
      <span
        data-glass-motion="content"
        className={cn(
          'relative z-raised inline-flex size-full transform-gpu items-center justify-center gap-1 text-foreground',
          contentClassName
        )}
      >
        {children}
      </span>
      {indicator}
    </Button>
  )
}

function useGlassVisual({
  tint,
  opacity,
  blur,
  shape,
  variant,
}: Required<Pick<GlassOptions, 'shape' | 'variant'>> &
  Pick<GlassOptions, 'blur' | 'opacity' | 'tint'>) {
  const filterId = `glass-${useId().replace(/:/g, '')}`
  // Receive the glass-surface DOM through a callback ref; Presence-controlled content mounts at different times.
  const [element, setElement] = useState<HTMLElement | null>(null)
  // blur and fade are flat films without a rim.
  const solid = variant === 'morphing' || variant === 'frosted'
  const { texture, shine } = useGlassLens(element, { enabled: solid, shape })
  const lens = variant === 'morphing' ? texture : undefined
  const style = {
    ...(lens ? { '--glass-filter': `url(#${filterId})` } : {}),
    ...(shine
      ? {
          '--glass-shine': `url(${shine.url})`,
          '--glass-shine-position': `${shine.x}px ${shine.y}px`,
          '--glass-shine-size': `${shine.width}px ${shine.height}px`,
        }
      : {}),
    ...(tint ? { '--glass-tint': tint } : {}),
    ...(blur === undefined ? {} : { '--glass-backdrop-blur': `${Math.max(0, blur)}px` }),
    ...(opacity === undefined
      ? {}
      : { '--glass-opacity': String(Math.min(1, Math.max(0, opacity))) }),
  } as CSSProperties

  return {
    filterId,
    element,
    lens,
    style,
    // This is a callback ref (state setter). Destructure it at the call site; passing it as an object property causes
    // React Compiler to treat the whole object as a ref and reject lens/style reads as ref access during render.
    attach: setElement as Ref<HTMLElement>,
  }
}

/** Bends the backdrop by the traced map. Blur and color come from styles.css, so they follow the tokens. */
function GlassFilter({
  filterId,
  lens,
  bend = 1,
}: {
  filterId: string
  lens: GlassLensTexture
  bend?: number
}) {
  return (
    <svg aria-hidden="true" className="absolute size-0">
      <filter
        id={filterId}
        x="0%"
        y="0%"
        width="100%"
        height="100%"
        colorInterpolationFilters="sRGB"
      >
        <feImage
          href={lens.url}
          x={lens.x}
          y={lens.y}
          width={lens.width}
          height={lens.height}
          preserveAspectRatio="none"
          result="map"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="map"
          scale={lens.scale * bend}
          xChannelSelector="R"
          yChannelSelector="G"
          result="bent"
        />
        {/* Hides the stair steps of an 8-bit map. */}
        <feGaussianBlur in="bent" stdDeviation="0.35" />
      </filter>
    </svg>
  )
}

export { Glass, GlassSurface, GlassButton }
