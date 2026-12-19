/** Shared production-deploy preparation for the SDK and SSH executable carriers. */
import { existsSync, statSync } from 'node:fs'
import { chmod, copyFile, cp, lstat, mkdir, readFile } from 'node:fs/promises'
import { dirname, extname, join, resolve, sep } from 'node:path'

/**
 * Resolve pnpm without invoking a command shell, including Windows shims.
 * @param args - pnpm arguments.
 * @returns the executable and its argument vector.
 */
export function pnpmInvocation(args: string[]): [command: string, args: string[]] {
  const entrypoint = process.env.npm_execpath?.trim()
  if (entrypoint !== undefined && entrypoint !== '') {
    const extension = extname(entrypoint).toLowerCase()
    if (extension === '.js' || extension === '.cjs' || extension === '.mjs') {
      return [process.execPath, [entrypoint, ...args]]
    }
    if (extension !== '.cmd') return [entrypoint, args]
  }
  const home = process.env.PNPM_HOME?.trim()
  if (home !== undefined && home !== '') {
    const packageBin = resolve(home, '..', 'pnpm', 'bin')
    for (const filename of ['pnpm.mjs', 'pnpm.cjs']) {
      const candidate = resolve(packageBin, filename)
      if (existsSync(candidate)) return [process.execPath, [candidate, ...args]]
    }
  }
  if (process.platform === 'win32') {
    throw new Error('executable-packaging: pnpm must expose a JavaScript entrypoint through npm_execpath or PNPM_HOME on Windows.')
  }
  return ['pnpm', args]
}

/**
 * Stage the native system package outside the SEA filesystem so the kernel can execute Landlock.
 * Both the launcher and the flock binding resolve relative to the same platform manifest.
 * @param source - The matching platform package.
 * @param product - The helper root or SDK target resource directory.
 * @param platform - Host platform of the executable.
 */
export async function stageNativeSystem(source: string, product: string, platform: string): Promise<void> {
  const destination = join(product, 'native/system')
  // Both Linux carriers target glibc. Leave out the unrelated musl binding.
  const binaries = platform === 'linux' ? ['bin/landlock-run', 'bin/glibc/system.node'] : ['bin/system.node']
  for (const file of ['package.json', ...binaries]) {
    const input = join(source, file)
    if (!(await lstat(input)).isFile()) throw new Error(`Expected a regular native resource: ${input}`)
    const output = join(destination, file)
    await mkdir(dirname(output), { recursive: true })
    await copyFile(input, output)
  }
  if (platform === 'linux') await chmod(join(destination, 'bin/landlock-run'), 0o755)
}

/**
 * Restore direct dependencies omitted by pnpm's legacy hoister, excluding nested module trees.
 * @param staging - deployed runtime root.
 * @param sourceNodeModules - deploy source's installed dependencies.
 * @returns names restored from the source installation.
 */
export async function restoreLegacyHoists(staging: string, sourceNodeModules: string): Promise<string[]> {
  const manifestPath = join(staging, 'package.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as {
    dependencies?: Record<string, string>
  }
  const restored: string[] = []
  for (const dependency of Object.keys(manifest.dependencies ?? {}).sort()) {
    const destination = join(staging, 'node_modules', dependency)
    if (existsSync(destination)) continue
    const source = join(sourceNodeModules, dependency)
    if (!existsSync(source)) {
      throw new Error(
        `executable-packaging: deployed dependency ${dependency} is absent from both ${destination} and ${source}.`,
      )
    }
    await mkdir(dirname(destination), { recursive: true })
    const nestedNodeModules = join(source, 'node_modules')
    await cp(source, destination, {
      recursive: true,
      dereference: true,
      filter: path => path !== nestedNodeModules && !path.startsWith(nestedNodeModules + sep),
    })
    restored.push(dependency)
  }
  await verifyStagedDependencies(staging)
  return restored
}

/**
 * Reject a deployed payload whose manifest names missing direct dependency directories.
 * @param staging - Deployed payload root containing package.json and node_modules.
 * @returns Resolves when every declared direct dependency has a directory.
 */
export async function verifyStagedDependencies(staging: string): Promise<void> {
  const manifest = JSON.parse(await readFile(join(staging, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>
  }
  const missing = Object.keys(manifest.dependencies ?? {}).sort()
    .filter(dependency => !statSync(join(staging, 'node_modules', dependency), { throwIfNoEntry: false })?.isDirectory())
  if (missing.length > 0) {
    throw new Error(`executable-packaging: staged dependencies remain missing: ${missing.join(', ')}.`)
  }
}
