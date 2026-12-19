import { cleanup, render } from '@testing-library/react'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import rehypeHighlight from 'rehype-highlight'
import { describe, expect, it } from 'vitest'

import { buildFileTitle, buildImageFrag } from '../src/editor'
import {
  isExternalHref,
  markdownNodeText,
  rehypeMarkdownFigures,
  resolveMarkdownImage,
  resolveMarkdownLink,
  type MarkdownTreeNode,
} from '../src/markdown'
// Template source: its `@comwit/ui/*` imports resolve to core source through the alias in vitest.config.ts.
import { MarkdownViewer } from '../../templates/src/components/ui/markdown-viewer'

/** Server-renders the viewer (proving it needs no client runtime) and parses the markup for queries. */
function view(element: React.ReactElement): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(element)
  return host
}

const sized = buildImageFrag('https://cdn.test/photo.webp', 2048, 1365, 480, [
  { url: 'https://cdn.test/photo-440.webp', width: 440, height: 293 },
  { url: 'https://cdn.test/photo-880.webp', width: 880, height: 587 },
])

describe('resolveMarkdownImage', () => {
  it('turns the size fragment into attributes and the title into a caption', () => {
    expect(resolveMarkdownImage({ src: sized, alt: '', title: ' A caption ' })).toEqual({
      src: 'https://cdn.test/photo.webp',
      alt: '',
      title: undefined,
      caption: 'A caption',
      width: 2048,
      height: 1365,
      maxWidth: 480,
      srcSet: 'https://cdn.test/photo-440.webp 440w, https://cdn.test/photo-880.webp 880w',
      sizes: '(max-width: 719px) calc(100vw - 32px), 480px',
      managed: true,
    })
  })

  it('keeps a described plain image as is, with its title as a tooltip', () => {
    expect(
      resolveMarkdownImage({ src: 'https://x.test/cat.png#top', alt: 'A cat', title: 'Hi' })
    ).toMatchObject({
      src: 'https://x.test/cat.png#top',
      alt: 'A cat',
      title: 'Hi',
      caption: '',
      width: undefined,
      height: undefined,
      maxWidth: 0,
      srcSet: undefined,
      sizes: undefined,
      managed: false,
    })
  })

  it('captions a plain image without alt text', () => {
    expect(resolveMarkdownImage({ src: '/a.png', alt: '', title: 'Caption' })).toMatchObject({
      title: undefined,
      caption: 'Caption',
    })
  })
})

describe('resolveMarkdownLink', () => {
  it('reads an attachment link', () => {
    expect(
      resolveMarkdownLink({
        href: 'https://cdn.test/r.pdf',
        title: buildFileTitle('application/pdf', 1258291),
        text: 'report.pdf',
      })
    ).toEqual({
      kind: 'file',
      href: 'https://cdn.test/r.pdf',
      name: 'report.pdf',
      mime: 'application/pdf',
      size: 1258291,
      sizeLabel: '1.2 MB',
      badge: { label: 'PDF', tone: 'red' },
    })
  })

  it('names an attachment from its URL when the text is empty', () => {
    const link = resolveMarkdownLink({
      href: 'https://cdn.test/files/%EB%B3%B4%EA%B3%A0%EC%84%9C.hwp?v=1',
      title: 'cw-file:application/x-hwp:0',
      text: ' ',
    })
    expect(link).toMatchObject({ kind: 'file', name: '보고서.hwp', sizeLabel: '' })
  })

  it('keeps other links and marks external ones', () => {
    expect(resolveMarkdownLink({ href: 'https://a.test', title: 'T' })).toEqual({
      kind: 'link',
      href: 'https://a.test',
      title: 'T',
      external: true,
    })
    expect(resolveMarkdownLink({ href: '/docs', title: null })).toMatchObject({ external: false })
    expect(resolveMarkdownLink({ href: undefined, title: 'cw-file:a/b:1' })).toEqual({
      kind: 'link',
      href: undefined,
      title: undefined,
      external: false,
    })
    expect(isExternalHref('//cdn.test/x')).toBe(true)
    expect(isExternalHref('mailto:a@b.test')).toBe(false)
    expect(isExternalHref('#section')).toBe(false)
  })
})

describe('rehypeMarkdownFigures', () => {
  const text = (value: string): MarkdownTreeNode => ({ type: 'text', value })
  const img = (title?: string): MarkdownTreeNode => ({
    type: 'element',
    tagName: 'img',
    properties: { src: '/a.png', alt: '', title },
    children: [],
  })
  const p = (...children: MarkdownTreeNode[]): MarkdownTreeNode => ({
    type: 'element',
    tagName: 'p',
    properties: {},
    children,
  })

  it('lifts image-only paragraphs into figures and leaves inline images alone', () => {
    const tree: MarkdownTreeNode = {
      type: 'root',
      children: [p(img('One'), text('\n'), img()), p(text('see '), img('Inline'))],
    }
    rehypeMarkdownFigures()(tree)
    const [first, second, third] = tree.children ?? []
    expect(first).toMatchObject({
      tagName: 'figure',
      children: [{ tagName: 'img' }, { tagName: 'figcaption' }],
    })
    expect(markdownNodeText(first)).toBe('One')
    expect(first?.children?.[0]?.properties).not.toHaveProperty('title')
    expect(second).toMatchObject({ tagName: 'figure', children: [{ tagName: 'img' }] })
    expect(second?.children).toHaveLength(1)
    expect(third).toMatchObject({ tagName: 'p' })
  })
})

