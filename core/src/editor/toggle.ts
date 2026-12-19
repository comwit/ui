/**
 * Toggle convention, shared by every editor and the viewer.
 *
 * A toggle is an HTML disclosure with a plain-text summary and markdown inside:
 *
 *     <details>
 *     <summary>Title</summary>
 *
 *     Hidden **markdown**.
 *
 *     </details>
 *
 * GitHub and most renderers that allow HTML show a collapsible section. Whether a toggle is open is not
 * stored: it opens closed for the reader. A `<details>` written any other way (attributes, markup inside the
 * summary, no blank line before the content) is left alone as raw HTML.
 */

const OPEN_RE = /^<details(?:\s+open(?:=(?:""|''|"open"|'open'))?)?\s*>\s*<summary>([^<]*)<\/summary>\s*$/i
const CLOSE_RE = /^<\/details\s*>\s*$/i

export const TOGGLE_CLOSE = '</details>'

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
}

function decode(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity)
}

function encode(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** The summary of an opening block (`<details>` + `<summary>…</summary>`), or null when it is not one. */
export function parseToggleOpen(html: string): { summary: string } | null {
  const match = OPEN_RE.exec(html.trim())
  if (!match) return null
  return { summary: decode(match[1]!.replace(/\s+/g, ' ').trim()) }
}

export function isToggleClose(html: string): boolean {
  return CLOSE_RE.test(html.trim())
}

/** The opening block for a summary. Line breaks in the summary become spaces. */
export function buildToggleOpen(summary: string): string {
  return `<details>\n<summary>${encode(summary.replace(/\s+/g, ' ').trim())}</summary>`
}

const CHEVRON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9 5.5v13a1 1 0 0 0 1.6.8l8.2-6.5a1 1 0 0 0 0-1.6l-8.2-6.5A1 1 0 0 0 9 5.5Z"/></svg>'

/**
 * The open/close button an editor draws in front of a toggle's summary. Styling hook:
 * `data-slot="editor-toggle-button"`; `aria-expanded` follows the toggle.
 */
export function createToggleButton(label: string, open: boolean, onToggle: () => void): HTMLElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.setAttribute('data-slot', 'editor-toggle-button')
  button.setAttribute('aria-label', label)
  button.setAttribute('aria-expanded', String(open))
  button.contentEditable = 'false'
  button.innerHTML = CHEVRON
  // Keep the caret where it is: the press must not move the selection into the widget.
  button.addEventListener('mousedown', (event) => {
    event.preventDefault()
    event.stopPropagation()
    onToggle()
  })
  // Keyboard and assistive technology activate without a mousedown.
  button.addEventListener('click', (event) => {
    event.preventDefault()
    if (event.detail === 0) onToggle()
  })
  return button
}
