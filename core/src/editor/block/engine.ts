import { Crepe } from '@milkdown/crepe'
import type { BlockEditFeatureConfig } from '@milkdown/crepe/feature/block-edit'
import { commandsCtx, editorViewCtx, editorViewOptionsCtx } from '@milkdown/kit/core'
import type { Ctx } from '@milkdown/kit/ctx'
import { uploadConfig } from '@milkdown/kit/plugin/upload'
import { clearTextInCurrentBlockCommand } from '@milkdown/kit/preset/commonmark'
import { insert } from '@milkdown/kit/utils'

import { attachmentAccept } from '../file-meta'
import { pickFiles } from '../pick-files'
import { insertCallout } from './callout'
import { lightCodeTheme } from './code-theme'
import { FILE_NODE } from './file-schema'
import { calloutIconSvg, imageIconSvg, paperclipIconSvg, toggleIconSvg } from './icons'
import { IMAGE_NODE } from './image-schema'
import type { BlockEditorLabels } from './labels'
import { configureBlockWriter } from './markdown-blocks'
import { blockPlugins } from './plugins'
import type { BlockRuntime } from './runtime'
import { blockRuntimeCtx } from './runtime'
import type { BlockEditorFeatures, SlashItem } from './types'
import { insertToggle } from './toggle'
import { positionAfter, startFileUpload, startImageUpload } from './uploads'

export type { BlockEditorFeatures, SlashItem, SlashItemActions } from './types'

export type ResolvedBlockEditorFeatures = Required<BlockEditorFeatures>

export function resolveFeatures(features: BlockEditorFeatures = {}): ResolvedBlockEditorFeatures {
  const codeBlock = features.codeBlock ?? true
  return {
    slashMenu: features.slashMenu ?? true,
    toolbar: features.toolbar ?? true,
    table: features.table ?? true,
    codeBlock,
    math: (features.math ?? true) && codeBlock,
    imageBlock: features.imageBlock ?? true,
    fileBlock: features.fileBlock ?? true,
    mention: features.mention ?? true,
  }
}

export interface BlockEngineOptions {
  root: HTMLElement
  defaultValue: string
  runtime: BlockRuntime
  features: ResolvedBlockEditorFeatures
  labels: BlockEditorLabels
  placeholder: string
  editable: boolean
  /** Attributes for the editable element (id, aria-*). */
  attributes: Record<string, string>
  /** Read whenever the "/" menu builds its items. */
  slashItems: () => ((defaults: SlashItem[]) => SlashItem[]) | undefined
  /** Keep the engine's dark code theme instead of the light token theme (for a dark page). */
  darkCode?: boolean
}

function view(ctx: Ctx) {
  return ctx.get(editorViewCtx)
}

/** Clears the typed "/query" in the current block. */
function clearSlashQuery(ctx: Ctx) {
  ctx.get(commandsCtx).call(clearTextInCurrentBlockCommand.key)
}

/** Opens the file picker and inserts one uploading block per chosen file, one after another. */
function pickAndUpload(ctx: Ctx, runtime: BlockRuntime, kind: 'image' | 'file') {
  const accept =
    kind === 'image' ? 'image/*' : attachmentAccept(runtime.attachment().allowedExtensions)
  void pickFiles(accept, true).then((files) => {
    if (files.length === 0) return
    let editorView
    try {
      editorView = view(ctx)
    } catch {
      return // The editor went away while the picker was open.
    }
    runtime.markInput()
    let at: number | undefined
    for (const file of files) {
      if (kind === 'image') {
        const key = startImageUpload(ctx, editorView, file, at)
        at = positionAfter(editorView, IMAGE_NODE, key)
      } else {
        const key = startFileUpload(ctx, editorView, file, at)
        at = positionAfter(editorView, FILE_NODE, key)
      }
    }
  })
}

type MenuBuilder = Parameters<NonNullable<BlockEditFeatureConfig['buildMenu']>>[0]

