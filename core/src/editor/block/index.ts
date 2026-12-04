// @comwit/ui/editor/block — block (Notion-style) markdown editor engine. Imports its optional peers
// @milkdown/crepe and @milkdown/kit; templates add the theme CSS.

export { useBlockEditor } from './use-block-editor'
export type {
  BlockEditorController,
  BlockEditorMention,
  UseBlockEditorOptions,
} from './use-block-editor'
export type { BlockEditorFeatures, SlashItem, SlashItemActions } from './types'
export type { BlockEditorLabels } from './labels'
export { filterMentionOptions, findMentionMatch } from './mention'
export type { MentionMatch, MentionOption } from './mention'
