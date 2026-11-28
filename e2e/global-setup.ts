import { execSync } from 'node:child_process'

// Every e2e run starts from the seed (demo circle "Peter Brandt"), so tests that change state stay repeatable.
export default function globalSetup() {
  if (process.env.E2E_SKIP_DB_RESET) return
  execSync('npx supabase db reset', { stdio: 'ignore' })
}
