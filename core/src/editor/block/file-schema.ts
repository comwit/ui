import { $nodeSchema, $remark } from '@milkdown/kit/utils'

import { buildFileTitle, parseFileTitle } from '../file-meta'

/**
 * File attachment block node (`cw-file`).
 *
 * Markdown round trip is a plain link carrying metadata in its title (see file-meta.ts):
 * - serialize: a paragraph holding only `[name](url "cw-file:<mime>:<size>")`,
 * - parse: the remark transform below turns that paragraph into a `cw-file` node.
 * No raw HTML and no new syntax, so other renderers show an ordinary link.
 */

export const FILE_NODE = 'cw-file'

type MdNode = {
  type: string
  url?: string
  title?: string | null
  value?: string
  name?: string
  size?: number
  mime?: string
  children?: MdNode[]
}

export const fileBlockSchema = $nodeSchema(FILE_NODE, () => ({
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
    name: { default: '' },
    size: { default: 0 },
    mime: { default: '' },
    /** Upload channel of a block still uploading. Never serialized. */
    uploadKey: { default: '' },
  },
  parseDOM: [
    {
      tag: 'div[data-cw-file]',
      getAttrs: (dom) => {
        const el = dom as HTMLElement
        return {
          src: el.getAttribute('data-src') || '',
          name: el.getAttribute('data-name') || '',
          size: Number(el.getAttribute('data-size') || 0) || 0,
          mime: el.getAttribute('data-mime') || '',
          uploadKey: '',
        }
      },
    },
  ],
  toDOM: (node) => [
    'div',
    {
      'data-cw-file': 'true',
      'data-src': String(node.attrs.src ?? ''),
      'data-name': String(node.attrs.name ?? ''),
      'data-size': String(node.attrs.size ?? 0),
      'data-mime': String(node.attrs.mime ?? ''),
    },
  ],
  parseMarkdown: {
    match: (node) => node.type === FILE_NODE,
    runner: (state, node, type) => {
      const md = node as unknown as MdNode
      state.addNode(type, {
        src: md.url ?? '',
        name: md.name ?? '',
        size: Number(md.size ?? 0) || 0,
        mime: md.mime ?? '',
        uploadKey: '',
      })
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === FILE_NODE,
    runner: (state, node) => {
      const src = String(node.attrs.src ?? '')
      // A block still uploading (or failed) leaves nothing in the markdown.
      if (!src) return
      const name = String(node.attrs.name ?? '')
      const title = buildFileTitle(String(node.attrs.mime ?? ''), Number(node.attrs.size ?? 0) || 0)
      state.openNode('paragraph')
      state.openNode('link', undefined, { url: src, title })
      state.addNode('text', undefined, name || src)
      state.closeNode()
      state.closeNode()
    },
  },
}))

/**
 * Parsing: a top-level paragraph holding only a link titled `cw-file:<mime>:<size>` becomes a `cw-file` node.
 * Serializing writes an ordinary link, so this transform never runs the other way.
 */
export const remarkFileBlock = $remark('comwitRemarkFileBlock', () => () => (tree: unknown) => {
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
    const link = paragraph.children[0]
    if (link?.type !== 'link') continue
    const meta = parseFileTitle(link.title)
    if (!meta) continue

    const text = link.children?.find((child) => child.type === 'text')
    children[i] = {
      type: FILE_NODE,
      url: link.url ?? '',
      name: text?.value || link.url || '',
      mime: meta.mime,
      size: meta.size,
    }
  }
})
