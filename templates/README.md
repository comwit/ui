# @comwit/ui-templates

**Comwit UI's visual layer:** components that apply Tailwind tokens and `cva` variants to the [`@comwit/ui`](https://www.npmjs.com/package/@comwit/ui) headless engine.

The distribution approach is inspired by shadcn: bring component source into your project to **own and customize it**. Installation uses Comwit's own [`comwit-ui`](../cli) CLI, with no dependency on shadcn tooling.

This is a curated kit. Each role uses a suitable library: ssgoi for page transitions, sonner for toasts, overlay-kit for popups, Tiptap and Milkdown for markdown editing, react-markdown for rendering markdown, TanStack Table for tables, react-day-picker for calendars, react-hook-form for forms, and react-virtuoso for chat virtualization. Neutral component names and shared tokens wrap these engines. Engines install as npm dependencies; wrappers become your code. Documentation cards link to each underlying library with “Built on …”.

## Installation

```bash
npx comwit-ui@latest init          # comwit.json, token wiring, and base dependencies.
npx comwit-ui@latest add button    # Component, registry dependencies, and npm dependencies.
```

- **Visual components (.tsx):** copied to your `components/ui/` with imports rewritten to your aliases. Edit them freely.
- **`@comwit/ui`:** installed from npm for behavior, accessibility, IME, focus, calendar/time, and editor logic (markdown editors import their engine from `@comwit/ui/editor/*` subpaths).
- **Token contract:** `init` writes `comwit-tokens.css` and imports it into global CSS. Defaults to Comwit blue and Pretendard. Rebrand through `--brand` values; adjust corners, borders, shadows, and motion through L0 controls such as `--radius-scale`, `--border-width`, `--elevation-*`, and `--duration-*`. Dark mode uses one `.dark` class. No preset themes: consumers override tokens without editing components. See the [UI token contract](../README.md#token-contract-theming-and-customization).

See the [CLI README](../cli/README.md) for commands, flags, `comwit.json`, and installation behavior.

## Providers

`popup.confirm/alert/sheet` uses [overlay-kit](https://overlay-kit.slash.page/). Toasts use [sonner](https://sonner.emilkowal.ski/) with our glass `<Toast>`. Call `toast()` from the installed `toast.tsx`; importing Sonner's toast directly displays its default skin. Mount these once at the app root:

```tsx
'use client'
import { OverlayProvider } from 'overlay-kit'
import { Toaster } from '@/components/ui/toast' // Install the toast component too.

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <OverlayProvider>
      {children}
      <Toaster />
    </OverlayProvider>
  )
}
```

## Page transitions

`page-transition` adds native app-style drill, sheet, and slide motion without replacing the router. The engine is [`@ssgoi/react`](https://ssgoi.dev) (`^8.0.0`), wrapped in neutral names: `PageTransition` (provider), `AppScreen` and `AppGroupLayout` (the page and group boundaries), `routeFramework` (how the engine reads your router), and `PageBoundary` (a keyed boundary for router-less demos).

`comwit-ui add page-transition` (and `add app-shell`) detects the router in `package.json` and installs a `route-boundary.tsx` variant that exports `routeFramework`: Next.js App Router, React Router, TanStack Router, or generic (`RoutePathProvider` supplies the path). Use `--router <name>` to override. Variant source lives in `src/routers/route-boundary.<variant>.tsx`. `AppShell` passes `routeFramework` to `PageTransition` for you.

### Where boundaries go

- **The root (app) layout holds only the provider** (`AppShell`, or `PageTransition` with `framework={routeFramework}`). It renders no boundary.
- **Every route-group layout renders `AppGroupLayout`** around its content, with persistent chrome such as the bottom tab bar **inside** it. `TabShell` is exactly that: `AppGroupLayout` plus the tab bar. Chrome that belongs above the tab pages only, such as an install banner, goes in `TabShell top`: it stays through tab → tab and leaves with the group. `AppShell top` is for content that stays on every route, outside every transition.
- **Every page renders `AppScreen`** (or `DetailScreen`) as its top-most element, with no wrapper element above it. Suspense and fragments are fine. `bar="tab" | "back" | "sheet"` picks the app bar, and `bar="floating"` leaves only a glass back button over a full-bleed hero (it stays inside the screen: `FloatingBackButton` is a sticky anchor, not `position: fixed`); omit `bar` for screens that own their top edge and only need the boundary (no app bar, no safe-area spacing).
- **Intercepted `@modal` pages are not wrapped.** Keep the `{modal}` slot outside the group boundary, as a sibling; it animates by itself.

```text
app/
  (app)/layout.tsx                    # <AppShell tabs={APP_TABS}>{children}</AppShell>, no boundary
  (app)/(tabs)/layout.tsx             # <><TabShell>{children}</TabShell>{modal}</>
  (app)/(tabs)/page.tsx               # <AppScreen bar="tab" title="Home">…</AppScreen>
  (app)/(tabs)/search/page.tsx        # <AppScreen bar="tab" title="Search">…</AppScreen>
  (app)/(tabs)/@modal/(.)posts/[id]/page.tsx  # not wrapped
  (app)/(detail)/layout.tsx           # <AppGroupLayout>{children}</AppGroupLayout>
  (app)/(detail)/posts/[id]/page.tsx  # <DetailScreen fallback="/">…</DetailScreen>
```

```tsx
// app/(app)/(detail)/layout.tsx
import { AppGroupLayout } from '@/components/ui/app-group-layout'

export default function DetailLayout({ children }: { children: React.ReactNode }) {
  return <AppGroupLayout>{children}</AppGroupLayout>
}

// app/(app)/(detail)/posts/[id]/page.tsx
import { DetailScreen } from '@/components/ui/app-screen'

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return (
    <DetailScreen fallback="/">
      <Post id={id} />
    </DetailScreen>
  )
}
```

Tab → tab swaps only the page while the group and its tab bar stay. Tab → detail moves the whole tab group, tab bar included. Detail → detail swaps the page. Back reveals the route the user left, with its state.

**Why unkeyed boundaries:** with `cacheComponents`, Next.js keeps visited routes alive in React `<Activity>` instead of unmounting them, so Back restores their state. A keyed boundary (the old `RouteBoundary` with `routeKey`/`resolve`) forces a remount on every navigation and throws that state away. `AppScreen` and `AppGroupLayout` are SSGOI's `SsgoiPageBoundary`, which is never keyed: React hiding the route (`display: none !important` on its top-most host element) is the OUT, showing it again is the IN. That is why the boundary has to be the top-most element of the page or layout. Its id is the `pathname`, updated only while it is visible. Routers that unmount routes (React Router, TanStack Router, the generic shell) work the same way: give each route its own page component, or key `AppScreen` by path when one component renders several paths.

Everything needs a `framework` on the provider: a page boundary throws without one. `RouteBoundary` (from `route-boundary.tsx`) is the same unkeyed boundary with page defaults, for custom screens that don't use `AppScreen`. Don't mix keyed `PageBoundary` and unkeyed boundaries in the same region.

Without a router, `PageBoundary` is one DOM element whose key changes (`PageBoundary path=…`). When React unmounts the old page, the engine retains that node, places it absolutely above the new page, and animates both. This works with `useState` alone, as in the documentation phone demos:

```tsx
<PageTransition
  config={{ transitions: [{ on: '/posts/**', except: '/posts', transition: drill() }] }}
>
  <PageBoundary path={path}>{page}</PageBoundary>
</PageTransition>
```

Keep the app bar inside the page boundary so it moves with the page; `AppScreen` does this. If other chrome appears above a boundary, wrap it in a `relative` parent: exiting pages align to the nearest positioned ancestor's top edge. For `hero()`, add matching `data-hero-exit-key` / `data-hero-enter-key` and `data-hero-radius` to shared elements.

Rules (`on/except`, `from/to`, `ordered`), preset options, scroll restoration, and troubleshooting follow the [engine documentation](https://ssgoi.dev/docs). Configuration is the same; wrapper component names differ.

### Upgrading to 0.8.0

- **`AppScreen` without `bar` no longer renders a tab bar — add `bar="tab"`.** `bar` is optional: omitted means no app bar and no safe-area spacing (the boundary only). `bar="none"` and `bar={false}` are gone; omit `bar` instead. `DetailScreen` is unchanged (`variant="back" | "sheet"`).
- Pages render `AppScreen`/`DetailScreen` and route-group layouts render `AppGroupLayout` (or `TabShell`). `AppShell` no longer creates a boundary, and both need the `framework` that `AppShell` (or `PageTransition framework={routeFramework}`) provides.
- Removed: `resolveAppBoundary`, `AppBoundaryName`, `segmentsToPath`, `RouteLocation`, and the `resolve`/`routeKey`/`path` props of the router `RouteBoundary` (now an unkeyed boundary).
- Requires `@ssgoi/react` `^7.5.0` (`SsgoiPageBoundary` ships in 7.5.0).

### Upgrading to SSGOI 8

The templates require `@ssgoi/react` `^8.0.0`. The shell already used the 8.0 interface (`framework` on the provider, `SsgoiPageBoundary`), so an installed copy changes in one place: in `page-transition.tsx`, `appTransitions` calls `axis({ type: 'x', variant: 'snappy' })` where it had `feel: 'snappy'`. In your own rules, follow the [SSGOI 8 migration guide](https://ssgoi.dev/docs/migration-v8): `drill({ type: 'slide' })` for `crossfade`, `sheet({ type: 'scale' })` for `background-scale`, `zoom({ variant: 'fade' })` for `fade: true`, `'/**'` for a bare `'*'`, `data-hero-exit-key` and `data-hero-enter-key` for `data-hero-key`, and `preserveScroll` as `'never'`, `'history'` or `'always'`. Browser Back and Forward now restore scroll in more places; a link still opens a page at the top.

### Upgrading to 0.11.0

- **`TabShell top`** renders content above the tab pages inside the tab group, so it moves with the group. Move a tab-only install banner from `AppShell top` to `TabShell top` and drop its pathname check; `AppShell top` is unchanged for content that stays on every route.
- **`FloatingBackButton` is a sticky anchor**, no longer `position: fixed`, so it stays inside the app column and moves with its page. Render it first in the screen, before the hero, or use `AppScreen bar="floating"` / `DetailScreen variant="floating"`. An installed copy changes in `app-bar.tsx` and `app-screen.tsx`.

### Upgrading to 0.16.0

- **`editor` is replaced by three markdown editors and a viewer.** `Editor` and `useRichTextEditor` (HTML in and out) are gone. Install `toolbar-editor` (the closest to the old one), `markdown-editor` or `block-editor`, plus `markdown-viewer` to show the result; see [Markdown editors](#markdown-editors). They read and write markdown, so convert stored HTML before loading it.
- The editor engines are optional peer dependencies of `@comwit/ui` now, installed by the item that needs them: the `@tiptap/*` packages for `toolbar-editor` and `markdown-editor`; `@milkdown/crepe`, `@milkdown/kit`, `@codemirror/language` and `@lezer/highlight` for `block-editor`; `react-markdown` and `remark-gfm` for `markdown-viewer`.
- The Tiptap packages move to `^3.35.1`.

### Upgrading to 0.17.0

`@comwit/ui` 0.13.0 plays the tab bar's marker and the press response of glass through the Web Animations API, as compositor keyframes, where a script used to write CSS variables on every frame. The motion no longer stutters while a tap's own work, a route change or an opening dialog, holds the main thread. An installed copy changes in three files:

- **`bottom-nav.tsx` and the theme.** `.nav-indicator` no longer reads `--indicator-shift`, `--indicator-stretch-x`, `--indicator-stretch-y` or `--indicator-lift`: the primitive animates `translate` and `scale` on the marker itself. The lifted shadow is `.nav-indicator-drop::after`, shown by `data-lifted`. To draw the marker differently, pass `pose` to `BottomNav.Indicator`.
- **`glass.tsx` and the theme.** The glass layer carries `data-glass-motion="surface"` and a `GlassButton`'s content `data-glass-motion="content"`, in place of the `glass-live` and `glass-live-content` classes and the `--glass-grow-*`, `--glass-shift-*` and `--glass-light` variables. The press light is the surface's `::after`.
- A copy from before 0.17.0 keeps working on the new engine: the marker moves with the default pose and glass still swells, found by its old class names. Only the press light and the marker's lifted shadow are missing until the files above are updated.

### Upgrading to 0.18.0

The app-bar back button is `blur` glass by default: a flat circle that blurs what is behind it, without the bent rim and the reflections. The tab bar, floating buttons, menus and sheets keep `morphing`. An installed copy changes in two files:

- **`app-bar.tsx`.** `AppBarBackButton`, and `FloatingBackButton` with it, passes `glassVariant="blur"`. For the previous look, set `glassVariant="morphing"` on the button. A `GlassButton` of your own in `AppBarActions` matches the back button with `glassVariant="blur" shadow={false}`.
- **The theme.** `.glass-blur` without a shadow has a plain hairline in place of the rim, so the circle still shows on a plain page.

## Bottom sheets

`bottom-sheet` rises from the bottom. Drag or tap its top handle to close. Dragging the body also moves the sheet when the body scroller is at the top. The `@comwit/ui` `BottomSheet` primitive owns dragging, distance/velocity thresholds, and nested-scroll handoff. The template maps `--sheet-drag` to translation and `--sheet-drag-progress` to scrim opacity. `popup.sheet()` opens the same sheet.

## Chat

`chat` provides compound header, message, and composer sections. `Chat` fills its parent, which needs a height such as `h-dvh` or `flex-1 min-h-0`. `ChatMessages` is virtualized by [react-virtuoso](https://virtuoso.dev).

When the composer sends text at the bottom, the input contracts into the outgoing bubble. Messenger mode gives it a small rebound. Assistant mode moves the question up with the conversation and settles without a bounce. Set `<Chat sendMotion={false}>` to skip this transition. Reduced motion is respected automatically.

The `@comwit/ui` Chat primitive owns virtualization, scroll rules, unread counts, Enter/IME handling, and automatic height. Templates assemble parts and apply tokens using `data-tone` and `data-align`. Data shape is unrestricted: `items` accepts your model, and `isOwn` identifies your messages, defaulting to `role === 'user'`.

`mode` controls scrolling:

- **messenger:** own messages always scroll to the bottom; incoming messages follow only when already at the bottom. While reading earlier messages, a glass `ChatScrollToBottom` pill displays the unread count.
- **assistant:** the sent message anchors at the top and the answer grows beneath it. Bottom space shrinks as the answer fills it, preventing jumps. Answers longer than the viewport follow only when already at the bottom. Responses default to the surface-free `plain` tone.

```tsx
<div className="h-dvh">
  <Chat mode="messenger">
    <ChatHeader>
      <ChatTitle>Ava Chen</ChatTitle>
    </ChatHeader>
    <ChatMessages
      items={messages}
      isOwn={(m) => m.mine}
      footer={
        typing ? (
          <ChatMessage>
            <ChatTyping />
          </ChatMessage>
        ) : null
      }
    >
      {(m) => (
        <ChatMessage align={m.mine ? 'end' : 'start'}>
          <ChatBubble>{m.text}</ChatBubble>
          <ChatMessageMeta>{m.time}</ChatMessageMeta>
        </ChatMessage>
      )}
    </ChatMessages>
    <ChatComposer onSend={send} pending={streaming} onStop={stop} />
  </Chat>
</div>
```

`ChatComposer` sends with Enter and inserts a newline with Shift+Enter, ignoring Enter during IME composition. With no children it renders an input and send button; compose your own layout with `ChatComposerInput`, `ChatComposerActions`, and `ChatComposerSubmit`. Visuals use tokens: own bubbles `bg-primary`, others `bg-muted`, and composer `rounded-sheet` + `shadow-message`.

Return `false` from `onSend` to reject a message, for example when validation fails. The text goes back into the input and no send transition plays.

To load earlier messages, prepend them to `items` when `onStartReached` is called. The list works out how many rows were added from their keys and keeps the message being read in place; `itemKey` (default `item.id`) must therefore never change for a row. It is called once for each first row, also when the messages do not fill the list, so ignore calls you cannot serve and offer a retry when a request fails. Keep the `header` height constant while it shows a loading state. A call is not repeated for the same first row, and a list whose `items` are swapped for another conversation keeps its place in that count, so give `ChatMessages` a `key` per conversation: without one, the new conversation may never ask for its earlier messages.

```tsx
<ChatMessages
  items={rows}
  isOwn={(row) => row.mine}
  isMessage={(row) => row.kind === 'message'}
  onStartReached={() => hasMore && !loading && loadEarlier()}
>
```

`isMessage` separates messages from day dividers and system notices in `items`. Only messages count as unread or hold the reading position.

`useChatListState()` returns `{ atBottom, unread, scrollToBottom }` anywhere inside `Chat`, for example to mark messages as read:

```tsx
function MarkAsRead({ onRead }: { onRead: () => void }) {
  const { atBottom } = useChatListState()
  React.useEffect(() => {
    if (atBottom) onRead()
  }, [atBottom, onRead])
  return null
}
```

## Markdown editors

Three editors read and write a markdown string, and a viewer renders it. Each is its own item, so you install only the engine you use:

| Item              | Component        | Built on                                                           | Editing                                                                    |
| ----------------- | ---------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `toolbar-editor`  | `ToolbarEditor`  | [Tiptap](https://tiptap.dev)                                       | Formatting toolbar, with callout and toggle buttons                        |
| `markdown-editor` | `MarkdownEditor` | [Tiptap](https://tiptap.dev)                                       | Markdown shortcuts as you type, no toolbar                                 |
| `block-editor`    | `BlockEditor`    | [Milkdown](https://milkdown.dev) Crepe                             | `/` menu, draggable blocks, callouts, toggles, image and file blocks       |
| `markdown-viewer` | `MarkdownViewer` | [react-markdown](https://github.com/remarkjs/react-markdown) (GFM) | Read-only rendering in the editors' typography; works in server components |

```bash
npx comwit-ui@latest add block-editor     # Or toolbar-editor, markdown-editor, markdown-viewer.
```

The three editors share these props (`EditorCommonProps` from `@comwit/ui/editor`), besides `placeholder`, `editable` (`false` for read-only), `className`, `id` and `aria-*`:

| Prop                 | Description                                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `defaultValue`       | Initial markdown, read on mount. Remount with `key` to load another document.                                                            |
| `value`              | Newer markdown from outside, applied only while nothing is unsaved.                                                                      |
| `onChange`           | Markdown after user input; never called for loading or normalizing.                                                                      |
| `onSave`             | Turns on autosave. Called after `saveDelay` ms (800) with retries (`saveRetry`, 3); one save at a time.                                  |
| `autosave`           | `false` saves only when `save()` is called (a Save button); the save status, drafts and the leave warning keep working.                  |
| `onSaveStatusChange` | `'saved'`, `'dirty'`, `'saving'` or `'error'`.                                                                                           |
| `draftKey`           | Keeps unsaved input in localStorage and restores it, with an undo notice, on the next mount unless the saved document changed meanwhile. |
| `warnOnLeave`        | Warns before the page unloads while input is unsaved.                                                                                    |
| `onImageUpload`      | Uploads pasted, dropped and picked images; resolves with a URL or `{ url, width, height, renditions }`. Without it, images go in by URL. |
| `onImageUploadError` | Called when an upload fails. The Tiptap editors drop the image; `BlockEditor` keeps it as a card with retry and remove.                  |
| `ref`                | `EditorHandle`: `getMarkdown()`, `getHTML()`, `save()`, `focus()`.                                                                       |

`ToolbarEditor` adds `toolbar`, the buttons to show. `BlockEditor` adds `features` (turn off the slash menu, toolbar, tables, code blocks, math, image or file blocks, mentions), `slashItems` (rebuild the `/` menu), `onFileUpload` (attachment cards), `mentions`, `imageMaxWidth` and `attachment` limits.

If `onSave` returns a string, it is taken as what the server stored, and input typed during the request is merged into it:

```tsx
<BlockEditor
  defaultValue={post.body}
  draftKey={`post:${post.id}`}
  onSave={async (markdown) => (await updatePost(post.id, markdown)).body}
  onSaveStatusChange={setStatus}
/>
```

All four share the block conventions below, written in plain markdown so other renderers still show them sensibly:

| Block      | Markdown                                                                 | In the editors                                                                                     |
| ---------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Callout    | `> [!NOTE]` on the first line of a quote (TIP, IMPORTANT, WARNING, CAUTION) | A tinted panel with an icon. Click the icon to switch the kind, or type `[!note] ` at the start of a quote. |
| Toggle     | `<details>` + `<summary>Title</summary>`, a blank line, markdown, `</details>` | A summary line with an open/close button and any blocks inside. Opening or closing is not an edit.  |
| Image      | `![](url#WxHwPX "caption")`                                              | `BlockEditor`: drag either edge to resize, type a caption.                                          |
| Attachment | `[name](url "cw-file:<mime>:<size>")`                                    | `BlockEditor`: a file card with upload progress, retry and remove.                                  |

`MarkdownViewer` renders what the editors save, including sized images with captions, attachment cards, callouts and toggles (as native `<details>`, no script). Other raw HTML is not rendered. `components` replaces how tags render, and `highlight` takes a rehype plugin for code blocks:

```tsx
import rehypeHighlight from 'rehype-highlight'

;<MarkdownViewer value={post.body} components={{ a: AppLink }} highlight={rehypeHighlight} />
```

## Usage

```tsx
import { Button } from '@/components/ui/button' // Path copied by the CLI.

;<Button variant="secondary" size="lg">
  Save
</Button>
```

Behavior, accessibility, IME, focus, and calendar/time logic live in `@comwit/ui`. The installed file adds visual variants with cva, so changing Tailwind classes does not replace behavior.

## Components

The same groups as the documentation gallery, with specialized Comwit experiences first:

- **Mobile apps:** app-shell (`AppShell`, `TabShell`, tab-bar, and route-boundary with router variants), app-screen (`AppScreen`, `DetailScreen`), app-group-layout (`AppGroupLayout`), app-bar, bottom-nav, page-transition, pull-to-refresh.
- **Chat:** `Chat`, `ChatHeader`, virtualized `ChatMessages`, `ChatMessage`, `ChatBubble`, `ChatTyping`, `ChatComposer`, and related parts.
- **Glass:** `Glass`, `GlassSurface`, `GlassButton`, dropdown-menu, popover. Dialogs, sheets, popups, and toasts use the same glass with a denser film above scrims. `--glass-blur` sets the blur of small controls and `--glass-panel-blur` that of surfaces with text; `blur`, `opacity`, and `tint` props override one instance. Every surface is clear by default, except the app-bar back button, which is `blur`; `glassVariant="frosted"` on an overlay gives long text a denser panel. Chromium bends the page at the rim; other browsers show the same light with a little more blur.
- **Feedback:** toast (`Toaster`, `toast()`, `Toast`), `lib/popup` (confirm, alert, sheet), alert, empty-state.
- **Pickers:** date-picker, time-picker, month-picker (desktop popovers/mobile sheets), calendar.
- **Selection:** segmented-control, chip, checkbox, radio-group, pager.
- **Forms and data:** text-field, autocomplete, select, form, data-table, toolbar-editor, markdown-editor, block-editor, markdown-viewer (see [Markdown editors](#markdown-editors); shared body styles in `lib/markdown-styles`).
- **Basics:** button, badge, input, input-group, textarea, label, switch, tabs, accordion, collapsible, dialog, sheet, card, table, avatar, separator, skeleton, pagination.
- **Motion:** presence (`Presence`: enter, exit and layout transitions for lists, grids and conditional content, with `fade`, `pop`, `rise`, `blur`, `collapse` presets. Leaving children stay mounted and turn around with their state when their key returns, and the container's size follows its children).

Shared helpers: `lib/utils` (token-aware `cn`), `lib/interaction` (focusRing and related classes), and `lib/popup` (overlay-kit wrapper).

Behavior hooks come from the engine: `import { ScrollChromeProvider, useScrollChrome, useMobile } from '@comwit/ui'`. They provide shared app-bar/bottom-nav scroll intent and mobile detection. There are no hook files to copy.

**Primitives own behavior; templates own styling.** App bars, bottom navigation, pull-to-refresh, app shells, navigation depth, chat, and glass lenses all keep JavaScript behavior in `@comwit/ui`. Templates apply tokens to state attributes. Follow the same rule for new components: gestures, scrolling, and keyboard behavior become core options; templates contain classes and slot composition.

Picker, pager, and table labels default to English. Override `locale` and `labels` for other languages, or install Korean defaults with `comwit-ui init --locale ko`. The installed `lib/ui-text.ts` owns default text; app-level localization can pass translated props.

Preview variants in the UI catalog (`apps/ui-dev`, http://localhost:3007) and Storybook (`apps/storybook`, http://localhost:6008).
