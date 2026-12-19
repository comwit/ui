import { $nodeSchema, $remark } from '@milkdown/kit/utils'

import type { ImageRendition } from '../image'
import { buildImageFrag, parseImageFrag } from '../image-frag'

/**
 * Image block node (`cw-image`). It replaces the engine's own image block:
 * - the size is a fixed maximum display width in px (not a ratio of the container),
 * - upload progress, resizing and the caption belong to a self-contained node view (see image-view.ts).
 *
 * Markdown round trip: an image alone in a paragraph, `![](<url>#WxHwPX "<caption>")`.
 * - alt stays empty (the caption is the title); a managed image is recognized by its fragment, not its alt.
 * - width and intrinsic size live in the URL fragment (`#WxH`, `#WxHwPX`, `#wPX`, `;srcset=`), see image-frag.ts.
 * - a legacy `![<ratio>](url#WxH)` (ratio of the container) is read as ratio × intrinsic width in px.
 */

export const IMAGE_NODE = 'cw-image'

type MdNode = {
  type: string
  url?: string
  alt?: string | null
  title?: string | null
  children?: MdNode[]
}

function parseRenditionsAttribute(raw: string | null): ImageRendition[] {
  if (!raw) return []
  try {
    const value = JSON.parse(raw) as unknown
    if (!Array.isArray(value)) return []
    return value.filter(
      (item): item is ImageRendition =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as ImageRendition).url === 'string' &&
        Number((item as ImageRendition).width) > 0 &&
        Number((item as ImageRendition).height) > 0
    )
  } catch {
    return []
  }
}

export const imageBlockSchema = $nodeSchema(IMAGE_NODE, () => ({
  inline: false,
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  isolating: true,
  marks: '',
  priority: 100,
  attrs: {
    src: { default: '' },
    caption: { default: '' },
    /** Fixed maximum display width in px; 0 means intrinsic or full width. */
    width: { default: 0 },
    naturalWidth: { default: 0 },
    naturalHeight: { default: 0 },
    /** Responsive copies, serialized into the fragment's srcset. */
    renditions: { default: [] },
    /** Upload channel of a block still uploading. Never serialized. */
    uploadKey: { default: '' },
  },
  parseDOM: [
    {
      tag: 'div[data-cw-image]',
      getAttrs: (dom) => {
        const el = dom as HTMLElement
        return {
          src: el.getAttribute('data-src') || '',
          caption: el.getAttribute('data-caption') || '',
          width: Number(el.getAttribute('data-width') || 0) || 0,
          naturalWidth: Number(el.getAttribute('data-nw') || 0) || 0,
          naturalHeight: Number(el.getAttribute('data-nh') || 0) || 0,
          renditions: parseRenditionsAttribute(el.getAttribute('data-renditions')),
          uploadKey: '',
        }
      },
    },
  ],
  toDOM: (node) => [
    'div',
    {
      'data-cw-image': 'true',
      'data-src': String(node.attrs.src ?? ''),
      'data-caption': String(node.attrs.caption ?? ''),
      'data-width': String(node.attrs.width ?? 0),
      'data-nw': String(node.attrs.naturalWidth ?? 0),
      'data-nh': String(node.attrs.naturalHeight ?? 0),
      'data-renditions': JSON.stringify(node.attrs.renditions ?? []),
    },
  ],
  parseMarkdown: {
    match: (node) => node.type === IMAGE_NODE,
    runner: (state, node, type) => {
      const md = node as unknown as MdNode
      const frag = parseImageFrag(md.url ?? '')
      let width = frag.width
      // Legacy: no fragment width but a ratio alt → px from the intrinsic width.
      if (!width && frag.naturalWidth) {
        const ratio = Number(md.alt)
        if (Number.isFinite(ratio) && ratio > 0 && ratio < 1) {
          width = Math.round(ratio * frag.naturalWidth)
        }
      }
      state.addNode(type, {
        src: frag.src,
        caption: md.title ?? '',
        width: width || 0,
        naturalWidth: frag.naturalWidth,
        naturalHeight: frag.naturalHeight,
        renditions: frag.renditions,
        uploadKey: '',
      })
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === IMAGE_NODE,
    runner: (state, node) => {
      const src = String(node.attrs.src ?? '')
      // A block still uploading (or failed) leaves nothing in the markdown.
      if (!src) return
      const renditions = Array.isArray(node.attrs.renditions)
        ? (node.attrs.renditions as ImageRendition[])
        : []
      const caption = String(node.attrs.caption ?? '')
      const url = buildImageFrag(
        src,
        Number(node.attrs.naturalWidth ?? 0) || 0,
        Number(node.attrs.naturalHeight ?? 0) || 0,
        Number(node.attrs.width ?? 0) || 0,
        renditions
      )
      state.openNode('paragraph')
      state.addNode('image', undefined, undefined, { url, title: caption || null, alt: '' })
      state.closeNode()
    },
  },
}))

/**
 * Parsing: an image alone in a top-level paragraph becomes a `cw-image` block. Images inside text stay inline
 * images. Serializing writes an ordinary image paragraph, so this transform never runs the other way.
 */
export const remarkImageBlock = $remark('comwitRemarkImageBlock', () => () => (tree: unknown) => {
  const children = (tree as { children?: MdNode[] }).children
  if (!Array.isArray(children)) return

  for (let i = 0; i < children.length; i += 1) {
    const paragraph = children[i]
    if (
      paragraph?.type !== 'paragraph' ||
      !Array.isArray(paragraph.children) ||
      paragraph.children.length !== 1
    )
      continue
    const image = paragraph.children[0]
    if (image?.type !== 'image') continue

    // Only images the editor made become blocks. An image with a descriptive alt (`![Diagram](url)`) stays an
    // inline image so its alt survives: managed means empty alt, a display width, or a legacy ratio alt.
    const frag = parseImageFrag(image.url ?? '')
    const alt = (image.alt ?? '').trim()
    const legacyRatio = /^\d+\.\d+$/.test(alt) && Number(alt) > 0 && Number(alt) <= 8
    if (!(alt === '' || frag.width > 0 || legacyRatio)) continue

    children[i] = {
      type: IMAGE_NODE,
      url: image.url ?? '',
      alt: image.alt ?? '',
      title: image.title ?? '',
    }
  }
})
