/**
 * Shared look of rendered markdown, used by the markdown editors and the markdown viewer so a document reads
 * the same while editing and when shown. Classes style descendants by tag (Tailwind arbitrary variants), so
 * any engine that outputs semantic HTML picks them up. Edit the tokens here to restyle every markdown body.
 *
 * BlockEditor is the exception: its engine ships unlayered CSS that would win over these utilities, so
 * components/ui/block-editor.css repeats this typography as scoped CSS. Restyle both together.
 */

/**
 * Typography for a markdown body. Put it on the element that wraps the rendered blocks.
 *
 * The page reads like a document: text blocks sit close together, rich blocks get a little more room, and a
 * heading stands apart from what came before while holding on to what follows. Rich blocks are code, tables
 * (and their scroll wrappers), images, callouts and dividers. The flow rules after the first are written so that no two
 * match the same pair of blocks (utilities have no reliable order to fall back on). Class names stay literal:
 * Tailwind finds them by scanning this file.
 */
export const markdownBody = [
  'text-body text-foreground break-words',
  // Block flow.
  '[&>*+*]:mt-2',
  '[&>:not(h1,h2,h3,h4,h5,h6)+:is(pre,table,figure,hr,img,div:not([data-slot=editor-toggle]),blockquote[data-callout])]:mt-3',
  '[&>:is(pre,table,figure,hr,img,div:not([data-slot=editor-toggle]),blockquote[data-callout])+:not(h1,h2,h3,h4,h5,h6)]:mt-3',
  '[&>:is(h1,h2,h3,h4,h5,h6)+:not(h1,h2,h3,h4,h5,h6)]:mt-1.5',
  '[&>*+h1]:mt-8 [&>*+h2]:mt-6 [&>*+h3]:mt-5 [&>*+:is(h4,h5,h6)]:mt-4',
  // Headings: the display scale for h1–h3; h4–h6 stay at body size and are told apart by weight and tone.
  '[&_:is(h1,h2,h3,h4,h5,h6)]:text-balance [&_:is(h1,h2,h3)]:font-display',
  '[&_h1]:text-display-md [&_h2]:text-display-sm [&_h3]:text-title-lg',
  '[&_:is(h4,h5,h6)]:font-semibold [&_h5]:text-soft-foreground [&_h6]:text-muted-foreground',
  '[&_strong]:font-semibold',
  // Lists: disc, then ring, then square as they nest.
  '[&_:is(ul,ol)]:pl-6 [&_ul]:list-disc [&_ul_ul]:list-[circle] [&_ul_ul_ul]:list-[square] [&_ol]:list-decimal',
  '[&_li]:mt-1 [&_li>*+*]:mt-1',
  // Task lists. Tiptap renders ul[data-type=taskList] > li[data-checked]; GFM HTML uses .contains-task-list.
  '[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:pl-0',
  '[&_li[data-checked]]:flex [&_li[data-checked]]:gap-2 [&_li[data-checked]>label]:shrink-0 [&_li[data-checked]>div]:mt-0 [&_li[data-checked]>div]:min-w-0 [&_li[data-checked]>div]:flex-1',
  '[&_li[data-checked=true]>div]:text-muted-foreground [&_li[data-checked=true]>div]:line-through [&_li[data-checked=true]>div]:decoration-current/55',
  '[&_.contains-task-list]:list-none [&_.contains-task-list]:pl-0',
  // The kit checkbox instead of the browser's, so a checklist looks the same in every editor and the viewer.
  '[&_input[type=checkbox]]:size-4 [&_input[type=checkbox]]:shrink-0 [&_input[type=checkbox]]:translate-y-[0.25em] [&_input[type=checkbox]]:appearance-none [&_input[type=checkbox]]:rounded-sm [&_input[type=checkbox]]:border-[1.5px] [&_input[type=checkbox]]:border-input [&_input[type=checkbox]]:bg-background [&_input[type=checkbox]]:bg-[length:80%] [&_input[type=checkbox]]:bg-center [&_input[type=checkbox]]:bg-no-repeat [&_input[type=checkbox]]:align-top [&_input[type=checkbox]]:transition-colors',
  '[&_input[type=checkbox]:checked]:border-primary [&_input[type=checkbox]:checked]:bg-primary [&_input[type=checkbox]:checked]:bg-[url(data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2020%2020%27%3E%3Cpolyline%20points=%274.5,10.5%208.5,14.5%2015.5,6%27%20fill=%27none%27%20stroke=%27white%27%20stroke-width=%272.4%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27/%3E%3C/svg%3E)]',
  // Quote: a bar in the text color, text at full strength.
  '[&_blockquote]:border-l-[3px] [&_blockquote]:border-current [&_blockquote]:py-[0.1em] [&_blockquote]:pl-[0.95em] [&_blockquote>*+*]:mt-2',
  // Callout: a quote with a kind (`data-callout`), drawn as a tinted panel with an icon instead of the bar.
  '[&_blockquote[data-callout]]:relative [&_blockquote[data-callout]]:rounded-control [&_blockquote[data-callout]]:border-0 [&_blockquote[data-callout]]:bg-(--callout-surface) [&_blockquote[data-callout]]:py-3 [&_blockquote[data-callout]]:pr-4 [&_blockquote[data-callout]]:pl-11',
  "[&_blockquote[data-callout]]:before:absolute [&_blockquote[data-callout]]:before:top-[0.9rem] [&_blockquote[data-callout]]:before:left-[0.9rem] [&_blockquote[data-callout]]:before:size-[1.125rem] [&_blockquote[data-callout]]:before:bg-(--callout-ink) [&_blockquote[data-callout]]:before:content-[''] [&_blockquote[data-callout]]:before:[mask:var(--callout-icon)_center/contain_no-repeat]",
  '[&_blockquote[data-callout=note]]:[--callout-surface:var(--info-surface)] [&_blockquote[data-callout=note]]:[--callout-ink:var(--info-surface-foreground)] [&_blockquote[data-callout=note]]:[--callout-icon:url(data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27black%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E%3Ccircle%20cx=%2712%27%20cy=%2712%27%20r=%279%27/%3E%3Cpath%20d=%27M12%2011v5%27/%3E%3Cpath%20d=%27M12%207.5h.01%27/%3E%3C/svg%3E)]',
  '[&_blockquote[data-callout=tip]]:[--callout-surface:var(--success-surface)] [&_blockquote[data-callout=tip]]:[--callout-ink:var(--success-surface-foreground)] [&_blockquote[data-callout=tip]]:[--callout-icon:url(data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27black%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E%3Cpath%20d=%27M9%2017.5h6%27/%3E%3Cpath%20d=%27M10%2021h4%27/%3E%3Cpath%20d=%27M12%203a6%206%200%200%200-3.6%2010.8c.4.3.6.8.6%201.2v.5h6V15c0-.4.2-.9.6-1.2A6%206%200%200%200%2012%203Z%27/%3E%3C/svg%3E)]',
  '[&_blockquote[data-callout=important]]:[--callout-surface:var(--primary-surface)] [&_blockquote[data-callout=important]]:[--callout-ink:var(--primary)] [&_blockquote[data-callout=important]]:[--callout-icon:url(data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27black%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E%3Cpath%20d=%27M5%204.5h14a1.5%201.5%200%200%201%201.5%201.5v9a1.5%201.5%200%200%201-1.5%201.5h-8l-4.5%204v-4H5A1.5%201.5%200%200%201%203.5%2015V6A1.5%201.5%200%200%201%205%204.5Z%27/%3E%3Cpath%20d=%27M12%208v3%27/%3E%3Cpath%20d=%27M12%2013.5h.01%27/%3E%3C/svg%3E)]',
  '[&_blockquote[data-callout=warning]]:[--callout-surface:var(--warning-surface)] [&_blockquote[data-callout=warning]]:[--callout-ink:var(--warning-surface-foreground)] [&_blockquote[data-callout=warning]]:[--callout-icon:url(data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27black%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E%3Cpath%20d=%27M10.3%204.2%202.6%2017.5a2%202%200%200%200%201.7%203h15.4a2%202%200%200%200%201.7-3L13.7%204.2a2%202%200%200%200-3.4%200Z%27/%3E%3Cpath%20d=%27M12%209.5v4%27/%3E%3Cpath%20d=%27M12%2017h.01%27/%3E%3C/svg%3E)]',
  '[&_blockquote[data-callout=caution]]:[--callout-surface:var(--destructive-surface)] [&_blockquote[data-callout=caution]]:[--callout-ink:var(--destructive-surface-foreground)] [&_blockquote[data-callout=caution]]:[--callout-icon:url(data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27black%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E%3Cpath%20d=%27M8.3%203h7.4L21%208.3v7.4L15.7%2021H8.3L3%2015.7V8.3Z%27/%3E%3Cpath%20d=%27M12%208v5%27/%3E%3Cpath%20d=%27M12%2016.5h.01%27/%3E%3C/svg%3E)]',
  // Toggle. Editors render div[data-slot=editor-toggle] with a button; the viewer renders <details>.
  '[&_[data-slot=editor-toggle]]:pl-[1.6em] [&_[data-slot=editor-toggle]>*+*]:mt-1 [&_[data-slot=editor-toggle]:not([data-open])>:not([data-slot=editor-toggle-summary])]:hidden',
  '[&_[data-slot=editor-toggle-summary]]:relative [&_[data-slot=editor-toggle-summary]]:min-h-[1.6em]',
  '[&_[data-slot=editor-toggle-summary][data-empty]]:before:pointer-events-none [&_[data-slot=editor-toggle-summary][data-empty]]:before:float-left [&_[data-slot=editor-toggle-summary][data-empty]]:before:h-0 [&_[data-slot=editor-toggle-summary][data-empty]]:before:text-subtle-foreground [&_[data-slot=editor-toggle-summary][data-empty]]:before:content-[attr(data-placeholder)]',
  '[&_[data-slot=editor-toggle-button]]:absolute [&_[data-slot=editor-toggle-button]]:top-[0.05em] [&_[data-slot=editor-toggle-button]]:-left-[1.6em] [&_[data-slot=editor-toggle-button]]:inline-flex [&_[data-slot=editor-toggle-button]]:size-[1.5em] [&_[data-slot=editor-toggle-button]]:cursor-pointer [&_[data-slot=editor-toggle-button]]:items-center [&_[data-slot=editor-toggle-button]]:justify-center [&_[data-slot=editor-toggle-button]]:rounded-sm [&_[data-slot=editor-toggle-button]]:transition-colors [&_[data-slot=editor-toggle-button]]:select-none [&_[data-slot=editor-toggle-button]]:hover:bg-accent',
  '[&_[data-slot=editor-toggle-button]_svg]:size-[0.8em] [&_[data-slot=editor-toggle-button]_svg]:transition-transform [&_[data-slot=editor-toggle-button][aria-expanded=true]_svg]:rotate-90',
  '[&_details]:pl-[1.6em] [&_details>*+*]:mt-1 [&_summary]:relative [&_summary]:-ml-[1.6em] [&_summary]:cursor-pointer [&_summary]:list-none [&_summary]:pl-[1.6em] [&_summary::-webkit-details-marker]:hidden',
  "[&_summary]:before:absolute [&_summary]:before:top-[0.4em] [&_summary]:before:left-[0.35em] [&_summary]:before:size-[0.8em] [&_summary]:before:bg-current [&_summary]:before:transition-transform [&_summary]:before:content-[''] [&_summary]:before:[mask:url(data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%3E%3Cpath%20d=%27M9%205.5v13a1%201%200%200%200%201.6.8l8.2-6.5a1%201%200%200%200%200-1.6l-8.2-6.5A1%201%200%200%200%209%205.5Z%27/%3E%3C/svg%3E)_center/contain_no-repeat] [&_details[open]>summary]:before:rotate-90",
  // Inline code is a tinted chip in a warm tone; code blocks are quiet panels that scroll sideways.
  '[&_code]:font-mono [&_code]:tracking-normal',
  '[&_:not(pre)>code]:rounded-sm [&_:not(pre)>code]:bg-foreground/[0.07] [&_:not(pre)>code]:px-[0.4em] [&_:not(pre)>code]:py-[0.15em] [&_:not(pre)>code]:text-[0.85em] [&_:not(pre)>code]:text-destructive-surface-foreground',
  '[&_pre]:overflow-x-auto [&_pre]:rounded-control [&_pre]:bg-muted [&_pre]:px-5 [&_pre]:py-4 [&_pre]:text-body-sm [&_pre]:[tab-size:2]',
  // Links keep the text color; the underline carries them and firms up on hover.
  '[&_a:not([data-slot])]:underline [&_a:not([data-slot])]:decoration-current/40 [&_a:not([data-slot])]:decoration-1 [&_a:not([data-slot])]:underline-offset-[0.2em] [&_a:not([data-slot])]:transition-colors',
  '[&_a:not([data-slot])]:hover:text-primary [&_a:not([data-slot])]:hover:decoration-current',
  '[&_img]:h-auto [&_img]:max-w-full [&_img]:rounded-md',
  '[&_hr]:border-border',
  // Tables scroll sideways instead of widening the page (Tiptap wraps them in .tableWrapper).
  '[&_.tableWrapper]:overflow-x-auto [&_table]:w-full [&_table]:border-collapse [&_table]:text-label [&_table]:leading-[1.45]',
  '[&_:is(th,td)]:min-w-30 [&_:is(th,td)]:border [&_:is(th,td)]:border-border [&_:is(th,td)]:px-[0.65rem] [&_:is(th,td)]:py-[0.45rem] [&_:is(th,td)]:text-left [&_:is(th,td)]:align-top',
  '[&_th]:bg-muted [&_th]:font-semibold',
].join(' ')

