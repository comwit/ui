import { resolve } from 'node:path'

import { defineConfig } from 'vitest/config'

// Icons, the motion engine and the editor persistence/markdown pieces; the other primitives are exercised
// through Storybook and the docs/template builds. Template source under test (the markdown viewer) imports the
// package by name; point those subpaths at the source so tests do not depend on a fresh build.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^@comwit\/ui\/markdown$/, replacement: resolve(__dirname, 'src/markdown/index.ts') },
      { find: /^@comwit\/ui\/icons$/, replacement: resolve(__dirname, 'src/icons/index.ts') },
    ],
  },
  test: { environment: 'happy-dom', include: ['test/**/*.test.{ts,tsx}'] },
})
