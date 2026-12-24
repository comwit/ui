# Motion engine

The animation engine behind `Presence`, `usePresenceAnimation` and the animated icons. It has no framework and no dependencies, and is published as `@comwit/ui/motion`.

Values are computed by an integrator, a spring unless you name another, and played through the Web Animations API. The motion is simulated up front, each frame's values become a keyframe, and the browser plays the keyframes with linear timing. Nothing runs per frame in JS. Transform, opacity and filter keyframes run on the compositor, so motion stays smooth while the main thread is busy.

| File            | What it does                                                                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `physics.ts`    | What moves a value: `spring()`, `doubleSpring()`, `inertia()`, and the `Integrator` shape for one of your own.                                     |
| `simulate.ts`   | Runs an integrator over a vector of values into frames (60 samples per second). Samples position and velocity at any time. `simulateSystem` does it for values with physics of their own and targets that depend on one another. |
| `spring.ts`     | Spring settings and constants (semi-implicit Euler).                                                                                               |
| `animate.ts`    | `animate(element, …)` bakes the frames into keyframes and plays them. `sample()` reads the live values, so the next animation continues from them. `animateTrack` plays a track that is already simulated, on as many elements as it should move. |
| `drive.ts`      | Internal. Values that keep following input (a finger, a selection): every change of target hands over and plays again. Behind `BottomNav.Indicator` and `useGlassMotion`. |
| `transition.ts` | Enter/exit transitions as `style(t)`, with the `fade`, `fly`, `scale`, `blur` and `collapse` presets.                                              |
| `layout.ts`     | Measures layout boxes and springs an element from its old box to its new one (FLIP).                                                               |
| `group.ts`      | `createMotionGroup(host, …)` drives one host's children: appear, leave, return and move, and the container's own size.                             |
| `shared.ts`     | `shareLayout(element, id)` moves one thing between elements in different places (a tab underline).                                                 |

## Rules the engine follows

- **Interruptions continue.** When a target changes mid-flight, the current position and velocity are sampled from the running animation and the motion is simulated again from there. Those two numbers are all that is handed over, whatever the physics on either side. Nothing jumps and nothing stops dead. A child removed while it is still entering plays its entrance backwards, and a child that returns while it is still leaving plays its exit backwards. The look stays that of the transition already running; the physics are those of the new direction.
- **Physics run on real values.** A transition moves its presence `t` (0 = absent, 1 = present). Layout springs the box itself, `left`, `top`, `width` and `height` in px, and converts each frame to `translate` and `scale`. Rest thresholds follow the unit: 0.002 for progress, 0.25px for boxes.
- **Layout and transitions use different properties.** Layout writes `translate` and `scale`; transitions write `transform`, `opacity` and `filter`. Both can run on one element, and neither touches the other.
- **Layout adds, it does not replace.** Its keyframes are the difference from the new box and end at none, composited onto the element's own `translate` and `scale`. A child shifted or scaled by its own styles, as Tailwind's `translate-*` and `scale-*` utilities do, keeps that while it moves.
- **Boxes are layout values.** They come from `offsetLeft/Top/Width/Height`, relative to the container. Transforms and scrolling do not change them, so a running animation or a scaling ancestor never disturbs a measurement. A sticky child is the exception: its offset follows the scroll position while it is stuck, so sticky and fixed children are never animated.
- **A handed-over pose is not drawn twice.** An animation that takes over a moving element from an event handler or a commit starts one frame in, because its first keyframe is the pose already on screen.
- **Nothing is left behind.** When an enter or a move settles, its animation is cancelled and the element is back on its own styles. Only an exit holds its last frame, until the element is removed.
- **The pipeline is synchronous.** A change is handled in the same task it is noticed in, before the next paint.
- **No script runs per frame.** Every animation is simulated once and handed to the browser with its timing. While one of the group's own animations changes sizes on every frame, the container springing to its new size or a `collapse` playing, the group stops watching sizes: those frames are its own doing, and the children's keyframes were made against them. Sizes are read once when it ends. An interruption reads the position and velocity at the animation's current time and simulates again from there.

## Physics

