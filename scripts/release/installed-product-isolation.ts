/** Service and experimental-package isolation for installed release dependencies. */

import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { hasExperimentalPackageReference } from '../experimental-package-policy.ts'
import { barePackageName, UNMOUNTED_SERVICES } from '../product-service-policy.ts'
import { OPTIONAL_BUNDLES } from '../../packages/util/official-bundles/src/bundles.ts'

interface InstalledManifest {
  name: string
  dependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
}

/**
 * Reject excluded services in the product and its shipped bundles. Only the
 * default product must also exclude experimental packages.
 * Other packages installed beside the entry and development dependencies do not join its graph.
 * @param directory - installed entry package directory.
 * @param optionalBundles - dependencies shipped switched off at the entry.
 * @returns number of distinct installed packages in the default product.
 */
export function verifyInstalledProductIsolation(directory: string, optionalBundles: readonly string[] = OPTIONAL_BUNDLES): number {
  const visited = new Set<string>()
  const optionalVisited = new Set<string>()
  const queue = [{ directory, chain: [] as string[], optional: false }]
  for (const item of queue) {
    const canonical = realpathSync(item.directory)
    // A later default path to a bundle dependency still requires the experimental-package check.
    if (visited.has(canonical) || (item.optional && optionalVisited.has(canonical))) continue
    if (item.optional) optionalVisited.add(canonical)
    else visited.add(canonical)
    const manifest = JSON.parse(readFileSync(join(canonical, 'package.json'), 'utf8')) as InstalledManifest
    const chain = [...item.chain, manifest.name]
    checkPackage(manifest.name, chain, item.optional)
    for (const section of ['dependencies', 'optionalDependencies', 'peerDependencies'] as const) {
      for (const [name, range] of Object.entries(manifest[section] ?? {})) {
        const offered = item.chain.length === 0 && section === 'dependencies' && optionalBundles.includes(name)
        const optional = item.optional || offered
        checkPackage(name, [...chain, name], optional)
        if (range.startsWith('npm:')) {
          checkPackage(range.slice(4), [...chain, `${name} (${range})`], optional)
        }
        const dependency = installedPackage(canonical, name)
        if (dependency === undefined) {
          if (offered) throw new Error(`optional bundle is missing: ${[...chain, name].join(' -> ')}`)
          if (item.optional || section === 'optionalDependencies'
            || Object.hasOwn(manifest.optionalDependencies ?? {}, name)
            || section === 'peerDependencies' && manifest.peerDependenciesMeta?.[name]?.optional === true) continue
          throw new Error(`default product dependency is missing: ${[...chain, name].join(' -> ')}`)
        }
        queue.push({ directory: dependency, chain, optional })
      }
    }
  }
  return visited.size
}

function checkPackage(name: string, chain: readonly string[], optional: boolean): void {
  if (UNMOUNTED_SERVICES.has(barePackageName(name))) {
    throw new Error(`shipped product includes an excluded service: ${chain.join(' -> ')}`)
  }
  if (!optional && hasExperimentalPackageReference(name)) {
    throw new Error(`default product includes an experimental package: ${chain.join(' -> ')}`)
  }
}

/** Resolve a dependency directory through the installed package's ancestor node_modules. */
function installedPackage(from: string, name: string): string | undefined {
  const resolver = createRequire(join(from, 'package.json'))
  for (const directory of resolver.resolve.paths(name) ?? []) {
    const candidate = join(directory, name)
    if (existsSync(join(candidate, 'package.json'))) return candidate
  }
  return undefined
}
