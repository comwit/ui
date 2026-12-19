import type { MilkdownPlugin } from '@milkdown/kit/ctx'
import { DOMSerializer, type DOMOutputSpec, type Node } from '@milkdown/kit/prose/model'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'

import {
  DEFAULT_IMAGE_MAX_WIDTH,
  buildSrcSet,
  markdownImageSizes,
  type ImageRendition,
} from '../image'
import { EXTERNAL_META } from './apply'
import { calloutInputRule, calloutKindPlugin, calloutSchema } from './callout'
import { FILE_NODE, fileBlockSchema, remarkFileBlock } from './file-schema'
import { fileBlockView } from './file-view'
import { IMAGE_NODE, imageBlockSchema, remarkImageBlock } from './image-schema'
import { imageBlockView } from './image-view'
import { remarkBlocks } from './markdown-blocks'
import { blockRuntimeCtx } from './runtime'
import {
  TOGGLE_NODE,
  TOGGLE_SUMMARY_NODE,
  togglePlugin,
  toggleSchema,
  toggleSummarySchema,
} from './toggle'

const changeKey = new PluginKey<number>('comwitBlockChange')

/** Reports every document change that was not applied from outside, once the view shows it. */
export const documentChangePlugin = $prose(
  (ctx) =>
    new Plugin<number>({
      key: changeKey,
      state: {
        init: () => 0,
        apply: (tr, count) => (tr.docChanged && !tr.getMeta(EXTERNAL_META) ? count + 1 : count),
      },
      view: () => ({
        update: (view, prevState) => {
          if (changeKey.getState(view.state) !== changeKey.getState(prevState))
            ctx.get(blockRuntimeCtx.key).onDocumentChange()
        },
      }),
    })
)

/** Image block: markdown transform, node and node view. */
export const imageBlock: MilkdownPlugin[] = [
  remarkImageBlock,
  imageBlockSchema,
  imageBlockView,
].flat()

/** File attachment block: markdown transform, node and node view. */
export const fileBlock: MilkdownPlugin[] = [remarkFileBlock, fileBlockSchema, fileBlockView].flat()

/** Callout: the blockquote with a kind, its icon press and its typing shortcut. */
export const calloutBlock: MilkdownPlugin[] = [
  calloutSchema,
  calloutKindPlugin,
  calloutInputRule,
].flat()

/** Toggle: summary and container nodes, the open/close button. */
export const toggleBlock: MilkdownPlugin[] = [
  toggleSummarySchema,
  toggleSchema,
  togglePlugin,
].flat()

/** The plugins the block editor adds to the engine. The runtime slice comes first. */
export function blockPlugins({
  image = true,
  file = true,
}: { image?: boolean; file?: boolean } = {}): MilkdownPlugin[] {
  return [
    blockRuntimeCtx,
    documentChangePlugin,
    remarkBlocks,
    ...calloutBlock,
    ...toggleBlock,
    ...(image ? imageBlock : []),
    ...(file ? fileBlock : []),
  ].flat()
}

// ── HTML ─────────────────────────────────────────────────────────────────

/** Stand-in for a block still uploading; removed after serialization. */
const PENDING: DOMOutputSpec = ['span', { 'data-editor-pending': '' }]

function imageHTML(node: Node, maxWidth: number): DOMOutputSpec {
  const src = String(node.attrs.src ?? '')
  if (!src) return PENDING
  const caption = String(node.attrs.caption ?? '')
  const naturalWidth = Number(node.attrs.naturalWidth ?? 0) || 0
  const naturalHeight = Number(node.attrs.naturalHeight ?? 0) || 0
  const width = Number(node.attrs.width ?? 0) || 0
  const displayWidth = width || (naturalWidth ? Math.min(naturalWidth, maxWidth) : 0)
  const renditions = Array.isArray(node.attrs.renditions)
    ? (node.attrs.renditions as ImageRendition[])
    : []
  const srcset = buildSrcSet(renditions)
  const img: DOMOutputSpec = [
    'img',
    {
      src,
      alt: caption,
      srcset,
      sizes: srcset ? markdownImageSizes({ maxWidth }) : undefined,
      width: naturalWidth || undefined,
      height: naturalHeight || undefined,
      style: displayWidth ? `width:${displayWidth}px;max-width:100%;height:auto` : undefined,
    },
  ]
  return caption ? ['figure', img, ['figcaption', caption]] : ['figure', img]
}

function fileHTML(node: Node): DOMOutputSpec {
  const src = String(node.attrs.src ?? '')
  if (!src) return PENDING
  const name = String(node.attrs.name ?? '')
  return [
    'p',
    [
      'a',
      {
        href: src,
        download: name,
        target: '_blank',
        rel: 'noopener noreferrer',
        'data-file-type': String(node.attrs.mime ?? '') || undefined,
        'data-file-size': String(Number(node.attrs.size ?? 0) || 0),
      },
      name || src,
    ],
  ]
}

/**
 * The document as HTML, serialized from the editor's own document (not from markdown). Image and file blocks
 * become `<figure><img>` and a download link, toggles `<details>`, callouts `<blockquote data-callout>`;
 * blocks still uploading are left out, as in the markdown.
 */
export function serializeHTML(view: EditorView, maxWidth = DEFAULT_IMAGE_MAX_WIDTH): string {
  const { schema } = view.state
  const nodes = { ...DOMSerializer.nodesFromSchema(schema) }
  if (schema.nodes[IMAGE_NODE]) nodes[IMAGE_NODE] = (node) => imageHTML(node, maxWidth)
  if (schema.nodes[FILE_NODE]) nodes[FILE_NODE] = (node) => fileHTML(node)
  // A toggle is a disclosure in HTML, open or closed as the reader left it in the editor.
  if (schema.nodes[TOGGLE_NODE]) {
    nodes[TOGGLE_NODE] = (node) => ['details', node.attrs.open ? { open: '' } : {}, 0]
    nodes[TOGGLE_SUMMARY_NODE] = () => ['summary', 0]
  }
  const serializer = new DOMSerializer(nodes, DOMSerializer.marksFromSchema(schema))
  const container = document.createElement('div')
  container.appendChild(serializer.serializeFragment(view.state.doc.content))
  container.querySelectorAll('[data-editor-pending]').forEach((element) => element.remove())
  return container.innerHTML
}
