import type * as React from 'react'

// Both comparisons rely on keys, never on length alone: a longer list may hold new messages, an earlier
// page of history, or both at once.

/**
 * Rows inserted before the first anchor both lists share. Only messages should be anchors: a day divider
 * keeps its key and its place at the top when earlier messages of the same day arrive below it.
 */
export function countPrepended(
  previous: readonly React.Key[],
  next: readonly React.Key[],
  isAnchor: (index: number) => boolean
) {
  let positions: Map<React.Key, number> | undefined
  for (let index = 0; index < previous.length; index++) {
    if (!isAnchor(index)) continue
    if (next[index] === previous[index]) return 0
    positions ??= new Map(next.map((key, position) => [key, position]))
    const position = positions.get(previous[index])
    if (position !== undefined) return Math.max(0, position - index)
  }
  return 0
}

/**
 * Rows added after the last row both lists share, less the rows they replaced, so confirming an
 * optimistic message under a new key adds nothing.
 */
export function countAppended(previous: readonly React.Key[], next: readonly React.Key[]) {
  if (previous.length > 0 && previous[previous.length - 1] === next[next.length - 1]) return 0
  const positions = new Map(next.map((key, position) => [key, position]))
  let index = previous.length - 1
  while (index >= 0 && !positions.has(previous[index])) index--
  const position = index < 0 ? -1 : positions.get(previous[index])!
  return Math.max(0, next.length - position - (previous.length - index))
}
