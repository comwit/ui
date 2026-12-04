import { defineConfig } from 'vitest/config'

// Icons and the motion engine; the other primitives are exercised through Storybook and the docs/template builds.
export default defineConfig({ test: { environment: 'happy-dom', include: ['test/**/*.test.tsx'] } })
