import { animate, canAnimate, prefersReducedMotion, type MotionAnimation } from './motion/animate'
import type { ChatMode } from './chat'

// Progress is shared by the surface, the text and the existing rows. The two modes
// cover very different distances, so only the short messenger send compresses.
function ease(t: number) {
  const x = Math.max(0, Math.min(1, t))
  return x * x * (3 - 2 * x)
}

export function sendFrame(mode: ChatMode, t: number) {
  if (mode === 'assistant') {
    const rise = 1 - (1 - ease(t)) ** 2
    return { rise, shift: rise, narrow: ease(t / 0.55), scale: 1 }
  }
  return {
    rise: 1 - (1 - ease((t - 0.08) / 0.92)) ** 2,
    shift: 1 - (1 - Math.min(1, t / 0.65)) ** 3,
    narrow: ease(t / 0.4),
    scale: 1 - 0.21 * (t < 0.4 ? ease(t / 0.4) : 1 - ease((t - 0.4) / 0.6)),
  }
}

// Capture only a local submit. History, received messages and remounted virtual
// rows must never start a send animation. A delayed server echo uses normal scroll.
export function captureSend(input: HTMLElement, list: HTMLElement | null, text: string) {
  if (!canAnimate(input) || prefersReducedMotion()) return
  const from = input.getBoundingClientRect()
  if (!from.width || !from.height) return
  const previous = new Map<HTMLElement, number>()
  list?.querySelectorAll<HTMLElement>('[data-chat-row]').forEach((row) => {
    previous.set(row, row.getBoundingClientRect().top)
  })
  return { from, previous, text, time: performance.now() }
}

export type SendOrigin = NonNullable<ReturnType<typeof captureSend>>

