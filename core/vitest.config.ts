import { defineConfig } from 'vitest/config'

// Icons, the motion engine and the editor persistence/markdown pieces; the other primitives are exercised
// through Storybook and the docs/template builds.
export default defineConfig({
  test: { environment: 'happy-dom', include: ['test/**/*.test.{ts,tsx}'] },
})
