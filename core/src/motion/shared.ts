/**
 * Shared layout: one thing drawn by different elements in different places, such as the underline under the
 * active tab, the highlight behind the selected row, or a card that opens into a dialog.
 *
 *   const release = shareLayout(element, 'tabs-underline')   // when the element is attached
 *   release()                                                // right before it is removed
 *
 * The elements registered under one id form a stack, and the one registered last leads. A new lead starts at
 * the box the previous one is drawn at and springs to its own, and the previous one is hidden for as long as
 * it has a successor. When the lead is released, the one before it comes back, starting from where the lead
 * was drawn.
 *
 * Unlike a group, the elements can sit anywhere in the document, so boxes are read in viewport coordinates.
 * That would go wrong inside an ancestor that is itself being transformed, as a dialog scaling in: the
 * distance to travel would be measured against a box that keeps moving. So the ancestors' running animations
 * are stepped through once, the element's box is read at every frame of its own animation, and each keyframe
 * is the difference from that. The corner radius is held at its own value while the element is scaled.
 */

import { canAnimate, prefersReducedMotion, type MotionAnimation } from './animate'
import { LAYOUT_REST } from './layout'
import { spring, type Integrator } from './physics'
import { FRAME_MS, sampleTrack, simulate } from './simulate'

export interface SharedLayoutOptions {
  /** What moves the element to its place. Defaults to spring({ duration: 0.35 }). */
  physics?: Integrator
  /** Also scale from the old element's size. Defaults to true; pass false to only move. */
  size?: boolean
  /** 'user' (default) follows prefers-reduced-motion, 'always' never animates, 'never' always animates. */
  reducedMotion?: 'user' | 'always' | 'never'
}

type Pose = { position: number[]; velocity: number[] }
interface Member {
  element: HTMLElement
  options: SharedLayoutOptions
  /** The move that is bringing this element to its place. */
  move?: MotionAnimation
  /** Keeps the element invisible while a later one stands in for it. */
  hidden?: Animation
}
interface Shared {
  members: Member[]
  /** Where the last lead was drawn when it was released with nothing behind it, and when. */
  left?: Pose & { at: number }
}

const PHYSICS = spring({ duration: 0.35 })
/** A released box is taken up by an element attached in the same change, not by one that appears later. */
const HANDOVER_MS = 100
const shared = new Map<string, Shared>()

const round = (value: number) => Math.round(value * 1000) / 1000
const boxOf = (element: Element) => {
  const { left, top, width, height } = element.getBoundingClientRect()
  return [left, top, width, height]
}

/** Where the member is drawn right now and how fast it is moving, or nothing if it is not rendered. */
function drawn({ element, move }: Member): Pose | undefined {
  const position = boxOf(element)
  if (!position[2] && !position[3]) return
  return { position, velocity: move?.sample().velocity ?? [0, 0, 0, 0] }
}

/**
 * Springs `element` from the viewport box `from` to its own place. The keyframes are differences from where
 * the layout and the ancestors' animations put the element at each frame.
 */
