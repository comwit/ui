/** An `@` mention candidate. Choosing it inserts `[@label](href "description")`. */
export interface MentionOption {
  /** Unique key for list rendering. */
  key: string
  label: string
  href: string
  /** Second line in the menu; also the link title. */
  description?: string | null
  /** Free-form category (person, document, task…) for the template's icon and fallback line. */
  kind?: string
}

/** An open `@query` before the caret: `from` is the `@`, `to` the caret (offsets in the given text). */
export interface MentionMatch {
  from: number
  to: number
  query: string
}

/**
 * The open `@query` right before the cursor. It starts after the line start, whitespace or an opening bracket
 * and closes at whitespace or a second `@`.
 */
export function findMentionMatch(value: string, cursor: number): MentionMatch | null {
  const beforeCursor = value.slice(0, cursor)
  const match = /(?:^|[\s([{])@([^@\s]{0,80})$/.exec(beforeCursor)
  if (!match) return null
  const at = beforeCursor.lastIndexOf('@')
  if (at < 0) return null
  return { from: at, to: cursor, query: match[1] ?? '' }
}

/** Label prefix matches first, then label and description substring matches, in input order. */
export function filterMentionOptions<T extends MentionOption>(
  options: readonly T[],
  query: string,
  limit = 8
): T[] {
  const normalized = query.trim().toLocaleLowerCase()
  if (!normalized) return options.slice(0, limit)

  return options
    .map((option, index) => {
      const label = option.label.toLocaleLowerCase()
      const description = option.description?.toLocaleLowerCase() ?? ''
      const matches = label.includes(normalized) || description.includes(normalized)
      const score = label.startsWith(normalized) ? 0 : label.includes(normalized) ? 1 : 2
      return { option, index, matches, score }
    })
    .filter((item) => item.matches)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .slice(0, limit)
    .map((item) => item.option)
}
