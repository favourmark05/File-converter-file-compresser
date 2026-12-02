import { fileURLToPath } from 'node:url'
import { defineConfig, mergeConfig, configDefaults } from 'vitest/config'
import viteConfig from './vite.config.ts'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'node',
      include: ['tests/unit/**/*.test.ts'],
      exclude: [...configDefaults.exclude, 'e2e/**'],
      setupFiles: ['tests/unit/helpers/setup.ts'],
      root: fileURLToPath(new URL('./', import.meta.url)),
      testTimeout: 60_000,
    },
  }),
)
