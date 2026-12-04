import { existsSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'

import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import dts from 'vite-plugin-dts'

// External everything we don't own: react runtime + the headless engines.
// The accordion/dialog/select/etc. engine is now our own ported code (no
// external dep), react-aria/react-stately still power text-field/autocomplete,
// and @floating-ui/react-dom is a real dependency used by our ported popper.
// @tiptap/* powers the rich-text engine (useRichTextEditor) — keep it external
// so tiptap is not bundled into @comwit/ui dist (consumers/templates own it).
// react-virtuoso powers Chat.List the same way.
const external =
  /^react($|\/)|^react-dom($|\/)|^@floating-ui\/|^react-aria($|\/)|^react-stately($|\/)|^@react-aria\/|^@tiptap\/|^react-virtuoso($|\/)/

// The package is `"type": "module"`, so its `.d.ts` files are ES modules. Under `moduleResolution`
// node16/nodenext TypeScript resolves a relative specifier in them only when it names the file, so
// the extensionless specifiers the source uses (`./button`) would drop those exports for such
// consumers. Each emitted declaration mirrors a source file: look the specifier up in `src` and
// write the `.js` path it stands for (`./button.js`, `./icons/index.js`).
const srcDir = resolve(__dirname, 'src')
const distDir = resolve(__dirname, 'dist')
const relativeSpecifier = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}(?:\/[^'"]*)?)\2/g

function withExtension(specifier: string, declarationPath: string) {
  if (/\.[cm]?js$/.test(specifier)) return specifier
  const sourceDir = resolve(srcDir, relative(distDir, dirname(declarationPath)))
  const target = resolve(sourceDir, specifier)
  if (['.ts', '.tsx'].some((ext) => existsSync(target + ext))) return `${specifier}.js`
  if (['.ts', '.tsx'].some((ext) => existsSync(resolve(target, `index${ext}`))))
    return `${specifier.replace(/\/$/, '')}/index.js`
  return specifier
}

export default defineConfig({
  plugins: [
    react(),
    dts({
      insertTypesEntry: true,
      // Icon definitions are authoring helpers evaluated by scripts/generate-icons.mjs; their types are not public.
      exclude: ['src/icons/definitions/**'],
      beforeWriteFile: (filePath, content) => ({
        filePath,
        content: content.replace(
          relativeSpecifier,
          (_, lead: string, quote: string, specifier: string) =>
            `${lead}${quote}${withExtension(specifier, filePath)}${quote}`
        ),
      }),
    }),
  ],
  build: {
    lib: {
      entry: {
        index: resolve(__dirname, 'src/index.ts'),
        // The icon set is a separate subpath (`@comwit/ui/icons`) so a bundle that only uses the
        // primitives never carries the drawings, and `/icons` (static) never carries the motion
        // runtime of `/icons/animated`. Within an entry, bundlers tree-shake unused icons.
        'icons/index': resolve(__dirname, 'src/icons/index.ts'),
        'icons/animated': resolve(__dirname, 'src/icons/animated.ts'),
        'icons/catalog': resolve(__dirname, 'src/icons/catalog.ts'),
        // The animation engine alone: no React, no dependencies.
        'motion/index': resolve(__dirname, 'src/motion/index.ts'),
      },
      formats: ['es', 'cjs'],
      fileName: (format, name) => `${name}.${format === 'es' ? 'js' : 'cjs'}`,
    },
    rollupOptions: {
      external: (id) => external.test(id),
      output: {
        exports: 'named',
        // Rollup removes module directives. Restore the client boundary on the animated icon entry.
        banner: (chunk) =>
          /icons\/(?:animated|create-animated-icon)\.tsx?$/.test(chunk.facadeModuleId ?? '')
            ? '"use client";'
            : '',
      },
    },
  },
})