/** Turns the engine's default "/" items into `SlashItem`s, adds image/file, applies `slashItems` and rebuilds. */
export function buildSlashMenu(builder: MenuBuilder, options: BlockEngineOptions) {
  const { runtime, features, labels } = options
  const runs = new Map<string, (ctx: Ctx) => void>()
  const defaults: SlashItem[] = []
  for (const group of builder.build()) {
    for (const item of group.items) {
      defaults.push({
        key: item.key,
        group: group.key,
        groupLabel: group.label,
        label: item.label,
        icon: item.icon,
      })
      if (item.onRun) runs.set(item.key, item.onRun)
    }
  }

  // Callout sits with quote, toggle with the lists.
  const addBlockItem = (
    after: string,
    item: Pick<SlashItem, 'key' | 'label' | 'icon'>,
    run: (ctx: Ctx) => void
  ) => {
    const index = defaults.findIndex((entry) => entry.key === after)
    const anchor = defaults[index]
    if (!anchor) return
    defaults.splice(index + 1, 0, { ...item, group: anchor.group, groupLabel: anchor.groupLabel })
    runs.set(item.key, (ctx) => {
      runtime.markInput()
      clearSlashQuery(ctx)
      run(ctx)
    })
  }
  addBlockItem('quote', { key: 'callout', label: labels.slash.callout, icon: calloutIconSvg }, (ctx) =>
    insertCallout(ctx, view(ctx))
  )
  addBlockItem(
    'task-list',
    { key: 'toggle', label: labels.slash.toggle, icon: toggleIconSvg },
    (ctx) => insertToggle(ctx, view(ctx))
  )

  const advanced = labels.slash.advancedGroup
  const addUploadItem = (key: 'image' | 'file', label: string, icon: string) => {
    defaults.push({ key, group: 'advanced', groupLabel: advanced, label, icon })
    runs.set(key, (ctx) => {
      runtime.markInput()
      clearSlashQuery(ctx)
      pickAndUpload(ctx, runtime, key)
    })
  }
  if (features.imageBlock && runtime.imageUpload())
    addUploadItem('image', labels.slash.image, imageIconSvg)
  if (features.fileBlock && runtime.fileUpload())
    addUploadItem('file', labels.slash.file, paperclipIconSvg)

  const customize = options.slashItems()
  const items = customize ? customize(defaults) : defaults

  builder.clear()
  const groups = new Map<string, ReturnType<MenuBuilder['addGroup']>>()
  for (const item of items) {
    const onRun = item.onSelect
      ? (ctx: Ctx) => {
          runtime.markInput()
          clearSlashQuery(ctx)
          item.onSelect!({
            insertMarkdown: (markdown) => {
              runtime.markInput()
              insert(markdown)(ctx)
            },
            pickImages: () => {
              if (features.imageBlock && runtime.imageUpload()) pickAndUpload(ctx, runtime, 'image')
            },
            pickFiles: () => {
              if (features.fileBlock && runtime.fileUpload()) pickAndUpload(ctx, runtime, 'file')
            },
          })
        }
      : runs.get(item.key)
    let group = groups.get(item.group)
    if (!group) {
      group = builder.addGroup(item.group, item.groupLabel)
      groups.set(item.group, group)
    }
    group.addItem(item.key, { label: item.label, icon: item.icon, onRun })
  }
}

/**
 * Builds the engine (not yet created): the Crepe preset with the configured features and labels, the engine's own
 * image block replaced by ours, paste/drop uploads disabled in the engine (the owner intercepts files itself),
 * and the image/file blocks and change reporting added.
 */
