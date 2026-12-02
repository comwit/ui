# Motion engine

The animation engine behind `Presence`, `usePresenceAnimation` and the animated icons. It has no framework and no dependencies, and is published as `@comwit/ui/motion`.

Values are computed by a spring integrator and played through the Web Animations API. The spring is integrated up front, each frame's values become a keyframe, and the browser plays the keyframes with linear timing. Nothing runs per frame in JS. Transform, opacity and filter keyframes run on the compositor, so motion stays smooth while the main thread is busy.

| File            | What it does                                                                                                                                             |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spring.ts`     | Integrates a spring over a vector of values into frames (semi-implicit Euler, 60 samples per second). Samples position and velocity at any time.         |
| `animate.ts`    | `animateSpring(element, …)` bakes the frames into keyframes and plays them. `sample()` reads the live values, so the next animation continues from them. |
| `transition.ts` | Enter/exit transitions as `style(t)`, with the `fade`, `fly`, `scale`, `blur` and `collapse` presets.                                                    |
| `layout.ts`     | Measures layout boxes and springs an element from its old box to its new one (FLIP).                                                                     |
| `group.ts`      | `createMotionGroup(host, …)` drives one host's children: appear, leave and move.                                                                         |

## Rules the engine follows

- **Interruptions continue.** When a target changes mid-flight, the current position and velocity are sampled from the running animation and the spring is simulated again from there. Nothing jumps and nothing stops dead. A child removed while it is still entering plays its entrance backwards.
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

The group notices changes through a MutationObserver (the host's child list, the container's `class` and `style`) and a ResizeObserver (the container and the children). Call `group.flush()` after a change to handle it at once, and `group.record()` right before one when you can, so boxes that moved unnoticed are not animated from stale positions. The React binding does both around every commit.

What caused a move decides whether it animates:

| Cause                                                                                                 | Children                                                                                                     |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| The child list changes, the container's `class` or `style` changes, or `flush()` is called            | spring to their new places                                                                                   |
| The container's width changes                                                                         | spring once, then follow directly while it keeps changing (a dragged splitter, a sliding drawer, the window) |
| A child resizes on its own (streaming text, a section opening inside a card, a `collapse` transition) | follow directly                                                                                              |

Springing after a size that changes every frame only makes the neighbours lag behind it and overlap.

A removed child is put back into the host as the same node, inert and, with `layout`, absolutely positioned at the box it had, at the exact size it had. When its exit settles it is removed again and its inline styles and `inert` state are restored, so the node can be inserted again later. If it is inserted again while it is still leaving, it stays and plays back in from where it is.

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

## Limits

- `layout="size"` scales the element, so its text and corner radius stretch while it plays. Use the default (`layout`, position only) for content with text.
- A leaving child is taken out of the flow with `position: absolute`. Table rows cannot be positioned that way. Selectors such as `:last-child` and `* + *` still count the leaving child; prefer `gap` for spacing.
- Transforms do nothing on an inline box, so an inline child (`<span>`, `<a>` in a block container) only fades and is not moved. Children of a flex or grid container are not inline.
- With `layout` (position only), a child that grows in the same change that moves its neighbours covers them until they arrive. Use `layout="size"` where children change size.
- A leaving child has been unmounted by the framework. Its own scroll position, iframes and playing media are reset when it is put back.
- Layout does not animate while the window, or the container, is being resized continuously.
- Not checked: CSS `zoom`, right-to-left layouts, Firefox.
- The container's own size is not animated. Use the `collapse` transition for lists in normal flow, where the rows' height closes and everything below follows.