function travel(element: HTMLElement, from: Pose, options: SharedLayoutOptions): MotionAnimation {
  const resize = options.size !== false
  // Step the animations of everything around the element through the time this one will take.
  const around = (element.ownerDocument.getAnimations?.() ?? []).filter((animation) => {
    const target = (animation.effect as KeyframeEffect | null)?.target
    const end = Number(animation.effect?.getComputedTiming().endTime)
    return !!target && target !== element && target.contains(element) && Number.isFinite(end)
  })
  const saved = around.map((animation) => Number(animation.currentTime ?? 0))
  const seek = (offset: number) =>
    around.forEach((animation, index) => {
      const end = Number(animation.effect?.getComputedTiming().endTime ?? 0)
      animation.currentTime = Math.max(0, Math.min(saved[index]! + offset, end - 0.01))
    })

  if (around.length) seek(Infinity)
  const rest = boxOf(element)
  const track = simulate(
    options.physics ?? PHYSICS,
    resize ? from.position : [from.position[0]!, from.position[1]!, rest[2]!, rest[3]!],
    rest,
    resize ? from.velocity : [from.velocity[0]!, from.velocity[1]!, 0, 0],
    LAYOUT_REST
  )
  const computed = getComputedStyle(element)
  const [originX = 0, originY = 0] = computed.transformOrigin
    .split(' ')
    .map((value) => parseFloat(value) || 0)
  const radius = parseFloat(computed.borderTopLeftRadius) || 0
  const last = track.positions.length - 1
  const moves: Keyframe[] = []
  const corners: Keyframe[] = []
  track.positions.forEach(([left = 0, top = 0, width = 0, height = 0], index) => {
    if (around.length) seek(index * FRAME_MS)
    const [x = 0, y = 0, w = 0, h = 0] = around.length ? boxOf(element) : rest
    // How much the ancestors scale the element at this moment: a viewport distance is that many local px.
    const outerX = w / element.offsetWidth || 1
    const outerY = h / element.offsetHeight || 1
    const scaleX = resize && w ? width / w : 1
    const scaleY = resize && h ? height / h : 1
    moves.push({
      translate:
        `${round((left - x) / outerX - originX * (1 - scaleX))}px ` +
        `${round((top - y) / outerY - originY * (1 - scaleY))}px`,
      ...(resize ? { scale: `${round(scaleX)} ${round(scaleY)}` } : null),
      offset: index / last,
    })
    // Scaling stretches the corners with the box. Dividing by the scale keeps them as they are styled.
    if (resize && radius)
      corners.push({
        borderRadius: `${round(radius / scaleX)}px / ${round(radius / scaleY)}px`,
        offset: index / last,
      })
  })
  around.forEach((animation, index) => (animation.currentTime = saved[index]!))

  const timing = { duration: track.duration, easing: 'linear', fill: 'both' } as const
  const playing = [element.animate(moves, { ...timing, composite: 'add' })]
  if (corners.length) playing.push(element.animate(corners, timing))
  for (const animation of playing.slice(1)) animation.finished.catch(() => {})
  let cancelled = false
  const clock = around[0]
  if (clock) {
    // Every keyframe was read against the ancestors at one moment of their animation, so the two have to
    // run on one clock. Browsers may start animations made in the same task a frame apart.
    const offset = saved[0]!
    // Until that is settled: an ancestor that is already running will be a frame further on by the time
    // this is first painted, one that starts with this change will be at its first frame.
    if (!clock.pending)
      for (const animation of playing) animation.currentTime = Math.min(FRAME_MS, track.duration)
    void Promise.all([clock.ready, ...playing.map((animation) => animation.ready)]).then(
      () => {
        if (cancelled || clock.startTime === null) return
        for (const animation of playing) animation.startTime = Number(clock.startTime) + offset
      },
      () => {}
    )
  } else {
    // The pose in `from` is on screen already: do not show it for a second frame.
    for (const animation of playing) animation.currentTime = Math.min(FRAME_MS, track.duration)
  }
  return {
    to: rest,
    duration: track.duration,
    sample: () =>
      cancelled
        ? { position: [...rest], velocity: [0, 0, 0, 0] }
        : sampleTrack(track, Number(playing[0]!.currentTime ?? 0)),
    painted: () => cancelled || playing[0]!.startTime !== null,
    finished: playing[0]!.finished.then(
      () => true,
      () => false
    ),
    cancel() {
      if (cancelled) return
      cancelled = true
      for (const animation of playing) {
        animation.cancel()
        animation.effect = null
      }
    },
  }
}

/** Starts `member` at `from` and springs it to its own place, if motion is allowed. */
function arrive(member: Member, from: Pose | undefined) {
  const { element, options } = member
  const allowed =
    options.reducedMotion === 'never' ||
    (options.reducedMotion !== 'always' && !prefersReducedMotion())
  member.move?.cancel()
  member.move = undefined
  if (!from || !allowed || !canAnimate(element)) return
  const move = travel(element, from, options)
  member.move = move
  void move.finished.then((settled) => {
    if (!settled || member.move !== move) return
    move.cancel()
    member.move = undefined
  })
}

/**
 * Registers `element` as the one that now stands for `id`. If another element stands for it, or did until
 * just now, this one springs from that element's box to its own. Returns the function to call right before
 * the element is removed, while it is still in the document.
 */
export function shareLayout(
  element: HTMLElement,
  id: string,
  options: SharedLayoutOptions = {}
): () => void {
  let entry = shared.get(id)
  if (!entry) shared.set(id, (entry = { members: [] }))
  const state = entry
  // An element that left the document without being released stands for nothing any more.
  state.members = state.members.filter((member) => member.element.isConnected)
  const lead = state.members.at(-1)
  const recent =
    state.left && performance.now() - state.left.at < HANDOVER_MS ? state.left : undefined
  const from = lead ? drawn(lead) : recent
  state.left = undefined
  // The previous lead stays where it is, unseen, until this one is gone again.
  if (lead && from && canAnimate(lead.element)) {
    lead.move?.cancel()
    lead.move = undefined
    lead.hidden = lead.element.animate([{ opacity: 0 }, { opacity: 0 }], {
      duration: 1,
      fill: 'both',
    })
    lead.hidden.finished.catch(() => {})
  }
  const member: Member = { element, options }
  state.members.push(member)
  arrive(member, from)

  return () => {
    const index = state.members.indexOf(member)
    if (index < 0) return
    const leading = index === state.members.length - 1
    const pose = leading ? drawn(member) : undefined
    member.move?.cancel()
    member.hidden?.cancel()
    state.members.splice(index, 1)
    if (!leading) return
    const previous = state.members.at(-1)
    if (!previous) {
      if (pose) state.left = { ...pose, at: performance.now() }
      if (!state.members.length && !state.left) shared.delete(id)
      return
    }
    // The one before comes back into view, from where its successor was drawn.
    previous.hidden?.cancel()
    previous.hidden = undefined
    arrive(previous, pose)
  }
}