describe('MarkdownViewer', () => {
  it('renders core GFM markdown', () => {
    const host = view(
      <MarkdownViewer
        value={[
          '# Title',
          '## Section',
          '- one\n- two',
          '1. first',
          '- [ ] todo\n- [x] done',
          '| a | b |\n| - | - |\n| 1 | 2 |',
          '```ts\nconst a = 1\n```',
          '> quoted',
          'A [relative](/docs) and [external](https://example.com) link, ~~gone~~ and `code`.',
        ].join('\n\n')}
      />
    )
    const root = host.querySelector('[data-slot=markdown-viewer]')
    expect(root?.querySelector('h1')?.textContent).toBe('Title')
    expect(root?.querySelector('h2')?.textContent).toBe('Section')
    expect(root?.querySelectorAll('ul > li')).toHaveLength(4)
    expect(root?.querySelector('ol > li')?.textContent).toBe('first')

    const tasks = root?.querySelectorAll<HTMLInputElement>(
      '.contains-task-list input[type=checkbox]'
    )
    expect(Array.from(tasks ?? [], (input) => input.checked)).toEqual([false, true])
    expect(Array.from(tasks ?? [], (input) => input.disabled)).toEqual([true, true])

    const table = root?.querySelector('[data-slot=markdown-table] > table')
    expect(table?.querySelector('th')?.textContent).toBe('a')
    expect(table?.querySelector('td')?.textContent).toBe('1')

    expect(root?.querySelector('pre > code.language-ts')?.textContent).toBe('const a = 1\n')
    expect(root?.querySelector('pre span[class^=hljs]')).toBeNull()
    expect(root?.querySelector('blockquote')?.textContent?.trim()).toBe('quoted')
    expect(root?.querySelector('del')?.textContent).toBe('gone')

    const relative = root?.querySelector('a[href="/docs"]')
    expect(relative?.getAttribute('target')).toBeNull()
    const external = root?.querySelector('a[href="https://example.com"]')
    expect(external?.getAttribute('target')).toBe('_blank')
    expect(external?.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('renders convention images with size, srcset and a caption', () => {
    const host = view(
      <MarkdownViewer
        value={`![](${sized} "Sunset")\n\nInline ![icon](/icon.png) and ![](${sized} "Dawn") images.`}
      />
    )
    const figure = host.querySelector('figure')
    const img = figure?.querySelector('img')
    expect(img?.getAttribute('src')).toBe('https://cdn.test/photo.webp')
    expect(img?.getAttribute('width')).toBe('2048')
    expect(img?.getAttribute('height')).toBe('1365')
    expect(img?.getAttribute('srcset')).toBe(
      'https://cdn.test/photo-440.webp 440w, https://cdn.test/photo-880.webp 880w'
    )
    expect(img?.getAttribute('sizes')).toBe('(max-width: 719px) calc(100vw - 32px), 480px')
    expect(img?.getAttribute('style')).toContain('min(480px, 100%)')
    expect(img?.getAttribute('title')).toBeNull()
    expect(img?.getAttribute('loading')).toBe('lazy')
    expect(figure?.querySelector('figcaption')?.textContent).toBe('Sunset')
    expect(host.querySelector('p figure')).toBeNull()

    const [plain, sizedInline] = Array.from(host.querySelectorAll('p > img'))
    expect(plain?.getAttribute('src')).toBe('/icon.png')
    expect(plain?.getAttribute('alt')).toBe('icon')
    expect(plain?.hasAttribute('width')).toBe(false)
    // Inside running text there is no figure: the caption becomes a tooltip.
    expect(sizedInline?.getAttribute('width')).toBe('2048')
    expect(sizedInline?.getAttribute('title')).toBe('Dawn')
  })

  it('renders attachment links as file cards', () => {
    const title = buildFileTitle('application/pdf', 52133)
    const host = view(
      <MarkdownViewer value={`[report.pdf](https://cdn.test/report.pdf "${title}")`} />
    )
    const card = host.querySelector('a[data-slot=markdown-file]')
    expect(card?.getAttribute('href')).toBe('https://cdn.test/report.pdf')
    expect(card?.getAttribute('target')).toBe('_blank')
    expect(card?.getAttribute('rel')).toBe('noopener noreferrer')
    expect(card?.getAttribute('download')).toBe('report.pdf')
    expect(card?.getAttribute('title')).toBeNull()
    expect(card?.textContent).toContain('report.pdf')
    expect(card?.textContent).toContain('PDF · 50.9 KB')
    expect(card?.querySelector('svg')).not.toBeNull()
  })

  it('does not render raw HTML', () => {
    const host = view(
      <MarkdownViewer
        value={
          '<script>alert(1)</script>\n\n<b onclick="x()">bold</b> text\n\n<img src=x onerror=alert(1)>\n\n[js](javascript:alert(1))'
        }
      />
    )
    expect(host.querySelector('script')).toBeNull()
    expect(host.querySelector('b')).toBeNull()
    expect(host.querySelector('img')).toBeNull()
    expect(host.querySelector('[onclick], [onerror]')).toBeNull()
    // react-markdown's default: raw HTML stays visible as escaped text, never markup.
    expect(host.textContent).toContain('<script>alert(1)</script>')
    // Unsafe protocols are dropped by react-markdown's default URL transform.
    expect(host.querySelector('a')?.getAttribute('href') ?? '').not.toContain('javascript:')
  })

  it('lets callers replace tags while keeping the attachment convention', () => {
    function AppLink({ node, ...props }: React.ComponentProps<'a'> & { node?: unknown }) {
      return <a data-app-link="" {...props} />
    }
    function AppImage({ node, ...props }: React.ComponentProps<'img'> & { node?: unknown }) {
      return <img data-app-image="" {...props} />
    }
    const host = view(
      <MarkdownViewer
        className="custom"
        id="doc"
        value={[
          '[home](/)',
          `[a.zip](https://cdn.test/a.zip "${buildFileTitle('application/zip', 10)}")`,
          `![](${sized})`,
          '> note',
        ].join('\n\n')}
        components={{ a: AppLink, img: AppImage, blockquote: 'aside' }}
      />
    )
    const root = host.querySelector('#doc')
    expect(root?.className).toContain('custom')
    expect(root?.querySelector('a[data-app-link][href="/"]')?.textContent).toBe('home')
    expect(root?.querySelector('a[data-slot=markdown-file]')?.hasAttribute('data-app-link')).toBe(
      false
    )
    const img = root?.querySelector('img[data-app-image]')
    expect(img?.getAttribute('src')).toBe('https://cdn.test/photo.webp')
    expect(img?.getAttribute('width')).toBe('2048')
    expect(root?.querySelector('aside')?.textContent?.trim()).toBe('note')
    expect(root?.querySelector('blockquote')).toBeNull()
  })

  it('keeps images mounted across re-renders with the same caller components', () => {
    function AppImage({ node, ...props }: React.ComponentProps<'img'> & { node?: unknown }) {
      return <img {...props} />
    }
    const value = `![](${sized})`
    // A new components object each render, as inline props are; the wrapped renderer must stay the same type.
    const { container, rerender } = render(
      <MarkdownViewer value={value} components={{ img: AppImage }} />
    )
    const before = container.querySelector('img')
    rerender(<MarkdownViewer value={value} components={{ img: AppImage }} />)
    expect(container.querySelector('img')).toBe(before)
    cleanup()
  })

  it('highlights code only with a highlighter', () => {
    const value = '```js\nconst a = "x"\n```'
    expect(view(<MarkdownViewer value={value} />).querySelector('.hljs-keyword')).toBeNull()
    const host = view(<MarkdownViewer value={value} highlight={rehypeHighlight} />)
    expect(host.querySelector('code.hljs .hljs-keyword')?.textContent).toBe('const')
    expect(host.querySelector('code.hljs .hljs-string')?.textContent).toBe('"x"')
  })

  it('renders nothing for an empty value', () => {
    const host = view(<MarkdownViewer value={null} />)
    expect(host.querySelector('[data-slot=markdown-viewer]')?.childElementCount).toBe(0)
  })
})

describe('callouts and toggles', () => {
  it('renders a marked quote as a callout and leaves an escaped marker as a quote', () => {
    const host = view(
      <MarkdownViewer value={'> [!WARNING]\n> Careful **now**.\n\n> \\[!NOTE] plain quote'} />
    )
    const [callout, quote] = host.querySelectorAll('blockquote')
    expect(callout!.getAttribute('data-callout')).toBe('warning')
    expect(callout!.textContent!.trim()).toBe('Careful now.')
    expect(quote!.hasAttribute('data-callout')).toBe(false)
    expect(quote!.textContent!.trim()).toBe('[!NOTE] plain quote')
  })

  it('renders a details block as a real disclosure with its markdown inside', () => {
    const host = view(
      <MarkdownViewer
        value={
          '<details>\n<summary>Notes &amp; fixes</summary>\n\nHidden **content**\n\n- a\n\n</details>\n\nafter'
        }
      />
    )
    const details = host.querySelector('details')!
    expect(details.querySelector('summary')!.textContent).toBe('Notes & fixes')
    expect(details.querySelector('strong')!.textContent).toBe('content')
    expect(details.querySelectorAll('li')).toHaveLength(1)
    expect(host.textContent).not.toContain('<details>')
    expect(details.nextElementSibling!.textContent).toBe('after')
  })

  it('still shows other raw HTML as text', () => {
    const host = view(<MarkdownViewer value={'<details class="x">\n<summary>Styled</summary>'} />)
    expect(host.querySelector('details')).toBeNull()
    expect(host.textContent).toContain('<details class="x">')
  })
})
