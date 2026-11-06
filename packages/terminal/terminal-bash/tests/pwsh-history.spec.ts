// The pwsh history-isolation check against a real shell. Its own file so the
// Windows lane, which excludes this package's POSIX-bound suites, still runs it.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { provideWorkingDirectoryFixture, unsupportedInbox } from '@deepseek-ai/dsh-agent-loop-testkit'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import TerminalSessionService from '@deepseek-ai/dsh-terminal'
import SandboxProvider from '@deepseek-ai/dsh-sandbox'
import type { ConfinedArgv } from '@deepseek-ai/dsh-sandbox'
import SandboxPolicyService from '@deepseek-ai/dsh-sandbox-policy'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import LocalSubprocessRuntime from '@deepseek-ai/dsh-subprocess-local'
import { resolvePwshPath } from '@deepseek-ai/dsh-pwsh-local/src/resolve.ts'
import * as ptyLocal from '@deepseek-ai/dsh-terminal-bash'

const roots: string[] = []
const contexts: Context[] = []

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

class PassthroughSandbox extends SandboxProvider {
  async confine(argv: readonly string[]): Promise<ConfinedArgv> {
    return { argv: [...argv], enforcement: 'full', denialSignatures: [], runnerFailureRules: [] }
  }
}

function stubAgent(ctx: Context): Agent {
  const id = SessionId('agent-pwsh-history')
  const scope = ctx.plugin(() => {})
  return {
    id, options: {}, session: Session.create(id), inbox: unsupportedInbox(),
    status: 'idle',
    ctx: scope.ctx,
    send: () => {},
    followup: () => {}, steer: () => {}, inject: () => {}, cancel() {},
    runMaintenance: task => task(new AbortController().signal),
    whenIdle: () => Promise.resolve(),
  }
}

async function harness(timing: { idleSilenceMs: number; handoffGraceMs: number; timeoutMs: number }) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-pty-local-'))
  roots.push(root)
  const ctx = new Context()
  provideWorkingDirectoryFixture(ctx)
  contexts.push(ctx)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(TerminalSessionService)
  await ctx.plugin(PassthroughSandbox)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SandboxPolicyService, { mode: 'danger-full-access', workspaceRoot: root })
  await ctx.plugin(LocalSubprocessRuntime)
  await ctx.plugin(ptyLocal, {
    shellDialect: 'pwsh',
    pollIntervalMs: 10,
    exactProbeAfterMs: 20,
    ...timing,
    disposeGraceMs: 500,
    scrollbackLines: 100,
    scrollbackMaxBytes: 32_768,
    maxReadBytes: 16_384,
  })
  const agent = stubAgent(ctx)
  await ctx.agents.register(agent)
  return { ctx, root, agent }
}

const hasPwsh = spawnSync(
  resolvePwshPath(), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '$true'],
  { encoding: 'utf8' },
).status === 0

/** pwsh 7, and on Windows also Windows PowerShell 5.1, whichever start here. */
const historyShells = [resolvePwshPath(), ...process.platform === 'win32' ? ['powershell.exe'] : []].filter(shell => spawnSync(
  shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '$true'], { encoding: 'utf8' },
).status === 0)

describe.skipIf(!hasPwsh)('terminal-bash pwsh history isolation', () => {
  it.each(historyShells)('detaches PSReadLine even when the host has not loaded it yet (%s)', (shell) => {
    const profile = mkdtempSync(join(tmpdir(), 'dsh-pty-profile-'))
    roots.push(profile)
    const env = { ...process.env, HOME: profile, USERPROFILE: profile, APPDATA: join(profile, 'AppData', 'Roaming'), XDG_DATA_HOME: join(profile, 'share') }
    // A -Command host does not import PSReadLine, as an interactive host may not have yet when the bootstrap runs.
    // With stderr redirected, 5.1 writes module-loading progress there as CLIXML, so an empty stderr shows the setup hides it.
    const script = "[Console]::Write('loaded=' + [bool](Get-Module PSReadLine) + ' '); " + ptyLocal.PWSH_HISTORY_SETUP
      + "; [Console]::Write('style=' + (Get-PSReadLineOption).HistorySaveStyle + ' progress=' + $ProgressPreference)"
    const run = spawnSync(shell, [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64'),
    ], { encoding: 'utf8', env })
    expect(run.stderr).toBe('')
    // The setup leaves the shell's own progress preference as it was.
    expect(run.stdout).toBe('loaded=False style=SaveNothing progress=Continue')
  })

  it('detaches PSReadLine from the user history file from the first prompt', async () => {
    // Every location PSReadLine derives its default history path from points
    // into a scratch profile holding a planted owner command.
    const profile = mkdtempSync(join(tmpdir(), 'dsh-pty-profile-'))
    roots.push(profile)
    const overrides = { HOME: profile, USERPROFILE: profile, APPDATA: join(profile, 'AppData', 'Roaming'), XDG_DATA_HOME: join(profile, 'share') }
    const historyFile = spawnSync(resolvePwshPath(), [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
      'Import-Module PSReadLine; [Console]::Write((Get-PSReadLineOption).HistorySavePath)',
    ], { encoding: 'utf8', env: { ...process.env, ...overrides } }).stdout
    expect(historyFile.startsWith(profile)).toBe(true)
    mkdirSync(dirname(historyFile), { recursive: true })
    const ownerHistory = 'Write-Output owner-history-marker\n'
    writeFileSync(historyFile, ownerHistory)
    const previous = Object.fromEntries(Object.keys(overrides).map(key => [key, process.env[key]]))
    Object.assign(process.env, overrides)
    try {
      const { ctx, root, agent } = await harness({
        idleSilenceMs: 300,
        handoffGraceMs: 300,
        timeoutMs: 8_000,
      })
      const created = await ctx.terminals.spawn(agent, { type: 'shell', name: 'main', cwd: root })
      // Nothing is typed during startup, so no setup source is echoed.
      expect(created.motd).not.toContain('function prompt')
      // GetHistoryItems is the list that up-arrow recall and history predictions draw from.
      const probe = ctx.terminals.startSend(agent, created.sessionId, {
        text: "$o = Get-PSReadLineOption; Write-Output ('style={0} pred={1} recorded={2}' -f $o.HistorySaveStyle, $o.PredictionSource, @(Get-History).Count)",
        submit: true,
      })
      const probed = await probe.done
      // PredictionSource exists from PSReadLine 2.1; Windows PowerShell 5.1 ships 2.0, which has no predictions.
      expect(probed.viewport).toMatch(/style=SaveNothing pred=(None)? recorded=0/)
      const listing = ctx.terminals.startSend(agent, created.sessionId, {
        text: "[Microsoft.PowerShell.PSConsoleReadLine]::GetHistoryItems() | % { 'item:' + $_.CommandLine.Substring(0, [Math]::Min(12, $_.CommandLine.Length)) }",
        submit: true,
      })
      // Only the two probe lines are in the recall list: no planted owner command, no bootstrap.
      const listed = (await listing.done).viewport
      expect(listed).not.toContain('owner-history-marker')
      expect(listed).not.toContain('item:Write-Output')
      expect(listed).not.toContain('item:[Console]::')
      expect(listed).toContain('item:$o = Get-PSR')
      expect(await ctx.terminals.kill(agent, created.sessionId)).toBe(true)
      expect(readFileSync(historyFile, 'utf8')).toBe(ownerHistory)
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) Reflect.deleteProperty(process.env, key)
        else process.env[key] = value
      }
    }
  }, 30_000)
})
