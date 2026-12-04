import { editorExtraImports, editorStories, markdownConst } from './_markdown-examples.mjs'

const common = editorStories('BlockEditor', 'block-editor')

const PLAN = `# Atlas launch plan

Atlas 2.0 ships to every workspace on **March 9**.

## Milestones

| Milestone | Owner | Date |
| --- | --- | --- |
| Feature freeze | Liam | Feb 20 |
| Beta for design partners | Sofia | Feb 27 |
| General availability | Ava | Mar 9 |

## Checklist

- [x] Pricing page copy
- [ ] Launch email
- [ ] Status page update

## Rollout

\`\`\`ts
await atlas.features.enable('search-v2', { workspace: 'acme' })
\`\`\``

const ASSETS = `## Launch assets

Add the product shots and the press kit below.`

const STANDUP = `## Standup, Tuesday

- Search beta is with the design partners`

const COMMENT = `Looks good to me. Can we move the **launch email** to Monday?`

const MEETING = `### Meeting notes

**Attendees:** names

**Agenda**

1. Action items from last time
2. Open questions

**Action items**

- [ ] Owner: task, due date`

export const specs = [
  {
    title: 'BlockEditor',
    slug: 'block-editor',
    covers: ['block-editor'],
    imports: [
      { from: '@comwit/ui-templates/block-editor', names: ['BlockEditor'] },
      { from: '@comwit/ui-templates/button', names: ['Button'] },
    ],
    extraImports: [
      ...editorExtraImports,
      markdownConst('LAUNCH_PLAN', PLAN),
      markdownConst('LAUNCH_ASSETS', ASSETS),
      markdownConst('STANDUP', STANDUP),
      markdownConst('COMMENT', COMMENT),
      markdownConst('MEETING_TEMPLATE', MEETING),
      ...common.constants,
      `const TEAM = [
  { key: 'ava', label: 'Ava Chen', href: '/people/ava', kind: 'user', description: 'Product lead' },
  { key: 'liam', label: 'Liam Patel', href: '/people/liam', kind: 'user' },
  { key: 'sofia', label: 'Sofia Rossi', href: '/people/sofia', kind: 'user' },
  { key: 'brief', label: 'Launch brief', href: '/docs/launch-brief', kind: 'doc' },
  { key: 'qa', label: 'Final QA pass', href: '/tasks/142', kind: 'task', description: 'Due Friday' },
]`,
      `const CALENDAR_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/></svg>'`,
    ],
    stories: [
      {
        name: 'Default',
        gallery: true,
        description:
          'Type / for the block menu, drag the handle to move a block, select text to format it. Reads and writes markdown.',
        render: `<div className="w-full max-w-2xl">
  <BlockEditor aria-label="Launch plan" defaultValue={LAUNCH_PLAN} />
</div>`,
      },
      ...common.stories,
      {
        name: 'Uploads',
        description:
          'onImageUpload and onFileUpload upload picked, pasted and dropped files. Images get resize and caption; other files become attachment cards.',
        render: `<div className="w-full max-w-2xl">
  <BlockEditor
    aria-label="Launch assets"
    defaultValue={LAUNCH_ASSETS}
    onImageUpload={async (file) => {
      await wait(1200)
      return URL.createObjectURL(file)
    }}
    onFileUpload={async (file) => {
      await wait(1200)
      return URL.createObjectURL(file)
    }}
  />
</div>`,
      },
      {
        name: 'Mentions',
        description: 'Type @ to mention a teammate, document or task from mentions.',
        render: `<div className="w-full max-w-2xl">
  <BlockEditor aria-label="Standup notes" defaultValue={STANDUP} mentions={TEAM} />
</div>`,
      },
      {
        name: 'Features',
        description:
          'features turns parts off: here a comment box without tables, code, math or files.',
        render: `<div className="w-full max-w-lg">
  <BlockEditor
    aria-label="Comment"
    defaultValue={COMMENT}
    features={{ table: false, codeBlock: false, math: false, fileBlock: false }}
  />
</div>`,
      },
      {
        name: 'SlashItems',
        description:
          'slashItems rebuilds the / menu: here math is removed and a meeting notes template added.',
        render: `<div className="w-full max-w-2xl">
  <BlockEditor
    aria-label="Notes"
    placeholder="Type / for blocks and templates"
    slashItems={(defaults) => [
      ...defaults.filter((item) => item.key !== 'math'),
      {
        key: 'meeting-notes',
        group: 'templates',
        groupLabel: 'Templates',
        label: 'Meeting notes',
        icon: CALENDAR_ICON,
        onSelect: ({ insertMarkdown }) => insertMarkdown(MEETING_TEMPLATE),
      },
    ]}
  />
</div>`,
      },
    ],
  },
]
