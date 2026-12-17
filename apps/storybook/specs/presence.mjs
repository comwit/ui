const row = 'flex items-center justify-between gap-3 rounded-control bg-muted px-3 py-2 text-body-sm text-foreground'
// For rows that sit straight on the page: a gray fill would vanish on a gray stage.
const paperRow =
  'flex items-center justify-between gap-3 rounded-control border border-border bg-card px-3 py-2 text-body-sm text-foreground'
const tile =
  'grid place-items-center rounded-card border border-border bg-card text-body-sm font-semibold text-foreground shadow-card'

export const specs = [
  {
    title: 'Presence',
    slug: 'presence',
    covers: ['presence'],
    imports: [
      { from: '@comwit/ui-templates/presence', names: ['Presence'] },
      { from: '@comwit/ui', names: ['useLayoutId'] },
      { from: '@comwit/ui/motion', names: ['doubleSpring', 'fade', 'fly', 'inertia', 'spring'] },
      { from: '@comwit/ui-templates/button', names: ['Button'] },
      { from: '@comwit/ui-templates/input', names: ['Input'] },
    ],
    extraImports: [
      `import * as React from 'react'`,
      `import { AlertCircleIcon, ArrowUpDownIcon, BellIcon, CheckCircle2Icon, ChevronLeftIcon, ChevronRightIcon, PlusIcon, Trash2Icon, XIcon } from '@comwit/ui/icons'`,
    ],
    stories: [
      {
        name: 'List',
        gallery: true,
        description:
          'Add and remove rows. With layout the rows below move up, the footer under them follows, and the card closes around them.',
        renderFn: `const next = React.useRef(4)
const [tasks, setTasks] = React.useState([1, 2, 3])
return (
  <div className="grid w-80 gap-3">
    <div className="relative flex flex-col gap-2 rounded-card border border-border bg-card p-3">
      <Presence preset="pop" layout>
        {tasks.map((task) => (
          <div key={task} className="${row}">
            Task {task}
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label={'Remove task ' + task}
              onClick={() => setTasks((list) => list.filter((item) => item !== task))}
            >
              <XIcon />
            </Button>
          </div>
        ))}
      </Presence>
      <p className="px-1 text-caption text-soft-foreground">{tasks.length} open</p>
    </div>
    <Button variant="outline" size="sm" className="w-fit" onClick={() => setTasks((list) => [next.current++, ...list])}>
      <PlusIcon />
      Add task
    </Button>
  </div>
)`,
      },
      {
        name: 'Toggle',
        description: 'The smallest case: one conditional child. It plays in when it appears and plays out before it is unmounted.',
        renderFn: `const [open, setOpen] = React.useState(true)
return (
  <div className="grid h-24 w-72 content-start gap-3">
    <Button variant="outline" size="sm" className="w-fit" onClick={() => setOpen((value) => !value)}>
      {open ? 'Hide' : 'Show'}
    </Button>
    <Presence preset="rise">
      {open && (
        <p key="hint" className="${paperRow}">
          Saved to drafts.
        </p>
      )}
    </Presence>
  </div>
)`,
      },
      {
        name: 'Undo',
        description:
          'A leaving child stays mounted. Type in a row, remove it, and undo before it has gone: the exit turns around and the text is still there.',
        renderFn: `const [notes, setNotes] = React.useState(['a', 'b', 'c'])
const [removed, setRemoved] = React.useState<string | null>(null)
return (
  <div className="grid w-80 gap-3">
    <div className="relative flex flex-col gap-2">
      <Presence preset="pop" layout>
        {notes.map((note) => (
          <div key={note} className="flex gap-2">
            <Input aria-label={'Note ' + note} defaultValue={'Note ' + note} />
            <Button
              variant="ghost"
              size="icon"
              aria-label={'Remove note ' + note}
              onClick={() => {
                setNotes((list) => list.filter((item) => item !== note))
                setRemoved(note)
              }}
            >
              <XIcon />
            </Button>
          </div>
        ))}
      </Presence>
    </div>
    <Button
      variant="outline"
      size="sm"
      className="w-fit"
      disabled={!removed}
      onClick={() => {
        if (removed) setNotes((list) => [...list, removed].sort())
        setRemoved(null)
      }}
    >
      Undo
    </Button>
  </div>
)`,
      },
      {
        name: 'Reorder',
        description: 'Change the order of the array and each child travels to its new slot. Nothing enters or leaves.',
        renderFn: `const [cards, setCards] = React.useState([1, 2, 3, 4, 5, 6])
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
  <div className="grid w-72 gap-3">
    <Button variant="outline" size="sm" className="w-fit" onClick={shuffle}>
      <ArrowUpDownIcon />
      Shuffle
    </Button>
    <div className="grid grid-cols-3 gap-3">
      <Presence preset="none" layout>
        {cards.map((card) => (
          <div key={card} className="${tile} aspect-square">
            {card}
          </div>
        ))}
      </Presence>
    </div>
  </div>
)`,
      },
      {
        name: 'Direction',
        description:
          'Nothing is added or removed: the container switches between a column and a row. Presence notices the class change, moves the children, and springs the container to its new shape.',
        renderFn: `const [row, setRow] = React.useState(false)
return (
  <div className="grid h-72 w-80 content-start gap-3">
    <Button variant="outline" size="sm" className="w-fit" onClick={() => setRow((value) => !value)}>
      {row ? 'Column' : 'Row'}
    </Button>
    <div className={(row ? 'flex-row' : 'flex-col') + ' flex w-fit gap-3 rounded-card border border-border bg-background p-3'}>
      <Presence preset="none" layout>
        {['A', 'B', 'C'].map((name) => (
          <div key={name} className="${tile} size-14">
            {name}
          </div>
        ))}
      </Presence>
    </div>
  </div>
)`,
      },
      {
        name: 'Expand',
        description:
          'layout="size" also scales children from their old size. Use it for boxes without text; text stretches while it plays.',
        renderFn: `const [wide, setWide] = React.useState(0)
return (
  <div className="grid w-80 grid-cols-4 gap-3">
    <Presence preset="none" layout="size">
      {[0, 1, 2, 3, 4, 5].map((tile) => (
        <button
          key={tile}
          type="button"
          aria-label={'Expand tile ' + (tile + 1)}
          onClick={() => setWide(tile)}
          className={(tile === wide ? 'col-span-2 border-primary bg-primary ' : 'border-border bg-card ') + 'h-14 rounded-card border'}
        />
      ))}
    </Presence>
  </div>
)`,
      },
      {
        name: 'Steps',
        description:
          'mode="wait" holds the new child back until the old one has gone. in and out are read when a child arrives or leaves, so they follow the direction without it being passed to the child.',
        renderFn: `const [step, setStep] = React.useState(1)
const [forward, setForward] = React.useState(true)
const go = (by: number) => {
  setForward(by > 0)
  setStep((value) => Math.min(4, Math.max(1, value + by)))
}
const offset = forward ? 24 : -24
return (
  <div className="grid w-72 gap-3">
    <div className="grid h-20 place-items-center overflow-hidden rounded-card border border-border bg-card">
      <Presence mode="wait" in={fly({ x: offset })} out={fly({ x: -offset, physics: spring({ duration: 0.15 }) })}>
        <p key={step} className="text-body-sm font-semibold text-foreground">
          Step {step} of 4
        </p>
      </Presence>
    </div>
    <div className="flex justify-between">
      <Button variant="outline" size="sm" disabled={step === 1} onClick={() => go(-1)}>
        <ChevronLeftIcon />
        Back
      </Button>
      <Button variant="outline" size="sm" disabled={step === 4} onClick={() => go(1)}>
        Next
        <ChevronRightIcon />
      </Button>
    </div>
  </div>
)`,
      },
      {
        name: 'Stagger',
        description: 'stagger delays each child that appears in the same change, so a list fills in one row after another.',
        renderFn: `const [shown, setShown] = React.useState(true)
return (
  <div className="grid h-48 w-72 content-start gap-3">
    <Button variant="outline" size="sm" className="w-fit" onClick={() => setShown((value) => !value)}>
      {shown ? 'Clear' : 'Load'}
    </Button>
    <div className="flex flex-col gap-2">
      <Presence preset="rise" stagger={0.06} initial>
        {shown && ['Inbox', 'Drafts', 'Sent', 'Archive'].map((name) => (
          <div key={name} className="${paperRow}">
            {name}
          </div>
        ))}
      </Presence>
    </div>
  </div>
)`,
      },
      {
        name: 'Tabs',
        description:
          'useLayoutId moves one thing between elements. The underline is rendered by whichever tab is active, and travels from the old tab to the new one.',
        renderFn: `const tabs = ['Overview', 'Activity', 'Settings']
const [active, setActive] = React.useState(tabs[0])
const underline = useLayoutId<HTMLSpanElement>('presence-story-tabs')
return (
  <div className="flex w-80 gap-1 border-b border-border">
    {tabs.map((tab) => (
      <button
        key={tab}
        type="button"
        onClick={() => setActive(tab)}
        className={(tab === active ? 'text-foreground ' : 'text-soft-foreground ') + 'relative px-3 py-2 text-body-sm font-semibold'}
      >
        {tab}
        {tab === active && <span ref={underline} className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-primary" />}
      </button>
    ))}
  </div>
)`,
      },
      {
        name: 'Open',
        description:
          'Two elements can hold one layout id. The panel starts on the card and hides it; when the panel goes, the card comes back from where the panel was.',
        renderFn: `const [open, setOpen] = React.useState(false)
const card = useLayoutId<HTMLButtonElement>('presence-story-open')
const panel = useLayoutId<HTMLButtonElement>('presence-story-open')
return (
  <div className="relative grid h-56 w-80 place-items-end rounded-card border border-border bg-muted p-3">
    <button ref={card} type="button" aria-label="Open" onClick={() => setOpen(true)} className="size-14 rounded-card bg-primary" />
    {open && (
      <button
        ref={panel}
        type="button"
        aria-label="Close"
        onClick={() => setOpen(false)}
        className="absolute inset-3 rounded-card bg-primary"
      />
    )}
  </div>
)`,
      },
      {
        name: 'Message',
        description:
          'An inline form error. What has to move, the button below, is not a child of Presence, so the collapse preset opens and closes the message\'s own height and real layout pushes the rest.',
        renderFn: `const [email, setEmail] = React.useState('ada@')
const [checked, setChecked] = React.useState(false)
const invalid = checked && !email.includes('.')
return (
  <form
    className="grid w-80 gap-2"
    onSubmit={(event) => {
      event.preventDefault()
      setChecked(true)
    }}
  >
    <Input
      aria-label="Email"
      aria-invalid={invalid}
      value={email}
      onChange={(event) => {
        setEmail(event.target.value)
        setChecked(false)
      }}
    />
    <Presence preset="collapse">
      {invalid && (
        <p key="error" role="alert" className="flex items-center gap-1.5 text-caption text-destructive">
          <AlertCircleIcon className="size-3.5" />
          Enter a complete email address.
        </p>
      )}
    </Presence>
    <Button type="submit" className="w-fit">
      Continue
    </Button>
  </form>
)`,
      },
      {
        name: 'Notifications',
        description:
          'A toast stack built from plain elements: a new notice rises in at the bottom, a dismissed one fades out in place, and the stack closes up.',
        renderFn: `const next = React.useRef(3)
const [notices, setNotices] = React.useState([1, 2])
return (
  <div className="grid w-80 gap-3">
    <Button variant="outline" size="sm" className="w-fit" onClick={() => setNotices((list) => [...list, next.current++])}>
      <BellIcon />
      Notify
    </Button>
    <div className="relative flex h-56 flex-col justify-end gap-2">
      <Presence preset="rise" layout>
        {notices.map((notice) => (
          <div
            key={notice}
            role="status"
            className="flex items-center gap-3 rounded-card border border-border bg-card px-4 py-3 text-body-sm text-foreground shadow-card"
          >
            <CheckCircle2Icon className="size-4 text-success" />
            <span className="flex-1">Notification {notice}</span>
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label="Dismiss"
              onClick={() => setNotices((list) => list.filter((item) => item !== notice))}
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
        name: 'Confirm',
        description:
          'An inline confirmation over a scrim. Each is a conditional child with its own transition; reopening while it closes turns the exit around.',
        renderFn: `const [open, setOpen] = React.useState(false)
return (
  <div className="relative grid h-56 w-80 place-items-center overflow-hidden rounded-card border border-border bg-muted">
    <Button variant="destructive" size="sm" onClick={() => setOpen(true)}>
      <Trash2Icon />
      Delete project
    </Button>
    <Presence transition={fade()}>
      {open && <div key="scrim" className="absolute inset-0 bg-overlay" onClick={() => setOpen(false)} />}
    </Presence>
    <Presence in={fly({ y: 12, scale: 0.94, physics: spring({ duration: 0.3, bounce: 0.2 }) })} out={fly({ y: 8, scale: 0.96 })}>
      {open && (
        <div
          key="dialog"
          role="alertdialog"
          aria-label="Delete project"
          className="absolute grid w-64 gap-3 rounded-card border border-border bg-card p-4 shadow-card"
        >
          <p className="text-body-sm font-semibold text-foreground">Delete this project?</p>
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
      {
        name: 'Physics',
        description:
          'What moves a child belongs to its transition. A chip arrives on a spring, a wide one on a double spring that eases in, and a removed one speeds away on inertia. The ones that stay close the gap on a double spring.',
        renderFn: `const next = React.useRef(4)
const [chips, setChips] = React.useState([
  { id: 1, kind: 'chip' },
  { id: 2, kind: 'wide' },
  { id: 3, kind: 'chip' },
])
const add = (kind: string) => setChips((list) => [{ id: next.current++, kind }, ...list])
return (
  <div className="grid w-80 gap-3">
    <div className="flex gap-2">
      <Button variant="outline" size="sm" onClick={() => add('chip')}>
        <PlusIcon />
        Chip
      </Button>
      <Button variant="outline" size="sm" onClick={() => add('wide')}>
        <PlusIcon />
        Wide
      </Button>
    </div>
    <div className="relative flex h-40 flex-wrap content-start gap-2">
      <Presence
        in={(element) =>
          fly({
            y: 14,
            physics:
              element.dataset.kind === 'wide'
                ? doubleSpring({ duration: 0.35 })
                : spring({ duration: 0.3, bounce: 0.2 }),
          })
        }
        out={fly({ y: 14, physics: inertia({ acceleration: 30, resistance: 1.5 }) })}
        layout
        layoutPhysics={doubleSpring({ duration: 0.25 })}
      >
        {chips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            data-kind={chip.kind}
            aria-label={'Remove ' + chip.kind + ' ' + chip.id}
            onClick={() => setChips((list) => list.filter((item) => item.id !== chip.id))}
            className={'${tile} h-12 ' + (chip.kind === 'wide' ? 'w-40' : 'w-[4.5rem]')}
          >
            {chip.id}
          </button>
        ))}
      </Presence>
    </div>
  </div>
)`,
      },
    ],
  },
]
