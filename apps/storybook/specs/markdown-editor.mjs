import { editorExtraImports, editorStories, markdownConst } from './_markdown-examples.mjs'

const common = editorStories('MarkdownEditor', 'markdown-editor')

const REVIEW = `# Weekly review

## Wins

- Closed the **Q1 hiring plan**
- Onboarding guide is live

## Next week

- [ ] Draft the offsite agenda
- [ ] 1:1s with the new designers

> Small steps, every week.

> [!TIP]
> Type \`> \` and then \`[!tip] \` to start a callout like this one.`

export const specs = [
  {
    title: 'MarkdownEditor',
    slug: 'markdown-editor',
    layout: 'padded',
    covers: ['markdown-editor'],
    imports: [
      { from: '@comwit/ui-templates/markdown-editor', names: ['MarkdownEditor'] },
      { from: '@comwit/ui-templates/button', names: ['Button'] },
    ],
    extraImports: [
      ...editorExtraImports,
      markdownConst('WEEKLY_REVIEW', REVIEW),
      ...common.constants,
    ],
    stories: [
      {
        name: 'Default',
        gallery: true,
        description:
          'No toolbar: markdown shortcuts format as you type (# heading, - list, [ ] checklist, > quote, [!note] callout, ``` code, **bold**).',
        render: `<div className="w-full max-w-2xl">
  <MarkdownEditor aria-label="Weekly review" defaultValue={WEEKLY_REVIEW} />
</div>`,
      },
      ...common.stories,
    ],
  },
]
