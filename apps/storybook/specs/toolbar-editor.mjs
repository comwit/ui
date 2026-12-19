import { editorExtraImports, editorStories, markdownConst } from './_markdown-examples.mjs'

const common = editorStories('ToolbarEditor', 'toolbar-editor')

const UPDATE = `## Sprint 14 update

The **search rewrite** is merged and runs behind the \`search-v2\` flag.

- Results load in under 200 ms on large workspaces
- New filters for owner, status and due date

> [!NOTE]
> Saved searches from v1 are migrated on first load.

<details>
<summary>Benchmark details</summary>

Measured on a workspace with 40,000 tasks, p95 over 200 queries.

</details>

Next week we turn it on for the design team. Questions go to [#search](/channels/search).`

const BUG_REPORT = `### Export button does nothing on Safari

Steps: open a report, choose **Export as PDF**, nothing downloads.

Add screenshots with the image button, or paste or drop them here.`

export const specs = [
  {
    title: 'ToolbarEditor',
    slug: 'toolbar-editor',
    layout: 'padded',
    covers: ['toolbar-editor'],
    imports: [
      { from: '@comwit/ui-templates/toolbar-editor', names: ['ToolbarEditor'] },
      { from: '@comwit/ui-templates/button', names: ['Button'] },
    ],
    extraImports: [
      ...editorExtraImports,
      markdownConst('SPRINT_UPDATE', UPDATE),
      markdownConst('BUG_REPORT', BUG_REPORT),
      ...common.constants,
    ],
    stories: [
      {
        name: 'Default',
        gallery: true,
        description:
          'Markdown editor with a formatting toolbar, including callouts and toggles. Reads and writes markdown.',
        render: `<div className="w-full max-w-2xl">
  <ToolbarEditor aria-label="Sprint update" defaultValue={SPRINT_UPDATE} />
</div>`,
      },
      ...common.stories,
      {
        name: 'ToolbarItems',
        description: 'toolbar picks the buttons to show; they keep the default order.',
        render: `<div className="w-full max-w-lg">
  <ToolbarEditor
    aria-label="Comment"
    placeholder="Leave a comment"
    toolbar={['bold', 'italic', 'strike', 'link', 'bulletList', 'orderedList']}
  />
</div>`,
      },
      {
        name: 'ImageUpload',
        description:
          'onImageUpload uploads picked, pasted and dropped images behind a placeholder and resolves with their URL.',
        render: `<div className="w-full max-w-2xl">
  <ToolbarEditor
    aria-label="Bug report"
    defaultValue={BUG_REPORT}
    onImageUpload={async (file) => {
      await wait(1200)
      return URL.createObjectURL(file)
    }}
  />
</div>`,
      },
    ],
  },
]
