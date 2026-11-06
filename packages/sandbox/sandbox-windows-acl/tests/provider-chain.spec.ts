/**
 * The win32 chain's argv contract, denial dialect, and runner-failure rules,
 * exercised through the REAL LocalSandboxProvider.confine() with an injected
 * platform and runner argv prefix. Platform-independent assertions: they run
 * in every CI lane (Windows included, where sandbox-local's own POSIX-only
 * suites are excluded) — the end-to-end runner behavior lives in
 * runner.spec.ts on win32 hosts.
 */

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
  await ctx.plugin(LocalSandboxProvider, config)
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
    for (const [entry, folder] of [
      ['~', 'home folder'], [HARNESS_HOME, 'Harness home'], [resolve(tmpdir(), '..'), 'temp folder'],
    ] as const) {
      await expect(setup(internals, { readDeniedPaths: [entry] }), entry).rejects.toThrow(`equals or contains the ${folder}`)
    }
    const workspaceParent = resolve(tmpdir(), 'dsh-provider-chain-projects')
    const sandbox = await setup(internals, { readDeniedPaths: [workspaceParent] })
    await expect(sandbox.confine(['true'], { mode: 'read-only', workspaceRoot: join(workspaceParent, 'app') }))
      .rejects.toThrow('equals or contains the workspace')
  })
})
