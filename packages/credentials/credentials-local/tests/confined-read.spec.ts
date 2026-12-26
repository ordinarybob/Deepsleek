/**
 * On Windows the credentials document is never readable to a confined
 * (Low-integrity) child, not even one that was already running when the
 * document was first created and then rewritten by an atomic rename. The
 * provider is configured with an explicit `path`, so the label follows the
 * path the provider actually uses. The watcher is off, so the writer alone
 * must label each replacement; a plain rename-replaced file is the control.
 * The volume tests mock the volume's FILE_PERSISTENT_ACLS answer: without it
 * the provider works unlabeled and warns once; with it a labeling failure
 * fails the write closed. No real non-NTFS volume is touched.
 */

import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { AclSandbox, denyConfinedRead, volumeKeepsLabels } from '@deepseek-ai/dsh-sandbox-windows-acl'
import { LocalCredentialProvider } from '../src/index.ts'

/** Per-test overrides of the volume answer and the labeler; unset means the real call. */
const stub = vi.hoisted(() => ({
  windows: process.platform === 'win32',
  keepsLabels: undefined as boolean | undefined,
  labelFailure: undefined as Error | undefined,
}))

vi.mock('@deepseek-ai/dsh-sandbox-windows-acl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@deepseek-ai/dsh-sandbox-windows-acl')>()
  return {
    ...actual,
    volumeKeepsLabels: vi.fn((path: string) => stub.keepsLabels ?? actual.volumeKeepsLabels(path)),
    denyConfinedRead: vi.fn((path: string) => {
      if (stub.labelFailure !== undefined) throw stub.labelFailure
      if (stub.windows) actual.denyConfinedRead(path)
    }),
  }
})

const KEY = credentialRef('DSH_CRED_CONFINED')

/** Waits for the go file, then tries to read each listed path and prints the outcome. */
const READ_PROBE = [
  'const fs = require("node:fs");',
  'const [go, ...paths] = process.argv.slice(1);',
  'const nap = new Int32Array(new SharedArrayBuffer(4));',
  'for (let i = 0; i < 1500 && !fs.existsSync(go); i++) Atomics.wait(nap, 0, 0, 20);',
  'for (const p of paths) {',
  '  try { fs.readFileSync(p); console.log("READ " + p) } catch (e) { console.log("DENIED " + p + " " + e.code) }',
  '}',
].join('')

const cleanups: Array<() => Promise<void> | void> = []

afterEach(async () => {
  stub.keepsLabels = undefined
  stub.labelFailure = undefined
  vi.mocked(denyConfinedRead).mockClear()
  vi.mocked(volumeKeepsLabels).mockClear()
  while (cleanups.length > 0) await cleanups.pop()!()
})

/** Boot the provider on a fresh temp document; `warnings` lists the logger's warning messages so far. */
async function boot(): Promise<{ ctx: Context; file: string; warnings: () => string[] }> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-credentials-volume-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, '.credentials.yaml')
  await writeFile(file, ['version: 1', 'refs:', '  DSH_CRED_CONFINED: old', ''].join('\n'), { mode: 0o600 })
  const ctx = new Context()
  const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
  // Only startup selects the platform-specific labeler. Exercise the mocked
  // Windows volume outcomes everywhere, then restore the real OS before writes.
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' })
  try {
    const fiber = ctx.plugin(LocalCredentialProvider, { path: file, watch: false })
    cleanups.push(async () => { await fiber.dispose() })
    await fiber
  } finally {
    Object.defineProperty(process, 'platform', platform)
  }
  return { ctx, file, warnings: () => warn.mock.calls.map(call => String(call[0])) }
}

