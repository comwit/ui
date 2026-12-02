# Motion engine

The animation engine behind `Presence`, `usePresenceAnimation` and the animated icons. It has no framework and no dependencies, and is published as `@comwit/ui/motion`.

Values are computed by a spring integrator and played through the Web Animations API. The spring is integrated up front, each frame's values become a keyframe, and the browser plays the keyframes with linear timing. Nothing runs per frame in JS. Transform, opacity and filter keyframes run on the compositor, so motion stays smooth while the main thread is busy.

| File            | What it does                                                                                                                                             |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spring.ts`     | Integrates a spring over a vector of values into frames (semi-implicit Euler, 60 samples per second). Samples position and velocity at any time.         |
| `animate.ts`    | `animateSpring(element, …)` bakes the frames into keyframes and plays them. `sample()` reads the live values, so the next animation continues from them. |
| `transition.ts` | Enter/exit transitions as `style(t)`, with the `fade`, `fly`, `scale`, `blur` and `collapse` presets.                                                    |
| `layout.ts`     | Measures layout boxes and springs an element from its old box to its new one (FLIP).                                                                     |
| `group.ts`      | `createMotionGroup(host, …)` drives one host's children: appear, leave, return and move, and the container's own size.                                   |
| `shared.ts`     | `shareLayout(element, id)` moves one thing between elements in different places (a tab underline).                                                       |

## Rules the engine follows

- **Interruptions continue.** When a target changes mid-flight, the current position and velocity are sampled from the running animation and the spring is simulated again from there. Nothing jumps and nothing stops dead. A child removed while it is still entering plays its entrance backwards, and a child that returns while it is still leaving plays its exit backwards. The look stays that of the transition already running; the spring is that of the new direction.
- **Springs run on real values.** A transition springs its presence `t` (0 = absent, 1 = present). Layout springs the box itself, `left`, `top`, `width` and `height` in px, and converts each frame to `translate` and `scale`. Rest thresholds follow the unit: 0.002 for progress, 0.25px for boxes.
- **Layout and transitions use different properties.** Layout writes `translate` and `scale`; transitions write `transform`, `opacity` and `filter`. Both can run on one element, and neither touches the other.
- **Layout adds, it does not replace.** Its keyframes are the difference from the new box and end at none, composited onto the element's own `translate` and `scale`. A child shifted or scaled by its own styles, as Tailwind's `translate-*` and `scale-*` utilities do, keeps that while it moves.
- **Boxes are layout values.** They come from `offsetLeft/Top/Width/Height`, relative to the container. Transforms and scrolling do not change them, so a running animation or a scaling ancestor never disturbs a measurement. A sticky child is the exception: its offset follows the scroll position while it is stuck, so sticky and fixed children are never animated.
- **A handed-over pose is not drawn twice.** An animation that takes over a moving element from an event handler or a commit starts one frame in, because its first keyframe is the pose already on screen.
- **Nothing is left behind.** When an enter or a move settles, its animation is cancelled and the element is back on its own styles. Only an exit holds its last frame, until the element is removed.
- **The pipeline is synchronous.** A change is handled in the same task it is noticed in, before the next paint.

## Using it without React

```ts
import { createMotionGroup, fade, fly } from '@comwit/ui/motion'

const group = createMotionGroup(list, { in: fly({ y: 12 }), out: fade(), layout: true })

list.append(item) // springs in
item.remove() // stays until `out` has played; the others move into its place
list.classList.toggle('flex-row') // the children spring to their new places

