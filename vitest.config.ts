import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['shared/**/*.test.ts', 'pipeline/**/*.test.ts', 'site/src/**/*.test.tsx', 'scripts/**/*.test.mjs'],
    globals: false
  }
})
