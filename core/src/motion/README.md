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
- **Boxes are layout values.** They come from `offsetLeft/Top/Width/Height`, relative to the container. Transforms and scrolling do not change them, so a running animation or a scaling ancestor never disturbs a measurement.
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

A removed child is put back into the host as the same node, inert and, with `layout`, absolutely positioned at the box it had. It is removed again when its exit settles.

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
- A leaving child has been unmounted by the framework. Its own scroll position, iframes and playing media are reset when it is put back.
- Layout does not animate while the window is being resized.
- The container's own size is not animated. Use the `collapse` transition for lists in normal flow, where the rows' height closes and everything below follows.