group.destroy()
```

The group notices changes through a MutationObserver (the host's child list, the container's attributes) and a ResizeObserver (the container and the children). Call `group.flush()` after a change to handle it at once, and `group.record()` right before one when you can, so boxes that moved unnoticed are not animated from stale positions. The React binding does both around every commit.

What caused a move decides whether it animates:

| Cause                                                                                                                    | Children                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| The child list changes, an attribute of the container changes (a class, a style, a `data-state`), or `flush()` is called | spring to their new places                                                                                   |
| The container is resized from outside: it alone changes size, or its width changes                                       | spring once, then follow directly while it keeps changing (a dragged splitter, a sliding drawer, the window) |
| A child resizes on its own (streaming text, a section opening inside a card, a `collapse` transition)                    | follow directly                                                                                              |

Springing after a size that changes every frame only makes the neighbours lag behind it and overlap.

A removed child is put back into the host as the same node, inert and, with `layout`, absolutely positioned at the box it had, at the exact size it had. When its exit settles it is removed again and its inline styles and `inert` state are restored, so the node can be inserted again later. If it is inserted again while it is still leaving, it stays and plays back in from where it is.

Frameworks that render a new node for a returning item need `identity`:

```ts
createMotionGroup(list, {
  out: fade(),
  layout: true,
  identity: (element) => element.dataset.id,
})
```

When a child appears whose identity equals that of exactly one leaving child, it takes over from it: the same transition from the same progress and speed, and a move that starts at the box the leaving child was drawn at. The leaving child is removed at once, so on screen its exit simply turns around. Both sides have to be unique: with two leaving children of that identity, or two arriving ones, nothing is matched. An element replaced by another of the same identity in one change is swapped at once. The React binding supplies `identity` from keys.

With `layout`, the container's own computed `width` and `height` are tracked like a child's box. When a change to the children alters them, the container springs from the size it was drawn at to its new one, and the animation is removed when it settles, so the container is never left with a fixed size. Whatever follows the container moves along with it. Only changes the group animates start this; while it plays, resizes are taken to be its own doing.

The container is resized first and the children are measured after, with the container still at its starting size. Where a child's place depends on the container's size (centred or end-aligned content, stretched or wrapping items), the container's animation already carries the child from there to its final place, and a box read at the final size would count that part twice. If the content changes size on its own while the animation plays, the container carries on to the new size when it settles. A dimension the box does not obey, such as the height of a flex item with a `flex-basis`, is left alone. Two groups under one container share one size animation.

The container defaults to the host. If that is a `display: contents` element, the nearest ancestor with a box is used instead.

For a single element, use `animateSpring` directly:

```ts
import { animateSpring } from '@comwit/ui/motion'

let run = animateSpring(element, {
  spring: { duration: 0.4, bounce: 0.2 },
  from: [0],
  to: [240],
  frame: ([x]) => ({ translate: `${x}px 0` }),
})

// Later, mid-flight: head back from wherever it is, keeping its momentum.
const { position, velocity } = run.sample()
run.cancel()
run = animateSpring(element, {
  spring: { duration: 0.4 },
  from: position,
  to: [0],
  velocity,
  frame: ([x]) => ({ translate: `${x}px 0` }),
})
```

## Driven by a framework

A framework that can keep a leaving component mounted does not need the node to be put back. It tells the group instead:

```ts
group.leave([element], () => unmount()) // plays the exit in place; the element stays until you remove it
group.stay([element]) // wanted again: plays back in from where it is
group.flush()
```

The element keeps its state and its DOM the whole time, so an exit that turns around loses nothing. This is what the React `Presence` does for every child whose elements it can find; children it cannot place fall back to the observer.

Other options the bindings pass through: `stagger` (seconds between children that appear in one change), `onExitsComplete` (the last leaving child has finished), and `initial`.

When the host is a wrapper without a box, the container's other children are tracked for layout too. They never enter or leave, but a change to the host's children moves them with a spring like the rest.

## One thing in different places

```ts
import { shareLayout } from '@comwit/ui/motion'

