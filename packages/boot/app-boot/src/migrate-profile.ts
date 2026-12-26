/** Migrate the profile's bundle selection before composing its layers. */
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isMap, isSeq, parseDocument, type Document, type YAMLSeq } from 'yaml'
import { INSTALLATION_OWNED_PROFILE_TUPLES, PROFILE_TEMPLATES, RETIRED_BUNDLES } from '@deepseek-ai/dsh-official-bundles'
import type { ProfileManifest } from './profile.ts'

const retiredCua = '@deepseek-ai/dsh-cua-bundle'
const web = '@deepseek-ai/dsh-web-app'

function manifestText(manifest: ProfileManifest): string {
  return JSON.stringify(manifest, undefined, 2) + '\n'
}

/**
 * Write a profile's manifest in place, preserving its existing permissions.
 * @param dir - the profile directory.
 * @param manifest - the manifest value to persist.
 */
export function writeProfileManifest(dir: string, manifest: ProfileManifest): void {
  writeFileSync(join(dir, 'package.json'), manifestText(manifest))
}

function replaceFile(path: string, contents: string): void {
  const target = existsSync(path) ? realpathSync(path) : path
  const temporary = target + '.' + randomUUID()
  try {
    writeFileSync(temporary, contents, { flag: 'wx', mode: existsSync(target) ? statSync(target).mode : 0o600 })
    renameSync(temporary, target)
  } finally {
    rmSync(temporary, { force: true })
  }
}

const yamlOptions = { customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: (value: string) => value }] }

function sequence(text: string, path: string): { document: Document; rows: YAMLSeq } {
  const document = parseDocument(text, yamlOptions)
  if (document.errors[0]) throw document.errors[0]
  if (!isSeq(document.contents)) {
    throw /* plain-error: invalid local profile patch at startup. */ new Error(`Expected a patch list in ${path}`)
  }
  return { document, rows: document.contents }
}

/** Return whether two bundle lists have the same values in the same order. */
function sameBundles(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

/**
 * Retiring a bundle can expose an old shipped tuple. Match it on this load so
 * the first launch composes the same layers as the next. Preserve an enabled
 * Computer Use selection in the patch before publishing the final manifest.
 * @param dir Profile directory.
 * @param manifest Current profile manifest.
 * @param webDirectory Resolve the installed Web composition for a custom profile.
 * @param cliName CLI profile name, absent for application-owned directories.
 * @returns Ordered bundle selection after migration.
 */
export function migrateProfileBundles(
  dir: string, manifest: ProfileManifest, webDirectory: () => string, cliName?: string,
): string[] {
  const stored = manifest.dsh?.profile?.bundles ?? []
  let bundles = stored.filter(name => name !== retiredCua && !RETIRED_BUNDLES.has(name))
  if (cliName !== undefined) {
    const template = Object.hasOwn(PROFILE_TEMPLATES, cliName)
      ? PROFILE_TEMPLATES[cliName as keyof typeof PROFILE_TEMPLATES]
      : undefined
    const legacy = INSTALLATION_OWNED_PROFILE_TUPLES[cliName]
    if (template !== undefined && legacy !== undefined && sameBundles(bundles, legacy)) bundles = [...template.bundles]
  }
  const changed = !sameBundles(stored, bundles)
  const cuaDependency = Object.hasOwn(manifest.dependencies ?? {}, retiredCua)
  if (!changed && !cuaDependency) return bundles
  const cuaSelected = stored.includes(retiredCua)
  if (cuaSelected) {
    const path = join(dir, 'cordis.patch.yml')
    const { document, rows } = sequence(existsSync(path) ? readFileSync(path, 'utf8') : '[]', path)
    rows.flow = false
    const hasRows = rows.items.some((item) => {
      const insert = isMap(item) && item.get('insert')
      return isSeq(insert) && insert.items.some(row => isMap(row) && row.get('id') === 'cua-runtime')
    })
    if (!bundles.includes(web) && !hasRows) {
      const source = join(webDirectory(), 'cua.patch.yml')
      rows.items.unshift(...sequence(readFileSync(source, 'utf8'), source).rows.items)
    }
    const overrides = rows.items.findLast(item => isMap(item) && item.get('id') === 'ui-cua'
      && (!item.has('name') || item.get('name') === '@deepseek-ai/dsh-cua') && item.has('config'))
    if (isMap(overrides)) {
      const config = overrides.get('config')
      if (!isMap(config)) {
        throw /* plain-error: invalid local profile setting at startup. */ new Error(`Cannot migrate ui-cua.config in ${path}: expected a mapping`)
      }
      if (!config.has('enabled')) config.set('enabled', true)
    } else {
      rows.add(document.createNode({ id: 'ui-cua', name: '@deepseek-ai/dsh-cua', config: { enabled: true } }))
    }
    replaceFile(path, String(document))
  }
  const next = { ...manifest }
  if (changed) next.dsh = { ...manifest.dsh, profile: { ...manifest.dsh?.profile, bundles } }
  if (manifest.dependencies && cuaDependency) {
    next.dependencies = Object.fromEntries(Object.entries(manifest.dependencies).filter(([name]) => name !== retiredCua))
  }
  if (cuaSelected || cuaDependency) replaceFile(join(dir, 'package.json'), manifestText(next))
  else writeProfileManifest(dir, next)
  return bundles
}
