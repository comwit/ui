// Public types of the block editor. No engine imports, so declaration consumers never load the engine's types.

/** Optional parts of the block editor. Every part defaults to on. Read on mount. */
export interface BlockEditorFeatures {
  /** The "/" menu and the block handle (add block, drag to move). */
  slashMenu?: boolean
  /** The formatting bubble over a text selection. */
  toolbar?: boolean
  /** GitHub-flavored tables with row/column controls. */
  table?: boolean
  /** Code blocks with syntax highlighting and a language picker. Plain code blocks without it. */
  codeBlock?: boolean
  /** Inline `$…$` and block LaTeX math. Needs `codeBlock`. */
  math?: boolean
  /** Image blocks: resize, caption, upload skeleton. Uploads also need `onImageUpload`. */
  imageBlock?: boolean
  /** Attachment cards. Uploads also need `onFileUpload`. */
  fileBlock?: boolean
  /** `@` mentions. Also needs `mentions`. */
  mention?: boolean
}

/**
 * One "/" menu entry. Built-in keys: text, h1–h6, quote, callout, divider (group `text`); bullet-list,
 * ordered-list, task-list, toggle (group `list`); code, table, math, image, file (group `advanced`).
 */
export interface SlashItem {
  key: string
  /** Items with the same group are listed together, in the order the group first appears. */
  group: string
  /** Heading of the group; the first item of a group decides it. */
  groupLabel: string
  label: string
  /** SVG markup. */
  icon: string
  /**
   * Action of a custom item, run after the typed "/query" is cleared. Built-in items keep their own action when
   * this is left out.
   */
  onSelect?: (actions: SlashItemActions) => void
}

/** What a custom slash item can do. */
export interface SlashItemActions {
  /** Inserts markdown at the cursor. */
  insertMarkdown: (markdown: string) => void
  /** Opens the file picker and uploads the chosen images as image blocks (needs `onImageUpload`). */
  pickImages: () => void
  /** Opens the file picker and uploads the chosen files as attachment blocks (needs `onFileUpload`). */
  pickFiles: () => void
}
