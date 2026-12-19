import { artwork, markdownConst } from './_markdown-examples.mjs'

const NOTES = `# Atlas 2.0 launch notes

Atlas 2.0 reaches every workspace on **Monday, March 9**. This page collects what changed, what is left and where the assets live.

## What's new

- Search across projects, with filters for owner and status
- Dark mode for the whole workspace
- Offline drafts that sync when you reconnect

## Launch checklist

- [x] Final QA on web and mobile
- [x] Release notes reviewed by support
- [ ] Announcement email scheduled
- [ ] Status page updated

## Rollout

| Region | Date | Status |
| :-- | :-- | :-- |
| Asia Pacific | March 9 | On track |
| Europe | March 10 | On track |
| Americas | March 11 | Waiting on QA |

\`\`\`ts
await atlas.features.enable('search-v2', { workspace: 'acme' })
\`\`\`

> Turning the flag off rolls a workspace back. Drafts and saved searches are kept.

> [!WARNING]
> Do not enable the flag for workspaces on the legacy plan before March 11.

<details>
<summary>How the rollout order was chosen</summary>

Regions go in order of support coverage, so someone is awake when a workspace switches.

- Asia Pacific first: the smallest fleet
- Americas last: the largest

</details>

![](/examples/atlas-dashboard.svg#1280x720w560 "The new dashboard")

[atlas-2.0-press-kit.pdf](/examples/atlas-2.0-press-kit.pdf "cw-file:application/pdf:2483120")`

const LINKS = `Read the [launch brief](/docs/launch-brief) and the [rollout checklist](/tasks/142) before Friday.

The public changelog lives on [GitHub](https://github.com/comwit/ui).`

const SNIPPETS = `## Enable search v2

Install the SDK:

\`\`\`bash
npm install @atlas/sdk
\`\`\`

Then turn the flag on for a workspace:

\`\`\`ts
import { createClient } from '@atlas/sdk'

const atlas = createClient({ token: process.env.ATLAS_TOKEN })

// Returns the flag state after the change.
const flag = await atlas.features.enable('search-v2', { workspace: 'acme' })
console.log(flag.enabled) // true
\`\`\``

const DRAFT = `## Release notes

- **Faster search** on large workspaces
- Dark mode for the whole workspace

> Rolling out from March 9.`

export const specs = [
  {
    title: 'MarkdownViewer',
    slug: 'markdown-viewer',
    covers: ['markdown-viewer'],
    imports: [
      { from: '@comwit/ui-templates/markdown-viewer', names: ['MarkdownViewer'] },
      { from: '@comwit/ui-templates/markdown-editor', names: ['MarkdownEditor'] },
      { from: '@comwit/ui-templates/toast', names: ['toast'] },
    ],
    extraImports: [
      `import * as React from 'react'`,
      `import rehypeHighlight from 'rehype-highlight'`,
      markdownConst('LAUNCH_NOTES', NOTES),
      markdownConst('LINKS', LINKS),
      markdownConst('SNIPPETS', SNIPPETS),
      markdownConst('RELEASE_DRAFT', DRAFT),
      `const ARTWORK: Record<string, string> = {
  '/examples/atlas-dashboard.svg': "${artwork('Atlas 2.0', '0b68ba', '30a46c')}",
}`,
      `/** Resolves the example's image paths to inline artwork. Documents from the editors hold uploaded URLs. */
function ExampleImage({ node: _node, src, ...props }: React.ComponentProps<'img'> & { node?: unknown }) {
  return <img {...props} src={ARTWORK[String(src)] ?? src} />
}`,
      `/** Internal links go through the app's router (its Link component); a toast stands in for navigation here. */
function AppLink({ node: _node, href = '', ...props }: React.ComponentProps<'a'> & { node?: unknown }) {
  if (!href.startsWith('/')) return <a href={href} {...props} />
  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        event.preventDefault()
        toast('Navigate to ' + href)
      }}
    />
  )
}`,
    ],
    stories: [
      {
        name: 'Default',
        gallery: true,
        description:
          'Renders saved markdown in the editors’ typography: checklists, tables, code, sized images with captions and attachment cards.',
        render: `<div className="w-full max-w-2xl">
  <MarkdownViewer value={LAUNCH_NOTES} components={{ img: ExampleImage }} />
</div>`,
      },
      {
        name: 'CustomLinks',
        description:
          'components replaces how tags render. Internal links go through your router; external links still open in a new tab.',
        render: `<div className="w-full max-w-lg">
  <MarkdownViewer value={LINKS} components={{ a: AppLink }} />
</div>`,
      },
      {
        name: 'CodeHighlight',
        description:
          'highlight takes a rehype plugin such as rehype-highlight; colors follow the kit tokens in light and dark.',
        render: `<div className="w-full max-w-2xl">
  <MarkdownViewer value={SNIPPETS} highlight={rehypeHighlight} />
</div>`,
      },
      {
        name: 'LivePreview',
        description:
          'MarkdownEditor onChange feeds MarkdownViewer, which renders the same markdown beside it.',
        renderFn: `const [markdown, setMarkdown] = React.useState(RELEASE_DRAFT)
return (
  <div className="grid w-full max-w-5xl gap-4 md:grid-cols-2">
    <MarkdownEditor aria-label="Release notes" defaultValue={RELEASE_DRAFT} onChange={setMarkdown} />
    <MarkdownViewer value={markdown} className="rounded-control border border-border px-4 py-3" />
  </div>
)`,
      },
    ],
  },
]
