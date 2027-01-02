/**
 * windows-acl grant ownership through the real LocalSandboxProvider: one
 * standing capability per workspace plus one random, distinct, revocable
 * temp capability per live session/workspace pair. The Win32 grant surface
 * is mocked; native access checks live in sandbox-windows-acl's runner suite.
 */

import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { SandboxPolicy } from '@deepseek-ai/dsh-sandbox'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { LocalSandboxProvider } from '@deepseek-ai/dsh-sandbox-local'
import { brandString } from '@deepseek-ai/dsh-brand'

/** Cross-file state shared with the vi.mock factory (hoisting contract). */
const mockState = vi.hoisted(() => ({
  grants: [] as Array<{ writeSid: string; added: Array<{ path: string; standing: boolean }>; disposed: boolean }>,
  addFailure: undefined as Error | undefined,
  /** Restrict an add failure to standing (workspace) or revocable (temp). */
  addFailureStanding: undefined as boolean | undefined,
  createTempFailure: undefined as Error | undefined,
  createWorkspaceFailure: undefined as Error | undefined,
  disposeFailure: undefined as Error | undefined,
  /** Per-path failures the in-process read-denial label raises; absent paths label fine. */
  labelFailures: new Map<string, Error>(),
  /** Per-path paths the in-process read-denial label reports it may not relabel. */
  unlabelable: new Map<string, string[]>(),
  /** Per-path folders the in-process read-denial label reports it may not list. */
  unlisted: new Map<string, string[]>(),
  labeled: [] as string[],
}))

vi.mock('@deepseek-ai/dsh-sandbox-windows-acl', async (importOriginal) => {
  // The pure path check stays real; the Win32 grant surface is mocked.
  const actual = await importOriginal<typeof import('@deepseek-ai/dsh-sandbox-windows-acl')>()
  class MockAclWriteGrant {
    readonly writeSid: string
    readonly added: Array<{ path: string; standing: boolean }> = []
    disposed = false
    constructor(writeSid: string) {
      this.writeSid = writeSid
      mockState.grants.push(this)
    }
    static create(writeSid: string): MockAclWriteGrant {
      if (writeSid.startsWith('TEMP:') && mockState.createTempFailure !== undefined) throw mockState.createTempFailure
      if (!writeSid.startsWith('TEMP:') && mockState.createWorkspaceFailure !== undefined) throw mockState.createWorkspaceFailure
      return new MockAclWriteGrant(writeSid)
    }
    add(path: string, standing = false): void {
      this.added.push({ path, standing })
      if (mockState.addFailure !== undefined
        && (mockState.addFailureStanding === undefined || mockState.addFailureStanding === standing)) {
        throw mockState.addFailure
      }
    }
    dispose(): void {
      if (mockState.disposeFailure !== undefined) throw mockState.disposeFailure
      this.disposed = true
    }
  }
  return {
    registerAclDiagnosisSkill: vi.fn(),
    AclWriteGrant: MockAclWriteGrant,
    isTempRootInsideWorkspace: (workspaceRoot: string, tempRoot: string) => {
      const workspace = realpathSync.native(workspaceRoot)
      const temp = realpathSync.native(tempRoot)
      return temp === workspace || temp.startsWith(`${workspace}${process.platform === 'win32' ? '\\' : '/'}`)
    },
    assertReadDeniedPathsDisjoint: actual.assertReadDeniedPathsDisjoint,
    denyConfinedReadTree: (path: string) => {
      mockState.labeled.push(path)
      const failure = mockState.labelFailures.get(path)
      if (failure !== undefined) throw failure
      return { unlabeled: mockState.unlabelable.get(path) ?? [], unlisted: mockState.unlisted.get(path) ?? [] }
    },
    workspaceWriteSid: () => 'S-1-4-42-42',
    tempWriteSid: (path: string) => `TEMP:${path}`,
  }
})

const WORKSPACE_SID = 'S-1-4-42-42'

