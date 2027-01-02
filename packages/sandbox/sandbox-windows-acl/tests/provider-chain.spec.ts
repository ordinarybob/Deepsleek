/**
 * The win32 chain's argv contract, denial dialect, and runner-failure rules,
 * exercised through the REAL LocalSandboxProvider.confine() with an injected
 * platform and runner argv prefix. Platform-independent assertions: they run
 * in every CI lane (Windows included, where sandbox-local's own POSIX-only
 * suites are excluded) — the end-to-end runner behavior lives in
 * runner.spec.ts on win32 hosts.
 */

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { SandboxPolicy } from '@deepseek-ai/dsh-sandbox'
import { LocalSandboxProvider } from '@deepseek-ai/dsh-sandbox-local'

const RO: SandboxPolicy = { mode: 'read-only', workspaceRoot: '/ws' }
const WW: SandboxPolicy = { mode: 'workspace-write', workspaceRoot: '/ws' }

/**
 * The Harness home the provider resolves through `DSH_HOME`, and the read
 * denial every runner call carries for its `.env` (the credentials document
 * labels itself).
 */
const HARNESS_HOME = resolve(tmpdir(), 'dsh-provider-chain-home')
const HARNESS_DENY_READ = ['--deny-read', join(HARNESS_HOME, '.env')]

async function setup(internals: LocalSandboxProvider['internals'], config: { readDeniedPaths?: string[] } = {}) {
  const ctx = new Context()
  await ctx.use(LocalSandboxProvider, config)
  const sandbox = ctx.sandbox as LocalSandboxProvider
  sandbox.internals = internals
  return sandbox
}

