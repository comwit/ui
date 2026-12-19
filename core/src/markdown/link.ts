import { type FileTone, fileBadge, formatBytes, parseFileTitle } from '../editor/file-meta'

/** The attributes of a markdown link as a renderer receives them (`[text](href "title")`). */
export interface MarkdownLinkSource {
  href?: string | null
  title?: string | null
  /** Plain text of the link content; names an attachment. */
  text?: string | null
}

/** A link whose title follows the attachment convention (`cw-file:<mime>:<size>`): draw it as a file card. */
export interface MarkdownFileLink {
  kind: 'file'
  href: string
  /** File name: the link text, else the last segment of the URL. */
  name: string
  mime: string
  /** Size in bytes; 0 when unknown. */
  size: number
  /** Human-readable size, e.g. "1.2 MB"; '' when unknown. */
  sizeLabel: string
  /** Extension badge, e.g. `{ label: 'PDF', tone: 'red' }`. */
  badge: { label: string; tone: FileTone }
}

/** Any other link. */
export interface MarkdownPlainLink {
  kind: 'link'
  href: string | undefined
  title: string | undefined
  /** Absolute http(s) or protocol-relative URL: open it in a new tab. */
  external: boolean
}

export type MarkdownLink = MarkdownFileLink | MarkdownPlainLink

/** Whether a link leaves the site: absolute http(s) or protocol-relative. Relative, hash and mailto links do not. */
export function isExternalHref(href: string | null | undefined): boolean {
  return typeof href === 'string' && /^(?:https?:)?\/\//i.test(href.trim())
}

/** The decoded last path segment of a URL, without query or hash; '' when there is none. */
export function fileNameFromHref(href: string): string {
  const path = href.split(/[?#]/)[0] ?? ''
  const segment = path.slice(path.lastIndexOf('/') + 1)
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/** Reads a markdown link through the attachment convention. A file title without an href stays a plain link. */
export function resolveMarkdownLink(link: MarkdownLinkSource): MarkdownLink {
  const href = typeof link.href === 'string' && link.href !== '' ? link.href : undefined
  const file = parseFileTitle(link.title)
  if (file && href) {
    const name = (link.text ?? '').trim() || fileNameFromHref(href) || href
    return {
      kind: 'file',
      href,
      name,
      mime: file.mime,
      size: file.size,
      sizeLabel: file.size > 0 ? formatBytes(file.size) : '',
      badge: fileBadge(name),
    }
  }
  return {
    kind: 'link',
    href,
    // A convention title is metadata, never a tooltip.
    title: file ? undefined : link.title || undefined,
    external: isExternalHref(href),
  }
}
