import DiffMatchPatch from 'diff-match-patch'

export interface TextMergeResult {
  text: string
  /**
   * How the result was produced: one side unchanged (`local`/`remote`), the local edits replayed on top of
   * the remote text (`patch`), or the local text kept because the edits overlapped too much (`local-wins`).
   */
  strategy: 'local' | 'remote' | 'patch' | 'local-wins'
}

/**
 * Three-way text merge. Replays the edits that turned `base` into `local` on top of `remote`, so edits in
 * different places survive from both sides; when they overlap completely the latest local text wins.
 */
export function mergeConcurrentText(base: string, local: string, remote: string): TextMergeResult {
  if (local === remote) return { text: local, strategy: 'local' }
  if (local === base) return { text: remote, strategy: 'remote' }
  if (remote === base) return { text: local, strategy: 'local' }
  const dmp = new DiffMatchPatch()
  dmp.Match_Distance = Math.max(1_000, remote.length)
  dmp.Match_Threshold = 0.45
  dmp.Patch_DeleteThreshold = 0.45
  const diffs = dmp.diff_main(base, local)
  dmp.diff_cleanupSemantic(diffs)
  // When the remote text already contains every local insertion and none of the deleted text (an earlier
  // request reached the server but its response was lost), do not apply the local edits twice.
  const deletedSegments = diffs
    .filter(([operation]) => operation === DiffMatchPatch.DIFF_DELETE)
    .map(([, text]) => text)
  if (isSubsequence(local, remote) && deletedSegments.every((text) => !remote.includes(text))) {
    return { text: remote, strategy: 'remote' }
  }

  const patches = dmp.patch_make(diffs)
  const [merged, applied] = dmp.patch_apply(patches, remote)

  if (applied.every(Boolean)) return { text: merged, strategy: 'patch' }
  return { text: local, strategy: 'local-wins' }
}

function isSubsequence(needle: string, haystack: string): boolean {
  if (needle.length > haystack.length) return false
  let index = 0
  for (const char of haystack) {
    if (char === needle[index]) index += 1
    if (index === needle.length) return true
  }
  return needle.length === 0
}
