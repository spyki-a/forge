import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      // Main-process modules import electron at load time; tests run outside it.
      electron: resolve(__dirname, 'tests/stubs/electron.ts')
    }
  },
  test: {
    // `.test.tsx` for a component's test (tests/renderer/ingestPanel.test.tsx).
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx', 'tests/**/*.int.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
    /*
     * A setup hook gets the time a test gets. The default is 10 s, and on CI's
     * Windows runner, 2026-12-09 (run 48334506938), the beforeAll of
     * tests/ytdlpRefreshRename.test.ts, which only reads node.exe as its
     * stand-in binary, took longer than that under the full suite's load; the
     * run before it, on the same code, had passed.
     */
    hookTimeout: 120_000
  }
})
