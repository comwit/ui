# @comwit/ui

**Comwit's headless UI primitives** own behavior and accessibility without visual styles. The engine provides primitives whose structure and behavior we can maintain and extend directly. For styled, editable component source, use [`@comwit/ui-templates`](https://www.npmjs.com/package/@comwit/ui-templates).

```bash
npm i @comwit/ui
# Peer dependencies: react, react-dom
```

## Icons (`@comwit/ui/icons`)

Comwit's 143 original icons ship as subpaths of the same package. No separate installation is needed, and unused icons are tree-shaken out.

```tsx
import { SearchIcon, CheckIcon } from '@comwit/ui/icons' // Static SVG; works in Server Components.
import { AnimatedBellIcon } from '@comwit/ui/icons/animated' // Spring motion; preserves its 'use client' boundary.
import { iconCatalog } from '@comwit/ui/icons/catalog' // Gallery metadata and complete drawings.
```

Icons accept `size` (default 24), `color` (`currentColor`), `strokeWidth` (default 1.65), `title`, and SVG attributes. Motion props (`animateOn`, `replayKey`), design rules, and contribution instructions are in [src/icons/README.md](src/icons/README.md). Browse the [icon gallery](https://library.comwit.io/ui/icons).

## Motion (`Presence` and `@comwit/ui/motion`)

`Presence` adds enter, exit and layout transitions to your own content without an animation library. Wrap the children that come and go and describe how they do it:

```tsx
import { Presence } from '@comwit/ui'
import { fade, fly } from '@comwit/ui/motion'

;<ul className="relative grid grid-cols-3 gap-3">
  <Presence in={fly({ y: 12 })} out={fade()} layout>
    {items.map((item) => (
      <Card key={item.id} item={item} />
    ))}
  </Presence>
</ul>
```

- A child that appears plays `in`. A removed child stays mounted, with its state, until `out` has played. If its key returns before it has gone (an undo, a filter switched back), the exit turns around from where it is, and what was typed or scrolled inside it is still there.
- With `layout`, the remaining children spring to their new places: a grid closing a gap, a reordered list, a flex container switching between row and column. The container springs to its new size, so what follows it does not jump. `layout="size"` also scales the children from their old size.
- `Presence` renders a `display: contents` wrapper, so it does not take part in layout. `asChild` makes your own element the host.
- `mode="wait"` holds new children back until the leaving ones have gone, `stagger` spaces out children that appear together, `initial` plays `in` on first render, `layoutPhysics` sets what moves the children that stay (a spring by default), `reducedMotion` overrides `prefers-reduced-motion`, and `onExitComplete` fires when the last exit has finished. `useIsPresent()` tells a child that it is on its way out.
- `useLayoutId(id)` moves one thing between elements in different places: the underline under the active tab, or a card and the panel it opens into. `LayoutScope` keeps the ids of one part of the tree to itself.

`@comwit/ui/motion` is the engine underneath, with no React and no dependencies: the physics (`spring()`, `doubleSpring()`, `inertia()`, or an integrator of your own), Web Animations playback, the `fade`, `fly`, `scale`, `blur` and `collapse` transitions, FLIP layout animation, and `createMotionGroup` for use outside React. See [src/motion/README.md](src/motion/README.md).

## Markdown editors (`@comwit/ui/editor/*`)

Every editor reads and writes a markdown string. The engines are optional peer dependencies, loaded only by their own subpath, so the main entry never pulls an editor in:

- `@comwit/ui/editor`: engine-free pieces. `EditorCommonProps`/`EditorHandle`, `useEditorPersistence` (real-input tracking, debounced `onSave` with retries or manual saves with `autosave: false`, serialized saves, three-way merge of what the server stored, flush on hide/unmount, leave warning, localStorage drafts), `mergeConcurrentText`, and the markdown conventions: image size fragments (`![](url#WxH;srcset=… "caption")`, `parseImageFrag`/`buildImageFrag`), file links (`[name](url "cw-file:<mime>:<size>")`), callouts (`> [!NOTE]`, `parseCalloutMarker`) and toggles (`<details>` with a plain-text `<summary>`, `parseToggleOpen`/`buildToggleOpen`).
- `@comwit/ui/editor/tiptap`: `useTiptapMarkdownEditor` on [Tiptap](https://tiptap.dev) with `@tiptap/markdown`, plus the `Callout` and `Toggle` nodes with `toggleCallout(editor)` and `insertToggle(editor)` (install the `@tiptap/*` peers).
- `@comwit/ui/editor/block`: `useBlockEditor` on [Milkdown](https://milkdown.dev) Crepe: slash menu, block handle, callouts, toggles, image and file blocks with upload states, `@` mentions (install `@milkdown/crepe`, `@milkdown/kit`, `@codemirror/language` and `@lezer/highlight`).
- `@comwit/ui/markdown`: engine-free helpers the viewer pairs with [react-markdown](https://github.com/remarkjs/react-markdown) to render stored markdown: image sizes and captions, attachment links, figures, and `remarkMarkdownBlocks` for callouts and toggles. Usable in server components.

Styled `ToolbarEditor`, `MarkdownEditor`, `BlockEditor` and `MarkdownViewer` live in `@comwit/ui-templates`.

## Design

- **The main barrel is the public entry point** (`@comwit/ui`). Primitives use namespace exports to avoid name collisions.
  ```tsx
  import { Dialog, Select, TextField, Button } from '@comwit/ui'
  // <Dialog.Root> · <Select.Trigger> · <TextField.Root> · <Button>
  ```
- **Engine selection:** overlay, disclosure, and form-control behavior uses in-house ports of Radix Primitives. Accessibility wiring uses React Aria; `text-field` and `autocomplete` use `react-aria`/`react-stately` rather than reinventing ARIA.
- **Custom headless primitives:** `Button` (press/ripple/asChild), `Input`/`Textarea` (IME-safe), `TextField` (compound field), and `Autocomplete` (combobox).
- **App shells, gestures, and chat:** behavior lives here and visuals in templates. `AppBar.Root` exposes flow/pinned/reveal through `data-state`; `BottomNav.Root/Item/Indicator` handles selection, compact mode, expansion, and the liquid marker, whose motion is baked into `translate` and `scale` keyframes that keep playing while a route change holds the main thread (`pose` on the Indicator draws it differently). `PullToRefresh.Root/Scroller/Indicator` exposes pull gestures through `--ptr-pull` and `data-state`. `AppShell.Root/Scroller/Indicator` combines one `<main>` scroller, scroll intent, and pull-to-refresh with required structural inline styles. `NavDepthProvider`/`useBackNavigation` goes back with in-app history or replaces with a parent route after direct entry. `Chat.Root/List/ScrollToBottom/Message/MessageContent/Bubble/Composer/ComposerInput/ComposerSubmit/ComposerStop` provides react-virtuoso virtualization, messenger/assistant scroll rules, a kept reading position while earlier messages load, Enter/IME handling, and automatic height. `Chat.useChatListState` reads `atBottom` and `unread` anywhere inside Root.
- **Directly exported hooks:** `ScrollChromeProvider`/`useScrollChrome` shares scroll intent between app bars and bottom navigation; `useMobile`/`useMobileDevice` detects mobile presentation/devices; `useGlassLens` traces a slab of glass at an element's size and returns its displacement map (Chromium) and reflections (every browser); `useGlassMotion` makes a pressable element swell and lean toward the finger, played on the parts marked `data-glass-motion` as compositor keyframes; `usePresenceAnimation` animates overlay entry/exit with the Web Animations API, retains closing parts until completion, and preserves motion when reversing. `Presence` does the same for your own lists, grids and conditional content.
- **Radix-based primitives:** accordion, avatar, collapsible, dialog, dropdown-menu, popover, select, tabs, checkbox, radio-group, and switch.

## Styling boundaries

The core has no Tailwind or design-token contract. Interaction class constants (`focusRing`, `pressable`, `disabledStyle`) live in `@comwit/ui-templates/lib/interaction`. Ripple hooks own positioning, size, and cleanup timing; the consumer supplies color, shape, and animation through `itemClassName`. Structural inline styles needed for scrolling and positioning remain with the behavior they support.

The consumer owns colors and theme values. The standard token contract lives in `@comwit/ui-templates` at `styles/globals.css`.

## Roadmap

- [x] Replace external Radix re-exports with in-house primitive implementations.
- [ ] Add individual primitive subpath exports.