export function playSend(
  root: HTMLElement,
  list: HTMLElement,
  origin: SendOrigin,
  index: number,
  mode: ChatMode,
  pinOffset: number,
  onClear: () => void = () => {}
) {
  const runs: MotionAnimation[] = []
  const duration = mode === 'assistant' ? 1 / 3 : 0.5
  function play(node: HTMLElement, frame: (progress: number) => Keyframe) {
    const run = animate(node, {
      physics: {
        step: ({ position }, _, dt) => ({
          position: position + dt / duration,
          velocity: 1 / duration,
        }),
        isSettled: ({ position }) => position >= 1 - 1e-6,
      },
      from: [0],
      to: [1],
      frame: ([t]) => frame(t),
    })
    runs.push(run)
    return run
  }

  let active = true
  let raf = 0
  let attempts = 0
  let surface: HTMLElement | undefined
  // The initial Virtuoso probe may be replaced by another node with the same index.
  // Mask both before paint and restore them even if a gesture interrupts the send.
  const selector = `[data-chat-row="${index}"]`
  const masked = new Set<HTMLElement>()
  function mask() {
    const row = list.querySelector<HTMLElement>(selector)
    if (row && !masked.has(row)) {
      masked.add(row)
      row.style.opacity = '0'
    }
  }
  const observer = new MutationObserver(mask)
  observer.observe(list, { childList: true, subtree: true })
  mask()
  function clear() {
    if (!active) return
    active = false
    onClear()
    observer.disconnect()
    for (const row of masked) row.style.removeProperty('opacity')
    masked.clear()
    list.removeEventListener('scroll', measure)
    cancelAnimationFrame(raf)
    for (const run of runs.splice(0)) run.cancel()
    surface?.remove()
    list.removeEventListener('wheel', clear)
    list.removeEventListener('touchstart', clear)
  }

  // Virtuoso commits the new item and measures the footer in separate passes.
  // Wait for the real destination, never guess a row height or animate scrollTop.
  function measure() {
    cancelAnimationFrame(raf)
    const row = list.querySelector<HTMLElement>(selector)
    const bubble = row?.querySelector<HTMLElement>('[data-chat-bubble][data-align="end"]')
    const box = bubble?.getBoundingClientRect()
    const bounds = list.getBoundingClientRect()
    const scaleY = root.getBoundingClientRect().height / root.offsetHeight || 1
    const placed =
      row &&
      box &&
      box.width &&
      box.bottom <= bounds.bottom + 1 &&
      (mode === 'assistant'
        ? Math.abs(row.getBoundingClientRect().top - bounds.top - pinOffset * scaleY) < 2
        : list.scrollHeight - list.clientHeight - list.scrollTop < 2)
    if (!placed || !row || !bubble || !box) {
      if (++attempts < 10) raf = requestAnimationFrame(measure)
      else clear()
      return
    }
    if (bubble.textContent !== origin.text || box.top < bounds.top - 1 || prefersReducedMotion()) {
      clear()
      return
    }
    list.removeEventListener('scroll', measure)
    const base = root.getBoundingClientRect()
    const scaleX = base.width / root.offsetWidth || 1
    const from = origin.from
    const dy = (from.top - box.top) / scaleY
    const dx = (from.right - box.right) / scaleX
    // A text-only layer outside the clipped scroller keeps the actual, accessible
    // message in place. Never duplicate interactive descendants, ids or refs.
    const style = getComputedStyle(bubble)
    surface = document.createElement('div')
    surface.setAttribute('aria-hidden', 'true')
    surface.setAttribute('data-chat-flight', mode)
    const content = document.createElement('div')
    content.textContent = origin.text
    content.style.width = `${box.width / scaleX}px`
    content.style.boxSizing = 'border-box'
    content.style.padding = style.padding
    surface.append(content)
    Object.assign(surface.style, {
      position: 'absolute',
      pointerEvents: 'none',
      overflow: 'hidden',
      zIndex: '1',
      boxSizing: 'border-box',
      transformOrigin: 'right top',
      textAlign: 'left',
      top: `${(box.top - base.top) / scaleY - root.clientTop}px`,
      right: `${(base.right - box.right) / scaleX - root.clientLeft}px`,
      height: `${box.height / scaleY}px`,
      lineHeight: style.lineHeight,
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      letterSpacing: style.letterSpacing,
      whiteSpace: style.whiteSpace,
      overflowWrap: style.overflowWrap,
      color: style.color,
      backgroundColor: style.backgroundColor,
      borderRadius: style.borderRadius,
    })
    root.append(surface)
    for (const [element, before] of origin.previous) {
      if (!list.contains(element)) continue
      const delta = before - element.getBoundingClientRect().top
      if (Math.abs(delta) < 1 || Math.abs(delta) > bounds.height + 1) continue
      play(element, (t) => ({
        translate: `0 ${(delta / scaleY) * (1 - sendFrame(mode, t).shift)}px`,
      }))
    }

    const footer = list.querySelector<HTMLElement>('[data-chat-footer]')
    if (footer) play(footer, (t) => ({ opacity: ease((t - 0.68) / 0.32) }))
    // Two animations on one element: an animation with a layout property in it runs on the main thread as a
    // whole, and the send is exactly when that thread is busy. Kept apart, the travel stays on the compositor.
    play(surface, (t) => ({
      width: `${(box.width + (from.width - box.width) * (1 - sendFrame(mode, t).narrow)) / scaleX}px`,
    }))
    const flight = play(surface, (t) => {
      const { rise, narrow, scale } = sendFrame(mode, t)
      return {
        transform: `translate(${dx * (1 - narrow)}px, ${dy * (1 - rise)}px) scale(${scale})`,
        opacity: 0.7 + 0.3 * narrow,
      }
    })
    void flight.finished.then(clear)
  }
  list.addEventListener('wheel', clear, { passive: true })
  list.addEventListener('touchstart', clear, { passive: true })
  list.addEventListener('scroll', measure)
  raf = requestAnimationFrame(measure)
  return clear
}