/** The Harness home the provider resolves (through `DSH_HOME`) and the `.env` read denial it always passes. */
const HARNESS_HOME = resolve(tmpdir(), 'dsh-acl-grants-home')
const HARNESS_DENY_READ = ['--deny-read', join(HARNESS_HOME, '.env')]

async function setup(config: { readDeniedPaths?: string[] } = {}) {
  const ctx = new Context()
  const fiber = ctx.use(LocalSandboxProvider, config)
  await fiber
  const sandbox = ctx.sandbox as LocalSandboxProvider
  sandbox.internals = { platform: 'win32', windowsAclRunnerArgs: ['node', 'windows-acl-runner.js'] }
  return { ctx, sandbox, fiber }
}

function workspaceRoot(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), 'dsh-acl-grants-ws-')))
}

function flag(argv: readonly string[], name: string): string | undefined {
  const index = argv.indexOf(name)
  return index < 0 ? undefined : argv[index + 1]
}

describe('windows-acl write grants (LocalSandboxProvider)', () => {
  const scratch: string[] = []

  beforeEach(() => {
    vi.stubEnv('DSH_HOME', HARNESS_HOME)
    mockState.grants = []
    mockState.addFailure = undefined
    mockState.addFailureStanding = undefined
    mockState.createTempFailure = undefined
    mockState.createWorkspaceFailure = undefined
    mockState.disposeFailure = undefined
    mockState.labelFailures = new Map()
    mockState.unlabelable = new Map()
    mockState.unlisted = new Map()
    mockState.labeled = []
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const cleanup = () => {
    for (const grant of mockState.grants) {
      for (const added of grant.added) {
        if (!added.standing) rmSync(added.path, { recursive: true, force: true })
      }
    }
    for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
  }

  it('does not create grants for a cancelled confinement request', async () => {
    const { sandbox, fiber } = await setup()
    try {
      const ws = workspaceRoot()
      scratch.push(ws)
      const reason = new Error('cancel before grant creation')
      await expect(sandbox.confine(['true'], {
        mode: 'workspace-write', workspaceRoot: ws, sessionId: brandString<SessionId>('cancelled'),
      }, AbortSignal.abort(reason))).rejects.toBe(reason)
      expect(mockState.grants).toEqual([])
    } finally { await fiber.dispose(); cleanup() }
  })

  it('workspace-write materializes one standing workspace grant and one private temp capability, then reuses both', async () => {
    try {
      const { sandbox, fiber } = await setup()
      const ws = workspaceRoot()
      scratch.push(ws)
      const policy: SandboxPolicy = { mode: 'workspace-write', workspaceRoot: ws, sessionId: brandString<SessionId>('sess-1') }

      const confined = await sandbox.confine(['pwsh', '/Command', 'x'], policy)
      const tempDir = flag(confined.argv, '--temp')
      const tempSid = flag(confined.argv, '--temp-write-sid')
      expect(tempDir).toBeDefined()
      expect(basename(tempDir ?? '')).toMatch(/^dsh-[A-Za-z0-9_-]{6}$/u)
      expect(tempSid).toBe(`TEMP:${tempDir}`)
      expect(tempSid).not.toBe(WORKSPACE_SID)
      expect(confined.argv).toEqual([
        'node', 'windows-acl-runner.js',
        '--workspace', ws,
        '--temp', tempDir,
        '--mode', 'workspace-write',
        '--write-sid', WORKSPACE_SID,
        '--temp-write-sid', tempSid,
        ...HARNESS_DENY_READ,
        '--',
        'pwsh', '/Command', 'x',
      ])
      expect(mockState.grants).toEqual([
        expect.objectContaining({ writeSid: WORKSPACE_SID, added: [{ path: ws, standing: true }], disposed: false }),
        expect.objectContaining({ writeSid: tempSid, added: [{ path: tempDir, standing: false }], disposed: false }),
      ])
      expect(existsSync(tempDir ?? '')).toBe(true)

      const extra = workspaceRoot()
      scratch.push(extra)
      expect((await sandbox.confine(['pwsh', '/Command', 'x'], {
        ...policy, additionalWritableRoots: [extra],
      })).argv).toEqual(confined.argv)
      expect(mockState.grants).toHaveLength(2)
      expect(mockState.grants.flatMap(grant => grant.added.map(added => added.path))).toEqual([ws, tempDir])

      await fiber.dispose()
      expect(mockState.grants.every(grant => grant.disposed)).toBe(true)
      expect(existsSync(tempDir ?? '')).toBe(false)
    } finally {
      cleanup()
    }
  })

  it('read-only materializes no capability; upgrade creates them and downgrade leaves them reusable', async () => {
    try {
      const { sandbox, fiber } = await setup()
      const ws = workspaceRoot()
      scratch.push(ws)
      const readOnly: SandboxPolicy = { mode: 'read-only', workspaceRoot: ws, sessionId: brandString<SessionId>('switch') }
      const workspaceWrite: SandboxPolicy = { mode: 'workspace-write', workspaceRoot: ws, sessionId: brandString<SessionId>('switch') }

      expect((await sandbox.confine(['true'], readOnly)).argv).toEqual([
        'node', 'windows-acl-runner.js',
        '--workspace', ws,
        '--temp', tmpdir(),
        '--mode', 'read-only',
        ...HARNESS_DENY_READ,
        '--',
        'true',
      ])
      expect(mockState.grants).toHaveLength(0)

      const upgraded = await sandbox.confine(['true'], workspaceWrite)
      expect(flag(upgraded.argv, '--temp-write-sid')).not.toBe(WORKSPACE_SID)
      expect(mockState.grants).toHaveLength(2)
      await sandbox.confine(['true'], readOnly)
      expect(mockState.grants).toHaveLength(2)
      expect(mockState.grants.every(grant => !grant.disposed)).toBe(true)
      expect((await sandbox.confine(['true'], workspaceWrite)).argv).toEqual(upgraded.argv)

      await fiber.dispose()
    } finally {
      cleanup()
    }
  })

  it('a fresh provider gives a resumed session a new temp path and SID, so crash residue cannot collide', async () => {
    try {
      const ws = workspaceRoot()
      scratch.push(ws)
      const policy: SandboxPolicy = { mode: 'workspace-write', workspaceRoot: ws, sessionId: brandString<SessionId>('resumed') }
      const first = await setup()
      const firstConfined = await first.sandbox.confine(['true'], policy)
      const firstTemp = flag(firstConfined.argv, '--temp') ?? ''

      // The first provider remains live: model an unclean prior process whose
      // temp directory and ACE survived. A new provider must still proceed.
      const second = await setup()
      const secondConfined = await second.sandbox.confine(['true'], policy)
      const secondTemp = flag(secondConfined.argv, '--temp') ?? ''
      expect(secondTemp).not.toBe(firstTemp)
      expect(flag(secondConfined.argv, '--temp-write-sid')).not.toBe(flag(firstConfined.argv, '--temp-write-sid'))
      expect(existsSync(firstTemp)).toBe(true)
      expect(existsSync(secondTemp)).toBe(true)

      await second.fiber.dispose()
      await first.fiber.dispose()
    } finally {
      cleanup()
    }
  })

  it('forks and workspace changes receive distinct temp capabilities while each workspace grant is reused', async () => {
    try {
      const { sandbox, fiber } = await setup()
      const wsA = workspaceRoot()
      const wsB = workspaceRoot()
      scratch.push(wsA, wsB)
      const parent = await sandbox.confine(['true'], { mode: 'workspace-write', workspaceRoot: wsA, sessionId: brandString<SessionId>('parent') })
      const child = await sandbox.confine(['true'], { mode: 'workspace-write', workspaceRoot: wsA, sessionId: brandString<SessionId>('child') })
      const moved = await sandbox.confine(['true'], { mode: 'workspace-write', workspaceRoot: wsB, sessionId: brandString<SessionId>('parent') })

      expect(flag(child.argv, '--temp')).not.toBe(flag(parent.argv, '--temp'))
      expect(flag(child.argv, '--temp-write-sid')).not.toBe(flag(parent.argv, '--temp-write-sid'))
      expect(flag(moved.argv, '--temp')).not.toBe(flag(parent.argv, '--temp'))
      expect(mockState.grants).toHaveLength(5) // workspace A + two temps + workspace B + one temp

      await fiber.dispose()
    } finally {
      cleanup()
    }
  })

  it('workspace grant failure disposes its SID, aggregates cleanup failure, and never creates a temp directory', async () => {
    try {
      const { sandbox } = await setup()
      const ws = workspaceRoot()
      scratch.push(ws)
      mockState.addFailureStanding = true
      mockState.addFailure = new Error('workspace grant exploded')
      await expect(sandbox.confine(['true'], {
        mode: 'workspace-write', workspaceRoot: ws, sessionId: brandString<SessionId>('workspace-fail'),
      })).rejects.toMatchObject({
        name: 'SandboxPreparationError',
        code: 'SANDBOX_PREPARATION_FAILED',
        cause: mockState.addFailure,
        message: expect.stringContaining('workspace grant failed: Error: workspace grant exploded') as string,
      })
      expect(mockState.grants).toHaveLength(1)
      expect(mockState.grants[0]!.disposed).toBe(true)

      mockState.disposeFailure = new Error('workspace cleanup exploded')
      await expect(sandbox.confine(['true'], {
        mode: 'workspace-write', workspaceRoot: ws, sessionId: brandString<SessionId>('workspace-cleanup-fail'),
      })).rejects.toMatchObject({
        name: 'SandboxPreparationError',
        code: 'SANDBOX_PREPARATION_FAILED',
        message: expect.stringMatching(/workspace grant failed and its cleanup also failed/u) as string,
        cause: { errors: [mockState.addFailure, mockState.disposeFailure] },
      })
      expect(mockState.grants).toHaveLength(2)
    } finally {
      cleanup()
    }
  })

  it('codes a workspace SID allocation failure and an unresolvable workspace before any grant', async () => {
    const { sandbox } = await setup()
    try {
      const ws = workspaceRoot()
      scratch.push(ws)
      mockState.createWorkspaceFailure = new Error('ConvertStringSidToSidW failed (Win32 1337)')
      await expect(sandbox.confine(['true'], {
        mode: 'workspace-write', workspaceRoot: ws, sessionId: brandString<SessionId>('sid-fail'),
      })).rejects.toMatchObject({ name: 'SandboxPreparationError', code: 'SANDBOX_PREPARATION_FAILED', cause: mockState.createWorkspaceFailure })
      await expect(sandbox.confine(['true'], {
        mode: 'workspace-write', workspaceRoot: join(ws, 'missing'), sessionId: brandString<SessionId>('missing'),
      })).rejects.toMatchObject({
        name: 'SandboxPreparationError',
        code: 'SANDBOX_PREPARATION_FAILED',
        message: expect.stringContaining('workspace and temp directory resolution failed') as string,
        cause: { code: 'ENOENT' },
      })
      expect(mockState.grants).toHaveLength(0)
    } finally {
      cleanup()
    }
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('codes a private temp directory that cannot be created', async () => {
    const { sandbox } = await setup()
    const ws = workspaceRoot()
    const lockedTemp = realpathSync(mkdtempSync(join(tmpdir(), 'dsh-acl-locked-temp-')))
    scratch.push(ws, lockedTemp)
    const previous = process.env.TMPDIR
    chmodSync(lockedTemp, 0o500)
    process.env.TMPDIR = lockedTemp
    try {
      await expect(sandbox.confine(['true'], {
        mode: 'workspace-write', workspaceRoot: ws, sessionId: brandString<SessionId>('mkdtemp-fail'),
      })).rejects.toMatchObject({
        name: 'SandboxPreparationError',
        code: 'SANDBOX_PREPARATION_FAILED',
        message: expect.stringContaining('private temp directory creation failed') as string,
        cause: { code: 'EACCES' },
      })
    } finally {
      if (previous === undefined) delete process.env.TMPDIR
      else process.env.TMPDIR = previous
      chmodSync(lockedTemp, 0o700)
      cleanup()
    }
  })

  it('rejects a workspace containing the ambient temp root before any ACL mutation', async () => {
    const { sandbox } = await setup()
    await expect(sandbox.confine(['true'], {
      mode: 'workspace-write', workspaceRoot: realpathSync.native(tmpdir()), sessionId: brandString<SessionId>('overlap'),
    })).rejects.toMatchObject({
      name: 'SandboxPreparationError',
      code: 'SANDBOX_INVALID_TEMP_ROOT',
      message: expect.stringMatching(/temp root must be outside the workspace/u) as string,
    })
    expect(mockState.grants).toHaveLength(0)
  })

  it('temp grant creation/add failures remove the random directory; cleanup failures aggregate', async () => {
    try {
      const { sandbox } = await setup()
      const ws = workspaceRoot()
      scratch.push(ws)

      mockState.createTempFailure = new Error('temp SID creation exploded')
      await expect(sandbox.confine(['true'], {
        mode: 'workspace-write', workspaceRoot: ws, sessionId: brandString<SessionId>('create-fail'),
      })).rejects.toMatchObject({ code: 'SANDBOX_PREPARATION_FAILED', cause: mockState.createTempFailure })
      expect(mockState.grants).toHaveLength(1) // workspace only; random temp was removed

      mockState.createTempFailure = undefined
      mockState.addFailureStanding = false
      mockState.addFailure = new Error('temp add exploded')
      await expect(sandbox.confine(['true'], {
        mode: 'workspace-write', workspaceRoot: ws, sessionId: brandString<SessionId>('add-fail'),
      })).rejects.toMatchObject({ name: 'SandboxPreparationError', code: 'SANDBOX_PREPARATION_FAILED', cause: mockState.addFailure })
      const failedTempGrant = mockState.grants.at(-1)
      expect(failedTempGrant?.disposed).toBe(true)
      expect(failedTempGrant?.added).toHaveLength(1)
      expect(existsSync(failedTempGrant?.added[0]?.path ?? '')).toBe(false)

      mockState.addFailureStanding = false
      mockState.addFailure = new Error('temp add exploded')
      sandbox.internals.rmTempDir = () => { throw new Error('temp rm exploded') }
      await expect(sandbox.confine(['true'], {
        mode: 'workspace-write', workspaceRoot: ws, sessionId: brandString<SessionId>('rm-fail'),
      })).rejects.toThrow(/temp grant materialization failed and its cleanup also failed/u)
      delete sandbox.internals.rmTempDir

      mockState.addFailureStanding = false
      mockState.addFailure = new Error('temp add exploded')
      mockState.disposeFailure = new Error('temp cleanup exploded')
      await expect(sandbox.confine(['true'], {
        mode: 'workspace-write', workspaceRoot: ws, sessionId: brandString<SessionId>('aggregate-fail'),
      })).rejects.toThrow(/temp grant materialization failed and its cleanup also failed/u)
    } finally {
      cleanup()
    }
  })

  it('agentless calls pass a temp root and no capabilities; the runner owns the private child lifecycle', async () => {
    try {
      const { sandbox, fiber } = await setup()
      const confined = await sandbox.confine(['pwsh', '/Command', 'x'], { mode: 'workspace-write', workspaceRoot: '/ws' })
      expect(confined.argv).toEqual([
        'node', 'windows-acl-runner.js',
        '--workspace', '/ws',
        '--temp', tmpdir(),
        '--mode', 'workspace-write',
        ...HARNESS_DENY_READ,
        '--',
        'pwsh', '/Command', 'x',
      ])
      expect(mockState.grants).toHaveLength(0)
      await fiber.dispose()
    } finally {
      cleanup()
    }
  })

  it('every runner call denies reads of the Harness home secrets plus the configured readDeniedPaths (~ expands to the OS home)', async () => {
    const extra = resolve(tmpdir(), 'dsh-acl-grants-extra', 'token')
    const { sandbox, fiber } = await setup({ readDeniedPaths: ['~/.app-secrets', extra] })
    try {
      const ws = workspaceRoot()
      scratch.push(ws)
      const expected = [...HARNESS_DENY_READ, '--deny-read', join(homedir(), '.app-secrets'), '--deny-read', extra, '--']
      for (const policy of [
        { mode: 'read-only', workspaceRoot: ws },
        { mode: 'workspace-write', workspaceRoot: ws },
        { mode: 'workspace-write', workspaceRoot: ws, sessionId: brandString<SessionId>('deny-read') },
      ] satisfies SandboxPolicy[]) {
        const { argv } = await sandbox.confine(['true'], policy)
        expect(argv.slice(argv.indexOf('--deny-read'), -1), policy.mode).toEqual(expected)
      }
    } finally { await fiber.dispose(); cleanup() }
  })

  it('the Host names exactly the read-denied files it cannot label, once; labels each path again only when it changes; any other failure fails the wrap', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-acl-grants-denied-'))
    scratch.push(root)
    const single = join(root, 'second-drive.token')
    const tree = join(root, 'keys')
    const absent = join(root, 'absent.token')
    writeFileSync(single, 'secret')
    mkdirSync(tree)
    const treeFiles = Array.from({ length: 7 }, (_, index) => join(tree, `moved-in-${index}.key`))
    for (const file of treeFiles) writeFileSync(file, 'secret')
    const { ctx, sandbox, fiber } = await setup({ readDeniedPaths: [single, tree, absent] })
    try {
      const ws = workspaceRoot()
      scratch.push(ws)
      // What the label walk reports without WRITE_OWNER (Modify-only access on a second drive).
      mockState.unlabelable.set(single, [single])
      mockState.unlabelable.set(tree, treeFiles)
      const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => undefined)
      for (let call = 0; call < 3; call++) {
        const { argv } = await sandbox.confine(['true'], { mode: 'read-only', workspaceRoot: ws })
        // The runner still gets every entry and labels each tree itself on every spawn.
        for (const path of [single, tree, absent]) expect(argv).toContain(path)
      }
      // Labeled once each in the Host; the missing .env and the missing entry are left to the runner.
      expect(mockState.labeled).toEqual([single, tree])
      expect(warn.mock.calls).toEqual([
        [`sandbox-local: ${single} cannot be labeled (access denied); sandboxed commands can read it`],
        [`sandbox-local: in ${tree}, 7 path(s) cannot be labeled (access denied) and sandboxed commands can read them: ` +
          `${treeFiles.slice(0, 5).join(', ')} and 2 more; the rest stays protected`],
      ])

      // A changed folder is labeled again; files already reported are not warned about twice, new ones are.
      const added = join(tree, 'added.key')
      writeFileSync(added, 'secret')
      // The label cache keys on directory mtime. These writes can share a Windows clock tick.
      const changedAt = Math.floor(Date.now() / 1_000) - 60
      utimesSync(tree, changedAt, changedAt)
      mockState.unlabelable.set(tree, [...treeFiles, added])
      await sandbox.confine(['true'], { mode: 'read-only', workspaceRoot: ws })
      expect(mockState.labeled).toEqual([single, tree, tree])
      expect(warn.mock.calls.slice(2)).toEqual([[`sandbox-local: in ${tree}, 1 path(s) cannot be labeled (access denied) and sandboxed commands can read them: ${added}; the rest stays protected`]])
      // A folder found unlisted later gets its own warning, worded as a listing gap; known unlabeled files are not repeated.
      writeFileSync(join(tree, 'second.key'), 'secret')
      utimesSync(tree, changedAt + 10, changedAt + 10)
      mockState.unlisted.set(tree, [tree])
      await sandbox.confine(['true'], { mode: 'read-only', workspaceRoot: ws })
      expect(warn.mock.calls.slice(3)).toEqual([[`sandbox-local: ${tree} is labeled but cannot be listed (access denied); files inside it may be unlabeled, and sandboxed commands can read those by name`]])
      // A path created later is labeled once it exists.
      writeFileSync(absent, 'secret')
      await sandbox.confine(['true'], { mode: 'read-only', workspaceRoot: ws })
      expect(mockState.labeled).toEqual([single, tree, tree, tree, absent])
    } finally { await fiber.dispose(); cleanup() }

    const brokenRoot = mkdtempSync(join(tmpdir(), 'dsh-acl-grants-broken-'))
    scratch.push(brokenRoot)
    const broken = join(brokenRoot, 'broken.token')
    writeFileSync(broken, 'secret')
    const other = await setup({ readDeniedPaths: [broken] })
    try {
      const ws = workspaceRoot()
      scratch.push(ws)
      mockState.labelFailures.set(broken, Object.assign(new Error('SetNamedSecurityInfoW failed (Win32 1307)'), { win32Code: 1307 }))
      // A failure is not cached: the next wrap tries again and fails closed again.
      for (let call = 0; call < 2; call++) {
        await expect(other.sandbox.confine(['true'], { mode: 'read-only', workspaceRoot: ws })).rejects.toThrow('Win32 1307')
      }
      expect(mockState.labeled.filter(path => path === broken)).toHaveLength(2)
    } finally { await other.fiber.dispose(); cleanup() }
  })

  it('distinguishes an unlisted subfolder from an unlabeled file under the same entry', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-acl-grants-unlisted-'))
    const ws = workspaceRoot()
    scratch.push(root, ws)
    const hidden = join(root, 'nested')
    mkdirSync(hidden)
    const { ctx, sandbox, fiber } = await setup({ readDeniedPaths: [root] })
    try {
      mockState.unlisted.set(root, [hidden])
      const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => undefined)
      await sandbox.confine(['true'], { mode: 'read-only', workspaceRoot: ws })
      expect(warn.mock.calls).toEqual([
        ['sandbox-local: in ' + root + ', 1 folder(s) cannot be listed (access denied), ' +
          'so files inside them may be unlabeled and readable by name: ' + hidden + '; the rest stays protected'],
      ])
    } finally { await fiber.dispose(); cleanup() }
  })

  it('provider teardown reports grant and directory cleanup failures without aborting teardown', async () => {
    try {
      const { ctx, sandbox, fiber } = await setup()
      const ws = workspaceRoot()
      scratch.push(ws)
      const confined = await sandbox.confine(['true'], {
        mode: 'workspace-write', workspaceRoot: ws, sessionId: brandString<SessionId>('dispose'),
      })
      const tempDir = flag(confined.argv, '--temp') ?? ''
      mockState.disposeFailure = new Error('revoke exploded')
      sandbox.internals.rmTempDir = () => { throw new Error('rm exploded') }
      const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => undefined)

      await fiber.dispose()
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('cleanup completed with 3 failure(s)'))
      expect(warn).toHaveBeenCalledWith(expect.objectContaining({ message: 'revoke exploded' }))
      expect(warn).toHaveBeenCalledWith(expect.objectContaining({ message: 'rm exploded' }))
      expect(existsSync(tempDir)).toBe(true) // injected removal failed; test cleanup reclaims it
    } finally {
      cleanup()
    }
  })
})