/** Border and focus ring around an editor: toolbar, notices and content sit inside. */
export const editorFrame = [
  'flex flex-col rounded-control border border-input bg-transparent transition-[border-color,box-shadow]',
  'data-[invalid=true]:border-destructive',
].join(' ')

/** The Tiptap editable area: spacing, empty-document hint, upload placeholders and selected nodes. */
export const tiptapContent = [
  '[&_.tiptap]:min-h-40 [&_.tiptap]:p-4 [&_.tiptap]:outline-none',
  '[&_.is-editor-empty:first-child]:before:pointer-events-none [&_.is-editor-empty:first-child]:before:float-left [&_.is-editor-empty:first-child]:before:h-0 [&_.is-editor-empty:first-child]:before:text-subtle-foreground [&_.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]',
  '[&_[data-slot=editor-image-upload]]:block [&_[data-slot=editor-image-upload]]:min-h-24 [&_[data-slot=editor-image-upload]]:animate-pulse [&_[data-slot=editor-image-upload]]:rounded-control [&_[data-slot=editor-image-upload]]:bg-skeleton',
  '[&_[data-slot=editor-image-upload]_img]:max-h-60 [&_[data-slot=editor-image-upload]_img]:opacity-50',
  '[&_.ProseMirror-selectednode]:outline-2 [&_.ProseMirror-selectednode]:outline-ring [&_.selectedCell]:bg-selected',
  // A press on a callout's icon switches its kind.
  '[&_blockquote[data-callout]]:before:cursor-pointer',
].join(' ')

/** One-line notice inside the editor frame, such as a restored draft. */
export const editorNotice =
  'flex items-center justify-between gap-2 border-b border-border bg-muted px-3 py-1.5 text-body-sm text-muted-foreground'