Every motion takes an integrator. Where none is given it is a spring.

```ts
import { spring, doubleSpring, inertia } from '@comwit/ui/motion'

spring({ duration: 0.3, bounce: 0.2 }) // or { stiffness, damping, mass }
doubleSpring({ duration: 0.3, follower: 0.6 })
inertia({ acceleration: 30, resistance: 1.5 })
```

```
        spring               doubleSpring              inertia
  1 ┤     ___------    1 ┤        __-----     1 ┤            /
    │   /                │      /                │           /
    │  /                 │    _/                 │         _/
    │ /                  │  _/                   │      __/
  0 ┼/-------------    0 ┼-'-------------     0 ┼---''---------
     fast, then eases     eases in and out      speeds up, then stops
     arrivals, moves      moves, shared ones    exits
```

| Physics          | What it is                                                                                         | Notes                                                                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `spring()`       | A damped spring. `duration` is the perceived length in seconds, `bounce` the overshoot (0 = none). | Linear: the same curve over 1 unit and over 400px.                                                                           |
| `doubleSpring()` | A leader spring heads for the target; the drawn value follows the leader.                          | Takes longer than a spring with the same settings. `follower` below 1 starts later still.                                    |
| `inertia()`      | A constant push against drag. No overshoot, no easing out.                                         | `acceleration` is in units of the animated value per second squared: progress (0 to 1) in a transition, px in a layout move. |

Where each one goes:

```
<Presence in={…} out={…} layout layoutPhysics={…}>      useLayoutId(id, { physics })
            │       │               │                                    │
            │       │               └─ the children that stay, and       └─ the element that
            │       │                  the container's size: one            takes over
            │       │                  for the group
            │       └─ fade({ physics }): the child that leaves
            └─ fly({ physics }): the child that arrives
```

A transition carries its own physics because the direction decides what suits it. `layoutPhysics` is one for the whole group because the children close a gap together. For one child among several, pass a function, which is resolved for each child as it arrives or leaves:

```ts
createMotionGroup(list, {
  in: (element) =>
    fly({
      y: 12,
      physics:
        element.dataset.kind === 'hero'
          ? doubleSpring({ duration: 0.5 })
          : spring({ duration: 0.3 }),
    }),
})
```

An integrator is two functions, the shape ssgoi uses:

```ts
import type { Integrator } from '@comwit/ui/motion'

const linear: Integrator = {
  step: ({ position }, target, dt) => ({
    position: Math.min(target, position + 4 * dt),
    velocity: 4,
  }),
  isSettled: ({ position }, target) => position >= target,
}
```

`step` may return an object with more on it than `position` and `velocity`; it is handed back on the next step and dropped when the run ends. A run always starts from a position and a velocity alone, which is what lets any motion take over from any other.

The values of a vector are integrated one by one. Under a spring they settle together; under `inertia()` a value with less far to go arrives first, so a diagonal layout move bends.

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

Springing after a size that changes every frame only makes the neighbours lag behind it and overlap. Following directly is the browser's own layout, so nothing is measured while a size keeps changing either: the first change is answered, the ones that come right after only mark the boxes stale, and they are read once when no change has come for 150ms.

A removed child is put back into the host as the same node, inert and, with `layout`, absolutely positioned at the box it had, at the exact size it had. When its exit settles it is removed again and its inline styles and `inert` state are restored, so the node can be inserted again later. If it is inserted again while it is still leaving, it stays and plays back in from where it is.

Frameworks that render a new node for a returning item need `identity`:

```ts
createMotionGroup(list, {
  out: fade(),
  layout: true,
  identity: (element) => element.dataset.id,
})
```

When a child appears whose identity equals that of exactly one leaving child, it takes over from it: the same transition from the same progress and speed, and a move that starts at the box the leaving child was drawn at. The leaving child is removed at once, so on screen its exit simply turns around. Both sides have to be unique: with two leaving children of that identity, or two arriving ones, nothing is matched. An element replaced by another of the same identity in one change is swapped at once. The React `Presence` does not use `identity`: it keeps the leaving component mounted (see below), so a returning key is the same node. A child it could not place is matched by nothing; give that child's element `data-presence-key` so it can be placed.

