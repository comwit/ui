import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'

// Light syntax colors for code blocks, on the kit's status foregrounds so a retheme reaches them. The same
// token mapping colors code in the markdown viewer. Fallbacks keep the GitHub light palette for pages
// without the kit tokens.
const color = (token: string, fallback: string) => `var(--${token}, ${fallback})`

const comment = color('muted-foreground', '#6e7781')
const keyword = color('destructive-surface-foreground', '#cf222e')
const string = color('success-surface-foreground', '#0a3069')
const literal = color('info-surface-foreground', '#0550ae')
const type = color('warning-surface-foreground', '#953800')
const punctuation = color('soft-foreground', '#57606a')

const kitLight = HighlightStyle.define([
  {
    tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
    color: comment,
    fontStyle: 'italic',
  },
  { tag: [t.keyword, t.modifier, t.controlKeyword, t.operator], color: keyword },
  { tag: [t.string, t.special(t.string), t.regexp, t.escape, t.attributeValue], color: string },
  { tag: [t.number, t.bool, t.atom, t.null, t.literal, t.attributeName], color: literal },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: type },
  { tag: [t.typeName, t.className, t.namespace, t.definition(t.variableName)], color: type },
  { tag: t.tagName, color: keyword },
  { tag: t.propertyName, color: literal },
  { tag: t.variableName, color: color('foreground', '#24292f') },
  { tag: [t.punctuation, t.separator, t.bracket], color: punctuation },
  { tag: t.meta, color: comment },
  {
    tag: t.invalid,
    color: keyword,
    backgroundColor: color('destructive-surface', '#ffebe9'),
  },
  { tag: t.heading, color: literal, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.url], color: literal, textDecoration: 'underline' },
])

/** Code block highlighting on a light page. A dark page keeps the engine's own dark theme. */
export const lightCodeTheme = syntaxHighlighting(kitLight)
