/** Reject incomplete or modified CUA payloads before retaining the signed package set. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { extract } from 'tar'
import { isEntry, capture } from '../release/process.ts'
import { packedIdentity, readPublishOrder } from '../release/tarball.ts'
import { cuaHelperSourceDigest } from './build-inputs.ts'
import { verifyWindowsHelperTarball } from './verify-windows.ts'
import { CUA_ARCHITECTURES, verifyCuaHelperPayload } from './payload.ts'

/**
 * Verify both helper applications in the packed provider tarball.
 * @param tarball - pnpm-produced provider package archive.
 * @param expected - Helper source digest of the source checkout.
 * @returns Resolves only when the archive has complete, digest-verified application generations.
 */
export async function verifyCuaHelperTarball(tarball: string, expected: { sourceDigest: string }): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'cua-package-verify-'))
  try {
    await extract({ file: tarball, cwd: root, strict: true, filter: (path, entry) => {
      if (!path.startsWith('package/') || path.split('/').includes('..')
        || !('type' in entry) || !['File', 'Directory'].includes(entry.type)) throw new Error(`Invalid CUA package entry: ${path}`)
      return true
    } })
    verifyCuaHelperPayload(join(root, 'package'), { ...expected, architectures: CUA_ARCHITECTURES })
  } finally { rmSync(root, { recursive: true, force: true }) }
}

/**
 * Verify both signed helpers against the checked-out source and exact packed files.
 * @param directory - Directory containing a complete pack and publish-order.txt.
 * @returns Resolves after both providers pass identity and payload checks.
 */
export async function verifyPackedHelpers(directory: string): Promise<void> {
  const root = resolve(import.meta.dirname, '../..')
  const artifacts = readPublishOrder(directory).map((filename) => {
    const file = join(directory, filename)
    return { file, name: packedIdentity(file).name }
  })
  const [windows, extraWindows] = artifacts.filter(item => item.name === '@deepseek-ai/dsh-cua-windows')
  if (!windows || extraWindows) throw new Error('Expected one Windows CUA package in publish-order.txt')
  verifyWindowsHelperTarball(windows.file, { commit: capture('git', ['rev-parse', 'HEAD'], { cwd: root }) })
  const [macos, extraMacos] = artifacts.filter(item => item.name === '@deepseek-ai/dsh-cua-macos')
  if (!macos || extraMacos) throw new Error('Expected one macOS CUA package in publish-order.txt')
  await verifyCuaHelperTarball(macos.file, { sourceDigest: cuaHelperSourceDigest(root) })
}

if (isEntry(import.meta.url)) {
  const directory = process.argv[2]
  if (process.argv.length !== 3 || directory === undefined) throw new Error('Usage: verify-tarball.ts <packed-directory>')
  await verifyPackedHelpers(resolve(directory))
}
