/**
 * @comwit/ui/motion — the animation engine, with no framework and no dependencies.
 *
 * Values are computed up front by an integrator and played through the Web Animations API:
 * - physics.ts     what moves a value: spring(), doubleSpring(), inertia(), or an integrator of your own
 * - simulate.ts    run an integrator into frames, sample position and velocity at any time
 * - spring.ts      spring settings and constants
 * - animate.ts     bake frames into keyframes on an element; sample() carries motion into the next animation
 * - transition.ts  enter/exit transitions as style(t), with fade/fly/scale/blur/collapse presets
 * - layout.ts      measure layout boxes and spring an element from its old box to its new one (FLIP)
 * - group.ts       one container's enter, exit and layout motion, by itself or driven by a framework binding
 * - shared.ts      one thing drawn by different elements in different places (a tab underline)
 *
 * The React bindings are `Presence` and `useLayoutId` in @comwit/ui.
 */
export * from './spring'
export * from './physics'
export * from './simulate'
export * from './animate'
export * from './transition'
export * from './layout'
export * from './group'
export * from './shared'
