export const specs = [
  {
    title: 'Presence',
    slug: 'presence',
    covers: ['presence'],
    imports: [
      { from: '@comwit/ui-templates/presence', names: ['Presence'] },
      { from: '@comwit/ui/motion', names: ['fade', 'fly'] },
      { from: '@comwit/ui-templates/button', names: ['Button'] },
      { from: '@comwit/ui-templates/chip', names: ['Chip'] },
      { from: '@comwit/ui-templates/segmented-control', names: ['SegmentedControl'] },
    ],
    extraImports: [
      `import * as React from 'react'`,
      `import { ArrowUpDownIcon, BellIcon, CheckCircle2Icon, PlusIcon, Trash2Icon, XIcon } from '@comwit/ui/icons'`,
    ],
    stories: [
      {
        name: 'List',
        gallery: true,
        description:
          'Rows open when added and close when removed. The collapse preset animates the row\'s own height, so the rows below and the card around them follow.',
        renderFn: `const next = React.useRef(4)
const [tasks, setTasks] = React.useState([
  { id: 1, label: 'Review the pull request' },
  { id: 2, label: 'Write release notes' },
  { id: 3, label: 'Update the changelog' },
])
const add = () => {
  const id = next.current++
  setTasks((list) => [{ id, label: 'New task ' + id }, ...list])
}
return (
  <div className="grid w-80 gap-3">
    <Button variant="outline" size="sm" className="w-fit" onClick={add}>
      <PlusIcon />
      Add task
    </Button>
    <div className="flex flex-col gap-2 rounded-card border border-border bg-card p-3">
      <Presence preset="collapse">
        {tasks.map((task) => (
          <div
            key={task.id}
            className="flex items-center justify-between gap-3 rounded-control bg-muted px-3 py-2 text-body-sm text-foreground"
          >
            {task.label}
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label={'Remove ' + task.label}
              onClick={() => setTasks((list) => list.filter((item) => item.id !== task.id))}
            >
              <XIcon />
            </Button>
          </div>
        ))}
      </Presence>
      <p className="px-1 text-caption text-soft-foreground">{tasks.length} open</p>
    </div>
  </div>
)`,
      },
      {
        name: 'Grid',
        description:
          'With layout, the rest of the grid moves into the place of a removed card while it shrinks away. Shuffle reorders the same cards; nothing enters or leaves.',
        renderFn: `const next = React.useRef(7)
const [cards, setCards] = React.useState([1, 2, 3, 4, 5, 6])
const shuffle = () =>
  setCards((list) => {
    const result = [...list]
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[result[i], result[j]] = [result[j]!, result[i]!]
    }
    return result
  })
return (
  <div className="grid w-96 gap-3">
    <div className="flex gap-2">
      <Button variant="outline" size="sm" onClick={() => setCards((list) => [...list, next.current++])}>
        <PlusIcon />
        Add
      </Button>
      <Button variant="outline" size="sm" onClick={shuffle}>
        <ArrowUpDownIcon />
        Shuffle
      </Button>
    </div>
    <div className="relative grid min-h-32 grid-cols-3 gap-3">
      <Presence preset="pop" layout>
        {cards.map((card) => (
          <button
            key={card}
            type="button"
            aria-label={'Remove card ' + card}
            onClick={() => setCards((list) => list.filter((item) => item !== card))}
            className="grid aspect-square place-items-center rounded-card border border-border bg-card text-title-sm font-semibold text-foreground shadow-card"
          >
            {card}
          </button>
        ))}
      </Presence>
    </div>
    <p className="text-caption text-soft-foreground">Click a card to remove it.</p>
  </div>
)`,
      },
      {
        name: 'Direction',
        description:
          'Nothing is added or removed: the container switches between a column and a row, and Presence notices the class change and moves the children.',
        renderFn: `const [direction, setDirection] = React.useState('column')
const people = ['Ada', 'Grace', 'Linus', 'Margaret']
return (
  <div className="grid w-96 gap-4">
    <SegmentedControl
      aria-label="Direction"
      value={direction}
      onValueChange={setDirection}
      options={[
        { value: 'column', label: 'Column' },
        { value: 'row', label: 'Row' },
      ]}
    />
    <div className={direction === 'column' ? 'flex h-72 flex-col items-start gap-3' : 'flex h-72 flex-row items-start gap-3'}>
      <Presence preset="none" layout>
        {people.map((name) => (
          <div
            key={name}
            className="flex size-16 flex-col items-center justify-center gap-1 rounded-card border border-border bg-card text-caption font-semibold text-foreground shadow-card"
          >
            <span className="grid size-7 place-items-center rounded-full bg-primary text-primary-foreground">
              {name[0]}
            </span>
            {name}
          </div>
        ))}
      </Presence>
    </div>
  </div>
)`,
      },
      {
        name: 'Resize',
        description:
          'layout="size" also scales children from their old size. Use it for boxes without text; text stretches while it plays.',
        renderFn: `const [wide, setWide] = React.useState(0)
return (
  <div className="grid w-96 gap-3">
    <div className="grid grid-cols-4 gap-3">
      <Presence preset="none" layout="size">
        {[0, 1, 2, 3, 4, 5].map((tile) => (
          <button
            key={tile}
            type="button"
            aria-label={'Expand tile ' + (tile + 1)}
            onClick={() => setWide(tile)}
            className={(tile === wide ? 'col-span-2 bg-primary ' : 'bg-muted ') + 'h-16 rounded-card'}
          />
        ))}
      </Presence>
    </div>
    <p className="text-caption text-soft-foreground">Click a tile to give it two columns.</p>
  </div>
)`,
      },
      {
        name: 'Tags',
        description:
          'A wrapping row of chips. Removing one pulls the others along the line and up from the next one.',
        renderFn: `const all = ['Design', 'Engineering', 'Marketing', 'Sales', 'Support', 'Finance', 'Legal', 'People']
const [tags, setTags] = React.useState(all.slice(0, 6))
const rest = all.filter((tag) => !tags.includes(tag))
return (
  <div className="grid w-80 gap-3">
    <div className="relative flex min-h-20 flex-wrap content-start gap-2">
      <Presence preset="pop" layout>
        {tags.map((tag) => (
          <Chip key={tag} variant="soft" onDelete={() => setTags((list) => list.filter((item) => item !== tag))}>
            {tag}
          </Chip>
        ))}
      </Presence>
    </div>
    <Button
      variant="outline"
      size="sm"
      className="w-fit"
      disabled={!rest.length}
      onClick={() => setTags((list) => [rest[0]!, ...list])}
    >
      <PlusIcon />
      Add tag
    </Button>
  </div>
)`,
      },
      {
        name: 'Notifications',
        description:
          'A toast stack built from plain elements: a new notice rises in at the bottom, a dismissed one fades out in place, and the stack closes up.',
        renderFn: `const next = React.useRef(3)
const [notices, setNotices] = React.useState([
  { id: 1, text: 'Deployment finished' },
  { id: 2, text: 'Invoice sent to Acme' },
])
const dismiss = (id: number) => setNotices((list) => list.filter((notice) => notice.id !== id))
return (
  <div className="grid w-80 gap-3">
    <Button
      variant="outline"
      size="sm"
      className="w-fit"
      onClick={() => {
        const id = next.current++
        setNotices((list) => [...list, { id, text: 'Notification ' + id }])
      }}
    >
      <BellIcon />
      Notify
    </Button>
    <div className="relative flex h-64 flex-col justify-end gap-2">
      <Presence preset="rise" layout>
        {notices.map((notice) => (
          <div
            key={notice.id}
            role="status"
            className="flex items-center gap-3 rounded-card border border-border bg-card px-4 py-3 text-body-sm text-foreground shadow-card"
          >
            <CheckCircle2Icon className="size-4 text-success" />
            <span className="flex-1">{notice.text}</span>
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label="Dismiss"
              onClick={() => dismiss(notice.id)}
            >
              <XIcon />
            </Button>
          </div>
        ))}
      </Presence>
    </div>
  </div>
)`,
      },
      {
        name: 'Panel',
        description:
          'A single conditional child: an inline confirmation that scales in over a scrim and plays its exit after React has removed it. in and out take any transition.',
        renderFn: `const [open, setOpen] = React.useState(false)
return (
  <div className="relative grid h-64 w-96 place-items-center overflow-hidden rounded-card border border-border bg-muted">
    <Button variant="destructive" size="sm" onClick={() => setOpen(true)}>
      <Trash2Icon />
      Delete project
    </Button>
    <Presence in={fade()} out={fade({ spring: { duration: 0.25 } })}>
      {open && <div className="absolute inset-0 bg-overlay" onClick={() => setOpen(false)} />}
    </Presence>
    <Presence in={fly({ y: 12, scale: 0.94, spring: { duration: 0.3, bounce: 0.2 } })} out={fly({ y: 8, scale: 0.96 })}>
      {open && (
        <div
          role="alertdialog"
          aria-label="Delete project"
          className="absolute grid w-72 gap-3 rounded-card border border-border bg-card p-4 shadow-card"
        >
          <p className="text-body-sm font-semibold text-foreground">Delete this project?</p>
          <p className="text-body-sm text-soft-foreground">This cannot be undone.</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" size="sm" onClick={() => setOpen(false)}>
              Delete
            </Button>
          </div>
        </div>
      )}
    </Presence>
  </div>
)`,
      },
    ],
  },
]
