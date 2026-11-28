import { defineConfig } from 'vitest/config'

// Live tests against the real Claude API (opt-in, costs money): npm run test:live
export default defineConfig({ test: { environment: 'node', include: ['tests/live/**/*.test.ts'], testTimeout: 180_000 } })
