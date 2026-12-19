import * as React from 'react'
import Markdown, { type Components, type ExtraProps, type Options } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { DownloadIcon } from '@comwit/ui/icons'
import {
  markdownNodeText,
  rehypeMarkdownFigures,
  remarkMarkdownBlocks,
  resolveMarkdownImage,
  resolveMarkdownLink,
  type MarkdownFileLink,
  type MarkdownTreeNode,
} from '@comwit/ui/markdown'

import { focusRing } from '../../lib/interaction'
import { markdownBody } from '../../lib/markdown-styles'
import { cn } from '../../lib/utils'

// Server-component safe: no client directive, hooks or browser APIs. Raw HTML in the markdown is not rendered
// (react-markdown's default; never add rehype-raw here).

/** A rehype plugin, or a `[plugin, options]` tuple, that highlights code blocks, e.g. `rehype-highlight`. */
export type MarkdownHighlightPlugin = NonNullable<Options['rehypePlugins']>[number]

export interface MarkdownViewerProps extends Omit<React.ComponentProps<'div'>, 'children'> {
  /** Markdown as the editors save it (GFM, image size fragments, `cw-file:` attachment links). */
  value: string | null | undefined
  /**
   * Replaces how some tags render. `a` and `img` keep the attachment convention: attachment links still render
   * as file cards, and `img` receives the resolved `src`/`width`/`height`/`srcSet`/`sizes`.
   */
  components?: Components
  /**
   * Highlights fenced code blocks with the given rehype plugin, colored by kit tokens in light and dark. Off by
   * default, so the highlighter only reaches the bundles that import it:
   * `import rehypeHighlight from 'rehype-highlight'` → `highlight={rehypeHighlight}`.
   */
  highlight?: MarkdownHighlightPlugin | false | null
}

// ── Styles added on top of the shared markdown body.

const viewerBody = [
  // Block images are lifted into <figure> (rehypeMarkdownFigures); images inside running text stay inline.
  '[&_figure>img]:mx-auto',
  '[&_figcaption]:mt-2 [&_figcaption]:text-center [&_figcaption]:text-label [&_figcaption]:text-muted-foreground',
  '[&_p_img]:inline-block [&_p_img]:align-middle',
  // GFM task lists: room after the checkbox, nested task lists keep their indent, checked items dim.
  '[&_.task-list-item>input]:mr-1.5 [&_li_.contains-task-list]:pl-6',
  '[&_.task-list-item:has(>input:checked)]:text-muted-foreground [&_.task-list-item:has(>input:checked)]:line-through [&_.task-list-item:has(>input:checked)]:decoration-current/55',
].join(' ')

/** highlight.js token classes → kit tokens. Status surface foregrounds are re-authored for dark mode. */
const highlightTheme = [
  '[&_:is(.hljs-comment,.hljs-quote)]:italic [&_:is(.hljs-comment,.hljs-quote,.hljs-meta)]:text-muted-foreground',
  '[&_:is(.hljs-keyword,.hljs-selector-tag,.hljs-literal,.hljs-doctag,.hljs-name,.hljs-deletion)]:text-destructive-surface-foreground',
  '[&_:is(.hljs-string,.hljs-regexp,.hljs-addition)]:text-success-surface-foreground',
  '[&_:is(.hljs-number,.hljs-symbol,.hljs-bullet,.hljs-variable,.hljs-template-variable,.hljs-attr,.hljs-attribute,.hljs-property,.hljs-link,.hljs-selector-id,.hljs-selector-class,.hljs-selector-attr)]:text-info-surface-foreground',
  '[&_:is(.hljs-title,.hljs-section,.hljs-type,[class^=hljs-built])]:text-warning-surface-foreground',
  '[&_.hljs-emphasis]:italic [&_.hljs-strong]:font-semibold',
].join(' ')

const fileCard = cn(
  'group inline-flex w-fit min-w-[min(18rem,100%)] max-w-[min(36rem,100%)] items-center gap-2.5 align-middle',
  'rounded-control bg-muted px-2.5 py-2 transition-colors hover:bg-accent',
  focusRing
)

const fileBadgeTone: Record<MarkdownFileLink['badge']['tone'], string> = {
  red: 'bg-destructive text-destructive-foreground',
  blue: 'bg-info text-info-foreground',
  green: 'bg-success text-success-foreground',
  orange: 'bg-warning text-warning-foreground',
  gray: 'bg-muted-foreground text-background',
  neutral: 'bg-subtle-foreground text-background',
}

// ── Tag renderers. Each delegates the final element to the caller's component for that tag, if any.

type TagProps<T extends keyof React.JSX.IntrinsicElements> = React.JSX.IntrinsicElements[T] &
  ExtraProps
type TagComponent<T extends keyof React.JSX.IntrinsicElements> = Components[T]

/** Renders `props` with the caller's component, or the intrinsic tag. `node` only reaches function components. */
function renderTag<T extends keyof React.JSX.IntrinsicElements>(
  as: TagComponent<T> | undefined,
  tag: T,
  { node, ...props }: TagProps<T>
): React.ReactElement {
  const type = (as ?? tag) as React.ElementType
  return React.createElement(type, typeof type === 'string' ? props : { ...props, node })
}

