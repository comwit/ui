/**
 * Image helpers shared by the editors and the markdown viewer. Pure except `readIntrinsicSize`, which needs a
 * browser (`createImageBitmap`) and rejects elsewhere.
 */

import { parseImageFrag } from './image-frag'

/** One resized copy of an image. A `srcset` lets the browser pick the copy that fits the screen. */
export interface ImageRendition {
  url: string
  width: number
  height: number
}

/** What `onImageUpload` resolves to: a URL, or a URL with its intrinsic size and responsive copies. */
export type ImageUploadResult =
  | string
  | {
      /** The largest copy; the fallback `src` where `srcset` is missing or unsupported. */
      url: string
      width?: number | null
      height?: number | null
      renditions?: ImageRendition[] | null
    }

/** Default maximum display width (px) of an image in a markdown body. */
export const DEFAULT_IMAGE_MAX_WIDTH = 672

/**
 * The `<img sizes>` value for an image in a markdown body: the viewport minus the page gutter on narrow
 * screens, the maximum display width otherwise.
 */
export function markdownImageSizes({
  maxWidth = DEFAULT_IMAGE_MAX_WIDTH,
  breakpoint = 719,
  gutter = 32,
}: { maxWidth?: number; breakpoint?: number; gutter?: number } = {}): string {
  return `(max-width: ${breakpoint}px) calc(100vw - ${gutter}px), ${maxWidth}px`
}

/** `markdownImageSizes()` with its defaults. */
export const MARKDOWN_IMAGE_SIZES = markdownImageSizes()

/** Renditions → `srcset`. Undefined with fewer than two, where the plain `src` is enough. */
export function buildSrcSet(
  renditions: readonly ImageRendition[] | null | undefined
): string | undefined {
  if (!renditions || renditions.length < 2) return undefined
  return renditions.map((r) => `${r.url} ${r.width}w`).join(', ')
}

/** The intrinsic pixel size of an image file, decoded without resizing (EXIF rotation applied). */
export async function readIntrinsicSize(file: Blob): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap !== 'function') throw new Error('createImageBitmap is unavailable')
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    return { width: bitmap.width, height: bitmap.height }
  } finally {
    bitmap.close?.()
  }
}

/** An uploaded image with everything the markdown image fragment can carry. */
export interface UploadedImage {
  /** URL without a size fragment. Empty when the upload returned nothing usable. */
  src: string
  /** Intrinsic width/height in px; 0 when unknown. */
  naturalWidth: number
  naturalHeight: number
  renditions: ImageRendition[]
}

/**
 * Normalizes an `onImageUpload` result. A string result may already carry a size fragment; the size read from
 * the file wins over the one the server reports, which wins over the fragment.
 */
export function normalizeImageUpload(
  result: ImageUploadResult,
  intrinsic?: { width: number; height: number } | null
): UploadedImage {
  const uploaded =
    typeof result === 'string'
      ? { url: result, width: 0, height: 0, renditions: [] as ImageRendition[] }
      : {
          url: result?.url ?? '',
          width: Number(result?.width ?? 0) || 0,
          height: Number(result?.height ?? 0) || 0,
          renditions: Array.isArray(result?.renditions) ? result.renditions : [],
        }
  const parsed = parseImageFrag(uploaded.url)
  return {
    src: parsed.src,
    naturalWidth: intrinsic?.width || parsed.naturalWidth || uploaded.width || 0,
    naturalHeight: intrinsic?.height || parsed.naturalHeight || uploaded.height || 0,
    renditions: uploaded.renditions.length > 0 ? uploaded.renditions : parsed.renditions,
  }
}
