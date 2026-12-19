// @comwit/ui/markdown — pure helpers for rendering stored markdown (the markdown viewer). Imports no engine and
// no React, so they run in server components; the viewer pairs them with react-markdown. The attachment
// convention itself lives in @comwit/ui/editor and is shared with the editors.

export { resolveMarkdownImage } from './image'
export type { MarkdownImage, MarkdownImageSource, ResolveMarkdownImageOptions } from './image'
export { fileNameFromHref, isExternalHref, resolveMarkdownLink } from './link'
export type { MarkdownFileLink, MarkdownLink, MarkdownLinkSource, MarkdownPlainLink } from './link'
export { markdownNodeText, rehypeMarkdownFigures } from './tree'
export type { MarkdownTreeNode } from './tree'
export { remarkMarkdownBlocks } from './blocks'