/** An attachment link (`cw-file:` title) as a card. Phrasing content only: react-markdown wraps it in <p>. */
function FileCard({ file }: { file: MarkdownFileLink }) {
  const { label, tone } = file.badge
  return (
    <a
      data-slot="markdown-file"
      href={file.href}
      target="_blank"
      rel="noopener noreferrer"
      download={file.name}
      className={fileCard}
    >
      <span
        aria-hidden="true"
        className={cn(
          'flex h-9 min-w-9 shrink-0 items-center justify-center rounded-lg px-1.5 text-micro font-bold',
          fileBadgeTone[tone]
        )}
      >
        {label}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-label font-semibold">{file.name}</span>
        <span className="mt-0.5 block text-caption text-muted-foreground">
          {file.sizeLabel ? `${label} · ${file.sizeLabel}` : label}
        </span>
      </span>
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-lg text-subtle-foreground transition-colors group-hover:text-primary"
      >
        <DownloadIcon size={16} />
      </span>
    </a>
  )
}

function createLink(as: TagComponent<'a'> | undefined) {
  return function MarkdownLink(props: TagProps<'a'>) {
    const link = resolveMarkdownLink({
      href: props.href,
      title: props.title,
      text: markdownNodeText(props.node as MarkdownTreeNode | undefined),
    })
    if (link.kind === 'file') return <FileCard file={link} />
    return renderTag(as, 'a', {
      ...props,
      href: link.href,
      title: link.title,
      ...(link.external ? { target: '_blank', rel: 'noopener noreferrer' } : null),
    })
  }
}

function createImage(as: TagComponent<'img'> | undefined) {
  return function MarkdownImage(props: TagProps<'img'>) {
    const image = resolveMarkdownImage({
      src: typeof props.src === 'string' ? props.src : undefined,
      alt: props.alt,
      title: props.title,
    })
    return renderTag(as, 'img', {
      ...props,
      src: image.src,
      alt: image.alt,
      // In a figure the caption is already text and the title is gone; inline, the caption becomes a tooltip.
      title: image.title ?? (image.caption || undefined),
      // Intrinsic size: the browser reserves the box from the aspect ratio before the image loads.
      width: image.width,
      height: image.height,
      srcSet: image.srcSet,
      sizes: image.sizes,
      loading: props.loading ?? 'lazy',
      decoding: props.decoding ?? 'async',
      style: image.maxWidth
        ? { ...props.style, width: `min(${image.maxWidth}px, 100%)` }
        : props.style,
    })
  }
}

function createTable(as: TagComponent<'table'> | undefined) {
  return function MarkdownTable(props: TagProps<'table'>) {
    // Wide tables scroll sideways instead of widening the page.
    return (
      <div data-slot="markdown-table" className="overflow-x-auto">
        {renderTag(as, 'table', props)}
      </div>
    )
  }
}

/**
 * Wrapping renderers are cached per caller component so their identity stays stable across renders; a new
 * component type on every render would remount the subtree (and reload its images).
 */
function cached<K, V>(create: (key: K | undefined) => V): (key: K | undefined) => V {
  const fallback = create(undefined)
  const byObject = new WeakMap<object, V>()
  const byTag = new Map<string, V>()
  return (key) => {
    if (key === undefined || key === null) return fallback
    if (typeof key === 'string') {
      if (!byTag.has(key)) byTag.set(key, create(key))
      return byTag.get(key) as V
    }
    const object = key as object
    if (!byObject.has(object)) byObject.set(object, create(key))
    return byObject.get(object) as V
  }
}

const linkFor = cached(createLink)
const imageFor = cached(createImage)
const tableFor = cached(createTable)

const remarkPlugins: Options['remarkPlugins'] = [remarkGfm, remarkMarkdownBlocks]

/**
 * Renders stored markdown (GFM) for reading, in the same typography as the editors. Images follow the
 * attachment convention (intrinsic size, resized width, srcset, caption), `cw-file:` links become file cards,
 * `> [!NOTE]` quotes become callouts, `<details>` blocks become toggles, and external links open in a new
 * tab. Other raw HTML is not rendered. Usable in server components.
 *
 * ```tsx
 * <MarkdownViewer value={post.body} />
 * <MarkdownViewer value={post.body} components={{ a: AppLink }} highlight={rehypeHighlight} />
 * ```
 */
function MarkdownViewer({
  value,
  components,
  highlight,
  className,
  ...props
}: MarkdownViewerProps) {
  const rehypePlugins: Options['rehypePlugins'] = highlight
    ? [rehypeMarkdownFigures, highlight]
    : [rehypeMarkdownFigures]

  return (
    <div
      data-slot="markdown-viewer"
      className={cn(markdownBody, viewerBody, highlight && highlightTheme, className)}
      {...props}
    >
      <Markdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={{
          ...components,
          a: linkFor(components?.a),
          img: imageFor(components?.img),
          table: tableFor(components?.table),
        }}
      >
        {value ?? ''}
      </Markdown>
    </div>
  )
}

export { MarkdownViewer }
