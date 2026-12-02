/**
 * @comwit/ui/motion — the animation engine, with no framework and no dependencies.
 *
 * Values are computed by a spring integrator and played through the Web Animations API:
 * - spring.ts      integrate a spring into frames, sample position and velocity at any time
 * - animate.ts     bake frames into keyframes on an element; sample() carries motion into the next animation
 * - transition.ts  enter/exit transitions as style(t), with fade/fly/scale/blur/collapse presets
 * - layout.ts      measure layout boxes and spring an element from its old box to its new one (FLIP)
 * - group.ts       one container's enter, exit and layout motion, by itself or driven by a framework binding
 * - shared.ts      one thing drawn by different elements in different places (a tab underline)
 *
 * The React bindings are `Presence` and `useLayoutId` in @comwit/ui.
 */
export * from './spring'
export * from './animate'
export * from './transition'
export * from './layout'
export * from './group'
export * from './shared'