describe('credentials document and confined readers', () => {
  it.skipIf(!stub.windows)('a child running since before the first write cannot read the created or the rewritten document', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-credentials-confined-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'custom', 'creds.yaml')
    const control = join(dir, 'control.yaml')
    const go = join(dir, 'go')

    const sandbox = new AclSandbox({ writableDirs: [], mode: 'read-only' })
    await sandbox.init()
    cleanups.push(() => { sandbox.dispose() })
    const child = sandbox.spawn({ command: process.execPath, args: ['-e', READ_PROBE, go, file, control] })

    const ctx = new Context()
    const fiber = ctx.plugin(LocalCredentialProvider, { path: file, watch: false })
    cleanups.push(async () => { await fiber.dispose() })
    await fiber
    await ctx.credentials.set(KEY, 'first') // the document does not exist yet: created while the child runs
    await ctx.credentials.set(KEY, 'second') // rewritten by an atomic rename
    const staged = join(dir, 'control.tmp')
    await writeFile(staged, 'plain')
    await rename(staged, control)
    await writeFile(go, '')

    const result = await child.wait()
    const output = result.stdout.toString('utf8')
    expect(result.exitCode, `${output}\n${result.stderr.toString('utf8')}`).toBe(0)
    expect(output).toContain(`DENIED ${file} EPERM`)
    expect(output).toContain(`READ ${control}`)
    // The user's own process still reads the rotated value.
    expect(readFileSync(file, 'utf8')).toContain('second')
  }, 60_000)

  it('on a volume that stores no security descriptors it warns once and reads and writes unlabeled', async () => {
    stub.keepsLabels = false // what GetVolumeInformationW reports for FAT32, exFAT or an ACL-less share
    const { ctx, file, warnings } = await boot()
    expect(await ctx.credentials.resolve(KEY)).toEqual({ value: 'old', source: 'file' })
    await ctx.credentials.set(KEY, 'new')
    await ctx.credentials.set(KEY, 'newer')
    expect(await readFile(file, 'utf8')).toContain('newer')
    expect(volumeKeepsLabels).toHaveBeenCalledWith(file)
    expect(denyConfinedRead).not.toHaveBeenCalled()
    const volumeWarnings = warnings().filter(message => message.includes('stores no security descriptors'))
    expect(volumeWarnings).toEqual([expect.stringContaining(file)])
  })

  it('on a volume that keeps security descriptors a labeling failure still fails the write closed', async () => {
    stub.keepsLabels = true
    const { ctx, file, warnings } = await boot()
    expect(denyConfinedRead).toHaveBeenCalledWith(file) // labeled at load
    stub.labelFailure = new Error('SetNamedSecurityInfoW failed (Win32 5)')
    await expect(ctx.credentials.set(KEY, 'new')).rejects.toThrow('SetNamedSecurityInfoW failed')
    expect(await readFile(file, 'utf8')).toContain('old')
    expect(warnings().some(message => message.includes('stores no security descriptors'))).toBe(false)
  })

  it('reads and writes a document it may not label, unlabeled, with one warning', async () => {
    stub.keepsLabels = true
    // What SetNamedSecurityInfoW reports without WRITE_OWNER: Modify-only access, or an admin-provided read-only file.
    stub.labelFailure = Object.assign(new Error('SetNamedSecurityInfoW failed (Win32 5)'), { win32Code: 5 })
    const { ctx, file, warnings } = await boot()
    expect(await ctx.credentials.resolve(KEY)).toEqual({ value: 'old', source: 'file' })
    await ctx.credentials.set(KEY, 'new')
    await ctx.credentials.set(KEY, 'newer')
    expect(await readFile(file, 'utf8')).toContain('newer')
    expect(await ctx.credentials.resolve(KEY)).toEqual({ value: 'newer', source: 'file' })
    // Both writes tried to label their temp file; the warning names the document, once.
    expect(vi.mocked(denyConfinedRead).mock.calls.filter(([path]) => path !== file)).toHaveLength(2)
    expect(warnings().filter(message => message.includes('cannot be labeled'))).toEqual([expect.stringContaining(file)])
  })
})
