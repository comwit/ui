'use client'

/**
 * comwit-ui — useLayoutId: one thing drawn in different places.
 *
 *   const underline = useLayoutId('tabs-underline')
 *
 *   {tabs.map((tab) => (
 *     <button key={tab} onClick={() => setActive(tab)}>
 *       {tab}
 *       {tab === active && <span ref={underline} className="underline" />}
 *     </button>
 *   ))}
 *
 * Give the returned ref to whichever element currently draws the thing. When it moves to another element, the
 * new one starts at the box the old one was drawn at and springs to its own place and size. This is what
 * Motion calls `layoutId`; the elements can be anywhere in the document. Switching again mid-flight
 * continues from where the element is. See ./motion/shared.
 */

import * as React from 'react'

import { shareLayout, type SharedLayoutOptions } from './motion/shared'

function useLayoutId<T extends HTMLElement = HTMLElement>(
  id: string,
  options?: SharedLayoutOptions
): React.RefCallback<T> {
  const optionsRef = React.useRef(options)
  optionsRef.current = options
  const release = React.useRef<(() => void) | null>(null)
  // React detaches a ref before it removes the element, so the old box can still be read on the way out.
  return React.useCallback(
    (node: T | null) => {
      release.current?.()
      release.current = node ? shareLayout(node, id, optionsRef.current) : null
    },
    [id]
  )
}

export { useLayoutId }
export type { SharedLayoutOptions }
