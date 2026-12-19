import type { ImageRendition } from './image'

/**
 * Parser and builder for the size fragment on a markdown image URL, shared by every editor and the viewer.
 *
 * - `#WxH`        intrinsic size in px (reserves the box to avoid layout shift)
 * - `#WxHwPX`     intrinsic size plus a fixed maximum display width in px (the result of resizing)
 * - `#wPX`        fixed maximum display width when the intrinsic size is unknown (decode failed)
 * - `;srcset=...` responsive copies by width, e.g. `440x293@<encoded-url>,880x587@<encoded-url>`
 *
 * Fragments never reach the server, so they do not affect loading, and other markdown renderers show the
 * plain fallback `src`. Damaged srcset candidates are skipped; fewer than two valid ones drop the srcset.
 */

const SIZE_RE = /^(?:(\d+)x(\d+))?(?:w(\d+))?$/
const SRCSET_PREFIX = 'srcset='
const SRCSET_SEPARATOR = ';srcset='

export interface ImageFrag {
  /** URL without the fragment. */
  src: string
  /** Intrinsic width in px; 0 when unknown. */
  naturalWidth: number
  /** Intrinsic height in px; 0 when unknown. */
  naturalHeight: number
  /** Fixed maximum display width in px; 0 when unset (intrinsic or full width). */
  width: number
  /** Responsive copies; empty without valid candidates. */
  renditions: ImageRendition[]
}

function parseRenditions(raw: string): ImageRendition[] {
  const byWidth = new Map<number, ImageRendition>()
  for (const token of raw.split(',')) {
    const match = /^(\d+)x(\d+)@(.+)$/.exec(token)
    if (!match) continue
    const width = Number(match[1])
    const height = Number(match[2])
    if (!width || !height) continue
    try {
      const url = decodeURIComponent(match[3] ?? '')
        .split('#')[0]
        ?.trim()
      if (!url) continue
      byWidth.set(width, { url, width, height })
    } catch {
      // One damaged candidate must not cost the fallback src.
    }
  }
  return Array.from(byWidth.values()).sort((a, b) => a.width - b.width)
}

function normalizeRenditions(
  renditions: readonly ImageRendition[] | null | undefined
): ImageRendition[] {
  const byWidth = new Map<number, ImageRendition>()
  for (const rendition of renditions ?? []) {
    const width = Math.round(Number(rendition?.width) || 0)
    const height = Math.round(Number(rendition?.height) || 0)
    const url = String(rendition?.url ?? '')
      .split('#')[0]
      ?.trim()
    if (!url || width <= 0 || height <= 0) continue
    byWidth.set(width, { url, width, height })
  }
  return Array.from(byWidth.values()).sort((a, b) => a.width - b.width)
}

function plain(raw: string): ImageFrag {
  return { src: raw, naturalWidth: 0, naturalHeight: 0, width: 0, renditions: [] }
}

/** Splits the size/srcset fragment off an image URL. A fragment that does not follow the convention stays in `src`. */
export function parseImageFrag(raw: string): ImageFrag {
  const hashIndex = raw.lastIndexOf('#')
  if (hashIndex < 0) return plain(raw)

  const fragment = raw.slice(hashIndex + 1)
  const separatorIndex = fragment.indexOf(SRCSET_SEPARATOR)
  const onlySrcSet = fragment.startsWith(SRCSET_PREFIX)
  const sizePart = onlySrcSet
    ? ''
    : separatorIndex >= 0
      ? fragment.slice(0, separatorIndex)
      : fragment
  const srcSetPart = onlySrcSet
    ? fragment.slice(SRCSET_PREFIX.length)
    : separatorIndex >= 0
      ? fragment.slice(separatorIndex + SRCSET_SEPARATOR.length)
      : ''
  const sizeMatch = SIZE_RE.exec(sizePart)
  const renditions = srcSetPart ? parseRenditions(srcSetPart) : []

  if (!sizeMatch || (!sizePart && renditions.length === 0)) return plain(raw)

  const naturalWidth = Number(sizeMatch[1] ?? 0) || 0
  const naturalHeight = Number(sizeMatch[2] ?? 0) || 0
  const width = Number(sizeMatch[3] ?? 0) || 0
  if (!naturalWidth && !width && renditions.length === 0) return plain(raw)

  return { src: raw.slice(0, hashIndex), naturalWidth, naturalHeight, width, renditions }
}

/** Builds the fragment URL from a plain URL and its size information. */
export function buildImageFrag(
  src: string,
  naturalWidth: number,
  naturalHeight: number,
  width: number,
  renditions?: readonly ImageRendition[] | null
): string {
  let size = ''
  if (naturalWidth && naturalHeight) {
    size = `${Math.round(naturalWidth)}x${Math.round(naturalHeight)}${width ? `w${Math.round(width)}` : ''}`
  } else if (width) {
    size = `w${Math.round(width)}`
  }
  const validRenditions = normalizeRenditions(renditions)
  const srcSet =
    validRenditions.length >= 2
      ? validRenditions
          .map(
            (rendition) =>
              `${rendition.width}x${rendition.height}@${encodeURIComponent(rendition.url)}`
          )
          .join(',')
      : ''
  if (!size && !srcSet) return src
  const fragment = srcSet
    ? size
      ? `${size}${SRCSET_SEPARATOR}${srcSet}`
      : `${SRCSET_PREFIX}${srcSet}`
    : size
  return `${src}#${fragment}`
}
