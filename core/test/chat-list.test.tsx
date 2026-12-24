import { act, cleanup, fireEvent, render } from '@testing-library/react'
import type { ReactNode, Ref } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as Chat from '../src/chat'
import { countAppended, countPrepended } from '../src/chat-rows'

// happy-dom has no layout, so Virtuoso would render no rows. This stand-in renders every row under the same
// index contract and lets a test move the list away from the bottom. Real scrolling is not covered here.
let setAtBottom: (atBottom: boolean) => void
vi.mock('react-virtuoso', () => ({
  Virtuoso: ({ data, firstItemIndex, computeItemKey, itemContent, scrollerRef, ...props }: any) => {
    setAtBottom = props.atBottomStateChange
    return (
      <div ref={scrollerRef as Ref<HTMLDivElement>}>
        {data.map((item: unknown, index: number) => {
          const row = firstItemIndex + index
          const key = computeItemKey(row, item)
          return (
            <div key={key} data-chat-row={row} data-key={key}>
              {itemContent(row, item) as ReactNode}
            </div>
          )
        })}
      </div>
    )
  },
}))

type Row = { id: string; mine?: boolean; divider?: boolean }
const row = (id: string): Row => ({ id, divider: id.startsWith('day'), mine: id.startsWith('me') })
const rows = (...ids: string[]) => ids.map(row)

function State() {
  const { atBottom, unread } = Chat.useChatListState()
  return <output>{`${atBottom ? 'bottom' : 'away'} ${unread}`}</output>
}
const thread = (items: Row[], onSend?: (text: string) => boolean) => (
  <Chat.Root style={{ position: 'relative' }}>
    <Chat.List items={items} isOwn={(item) => !!item.mine} isMessage={(item) => !item.divider}>
      {(item, index) => (
        <Chat.Message align={item.mine ? 'end' : 'start'}>
          <Chat.Bubble>{`${index}:${item.id}`}</Chat.Bubble>
        </Chat.Message>
      )}
    </Chat.List>
    <State />
    <Chat.Composer onSend={onSend}>
      <Chat.ComposerInput />
    </Chat.Composer>
  </Chat.Root>
)

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('chat rows', () => {
  it('counts prepended rows from the first shared message, ignoring a divider that stays on top', () => {
    const messages = (keys: string[]) => (index: number) => !keys[index].startsWith('day')
    const before = ['day', 'c', 'd']
    expect(countPrepended(before, ['day', 'a', 'b', 'c', 'd', 'e'], messages(before))).toBe(2)
    expect(countPrepended(before, ['day', 'c', 'd', 'e'], messages(before))).toBe(0)
    expect(countPrepended(before, ['x', 'y', 'z', 'w'], messages(before))).toBe(0)
  })

  it('counts appended rows after the last shared row, not replaced or prepended ones', () => {
    expect(countAppended(['b', 'c'], ['a', 'b', 'c'])).toBe(0)
    expect(countAppended(['b', 'c'], ['a', 'b', 'c', 'day', 'd'])).toBe(2)
    expect(countAppended(['a', 'pending'], ['a', 'confirmed'])).toBe(0)
    expect(countAppended(['a', 'pending'], ['a', 'confirmed', 'b'])).toBe(1)
    expect(countAppended(['a', 'b'], ['a'])).toBe(0)
    expect(countAppended([], ['a', 'b'])).toBe(2)
  })
})

describe('chat list', () => {
  it('counts only received messages as unread and keeps row numbers when history arrives', () => {
    const { container, rerender } = render(thread(rows('day-2', 'c', 'd')))
    const status = () => container.querySelector('output')!.textContent
    const numberOf = (key: string) =>
      container.querySelector(`[data-key="${key}"]`)!.getAttribute('data-chat-row')
    act(() => setAtBottom(false))
    const before = numberOf('c')

    rerender(thread(rows('day-1', 'a', 'day-2', 'b', 'c', 'd')))
    expect(status()).toBe('away 0')
    expect(numberOf('c')).toBe(before)
    expect(container.querySelector('[data-key="c"]')!.textContent).toBe('4:c')

    rerender(thread(rows('day-1', 'a', 'day-2', 'b', 'c', 'd', 'day-3', 'e')))
    expect(status()).toBe('away 1')
    act(() => setAtBottom(true))
    expect(status()).toBe('bottom 0')
  })

  function stubMotion() {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    vi.spyOn(HTMLElement.prototype, 'animate').mockImplementation(
      () => ({ finished: new Promise(() => {}), cancel() {} }) as unknown as Animation
    )
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 100, 34)
    )
  }
  // The arriving row stays hidden until its flight lands.
  const hidden = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>('[data-chat-row]')]
      .filter((element) => element.style.opacity === '0')
      .map((element) => element.dataset.key)
  function submit(container: HTMLElement, text: string) {
    const input = container.querySelector('textarea')!
    fireEvent.change(input, { target: { value: text } })
    fireEvent.keyDown(input, { key: 'Enter' })
    return input
  }

  it('plays a send that adds a divider and its message, but not history loaded before it', () => {
    stubMotion()
    const { container, rerender } = render(thread(rows('b')))
    submit(container, 'hello')
    rerender(thread(rows('a', 'b')))
    expect(hidden(container)).toEqual([])
    rerender(thread(rows('a', 'b', 'day-2', 'me-1')))
    expect(hidden(container)).toEqual(['me-1'])
  })

  it('puts a rejected text back and leaves no transition armed', () => {
    stubMotion()
    const { container, rerender } = render(thread(rows('a'), () => false))
    expect(submit(container, ' too long ').value).toBe(' too long ')
    rerender(thread(rows('a', 'me-1')))
    expect(hidden(container)).toEqual([])
  })
})
