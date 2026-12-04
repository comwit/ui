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
 * Give the returned ref to whichever element currently draws the thing. When another element takes over, it
 * starts at the box the old one was drawn at and springs to its own place and size; switching again
 * mid-flight continues from where it is. This is what Motion calls `layoutId`.
 *
 * Two elements can also hold the same id at once, with a hook each: a card in a list and the dialog it opens
 * into. The one attached last is shown and the other is hidden behind it; when it goes, the first comes back
 * from where the second was.
 *
 * Ids are global. Wrap a part of the tree in `LayoutScope` to give it ids of its own, so that two instances of
 * one component on a page do not send their elements to each other. See ./motion/shared.
 */

import * as React from 'react'

import { shareLayout, type SharedLayoutOptions } from './motion/shared'

const ScopeContext = React.createContext('')

/** Layout ids inside one scope are kept apart from the same ids anywhere else. Scopes nest. */
function LayoutScope({ children }: { children?: React.ReactNode }) {
  const scope = React.useContext(ScopeContext) + React.useId() + '/'
  return <ScopeContext.Provider value={scope}>{children}</ScopeContext.Provider>
}

function useLayoutId<T extends HTMLElement = HTMLElement>(
  id: string,
  options?: SharedLayoutOptions
): React.RefCallback<T> {
  const name = React.useContext(ScopeContext) + id
  const optionsRef = React.useRef(options)
  optionsRef.current = options
  const release = React.useRef<(() => void) | null>(null)
  // React detaches a ref before it removes the element, so the old box can still be read on the way out.
  return React.useCallback(
    (node: T | null) => {
      release.current?.()
      release.current = node ? shareLayout(node, name, optionsRef.current) : null
    },
    [name]
  )
}

export { LayoutScope, useLayoutId }
export type { SharedLayoutOptions }
