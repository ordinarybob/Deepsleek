import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { onTestFinished } from 'vitest'
import { daemonHome } from '../../src/daemon.ts'

/**
 * Bubblewrap replaces /tmp with a writable tmpfs, so a sibling of a temporary
 * workspace can be writable too. Use a private directory on the read-only
 * host mount even when the test runner puts HOME under /tmp.
 * @returns A path the test user could create outside the sandbox.
 */
export async function bwrapDeniedPath(): Promise<string> {
  const home = daemonHome()
  const base = home === '/tmp' || home.startsWith('/tmp/') ? '/var/tmp' : home
  const directory = await mkdtemp(join(base, 'dsh-exec-host-denied-'))
  onTestFinished(() => rm(directory, { recursive: true, force: true }))
  return join(directory, 'denied.txt')
}
