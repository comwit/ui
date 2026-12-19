import {
  artwork,
  editorExtraImports,
  editorStories,
  markdownConst,
} from './_markdown-examples.mjs'

const common = editorStories('BlockEditor', 'block-editor')

const PLAN = `# Atlas launch plan

Atlas 2.0 ships to every workspace on **March 9**.

> [!NOTE]
> Type \`/\` to add a block: callouts, toggles, tables, code and images.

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
\`\`\`

<details>
<summary>Rollback plan</summary>

Turn the flag off for the workspace. Drafts and saved searches are kept.

</details>`

// Markdown image URLs cannot hold spaces or angle brackets, so the artwork is percent-encoded.
const DASHBOARD = artwork('Dashboard', '4f46e5', '06b6d4').replace(
  /[ <>']/g,
  (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
)

const BLOCKS = `# Product handbook

Everything the team needs to ship: how we plan, write and review. Edit any block, or type \`/\` to add one.

## Writing

Keep paragraphs short. Use **bold** for the one thing to remember, *italics* for a term, ~~strikethrough~~ for what changed, \`inline code\` for names in the product, and [links](https://example.com) for the source.

> Write the announcement first. If it is hard to write, the feature is not ready.

> [!TIP]
> Click the icon to switch between note, tip, important, warning and caution.

<details>
<summary>Why we write the announcement first</summary>

It forces the question of who the change is for. A toggle keeps **any block** inside.

- Lists
- Code, tables and images

</details>

### Lists

- Plan in weekly cycles
- Review in pairs
  - Author walks through the change
  - Reviewer tries it before reading the diff
- Ship on Tuesdays

1. Open a draft
2. Ask for a review
3. Merge after the checks pass

- [x] Write the brief
- [ ] Record the demo
- [ ] Publish the changelog

---

## Reference

| Stage | Owner | Exit criteria |
| --- | --- | --- |
| Discovery | Product | Problem statement approved |
| Build | Engineering | Checks pass on main |
| Launch | Marketing | Changelog published |

\`\`\`ts
export async function publish(entry: Entry) {
  const draft = await drafts.find(entry.id)
  return changelog.publish({ ...draft, at: new Date() })
}
\`\`\`

![The new dashboard](${DASHBOARD}#1280x720w480 "The new dashboard")

[product-handbook.pdf](/examples/product-handbook.pdf "cw-file:application/pdf:2483120")`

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
    layout: 'padded',
    covers: ['block-editor'],
    imports: [
      { from: '@comwit/ui-templates/block-editor', names: ['BlockEditor'] },
      { from: '@comwit/ui-templates/button', names: ['Button'] },
    ],
    extraImports: [
      ...editorExtraImports,
      markdownConst('LAUNCH_PLAN', PLAN),
      markdownConst('ALL_BLOCKS', BLOCKS),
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
          'Type / for the block menu, drag the handle to move a block, select text to format it. Click a callout icon to switch its kind and the arrow to open a toggle. Reads and writes markdown.',
        render: `<div className="w-full max-w-2xl">
  <BlockEditor aria-label="Launch plan" defaultValue={LAUNCH_PLAN} />
</div>`,
      },
      {
        name: 'Blocks',
        description:
          'Every block in one document: headings, inline marks, quote, callout, toggle, lists, checklist, divider, table, code, an image with a caption (drag its edges to resize) and a file.',
        render: `<div className="w-full max-w-2xl">
  <BlockEditor aria-label="Product handbook" defaultValue={ALL_BLOCKS} />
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
