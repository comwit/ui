import {
  DEFAULT_IMAGE_MAX_WIDTH,
  MARKDOWN_IMAGE_SIZES,
  buildSrcSet,
  markdownImageSizes,
} from '../editor/image'
import { parseImageFrag } from '../editor/image-frag'

/** The attributes of a markdown image as a renderer receives them (`![alt](src "title")`). */
export interface MarkdownImageSource {
  src?: string | null
  alt?: string | null
  title?: string | null
}

/** Everything a renderer needs to draw a markdown image that follows the attachment convention. */
export interface MarkdownImage {
  /** URL without the size/srcset fragment. */
  src: string
  /** Text alternative, unchanged. */
  alt: string
  /** Tooltip; undefined when the title is shown as the caption instead. */
  title: string | undefined
  /** Caption below the image; '' for none. */
  caption: string
  /** Intrinsic width for the `width` attribute (reserves the box before load); undefined when unknown. */
  width: number | undefined
  /** Intrinsic height for the `height` attribute; undefined when unknown. */
  height: number | undefined
  /** Fixed maximum display width in px set by resizing in an editor; 0 when unset. */
  maxWidth: number
  srcSet: string | undefined
  /** `sizes` for the `srcSet`; undefined without one. */
  sizes: string | undefined
  /** Whether the URL carried the convention's fragment, i.e. the image came from a Comwit editor. */
  managed: boolean
}

export interface ResolveMarkdownImageOptions {
  /** `sizes` for images with responsive copies. Default: the markdown body sizes, narrowed to a resized width. */
  sizes?: string
}

/**
 * Reads a markdown image through the attachment convention (`url#WxHwPX;srcset=…`).
 *
 * The title becomes a caption when the image carries the convention's fragment or has no alt text; otherwise
 * (`![a cat](url "tooltip")`) it stays a tooltip. Plain images pass through with only `src`, `alt` and `title`.
 */
export function resolveMarkdownImage(
  image: MarkdownImageSource,
  { sizes }: ResolveMarkdownImageOptions = {}
): MarkdownImage {
  const raw = typeof image.src === 'string' ? image.src : ''
  const frag = parseImageFrag(raw)
  const managed = frag.src !== raw
  const alt = image.alt ?? ''
  const title = (image.title ?? '').trim()
  const showCaption = managed || alt.trim() === ''
  const hasDims = frag.naturalWidth > 0 && frag.naturalHeight > 0
  const srcSet = buildSrcSet(frag.renditions)

  return {
    src: frag.src,
    alt,
    title: showCaption || !title ? undefined : title,
    caption: showCaption ? title : '',
    width: hasDims ? frag.naturalWidth : undefined,
    height: hasDims ? frag.naturalHeight : undefined,
    maxWidth: frag.width,
    srcSet,
    sizes: srcSet
      ? (sizes ??
        (frag.width > 0 && frag.width < DEFAULT_IMAGE_MAX_WIDTH
          ? markdownImageSizes({ maxWidth: frag.width })
          : MARKDOWN_IMAGE_SIZES))
      : undefined,
    managed,
  }
}
