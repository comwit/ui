import { resolve } from 'node:path'

import { defineConfig } from 'vitest/config'

// Icons, the motion engine and the editor persistence/markdown pieces; the other primitives are exercised
// through Storybook and the docs/template builds. Template source under test (the editors and the markdown
// viewer) imports the package by name; point those entries at the source so tests do not depend on a fresh
// build. Subpaths come before the bare package name.
const src = (path: string) => resolve(__dirname, 'src', path)

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@comwit\/ui\/editor\/tiptap$/, replacement: src('editor/tiptap.tsx') },
      { find: /^@comwit\/ui\/editor\/block$/, replacement: src('editor/block/index.ts') },
      { find: /^@comwit\/ui\/editor$/, replacement: src('editor/index.ts') },
      { find: /^@comwit\/ui\/markdown$/, replacement: src('markdown/index.ts') },
      { find: /^@comwit\/ui\/icons$/, replacement: src('icons/index.ts') },
      { find: /^@comwit\/ui$/, replacement: src('index.ts') },
    ],
  },
  test: { environment: 'happy-dom', include: ['test/**/*.test.{ts,tsx}'] },
})
