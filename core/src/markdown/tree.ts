import { resolveMarkdownImage } from './image'

/**
 * Structural subset of a hast node, the HTML syntax tree react-markdown renders from. Declared here so these
 * helpers import neither hast types nor the engine.
 */
export interface MarkdownTreeNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: MarkdownTreeNode[]
  position?: unknown
}

/** Plain text of a node and its descendants, e.g. the file name inside an attachment link. */
export function markdownNodeText(node: MarkdownTreeNode | null | undefined): string {
  if (!node) return ''
  if (node.type === 'text') return node.value ?? ''
  return (node.children ?? []).map(markdownNodeText).join('')
}

function stringProperty(node: MarkdownTreeNode, key: string): string | undefined {
  const value = node.properties?.[key]
  return typeof value === 'string' ? value : undefined
}

function isElement(node: MarkdownTreeNode, tagName: string): boolean {
  return node.type === 'element' && node.tagName === tagName
}

/** The images of a paragraph that holds nothing else but whitespace and line breaks; null otherwise. */
function standaloneImages(paragraph: MarkdownTreeNode): MarkdownTreeNode[] | null {
  const images: MarkdownTreeNode[] = []
  for (const child of paragraph.children ?? []) {
    if (child.type === 'text' && !(child.value ?? '').trim()) continue
    if (isElement(child, 'br')) continue
    if (!isElement(child, 'img')) return null
    images.push(child)
  }
  return images.length > 0 ? images : null
}

function toFigure(image: MarkdownTreeNode): MarkdownTreeNode {
  const { caption } = resolveMarkdownImage({
    src: stringProperty(image, 'src'),
    alt: stringProperty(image, 'alt'),
    title: stringProperty(image, 'title'),
  })
  const children: MarkdownTreeNode[] = [image]
  if (caption) {
    // The caption now renders as text; drop the title so it does not repeat as a tooltip.
    const { title: _title, ...properties } = image.properties ?? {}
    image.properties = properties
    children.push({
      type: 'element',
      tagName: 'figcaption',
      properties: {},
      children: [{ type: 'text', value: caption }],
    })
  }
  return { type: 'element', tagName: 'figure', properties: {}, children, position: image.position }
}

function liftFigures(parent: MarkdownTreeNode): void {
  if (!parent.children) return
  const children: MarkdownTreeNode[] = []
  for (const child of parent.children) {
    const images = isElement(child, 'p') ? standaloneImages(child) : null
    if (images) {
      children.push(...images.map(toFigure))
      continue
    }
    liftFigures(child)
    children.push(child)
  }
  parent.children = children
}

/**
 * Rehype plugin: a paragraph that holds only images becomes one `<figure>` per image, with a `<figcaption>`
 * when `resolveMarkdownImage` turns the title into a caption (the title then leaves the image). Block images
 * can carry a caption without putting a figure inside `<p>`; images inside running text stay inline, so a
 * renderer shows their caption as a tooltip.
 */
export function rehypeMarkdownFigures() {
  return (tree: MarkdownTreeNode): void => {
    liftFigures(tree)
  }
}