With `layout`, the container's own computed `width` and `height` are tracked like a child's box. When a change to the children alters them, the container springs from the size it was drawn at to its new one, and the animation is removed when it settles, so the container is never left with a fixed size. Whatever follows the container moves along with it. Only changes the group animates start this; while it plays, resizes are taken to be its own doing.

The container is resized first and the children are measured after, with the container still at its starting size. Where a child's place depends on the container's size (centred or end-aligned content, stretched or wrapping items), the container's animation already carries the child from there to its final place, and a box read at the final size would count that part twice. If the content changes size on its own while the animation plays, the container carries on to the new size when it settles. A dimension the box does not obey, such as the height of a flex item with a `flex-basis`, is left alone. Two groups under one container share one size animation.

The container defaults to the host. If that is a `display: contents` element, the nearest ancestor with a box is used instead.

For a single element, use `animate` directly:

```ts
import { animate, spring } from '@comwit/ui/motion'

let run = animate(element, {
  physics: spring({ duration: 0.4, bounce: 0.2 }),
  from: [0],
  to: [240],
  frame: ([x]) => ({ translate: `${x}px 0` }),
})

// Later, mid-flight: head back from wherever it is, keeping its momentum.
const { position, velocity } = run.sample()
run.cancel()
run = animate(element, {
  physics: spring({ duration: 0.4 }),
  from: position,
  to: [0],
  velocity,
  frame: ([x]) => ({ translate: `${x}px 0` }),
})
```

## Values that move together

`animate` gives every value the same physics and a fixed target. When values have springs of their own, or one's target depends on another, simulate the system and play the track yourself. This is the marker of `BottomNav`: it slides on one spring, and its stretch follows the speed of the slide.

```ts
import { animateTrack, simulateSystem, spring } from '@comwit/ui/motion'

const track = simulateSystem(
  [
    { physics: spring({ stiffness: 360, damping: 32 }), from: 0, to: 240 },
    { physics: spring({ stiffness: 300, damping: 32 }), from: 0, to: 0 },
  ],
  {
    substeps: 4,
    couple: ([slide], targets) => {
      targets[1] = Math.min(0.1, Math.abs(slide.velocity) / 6000)
    },
  }
)
const run = animateTrack(marker, track, {
  frame: ([x, stretch]) => ({ translate: `${x}px 0`, scale: `${1 + stretch} ${1 - stretch * 0.6}` }),
})
```

`couple` is called before every step with the values as they are, and writes the targets that follow. The last frame is exactly the targets as they stand at rest. One track can be played on several elements, each with its own `frame`, and they stay in step; `pseudoElement` plays it on `::before` or `::after`. `run.sample()` gives the position and velocity of every value, to pass as `from` and `velocity` of the next system when a finger moves the target mid-flight.

`frame` also receives the velocities, per second, as its second argument.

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

