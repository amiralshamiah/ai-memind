// @vitest-environment node
// macOS and Windows ignore case in file names: "DriftQuestions.tsx" and "driftQuestions.ts" are then
// the same import and the app breaks there, while Linux (CI) is fine. This keeps such pairs out.
import { readdirSync, statSync } from 'node:fs'
import { join, parse } from 'node:path'
import { describe, expect, it } from 'vitest'

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name.startsWith('.')) return []
    const p = join(dir, name)
    return statSync(p).isDirectory() ? files(p) : [p]
  })
}

describe('file names', () => {
  it('no two module paths differ only in upper/lower case', () => {
    const byKey = new Map<string, Set<string>>()
    for (const root of ['src', 'supabase/functions/_shared', 'e2e', 'tests']) {
      for (const f of files(root)) {
        const { dir, name } = parse(f)
        const stem = join(dir, name)
        const key = stem.toLowerCase()
        byKey.set(key, (byKey.get(key) ?? new Set()).add(stem))
      }
    }
    const clashes = [...byKey.values()].filter((s) => s.size > 1).map((s) => [...s])
    expect(clashes).toEqual([])
  })
})