describe('windows-acl win32 chain (LocalSandboxProvider)', () => {
  beforeEach(() => {
    vi.stubEnv('DSH_HOME', HARNESS_HOME)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('agentless workspace-write: runner argv prefix, temp root, mode flag, partial enforcement, ACL denial dialect', async () => {
    const probeWindowsAcl = vi.fn(() => true)
    const sandbox = await setup({
      platform: 'win32',
      windowsAclRunnerArgs: ['node', 'windows-acl-runner.js'],
      probeWindowsAcl,
    })
    const confined = await sandbox.confine(['pwsh', '/Command', 'x'], WW)
    expect(confined.argv).toEqual([
      'node', 'windows-acl-runner.js',
      '--workspace', '/ws',
      '--temp', tmpdir(),
      '--mode', 'workspace-write',
      ...HARNESS_DENY_READ,
      '--',
      'pwsh', '/Command', 'x',
    ])
    expect(confined.enforcement).toBe('partial')
    expect(confined.denialSignatures).toEqual(['access is denied', 'access to the path', 'permission denied', 'operation not permitted'])
    expect(confined.runnerFailureRules).toEqual([{ allowedExitCodes: [127], fatalSignatures: ['windows-acl-run: '] }])
    // A sole candidate is selected unprobed.
    expect(probeWindowsAcl).not.toHaveBeenCalled()
  })

  it('read-only: same runner and contract, read-only mode flag', async () => {
    const sandbox = await setup({ platform: 'win32', windowsAclRunnerArgs: ['node', 'windows-acl-runner.js'] })
    const confined = await sandbox.confine(['true'], RO)
    expect(confined.argv.slice(-6)).toEqual(['--mode', 'read-only', ...HARNESS_DENY_READ, '--', 'true'])
    expect(confined.enforcement).toBe('partial')
    expect(confined.runnerFailureRules).toEqual([{ allowedExitCodes: [127], fatalSignatures: ['windows-acl-run: '] }])
  })

  it('configured readDeniedPaths follow the Harness home secrets on every runner call; ~ expands to the OS home', async () => {
    const extra = resolve(tmpdir(), 'dsh-provider-chain-extra')
    const sandbox = await setup(
      { platform: 'win32', windowsAclRunnerArgs: ['node', 'windows-acl-runner.js'] },
      { readDeniedPaths: ['~/.app-secrets', extra] },
    )
    const expected = [...HARNESS_DENY_READ, '--deny-read', join(homedir(), '.app-secrets'), '--deny-read', extra, '--', 'true']
    for (const policy of [RO, WW]) {
      const { argv } = await sandbox.confine(['true'], policy)
      expect(argv.slice(-expected.length), policy.mode).toEqual(expected)
    }
  })

  it('rejects readDeniedPaths entries that equal or contain the home folder, the Harness home, the temp folder, or the workspace', async () => {
    const internals = { platform: 'win32', windowsAclRunnerArgs: ['node', 'windows-acl-runner.js'] }
    // The parent of /tmp also contains the home folder. Give the temp folder its own parent.
    const tempParent = resolve(tmpdir(), 'dsh-provider-chain-temp')
    const temp = join(tempParent, 'tmp')
    vi.stubEnv(process.platform === 'win32' ? 'TEMP' : 'TMPDIR', temp)
    for (const [entry, folder] of [
      ['~', 'home folder'], [HARNESS_HOME, 'Harness home'], [temp, 'temp folder'], [tempParent, 'temp folder'],
    ] as const) {
      await expect(setup(internals, { readDeniedPaths: [entry] }), entry).rejects.toThrow(`equals or contains the ${folder}`)
    }
    const workspaceParent = resolve(tmpdir(), 'dsh-provider-chain-projects')
    const sandbox = await setup(internals, { readDeniedPaths: [workspaceParent] })
    await expect(sandbox.confine(['true'], { mode: 'read-only', workspaceRoot: join(workspaceParent, 'app') }))
      .rejects.toThrow('equals or contains the workspace')
  })
})

/**
 * Run `icacls` on a scratch path.
 * @param args - the path and the icacls arguments.
 * @returns the icacls output.
 */
function icacls(...args: string[]): string {
  const result = spawnSync('icacls', args, { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`icacls failed: ${result.stdout}${result.stderr}`)
  return result.stdout
}

/**
 * The mandatory label icacls shows for a path's own line (explicit or inherited).
 * @param path - the scratch path.
 * @returns e.g. `Medium Mandatory Level:(I)(NW,NR,NX)`, or undefined when unlabeled.
 */
function labelOf(path: string): string | undefined {
  return /Mandatory Label\\(\S+ Mandatory Level:\S+)/u.exec(icacls(path))?.[1]
}

describe.skipIf(process.platform !== 'win32')('windows-acl read denials labeled by the Host (real labels)', () => {
  const scratch: string[] = []

  beforeEach(() => {
    vi.stubEnv('DSH_HOME', HARNESS_HOME)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  it('words a folder it labeled but cannot list apart from a file it cannot label', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-provider-chain-unlisted-'))
    scratch.push(root)
    // Entry 1: a folder the user may relabel but not list.
    const locked = join(root, 'locked')
    mkdirSync(locked)
    writeFileSync(join(locked, 'inner.key'), 'secret')
    // Entry 2: a folder holding one file that cannot be labeled and one subfolder that cannot be listed.
    const tree = join(root, 'keys')
    const lockedSub = join(tree, 'sub')
    const unlabelable = join(tree, 'u.key')
    mkdirSync(lockedSub, { recursive: true })
    writeFileSync(join(lockedSub, 'inner.key'), 'secret')
    writeFileSync(unlabelable, 'secret')
    icacls(unlabelable, '/inheritance:r', '/grant:r', '*S-1-5-11:(M)')
    const unlistable = [locked, lockedSub]
    for (const folder of unlistable) icacls(folder, '/deny', '*S-1-5-11:(RD)')
    try {
      const ctx = new Context()
      const fiber = ctx.use(LocalSandboxProvider, { readDeniedPaths: [locked, tree] })
      await fiber
      const sandbox = ctx.sandbox as LocalSandboxProvider
      sandbox.internals = { platform: 'win32', windowsAclRunnerArgs: ['node', 'windows-acl-runner.js'] }
      const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => undefined)
      await sandbox.confine(['true'], RO)
      await fiber.dispose()
      expect(labelOf(locked)).toMatch(/^Medium Mandatory Level:\(OI\)\(CI\)\(NW,NR,NX\)$/u)
      expect(warn.mock.calls.map(call => String(call[0]))).toEqual([
        `sandbox-local: ${locked} is labeled but cannot be listed (access denied); files inside it may be unlabeled, ` +
          'and sandboxed commands can read those by name',
        `sandbox-local: in ${tree}, 1 path(s) cannot be labeled (access denied) and sandboxed commands can read them: ${unlabelable}; ` +
          `1 folder(s) cannot be listed (access denied), so files inside them may be unlabeled and readable by name: ${lockedSub}; ` +
          'the rest stays protected',
      ])
    } finally {
      for (const folder of unlistable) icacls(folder, '/remove:d', '*S-1-5-11')
    }
  })

  it('names exactly the files it cannot label, labels the rest, and labels again only when the path changes', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-provider-chain-labels-'))
    scratch.push(root)
    const tree = join(root, 'keys')
    mkdirSync(tree)
    // Six files with the DACL a second NTFS drive gives (Modify only: no WRITE_OWNER), one ordinary file.
    const unlabelable = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'].map(name => join(tree, `${name}.key`))
    // Listed after them, so a walk that stops at the first failure never reaches it.
    const labelable = join(tree, 'z-tls.key')
    for (const file of [...unlabelable, labelable]) writeFileSync(file, 'secret')
    for (const file of unlabelable) icacls(file, '/inheritance:r', '/grant:r', '*S-1-5-11:(M)')
    // An explicit Low label outranks the label the folder passes down, so only the walk itself protects this file.
    icacls(labelable, '/setintegritylevel', 'L')
    const ctx = new Context()
    const fiber = ctx.use(LocalSandboxProvider, { readDeniedPaths: [tree] })
    await fiber
    const sandbox = ctx.sandbox as LocalSandboxProvider
    sandbox.internals = { platform: 'win32', windowsAclRunnerArgs: ['node', 'windows-acl-runner.js'] }
    const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => undefined)

    await sandbox.confine(['true'], RO)
    expect(warn).toHaveBeenCalledTimes(1)
    const message = String(warn.mock.calls[0]?.[0])
    expect(message).toBe(`sandbox-local: in ${tree}, 6 path(s) cannot be labeled (access denied) and sandboxed commands can read them: ` +
      `${unlabelable.slice(0, 5).join(', ')} and 1 more; the rest stays protected`)
    // The Host's walk went past the unlabelable files: the ordinary file is protected.
    expect(labelOf(labelable)).toMatch(/^Medium Mandatory Level:\(NW,NR,NX\)$/u)

    // Unchanged path: the Host does not walk it again (a label set meanwhile stays), and warns no more.
    icacls(labelable, '/setintegritylevel', 'L')
    await sandbox.confine(['true'], RO)
    expect(labelOf(labelable)).toMatch(/^Low Mandatory Level/u)
    expect(warn).toHaveBeenCalledTimes(1)

    // A new entry changes the folder: the Host labels the tree again; known files are not warned about twice.
    writeFileSync(join(tree, 'added.key'), 'secret')
    await sandbox.confine(['true'], RO)
    expect(labelOf(labelable)).toMatch(/^Medium Mandatory Level:\(NW,NR,NX\)$/u)
    expect(warn).toHaveBeenCalledTimes(1)
    await fiber.dispose()
  })

  it('labels a read-denied file once per process, and again after it is replaced', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-provider-chain-once-'))
    scratch.push(root)
    const secret = join(root, 'token')
    writeFileSync(secret, 'secret')
    const ctx = new Context()
    const fiber = ctx.use(LocalSandboxProvider, { readDeniedPaths: [secret] })
    await fiber
    const sandbox = ctx.sandbox as LocalSandboxProvider
    sandbox.internals = { platform: 'win32', windowsAclRunnerArgs: ['node', 'windows-acl-runner.js'] }
    await sandbox.confine(['true'], RO)
    expect(labelOf(secret)).toMatch(/^Medium Mandatory Level:\(NW,NR,NX\)$/u)
    // A label changed behind the Host's back is not rewritten by later wraps (the runner relabels per spawn).
    icacls(secret, '/setintegritylevel', 'L')
    await sandbox.confine(['true'], RO)
    await sandbox.confine(['true'], { mode: 'workspace-write', workspaceRoot: '/ws' })
    expect(labelOf(secret)).toMatch(/^Low Mandatory Level/u)
    // An atomic replace (a new file) is labeled again by the next wrap.
    const replacement = join(root, 'token.new')
    writeFileSync(replacement, 'rotated')
    renameSync(replacement, secret)
    await sandbox.confine(['true'], RO)
    expect(labelOf(secret)).toMatch(/^Medium Mandatory Level:\(NW,NR,NX\)$/u)
    await fiber.dispose()
  })
})
