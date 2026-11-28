import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resources } from './index'

type Tree = { [k: string]: string | Tree }

function has(ns: string, key: string): boolean {
  let node: string | Tree | undefined = (resources.de as unknown as Record<string, Tree>)[ns]
  for (const part of key.split('.')) {
    if (!node || typeof node === 'string') return false
    node = node[part]
  }
  return typeof node === 'string'
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return sourceFiles(p)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : []
  })
}

describe('i18n', () => {
  const files = sourceFiles(join(process.cwd(), 'src'))
  const missing: string[] = []

  for (const file of files) {
    const src = readFileSync(file, 'utf8')
    const nsMatch = src.match(/useTranslation\(\s*(?:\[\s*)?'([a-z]+)'/)
    const defaultNs = nsMatch?.[1] ?? 'common'

    // Fully qualified keys anywhere: 'ns:some.key'
    for (const m of src.matchAll(/['"`]([a-z]+):([a-zA-Z][\w.]*)['"`]/g)) {
      const [, ns, key] = m
      if (ns && key && ns in resources.de && !has(ns, key)) missing.push(`${file}: ${ns}:${key}`)
    }
    // Unqualified keys in t('...') calls
    for (const m of src.matchAll(/\bt\(\s*'([a-zA-Z][\w.]*)'/g)) {
      const key = m[1]
      if (key && !has(defaultNs, key)) missing.push(`${file}: ${defaultNs}:${key}`)
    }
  }

  it('every translation key used in the code exists in de', () => {
    expect(missing).toEqual([])
  })

  it('contains the intended purpose exactly as in SPEC §10', () => {
    expect(resources.de.common.intendedPurpose).toBe(
      'Memind unterstützt Menschen und ihre Familien im Alltag beim Erinnern und Dokumentieren der Lebensgeschichte. Memind stellt keine Diagnosen, misst keinen Krankheitsverlauf und gibt keine Behandlungsempfehlungen.',
    )
  })

  it('has all three patient greetings', () => {
    for (const part of ['morning', 'day', 'evening']) expect(has('patient', `greeting.${part}`)).toBe(true)
  })
})
