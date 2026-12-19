/**
 * Inline SVG markup for the slash menu and the block node views. The slash menu sanitizes icons and sets them
 * as innerHTML, so these stay plain SVG strings.
 */

const stroke =
  'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'

export const imageIconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" ${stroke}><rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>`

export const paperclipIconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" ${stroke}><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>`

export const calloutIconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" ${stroke}><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>`

export const toggleIconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" ${stroke}><path d="m3 8 4 4-4 4"/><path d="M11 6h10"/><path d="M11 12h10"/><path d="M11 18h10"/></svg>`

export const downloadIconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" ${stroke}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>`

export const closeIconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" ${stroke}><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`

export const retryIconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" ${stroke}><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>`

/** A small element with a `data-slot`, the only styling hook the node views emit. */
export function slot<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  name: string
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  element.setAttribute('data-slot', name)
  return element
}

/** A button inside a node view. It handles its own click and keeps it away from the editor. */
export function blockButton(
  variant: 'icon' | 'text',
  { label, icon, onClick }: { label: string; icon: string; onClick: () => void }
): HTMLButtonElement {
  const button = slot('button', 'editor-block-button')
  button.type = 'button'
  button.setAttribute('data-variant', variant)
  if (variant === 'icon') {
    button.setAttribute('aria-label', label)
    button.title = label
    button.innerHTML = icon
  } else {
    button.innerHTML = icon
    const text = document.createElement('span')
    text.textContent = label
    button.append(text)
  }
  button.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    onClick()
  })
  return button
}

/** The message of an upload error, or the fallback when it has none. */
export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}
