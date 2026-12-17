'use client'

/**
 * Glass lens engine. Keeps the two textures of a piece of glass in step with its element:
 *
 *   const lens = useGlassLens(element, { shape: 'pill' })
 *   lens.supported  // Whether this browser bends the page behind the glass (Chromium).
 *   lens.texture    // { url, x, y, width, height, scale } for feImage and feDisplacementMap. Chromium only.
 *   lens.shine      // { url, x, y, width, height } to paint over the glass. Every browser.
 *
 * Textures are traced (./optics) when the size or corner radius changes and shared between equal sizes, so scrolling
 * and moving cost no script. The consumer owns the filter markup, blur and color.
 */

import * as React from 'react'

import { glassProfile, traceOptics, type GlassLensShape } from './optics'

type GlassTextureBox = {
  url: string
  /** Offset from the element's top left corner. Negative where the glass runs past an attached edge. */
  x: number
  y: number
  width: number
  height: number
}
type GlassLensTexture = GlassTextureBox & { scale: number }
type GlassShineTexture = GlassTextureBox

/** Chromium applies SVG filters to backdrop-filter. WebKit and Firefox parse url() there and draw nothing. */
function useGlassLensSupport() {
  const [supported, setSupported] = React.useState(false)
  React.useEffect(() => {
    setSupported('userAgentData' in navigator)
  }, [])
  return supported
}

/** One corner radius in px from a computed border-radius, capped at a full pill. */
function parseRadius(value: string, width: number, height: number) {
  const first = value.trim().split(/\s+/)[0] ?? ''
  const amount = parseFloat(first)
  if (!Number.isFinite(amount) || amount <= 0) return 0
  const shortest = Math.min(width, height)
  return Math.min(shortest / 2, first.endsWith('%') ? (amount / 100) * shortest : amount)
}

type Geometry = {
  width: number
  height: number
  radius: number
  x: number
  y: number
}

/**
 * The slab behind an element. An edge with two square corners beside rounded ones is attached to the screen (a
 * bottom sheet, a side sheet): the slab continues past it, so no rim is drawn along that edge.
 */
function measureGlass(element: HTMLElement): Geometry | null {
  const width = element.offsetWidth
  const height = element.offsetHeight
  if (width === 0 || height === 0) return null
  const style = getComputedStyle(element)
  const read = (value: string) => parseRadius(value, width, height)
  const tl = read(style.borderTopLeftRadius)
  const tr = read(style.borderTopRightRadius)
  const bl = read(style.borderBottomLeftRadius)
  const br = read(style.borderBottomRightRadius)
  const radius = Math.max(tl, tr, bl, br)
  const past = radius > 0 ? Math.max(radius, 24) : 0
  const left = tl + bl === 0 ? past : 0
  const right = tr + br === 0 ? past : 0
  const top = tl + tr === 0 ? past : 0
  const bottom = bl + br === 0 ? past : 0
  return {
    width: width + left + right,
    height: height + top + bottom,
    radius,
    x: left ? -left : 0,
    y: top ? -top : 0,
  }
}

type Baked = { displacement: string; shine: string; scale: number }
const baked = new Map<string, Baked>()
const CACHE_SIZE = 48

function bake(geometry: Geometry, shape: GlassLensShape): Baked | null {
  const { width, height, radius } = geometry
  const key = `${shape}:${width}x${height}:${radius}`
  const cached = baked.get(key)
  if (cached) {
    // Re-insert so the least recently used size is dropped first.
    baked.delete(key)
    baked.set(key, cached)
    return cached
  }
  const optics = traceOptics(width, height, glassProfile(width, height, shape, radius))
  const canvas = document.createElement('canvas')
  canvas.width = optics.width
  canvas.height = optics.height
  const context = canvas.getContext('2d')
  if (!context) return null
  const encode = (pixels: Uint8ClampedArray<ArrayBuffer>) => {
    context.putImageData(new ImageData(pixels, optics.width, optics.height), 0, 0)
    return canvas.toDataURL()
  }
  const result = {
    displacement: encode(optics.displacement),
    shine: encode(optics.shine),
    scale: optics.scale,
  }
  baked.set(key, result)
  if (baked.size > CACHE_SIZE) baked.delete(baked.keys().next().value!)
  return result
}

/** Trace the glass for an element and follow its size. */
function useGlassLens(
  element: HTMLElement | null,
  { enabled = true, shape = 'pill' }: { enabled?: boolean; shape?: GlassLensShape } = {}
) {
  const supported = useGlassLensSupport()
  const [result, setResult] = React.useState<(Baked & Geometry) | null>(null)

  React.useLayoutEffect(() => {
    if (!enabled || !element) return
    let frame = 0
    const update = () => {
      const geometry = measureGlass(element)
      const textures = geometry && bake(geometry, shape)
      if (geometry && textures) setResult({ ...geometry, ...textures })
    }
    update()
    // One trace per frame at most while a panel changes size.
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [element, enabled, shape])

  const live = enabled ? result : null
  const box = live && { x: live.x, y: live.y, width: live.width, height: live.height }
  return {
    supported,
    texture:
      live && box && supported
        ? ({ ...box, url: live.displacement, scale: live.scale } satisfies GlassLensTexture)
        : undefined,
    shine: live && box ? ({ ...box, url: live.shine } satisfies GlassShineTexture) : undefined,
  }
}

export { useGlassLens, useGlassLensSupport }
export type { GlassLensShape, GlassLensTexture, GlassShineTexture }