const release = shareLayout(underline, 'tabs') // when the element is attached
release() // right before it is removed
```

The element attached under an id starts at the box the previous element of that id was drawn at and springs to its own place and size. The two can be anywhere in the document, so these boxes are read with `getBoundingClientRect`. The React binding is `useLayoutId(id)`, which returns the ref to give to whichever element currently draws the thing.

## Coming from Motion

| Motion                                                         | Here                                                                                                                                                 |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<AnimatePresence>` keeps a removed child mounted for its exit | `<Presence out={…}>` does the same; the child needs no `motion.` component                                                                           |
| `initial={false}`                                              | The default. Pass `initial` to animate the first children.                                                                                           |
| `mode="sync"`                                                  | The default.                                                                                                                                         |
| `mode="wait"`                                                  | `mode="wait"`, for any number of children.                                                                                                           |
| `mode="popLayout"`                                             | `layout`. Custom components do not have to forward a ref.                                                                                            |
| `custom`                                                       | Not needed: `in` and `out` are read when the child arrives or leaves.                                                                                |
| `onExitComplete`                                               | `onExitComplete`                                                                                                                                     |
| `useIsPresent`                                                 | `useIsPresent`                                                                                                                                       |
| `layout` on each child                                         | `layout="size"` on `Presence` (position and size, scaled)                                                                                            |
| `layout="position"`                                            | `layout`                                                                                                                                             |
| `layoutDependency`                                             | Not needed: class, attribute, size and child-list changes are observed.                                                                              |
| `layoutScroll`, `layoutRoot`                                   | Not needed: boxes are layout values, which scrolling and transformed ancestors do not change.                                                        |
| `LayoutGroup`                                                  | Mostly not needed: the container springs to its new size, so what follows it moves, and the host's siblings in the container move with its children. |
| `layoutId`                                                     | `useLayoutId(id)`: moves and scales; no crossfade between the two elements.                                                                          |
| `<MotionConfig reducedMotion>`                                 | `reducedMotion` on `Presence`                                                                                                                        |
| `staggerChildren`                                              | `stagger`, for children that appear                                                                                                                  |

What is different here:

- The container's real width and height are animated, so content after it reflows smoothly and nothing inside is scaled.
- A layout change does not have to come from a render. A class or `data-state` flipped by other code, an ancestor switching layout, or a container resized from outside is noticed.
- The default `layout` only moves, so text and corner radii are never stretched. Scaling is the opt-in.
- Springs are integrated up front and played by the browser as keyframes, on the compositor for transforms and opacity.
- There are no components to wrap children in and no refs to forward.

Not covered: `propagate`, `usePresence` with a manual `safeToRemove`, exit animations on elements deeper than a direct child, scale correction for the content of a scaled child, `layout="preserve-aspect"`, crossfading shared elements, variants, gestures and drag.

## Limits

- `layout="size"` scales the element, so its text and corner radius stretch while it plays. Use the default (`layout`, position only) for content with text.
- A leaving child is taken out of the flow with `position: absolute`. Table rows cannot be positioned that way. Selectors such as `:last-child` and `* + *` still count the leaving child; prefer `gap` for spacing.
- Transforms do nothing on an inline box, so an inline child (`<span>`, `<a>` in a block container) only fades and is not moved. Children of a flex or grid container are not inline.
- With `layout` (position only), a child that grows in the same change that moves its neighbours covers them until they arrive. Use `layout="size"` where children change size.
- A leaving child has been unmounted by the framework. Its own scroll position, iframes and playing media are reset when it is put back.
- Layout does not animate while the window, or the container, is being resized continuously.
- A layout switched from further up (an ancestor's class) is noticed through the container's size. If the items stretch with it, that cannot be told apart from a child growing, and the children follow directly; call `flush()` after such a switch. A container fitted to its content along the inline axis is read the same way when two or more children resize with it.
- While the container's size springs, children sized against it (`height: 100%`, stretched items) are laid out at the passing size, and wrapping content changes line at a threshold, not gradually. An author `min-height` or `max-height` still clamps. Nothing is clipped: content can extend past the container's edge until it arrives.
- `layout` and `collapse` are not meant for the same group.
- A returning item's images are new elements. A cached image normally paints at once, but this has not been measured.
- Not checked: CSS `zoom`, right-to-left layouts, Firefox.
- Other content in the same container, which is not a child of the host, is not moved: it jumps while the container around it springs. Keep only the host's children in the container.
- While the container grows, an entering child can extend past its edge for a few frames.
- `collapse` is for a block whose neighbours are outside the group (an inline error under a field, a banner above a page). It animates the block's own height, so real layout moves everything after it. Lists and grids use `layout`.
- Through the observer (no framework keeping the child mounted), a returning item is a new element: only its pose, position and speed carry over, not what was inside it. A binding that uses `leave` and `stay` keeps everything.
- `shareLayout` reads viewport boxes. Under an ancestor that is scaled or being transformed, the distance it moves is off by that transform.
- A container that is a page-level element lays out everything inside it on every frame while its size springs.
