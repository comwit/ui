/**
 * Callout convention, shared by every editor and the viewer.
 *
 * A callout is a blockquote whose first line is a marker, the form GitHub renders as an alert:
 *
 *     > [!NOTE]
 *     > Text of the callout.
 *
 * Other markdown renderers show an ordinary quote that starts with the marker, so nothing is lost. A quote
 * whose text merely starts with "[!NOTE]" is written with the bracket escaped (`\[!NOTE]`) and stays a quote.
 */

export const CALLOUT_KINDS = ['note', 'tip', 'important', 'warning', 'caution'] as const
export type CalloutKind = (typeof CALLOUT_KINDS)[number]

const MARKER_RE = /^\[!(note|tip|important|warning|caution)\][ \t]*(?:\r?\n|$)/i

export function isCalloutKind(value: unknown): value is CalloutKind {
  return typeof value === 'string' && (CALLOUT_KINDS as readonly string[]).includes(value)
}

/** The marker line of a kind, e.g. `[!NOTE]`. */
export function calloutMarker(kind: CalloutKind): string {
  return `[!${kind.toUpperCase()}]`
}

/**
 * Reads a marker at the start of a quote's text. `length` covers the marker and the line break after it, so
 * `text.slice(length)` is the text of the callout.
 */
export function parseCalloutMarker(text: string): { kind: CalloutKind; length: number } | null {
  const match = MARKER_RE.exec(text)
  if (!match) return null
  return { kind: match[1]!.toLowerCase() as CalloutKind, length: match[0].length }
}

/** The kind after `kind`, wrapping around: what a click on the callout icon switches to. */
export function nextCalloutKind(kind: CalloutKind): CalloutKind {
  return CALLOUT_KINDS[(CALLOUT_KINDS.indexOf(kind) + 1) % CALLOUT_KINDS.length]!
}

/**
 * Puts the marker in front of a serialized blockquote (`> …` lines). The marker shares the first paragraph;
 * when the callout starts with another block (a list, code) it stands on its own line.
 */
export function prefixCalloutMarker(
  kind: CalloutKind,
  quote: string,
  startsWithParagraph: boolean
): string {
  const marker = `> ${calloutMarker(kind)}`
  // An empty first paragraph (also written as a `<br />` placeholder) gives way to the marker line.
  const body = quote.replace(/^>[ \t]*(?:<br \/>)?[ \t]*(?:\n|$)/, '')
  if (!body.trim()) return marker
  return startsWithParagraph ? `${marker}\n${body}` : `${marker}\n>\n${body}`
}

/** Width and height of the icon corner of a rendered callout, in px. A press there switches the kind. */
const ICON_ZONE = 40

/** The callout element when a pointer event landed on its icon (drawn as the element's own pseudo-element). */
export function calloutIconTarget(event: MouseEvent): HTMLElement | null {
  const target = event.target
  if (!(target instanceof HTMLElement) || !target.matches('blockquote[data-callout]')) return null
  const rect = target.getBoundingClientRect()
  const inside =
    event.clientX - rect.left <= ICON_ZONE && event.clientY - rect.top <= ICON_ZONE
  return inside ? target : null
}

/** A callout marker typed at the start of a quote, followed by a space: `[!note] `. */
export const CALLOUT_INPUT_RE = /^\[!(note|tip|important|warning|caution)\]\s$/i
