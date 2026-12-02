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
      { from: '@comwit/ui-templates/input', names: ['Input'] },
      { from: '@comwit/ui-templates/segmented-control', names: ['SegmentedControl'] },
    ],
    extraImports: [
      `import * as React from 'react'`,
      `import { AlertCircleIcon, ArrowUpDownIcon, BellIcon, CheckCircle2Icon, FileTextIcon, PlusIcon, Trash2Icon, XIcon } from '@comwit/ui/icons'`,
    ],
    stories: [
      {
        name: 'Tasks',
        gallery: true,
        description:
          'A to-do list. A removed row shrinks away while the rows below move up and the card closes around them. Undo before it has gone and the exit turns around.',
        renderFn: `const next = React.useRef(5)
const [tasks, setTasks] = React.useState([
  { id: 1, label: 'Review the pull request' },
  { id: 2, label: 'Write release notes' },
  { id: 3, label: 'Update the changelog' },
  { id: 4, label: 'Reply to the design review' },
])
const [removed, setRemoved] = React.useState<{ task: { id: number; label: string }; index: number } | null>(null)
const remove = (id: number) => {
  const index = tasks.findIndex((task) => task.id === id)
  setRemoved({ task: tasks[index]!, index })
  setTasks((list) => list.filter((task) => task.id !== id))
}
const undo = () => {
  if (!removed) return
  setTasks((list) => [...list.slice(0, removed.index), removed.task, ...list.slice(removed.index)])
  setRemoved(null)
}
const add = () => {
  const id = next.current++
  setTasks((list) => [{ id, label: 'New task ' + id }, ...list])
}
return (
  <div className="grid w-80 gap-3">
    <div className="rounded-card border border-border bg-card p-3">
      <div className="relative flex flex-col gap-2">
        <Presence preset="pop" layout>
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
                onClick={() => remove(task.id)}
              >
                <XIcon />
              </Button>
            </div>
          ))}
        </Presence>
      </div>
      <div className="flex items-center justify-between px-1 pt-3 text-caption text-soft-foreground">
        {tasks.length} open
        <Button variant="link" size="sm" className="h-auto px-0" disabled={!removed} onClick={undo}>
          Undo
        </Button>
      </div>
    </div>
    <Button variant="outline" size="sm" className="w-fit" onClick={add}>
      <PlusIcon />
      Add task
    </Button>
  </div>
)`,
      },
      {
        name: 'Filter',
        description:
          'A project grid with a team filter and a sort order. Cards that no longer match leave, the rest move into place, and switching back before they have gone brings them back from where they are.',
        renderFn: `const projects = [
  { id: 'atlas', name: 'Atlas', team: 'design', updated: 3 },
  { id: 'beacon', name: 'Beacon', team: 'engineering', updated: 1 },
  { id: 'cinder', name: 'Cinder', team: 'design', updated: 6 },
  { id: 'delta', name: 'Delta', team: 'engineering', updated: 2 },
  { id: 'ember', name: 'Ember', team: 'engineering', updated: 5 },
  { id: 'fable', name: 'Fable', team: 'design', updated: 4 },
]
const [team, setTeam] = React.useState('all')
const [recent, setRecent] = React.useState(false)
const shown = projects
  .filter((project) => team === 'all' || project.team === team)
  .sort((a, b) => (recent ? a.updated - b.updated : a.name.localeCompare(b.name)))
return (
  <div className="grid w-96 gap-3">
    <div className="flex items-center justify-between gap-2">
      <SegmentedControl
        aria-label="Team"
        value={team}
        onValueChange={setTeam}
        options={[
          { value: 'all', label: 'All' },
          { value: 'design', label: 'Design' },
          { value: 'engineering', label: 'Engineering' },
        ]}
      />
      <Button variant="outline" size="sm" onClick={() => setRecent((value) => !value)}>
        <ArrowUpDownIcon />
        {recent ? 'Recent' : 'A to Z'}
      </Button>
    </div>
    <div className="relative grid grid-cols-3 gap-3">
      <Presence preset="pop" layout>
        {shown.map((project) => (
          <div
            key={project.id}
            className="grid gap-2 rounded-card border border-border bg-card p-3 shadow-card"
          >
            <FileTextIcon className="size-5 text-soft-foreground" />
            <p className="text-body-sm font-semibold text-foreground">{project.name}</p>
            <p className="text-caption text-soft-foreground">{project.updated}d ago</p>
          </div>
        ))}
      </Presence>
    </div>
    <p className="text-caption text-soft-foreground">{shown.length} projects</p>
  </div>
)`,
      },
      {
        name: 'View',
        description:
          'Nothing is added or removed: the container switches between a column and a row. Presence notices the class change, moves the children, and springs the container to its new shape.',
        renderFn: `const [view, setView] = React.useState('column')
const people = ['Ada', 'Grace', 'Linus', 'Margaret']
return (
  <div className="grid w-96 gap-4">
    <SegmentedControl
      aria-label="View"
      value={view}
      onValueChange={setView}
      options={[
        { value: 'column', label: 'Column' },
        { value: 'row', label: 'Row' },
      ]}
    />
    <div className="h-72">
      <div
        className={
          (view === 'column' ? 'flex-col' : 'flex-row') + ' flex w-fit gap-3 rounded-card bg-muted p-3'
        }
      >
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
  </div>
)`,
      },
      {
        name: 'Expand',
        description:
          'Dashboard tiles: the chosen one takes two columns. layout="size" also scales children from their old size. Use it for boxes without text; text stretches while it plays.',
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
          'A tag field. New tags pop in at the end, a removed one pulls the others along the line and up from the next one, and the field grows and shrinks with its rows.',
        renderFn: `const [tags, setTags] = React.useState(['Design', 'Engineering', 'Marketing', 'Sales'])
const [draft, setDraft] = React.useState('')
const add = (event: React.FormEvent) => {
  event.preventDefault()
  const tag = draft.trim()
  if (tag && !tags.includes(tag)) setTags((list) => [...list, tag])
  setDraft('')
}
return (
  <form className="grid w-80 gap-2" onSubmit={add}>
    <div className="rounded-control border border-input p-2">
      <div className="relative flex flex-wrap gap-2">
        <Presence preset="pop" layout>
          {tags.map((tag) => (
            <Chip key={tag} variant="soft" onDelete={() => setTags((list) => list.filter((item) => item !== tag))}>
              {tag}
            </Chip>
          ))}
        </Presence>
      </div>
    </div>
    <div className="flex gap-2">
      <Input
        aria-label="New tag"
        placeholder="Add a tag"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      <Button type="submit" variant="outline">
        <PlusIcon />
        Add
      </Button>
    </div>
  </form>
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
        name: 'Confirm',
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
      {open && <div key="scrim" className="absolute inset-0 bg-overlay" onClick={() => setOpen(false)} />}
    </Presence>
    <Presence in={fly({ y: 12, scale: 0.94, spring: { duration: 0.3, bounce: 0.2 } })} out={fly({ y: 8, scale: 0.96 })}>
      {open && (
        <div
          key="dialog"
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
      {
        name: 'Message',
        description:
          'An inline form error. What has to move, the button below, is not a child of Presence, so the collapse preset opens and closes the message\'s own height and real layout pushes the rest.',
        renderFn: `const [email, setEmail] = React.useState('ada@')
const [checked, setChecked] = React.useState(false)
const invalid = checked && !/^[^@ ]+@[^@ ]+\\.[^@ ]+$/.test(email)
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
      placeholder="you@example.com"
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
    ],
  },
]
