// Shared pieces of the markdown editor and viewer specs. Exports no `specs`, so the story and docs
// generators skip it.

/** A markdown document as TSX source: one quoted string per markdown line, so fences need no escaping. */
export function markdownConst(name, markdown) {
  const quote = (line) => {
    const text = line.replace(/\\/g, '\\\\')
    if (!text.includes("'")) return `'${text}'`
    if (!text.includes('"')) return `"${text}"`
    return `'${text.replace(/'/g, "\\'")}'`
  }
  const lines = markdown
    .trim()
    .split('\n')
    .map((line) => `  ${quote(line)},`)
  return `const ${name} = [\n${lines.join('\n')}\n].join('\\n')`
}

/** Inline SVG artwork. Images use data URIs because the static Storybook build blocks external URLs. */
export function artwork(label, from, to) {
  return `data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='1280' height='720' viewBox='0 0 1280 720'><defs><linearGradient id='g' x2='1' y2='1'><stop stop-color='%23${from}'/><stop offset='1' stop-color='%23${to}'/></linearGradient></defs><rect width='1280' height='720' fill='url(%23g)'/><text x='640' y='380' font-family='sans-serif' font-size='56' font-weight='600' fill='%23ffffff' text-anchor='middle'>${label}</text></svg>`
}

/** Imports and helpers the editor stories share: save status labels and a stand-in for server latency. */
export const editorExtraImports = [
  `import * as React from 'react'`,
  `import type { EditorHandle, EditorSaveStatus } from '@comwit/ui/editor'`,
  `const SAVE_LABELS: Record<EditorSaveStatus, string> = {
  saved: 'Saved',
  dirty: 'Unsaved changes',
  saving: 'Saving…',
  error: 'Save failed',
}`,
  `/** Stands in for a request to your server. */
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))`,
]

const AUTOSAVE = `# Design review, March 4

Attendees: Ava, Liam, Sofia

## Decisions

- Keep the compact toolbar on mobile
- Ship dark mode with the next release

## Follow-ups

- [ ] Liam updates the icon set
- [ ] Sofia books the usability sessions`

const DRAFT = `# Customer interview: Northwind

Northwind runs **12 warehouses** and plans routes in spreadsheets today.

- Biggest pain: rerouting when a truck breaks down
- They would pay for live traffic updates`

const READ_ONLY = `## Scheduled maintenance

On **Saturday, 02:00 to 04:00 UTC**, the dashboard is read-only while we upgrade the database.

- API requests keep working
- Scheduled exports run after the window

> Thanks for your patience.`

/**
 * Autosave, local draft and read-only stories for an editor component. `id` keeps the draft keys of the
 * editors apart when their examples share a page.
 */
export function editorStories(Component, id) {
  return {
    constants: [
      markdownConst('MEETING_NOTES', AUTOSAVE),
      markdownConst('INTERVIEW_NOTES', DRAFT),
      markdownConst('MAINTENANCE', READ_ONLY),
    ],
    stories: [
      {
        name: 'Autosave',
        description:
          'onSave turns on autosave after a pause in typing; save() on the ref saves right away. onSaveStatusChange reports the save state.',
        renderFn: `const editor = React.useRef<EditorHandle>(null)
const [status, setStatus] = React.useState<EditorSaveStatus>('saved')
const [saved, setSaved] = React.useState(MEETING_NOTES)
return (
  <div className="grid w-full max-w-2xl gap-3">
    <${Component}
      ref={editor}
      aria-label="Meeting notes"
      defaultValue={MEETING_NOTES}
      onSave={async (markdown) => {
        await wait(700)
        setSaved(markdown)
      }}
      onSaveStatusChange={setStatus}
    />
    <div className="flex items-center justify-between gap-3">
      <span role="status" className="text-body-sm text-muted-foreground">
        {SAVE_LABELS[status]}
      </span>
      <Button
        size="sm"
        variant="secondary"
        disabled={status === 'saved'}
        onClick={() => void editor.current?.save().catch(() => {})}
      >
        Save now
      </Button>
    </div>
    <pre className="max-h-56 overflow-auto rounded-control border border-border bg-muted p-3 text-caption whitespace-pre-wrap text-muted-foreground">
      {saved}
    </pre>
  </div>
)`,
      },
      {
        name: 'ManualSave',
        description:
          'autosave={false} saves only when save() is called. The save status still follows the unsaved input, so a Save button knows when it has work to do.',
        renderFn: `const editor = React.useRef<EditorHandle>(null)
const [status, setStatus] = React.useState<EditorSaveStatus>('saved')
return (
  <div className="grid w-full max-w-2xl gap-3">
    <${Component}
      ref={editor}
      aria-label="Meeting notes"
      defaultValue={MEETING_NOTES}
      autosave={false}
      warnOnLeave
      onSave={async () => {
        await wait(700)
      }}
      onSaveStatusChange={setStatus}
    />
    <div className="flex items-center justify-between gap-3">
      <span role="status" className="text-body-sm text-muted-foreground">
        {SAVE_LABELS[status]}
      </span>
      <Button
        size="sm"
        disabled={status === 'saved' || status === 'saving'}
        onClick={() => void editor.current?.save().catch(() => {})}
      >
        Save
      </Button>
    </div>
  </div>
)`,
      },
      {
        name: 'LocalDraft',
        description:
          'draftKey keeps unsaved input in localStorage. Saving always fails here: type something, then reload the page to get it back.',
        renderFn: `const [status, setStatus] = React.useState<EditorSaveStatus>('saved')
return (
  <div className="grid w-full max-w-2xl gap-2">
    <${Component}
      aria-label="Interview notes"
      defaultValue={INTERVIEW_NOTES}
      draftKey="comwit-example:${id}"
      saveRetry={0}
      onSave={async () => {
        await wait(500)
        throw new Error('Offline')
      }}
      onSaveStatusChange={setStatus}
    />
    <span role="status" className="text-body-sm text-muted-foreground">
      {SAVE_LABELS[status]}
    </span>
  </div>
)`,
      },
      {
        name: 'ReadOnly',
        description: 'editable={false} shows the document without editing controls.',
        render: `<div className="w-full max-w-2xl">
  <${Component} editable={false} aria-label="Maintenance notice" defaultValue={MAINTENANCE} />
</div>`,
      },
    ],
  }
}
