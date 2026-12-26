/** API key turns report configuration failures on the model request, after the prompt is recorded. */
import { afterEach, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createTestAgent } from '@deepseek-ai/dsh-agent-loop-testkit'
import LlmRuntime, { createUserMessage } from '@deepseek-ai/dsh-llm'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { type SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import * as DeepSeek from '@deepseek-ai/dsh-llm-deepseek-api-key'
import DeepSeekAuth from '@deepseek-ai/dsh-deepseek-auth'
import { brandString } from '@deepseek-ai/dsh-brand'

const contexts: Context[] = []
afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it.each([
  { baseURL: 'https://api.deepseek.com/anthropic', key: 'invalid\nheader', code: 'INVALID_CREDENTIAL' },
  { baseURL: undefined, key: 'fixture-key', code: 'INVALID_CONFIG' },
])('records the prompt and fails the request locally with $code', async ({ baseURL, key, code }) => {
  vi.stubEnv('DEEPSEEK_BASE_URL', baseURL)
  vi.stubEnv('DEEPSEEK_API_KEY', key)
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected request'))
  const ctx = new Context()
  contexts.push(ctx)
  for (const plugin of [
    LlmRuntime, SessionStore, PersistedSessionDataService, SessionProjectionRegistry, SystemPrompt, ToolRuntime, AgentRegistry,
  ]) {
    await ctx.plugin(plugin)
  }
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(DeepSeekAuth)
  await ctx.plugin(DeepSeek, {})
  const agent = await createTestAgent(ctx, brandString<SessionId>('invalid-route'), { provider: 'deepseek-official', model: 'deepseek-flash' })
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'hello' }], source: { kind: 'user' } }))
  await agent.whenIdle()
  const events = agent.session.snapshotEvents()
  expect(events.map(event => event.type)).toContain('user/message')
  expect(events.find(event => event.type === 'assistant/attempt')?.data).toMatchObject({
    stream: [{ chunk: { type: 'finish', reason: { kind: 'error', failure: { code } } } }],
  })
  expect(fetch).not.toHaveBeenCalled()
})
