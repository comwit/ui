/**
 * Shared look of rendered markdown, used by the markdown editors and the markdown viewer so a document reads
 * the same while editing and when shown. Classes style descendants by tag (Tailwind arbitrary variants), so
 * any engine that outputs semantic HTML picks them up. Edit the tokens here to restyle every markdown body.
 *
 * BlockEditor is the exception: its engine ships unlayered CSS that would win over these utilities, so
 * components/ui/block-editor.css repeats this typography as scoped CSS. Restyle both together.
 */

/** Typography for a markdown body. Put it on the element that wraps the rendered blocks. */
export const markdownBody = [
  'text-body text-foreground break-words',
  // Block flow: even gaps between blocks, a larger gap above headings.
  '[&>*+*]:mt-3 [&>*+:is(h1,h2,h3)]:mt-6 [&_li>*+*]:mt-1 [&_blockquote>*+*]:mt-2',
  '[&_:is(h1,h2,h3)]:font-display [&_h1]:text-display-sm [&_h2]:text-title-lg [&_h3]:text-title-md',
  // Lists. Task lists: Tiptap renders ul[data-type=taskList] > li[data-checked]; GFM HTML uses .contains-task-list.
  '[&_:is(ul,ol)]:pl-6 [&_ul]:list-disc [&_ol]:list-decimal [&_li]:mt-1',
  '[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:pl-0',
  '[&_li[data-checked]]:flex [&_li[data-checked]]:gap-2 [&_li[data-checked]>label]:shrink-0 [&_li[data-checked]>div]:min-w-0 [&_li[data-checked]>div]:flex-1',
  '[&_li[data-checked=true]>div]:text-muted-foreground',
  '[&_.contains-task-list]:list-none [&_.contains-task-list]:pl-0',
  '[&_input[type=checkbox]]:accent-primary [&_input[type=checkbox]]:size-4 [&_input[type=checkbox]]:translate-y-0.5',
  '[&_blockquote]:border-l-2 [&_blockquote]:border-primary [&_blockquote]:pl-4 [&_blockquote]:text-soft-foreground',
  // Code: inline chips and scrollable blocks.
  '[&_code]:font-mono [&_code]:text-[0.9em]',
  '[&_:not(pre)>code]:rounded-xs [&_:not(pre)>code]:bg-muted [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-0.5',
  '[&_pre]:overflow-x-auto [&_pre]:rounded-control [&_pre]:bg-muted [&_pre]:px-4 [&_pre]:py-3 [&_pre]:text-body-sm',
  '[&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2',
  '[&_img]:h-auto [&_img]:max-w-full [&_img]:rounded-control',
  '[&_hr]:border-border',
  // Tables scroll sideways instead of widening the page (Tiptap wraps them in .tableWrapper).
  '[&_.tableWrapper]:overflow-x-auto [&_table]:w-full [&_table]:border-collapse [&_table]:text-body-sm',
  '[&_:is(th,td)]:border [&_:is(th,td)]:border-border [&_:is(th,td)]:px-3 [&_:is(th,td)]:py-2 [&_:is(th,td)]:text-left [&_:is(th,td)]:align-top',
  '[&_th]:bg-muted [&_th]:font-semibold',
].join(' ')

/** Border and focus ring around an editor: toolbar, notices and content sit inside. */
export const editorFrame = [
  'flex flex-col rounded-control border border-input bg-transparent transition-[border-color,box-shadow]',
  'data-[invalid=true]:border-destructive',
].join(' ')

/** The Tiptap editable area: spacing, empty-document hint, upload placeholders and selected nodes. */
export const tiptapContent = [
  '[&_.tiptap]:min-h-40 [&_.tiptap]:px-3 [&_.tiptap]:py-2 [&_.tiptap]:outline-none',
  '[&_.is-editor-empty:first-child]:before:pointer-events-none [&_.is-editor-empty:first-child]:before:float-left [&_.is-editor-empty:first-child]:before:h-0 [&_.is-editor-empty:first-child]:before:text-subtle-foreground [&_.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]',
  '[&_[data-slot=editor-image-upload]]:block [&_[data-slot=editor-image-upload]]:min-h-24 [&_[data-slot=editor-image-upload]]:animate-pulse [&_[data-slot=editor-image-upload]]:rounded-control [&_[data-slot=editor-image-upload]]:bg-skeleton',
  '[&_[data-slot=editor-image-upload]_img]:max-h-60 [&_[data-slot=editor-image-upload]_img]:opacity-50',
  '[&_.ProseMirror-selectednode]:outline-2 [&_.ProseMirror-selectednode]:outline-ring [&_.selectedCell]:bg-selected',
].join(' ')

/** One-line notice inside the editor frame, such as a restored draft. */
export const editorNotice =
  'flex items-center justify-between gap-2 border-b border-border bg-muted px-3 py-1.5 text-body-sm text-muted-foreground'
