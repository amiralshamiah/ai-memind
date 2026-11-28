import { defineConfig } from 'vitest/config'

// Integration tests run against the local Supabase stack (npx supabase start), Edge Functions included.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
})
