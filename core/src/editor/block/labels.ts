/**
 * Text the block editor draws itself: slash menu, bubble toolbar, link and code block controls, image, file
 * and toggle blocks. Core holds no strings; the template passes its `uiText` here.
 */
export interface BlockEditorLabels {
  slash: {
    textGroup: string
    listGroup: string
    advancedGroup: string
    text: string
    heading1: string
    heading2: string
    heading3: string
    heading4: string
    heading5: string
    heading6: string
    quote: string
    divider: string
    bulletList: string
    orderedList: string
    taskList: string
    codeBlock: string
    table: string
    math: string
    image: string
    file: string
    callout: string
    toggle: string
  }
  /** Bubble toolbar button titles. */
  toolbar: {
    bold: string
    italic: string
    strike: string
    code: string
    link: string
    math: string
  }
  /** Link tooltip input placeholder. */
  linkPlaceholder: string
  codeBlock: {
    searchLanguage: string
    noResult: string
    copy: string
    /** Preview toggle while only the preview shows. */
    edit: string
    /** Preview toggle while the source shows. */
    hide: string
  }
  image: {
    /** Caption field placeholder. */
    caption: string
    /** Resize handle label. */
    resize: string
    /** A non-image file was picked for an image block. */
    onlyImages: string
  }
  toggle: {
    /** Hint in an empty summary. */
    summary: string
    /** Open/close button label. */
    toggle: string
  }
  attachment: {
    /** Name shown while a file without a name uploads. */
    file: string
    retry: string
    remove: string
    cancel: string
    /** Upload failed without a message of its own. */
    uploadFailed: string
    typeNotAllowed: string
    /** The file is larger than the limit; `maxSize` is formatted, e.g. "25 MB". */
    tooLarge: (maxSize: string) => string
  }
}