const release = shareLayout(element, 'tabs-underline') // when the element is attached
release() // right before it is removed
```

The elements registered under one id form a stack, and the one registered last leads.

- **Replace.** A tab underline is drawn by one element at a time. The new one starts at the box the released one was drawn at and springs to its own place and size.
- **Stand in.** A card and the panel it opens into exist together. The panel starts on the card, and the card is hidden for as long as the panel is there. When the panel is released, the card comes back from where the panel was.
- **Mid-flight.** A switch while one is still travelling continues from where it is drawn, with its velocity.

The elements can be anywhere in the document, so these boxes are viewport boxes. Inside an ancestor that is itself being transformed, a dialog scaling in, the distance to travel would otherwise be measured against a box that keeps moving. The ancestors' running animations (Web Animations, CSS transitions and CSS animations alike) are stepped through once, the element's box is read at every frame, and each keyframe is the difference from that. Measured with a dialog entering at `scale(0.6)` and 40px lower, the element stays within 0.2px of the intended path in Chromium and 2.2px in WebKit; without the correction it is off by more than 100px.

While the element is scaled, its corner radius is divided by the scale, so it is drawn at the radius it is styled with.

The React binding is `useLayoutId(id)`, which returns the ref to give to whichever element currently draws the thing. `LayoutScope` gives a part of the tree ids of its own.

## Coming from Motion

| Motion                                                         | Here                                                                                                                                                                       |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<AnimatePresence>` keeps a removed child mounted for its exit | `<Presence out={…}>` does the same; the child needs no `motion.` component                                                                                                 |
| `initial={false}`                                              | The default. Pass `initial` to animate the first children.                                                                                                                 |
| `mode="sync"`                                                  | The default.                                                                                                                                                               |
| `mode="wait"`                                                  | `mode="wait"`, for any number of children.                                                                                                                                 |
| `mode="popLayout"`                                             | `layout`. Custom components do not have to forward a ref.                                                                                                                  |
| `custom`                                                       | Not needed: `in` and `out` are read when the child arrives or leaves.                                                                                                      |
| `onExitComplete`                                               | `onExitComplete`                                                                                                                                                           |
| `useIsPresent`                                                 | `useIsPresent`                                                                                                                                                             |
| `layout` on each child                                         | `layout="size"` on `Presence` (position and size, scaled)                                                                                                                  |
| `layout="position"`                                            | `layout`                                                                                                                                                                   |
| `layoutDependency`                                             | Not needed: class, attribute, size and child-list changes are observed.                                                                                                    |
| `layoutScroll`, `layoutRoot`                                   | Not needed: boxes are layout values, which scrolling and transformed ancestors do not change.                                                                              |
| `LayoutGroup`                                                  | For moving things together: mostly not needed, because the container springs to its new size and its other children move along. For namespacing layout ids: `LayoutScope`. |
| `layoutId`                                                     | `useLayoutId(id)`: moves, scales, keeps the corner radius, and gives the place back to the previous element. The two do not crossfade.                                     |
| `<MotionConfig reducedMotion>`                                 | `reducedMotion` on `Presence`                                                                                                                                              |
| `staggerChildren`                                              | `stagger`, for children that appear                                                                                                                                        |
| `transition={{ type: 'spring', … }}`                           | `physics: spring({ … })` on the transition, `layoutPhysics` on `Presence`                                                                                                  |
| `transition={{ type: 'inertia' }}`                             | Not the same thing: Motion's decelerates from a velocity with no target. `inertia()` here accelerates to a target.                                                         |

What is different here:

- The container's real width and height are animated, so content after it reflows smoothly. With the default `layout`, which only moves, nothing is scaled and no text is stretched.
- A layout change does not have to come from a render. A class or `data-state` flipped by other code, an ancestor switching layout, or a container resized from outside is noticed; a continuous resize is followed instead of chased.
- A child's own `translate` and `scale` (Tailwind's utilities) are kept while it moves.
- An interrupted move continues with the velocity it had. Motion 12 restarts an interrupted layout animation from zero velocity.
- Moves are baked into keyframes once and played by the browser, where Motion computes a layout animation in JavaScript on every frame. The container's size and `collapse` animate layout properties, so those run on the main thread here as well.
- Children do not have to be `motion.` components, and a custom component does not have to forward a ref for its siblings to move while it leaves.
- A shared element is corrected for any time-based transform animation on its ancestors, whoever started it.
- The engine works without React.

Not covered: `propagate`, `usePresence` with a manual `safeToRemove`, `layout` on a single element anywhere in the tree (children of a `Presence` only), exit animations on elements deeper than a direct child, cancelling the stretch of a scaled child's content, shadows under scale, `layout="preserve-aspect"`, crossfading shared elements, tweens with easing curves, decay from a release velocity, variants, gestures and drag.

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
- A shared element's box is read while the framework is still changing the DOM, so siblings inserted or removed earlier in the same change may already have moved it.
- A shared element that starts outside an ancestor with `overflow: hidden` is clipped until it is inside. An ancestor animated by script every frame, not by a time-based animation, is not corrected for.
- Shared ids last for one change. An element that appears later, or on another route, does not continue from one that left.
- A leaving child is inert, so focus that was inside it is not restored when it returns.
- A container that is a page-level element lays out everything inside it on every frame while its size springs.
