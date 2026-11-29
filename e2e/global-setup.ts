import { execSync } from 'node:child_process'

// Every e2e run starts from the seed (demo circle "Peter Brandt"), so tests that change state stay repeatable.
// The seed switches the companion prototype on for the demo; the suites expect the regular patient home,
// so it is switched off here and e2e/companion.spec.ts switches it on for itself.
export default function globalSetup() {
  if (process.env.E2E_SKIP_DB_RESET) return
  execSync('npx supabase db reset', { stdio: 'ignore' })
  execSync(`docker exec supabase_db_memind psql -U postgres -c "update public.patient_settings set ambient_enabled = false"`, { stdio: 'ignore' })
}
