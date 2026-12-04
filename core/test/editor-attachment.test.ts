import { describe, expect, it } from 'vitest'
import {
  buildFileTitle,
  buildImageFrag,
  buildSrcSet,
  fileBadge,
  formatBytes,
  markdownImageSizes,
  MARKDOWN_IMAGE_SIZES,
  normalizeImageUpload,
  parseFileTitle,
  parseImageFrag,
  validateAttachment,
} from '../src/editor'

describe('image markdown fragment', () => {
  it('keeps the legacy dimensions and fixed display width format', () => {
    expect(parseImageFrag('https://cdn.test/image.png#2048x1365w672')).toEqual({
      src: 'https://cdn.test/image.png',
      naturalWidth: 2048,
      naturalHeight: 1365,
      width: 672,
      renditions: [],
    })
  })

  it('round-trips responsive rendition URLs without changing the fallback src', () => {
    const src = 'https://cdn.test/fallback-880.webp'
    const renditions = [
      { url: 'https://cdn.test/image-440.webp?token=a,b', width: 440, height: 293 },
      { url: 'https://cdn.test/image-880.webp?token=c@d', width: 880, height: 587 },
    ]

    const serialized = buildImageFrag(src, 3000, 2000, 672, renditions)

    expect(serialized).toContain('#3000x2000w672;srcset=')
    expect(parseImageFrag(serialized)).toEqual({
      src,
      naturalWidth: 3000,
      naturalHeight: 2000,
      width: 672,
      renditions,
    })
  })

  it('ignores a damaged rendition while preserving valid metadata and src', () => {
    const parsed = parseImageFrag(
      'https://cdn.test/fallback.webp#1200x800;srcset=bad,880x587@https%3A%2F%2Fcdn.test%2F880.webp'
    )

    expect(parsed.src).toBe('https://cdn.test/fallback.webp')
    expect(parsed.naturalWidth).toBe(1200)
    expect(parsed.renditions).toEqual([
      { url: 'https://cdn.test/880.webp', width: 880, height: 587 },
    ])
  })

  it('leaves unrelated URL fragments untouched as the plain src fallback', () => {
    expect(parseImageFrag('https://cdn.test/image.svg#hero')).toEqual({
      src: 'https://cdn.test/image.svg#hero',
      naturalWidth: 0,
      naturalHeight: 0,
      width: 0,
      renditions: [],
    })
  })

  it('builds the srcset and sizes values the viewer renders', () => {
    const { renditions } = parseImageFrag(
      buildImageFrag('https://cdn.test/fallback-880.webp', 1600, 900, 672, [
        { url: 'https://cdn.test/image-440.webp', width: 440, height: 248 },
        { url: 'https://cdn.test/image-880.webp', width: 880, height: 495 },
      ])
    )

    expect(buildSrcSet(renditions)).toBe(
      'https://cdn.test/image-440.webp 440w, https://cdn.test/image-880.webp 880w'
    )
    expect(buildSrcSet(renditions.slice(0, 1))).toBeUndefined()
    expect(MARKDOWN_IMAGE_SIZES).toBe('(max-width: 719px) calc(100vw - 32px), 672px')
    expect(markdownImageSizes({ maxWidth: 800 })).toBe(
      '(max-width: 719px) calc(100vw - 32px), 800px'
    )
  })

  it('normalizes upload results, preferring the size read from the file', () => {
    expect(
      normalizeImageUpload('https://cdn.test/a.png#300x200', { width: 3000, height: 2000 })
    ).toEqual({
      src: 'https://cdn.test/a.png',
      naturalWidth: 3000,
      naturalHeight: 2000,
      renditions: [],
    })
    expect(
      normalizeImageUpload(
        { url: 'https://cdn.test/b.png', width: 40, height: 30, renditions: null },
        null
      )
    ).toEqual({
      src: 'https://cdn.test/b.png',
      naturalWidth: 40,
      naturalHeight: 30,
      renditions: [],
    })
  })
})

describe('file attachment links', () => {
  it('round-trips the title sentinel', () => {
    const title = buildFileTitle('application/pdf', 52133)
    expect(title).toBe('cw-file:application/pdf:52133')
    expect(parseFileTitle(title)).toEqual({ mime: 'application/pdf', size: 52133 })
    expect(parseFileTitle('a normal title')).toBeNull()
  })

  it('validates with overridable defaults', () => {
    expect(validateAttachment({ name: 'a.pdf', size: 10 })).toEqual({ ok: true })
    expect(validateAttachment({ name: 'a.exe', size: 10 })).toEqual({ ok: false, reason: 'type' })
    expect(validateAttachment({ name: 'a.pdf', size: 26 * 1024 * 1024 })).toEqual({
      ok: false,
      reason: 'size',
    })
    expect(
      validateAttachment({ name: 'a.exe', size: 10 }, { allowedExtensions: ['exe'], maxBytes: 100 })
    ).toEqual({
      ok: true,
    })
  })

  it('formats sizes and badges', () => {
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(fileBadge('report.PDF')).toEqual({ label: 'PDF', tone: 'red' })
    expect(fileBadge('archive.tar')).toEqual({ label: 'TAR', tone: 'neutral' })
  })
})
