// Type-checked against the built package (`dist`) the way a `moduleResolution: "nodenext"` consumer
// resolves it. Before the declarations named their files, the `export *` members below were missing
// and everything else resolved to `any`, so each `@ts-expect-error` here would have been unused.
import { Button, createSlot, Dialog } from '@comwit/ui'
import { Icon, SearchIcon } from '@comwit/ui/icons'
import { AnimatedSearchIcon } from '@comwit/ui/icons/animated'
import { iconCatalog } from '@comwit/ui/icons/catalog'
import { parseImageFrag, useEditorPersistence, type EditorHandle } from '@comwit/ui/editor'
import { useTiptapMarkdownEditor } from '@comwit/ui/editor/tiptap'
import { useBlockEditor } from '@comwit/ui/editor/block'
import {
  rehypeMarkdownFigures,
  resolveMarkdownImage,
  resolveMarkdownLink,
} from '@comwit/ui/markdown'

export const exported = [
  Button,
  createSlot,
  AnimatedSearchIcon,
  iconCatalog,
  useEditorPersistence,
  useTiptapMarkdownEditor,
  useBlockEditor,
  rehypeMarkdownFigures,
  resolveMarkdownLink,
]

// @ts-expect-error the fragment parser returns an object
export const fragIsTyped: string = parseImageFrag('https://cdn.test/a.png#10x10')
// @ts-expect-error the block editor needs its labels
export const blockLabelsAreRequired = () => useBlockEditor({})
// @ts-expect-error the resolved image is an object
export const markdownImageIsTyped: string = resolveMarkdownImage({ src: 'https://cdn.test/a.png' })
// @ts-expect-error the handle has no setContent
export const handleIsTyped = (handle: EditorHandle) => handle.setContent('')

// @ts-expect-error a namespace is not a symbol
export const namespaceIsTyped: symbol = Dialog
// @ts-expect-error a component is not a symbol
export const componentIsTyped: symbol = Icon
// @ts-expect-error unknown icon prop
export const propsAreTyped = SearchIcon({ notAnIconProp: 123 })