export function createBlockEngine(options: BlockEngineOptions): Crepe {
  const { features, labels, placeholder } = options
  const crepe = new Crepe({
    root: options.root,
    defaultValue: options.defaultValue,
    features: {
      [Crepe.Feature.ImageBlock]: false,
      [Crepe.Feature.BlockEdit]: features.slashMenu,
      [Crepe.Feature.Toolbar]: features.toolbar,
      [Crepe.Feature.Table]: features.table,
      [Crepe.Feature.CodeMirror]: features.codeBlock,
      [Crepe.Feature.Latex]: features.math,
      [Crepe.Feature.Placeholder]: placeholder !== '',
    },
    featureConfigs: {
      [Crepe.Feature.CodeMirror]: {
        // The engine's default theme is dark (One Dark); a light page highlights with the kit tokens instead.
        ...(options.darkCode ? {} : { theme: lightCodeTheme }),
        searchPlaceholder: labels.codeBlock.searchLanguage,
        noResultText: labels.codeBlock.noResult,
        copyText: labels.codeBlock.copy,
        previewToggleText: (previewOnly) =>
          previewOnly ? labels.codeBlock.edit : labels.codeBlock.hide,
      },
      [Crepe.Feature.Placeholder]: { text: placeholder, mode: 'block' },
      [Crepe.Feature.LinkTooltip]: { inputPlaceholder: labels.linkPlaceholder },
      [Crepe.Feature.Toolbar]: {
        boldLabel: labels.toolbar.bold,
        italicLabel: labels.toolbar.italic,
        strikethroughLabel: labels.toolbar.strike,
        codeLabel: labels.toolbar.code,
        linkLabel: labels.toolbar.link,
        latexLabel: labels.toolbar.math,
      },
      [Crepe.Feature.BlockEdit]: {
        textGroup: {
          label: labels.slash.textGroup,
          text: { label: labels.slash.text },
          h1: { label: labels.slash.heading1 },
          h2: { label: labels.slash.heading2 },
          h3: { label: labels.slash.heading3 },
          h4: { label: labels.slash.heading4 },
          h5: { label: labels.slash.heading5 },
          h6: { label: labels.slash.heading6 },
          quote: { label: labels.slash.quote },
          divider: { label: labels.slash.divider },
        },
        listGroup: {
          label: labels.slash.listGroup,
          bulletList: { label: labels.slash.bulletList },
          orderedList: { label: labels.slash.orderedList },
          taskList: { label: labels.slash.taskList },
        },
        advancedGroup: {
          label: labels.slash.advancedGroup,
          codeBlock: { label: labels.slash.codeBlock },
          table: { label: labels.slash.table },
          math: { label: labels.slash.math },
        },
        // A compact handle close to the text, so it fits the editor's left padding.
        blockHandle: { getOffset: () => 8 },
        buildMenu: (builder) => buildSlashMenu(builder, options),
      },
    },
  })
  crepe.setReadonly(!options.editable)

  crepe.editor
    .config((ctx) => {
      ctx.set(blockRuntimeCtx.key, options.runtime)
      configureBlockWriter(ctx)
      ctx.update(editorViewOptionsCtx, (prev) => ({
        ...prev,
        attributes: { role: 'textbox', 'aria-multiline': 'true', ...options.attributes },
      }))
      // The engine's paste/drop uploader would insert images on its own; files are intercepted by the owner.
      ctx.update(uploadConfig.key, (prev) => ({ ...prev, uploader: async () => [] }))
    })
    .use(blockPlugins({ image: features.imageBlock, file: features.fileBlock }))

  return crepe
}

/**
 * Inserts files as uploading blocks: images as image blocks (with `onImageUpload`), other files as attachment
 * blocks (with `onFileUpload`). Without `at` the first file replaces the selection, like a paste. Returns
 * whether any file was taken.
 */
export function insertFiles(
  crepe: Crepe,
  runtime: BlockRuntime,
  features: ResolvedBlockEditorFeatures,
  files: File[],
  at?: number
): boolean {
  const images = features.imageBlock && runtime.imageUpload() !== undefined
  const attachments = features.fileBlock && runtime.fileUpload() !== undefined
  const accepted = files.filter((file) => (file.type.startsWith('image/') ? images : attachments))
  if (accepted.length === 0) return false
  runtime.markInput()
  crepe.editor.action((ctx) => {
    const editorView = view(ctx)
    let pos = at
    for (const file of accepted) {
      if (file.type.startsWith('image/')) {
        const key = startImageUpload(ctx, editorView, file, pos)
        pos = positionAfter(editorView, IMAGE_NODE, key) ?? pos
      } else {
        const key = startFileUpload(ctx, editorView, file, pos)
        pos = positionAfter(editorView, FILE_NODE, key) ?? pos
      }
    }
  })
  return true
}
