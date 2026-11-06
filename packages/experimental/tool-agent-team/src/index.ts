/** Scoped model-facing tools for the opt-in Agent Teams runtime. */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { TeamTaskId } from '@deepseek-ai/dsh-experimental-agent-team'
import type { TeamMemberView } from '@deepseek-ai/dsh-experimental-agent-team'
import { scopeParentOf } from '@deepseek-ai/dsh-scope'
import { ToolArgsError, defineTool } from '@deepseek-ai/dsh-tools'
import type { InferValue, JsonSchemaNode, ToolDefinition, ValueSchemaSpec } from '@deepseek-ai/dsh-tools'

/** Cordis plugin name. */
export const name = 'tool-agent-team'
/** Services required by the Team tool plugin. */
export const inject = ['agents', 'agentTeams', 'tools', 'systemPrompt']

/** Tool routing configuration. */
export interface Config {
  /** Register `interrupt_agent` and its policy guidance. Defaults to true; false leaves the domain API available. */
  readonly interrupt?: boolean
  /** Continuable-subagent provider used for fresh teammates. */
  readonly freshProvider?: string
  /** Continuable-subagent provider used for completed-prefix fork teammates. */
  readonly forkProvider?: string
}

/** Loader schema for the opt-in Team tool plugin. */
export const Config: z<Config> = z.object({
  interrupt: z.boolean().default(true),
  freshProvider: z.string().default('spawn'),
  forkProvider: z.string().default('fork'),
})

/** Model-facing collaboration guidance shared by Lead and teammates. */
function teamPolicy(interrupt: boolean): string {
  return `Agent Teams is available in this session

The Team Lead and all teammates share the same working directory and filesystem. Edits are immediately visible to every member. Split write work into disjoint scopes, record expected write scopes on shared tasks, and use task dependencies when work must be ordered. Write-scope overlap is advisory, not a lock.

Prefer read/edit/write for file changes. If a file operation returns FS_STALE_VERSION, read the current file, rebase your intended change onto the new content, and retry. Bash, formatters, code generators, and scripts are not fully protected by the filesystem version guard; coordinate them explicitly and have the Lead review the final diff and run tests.

Use the target returned by spawn_teammate or list_agents for send_message${interrupt ? ' and interrupt_agent' : ''}, or as owner when assigning or filtering shared tasks. send_message steers a running target at its nearest step boundary and starts or resumes an inactive target. inactive means no turn is executing; it does not describe task completion, success, failure, or waiting for other agents. provisioning means member creation is in progress; failed means member creation failed. A peer message starts with its sender name. A successful send does not mean the recipient has processed it. Shared-task workflow is list, get, claim with the current revision, perform the work, then complete. Task readiness never starts an owner. Before wait_agent, use list_agents and make sure another required member is running or provisioning; use send_message first when the required member is inactive. wait_agent observes only changes after that call starts, never wakes a member, and returns noProgress immediately when no other member can produce a change. Re-list after wakeup or timeout. The Lead must wait for required teammates before giving the final answer.`
}

const ACTIVE_WAIT_STATUSES: ReadonlySet<TeamMemberView['status']> = new Set(['running', 'provisioning'])
const NO_ACTIVE_PEER_MESSAGE = 'No other Team member is running or provisioning. wait_agent cannot make progress or wake inactive teammates. Re-list with list_agents and team_task_list, then use send_message to wake each required inactive teammate before waiting again.'

/**
 * One model-facing roster row. The Lead pseudo-row omits the
 * teammate-only provisioning fields, so only identity, role, status, and
 * diagnostics are required.
 */
const MEMBER_VIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    target: { type: 'string', required: true },
    role: { type: 'string', required: true, enum: ['lead', 'teammate'] },
    status: { type: 'string', required: true, enum: ['running', 'inactive', 'provisioning', 'failed'] },
    description: { type: 'string' },
    provider: { type: 'string' },
    context: { type: 'string', enum: ['fresh', 'fork'] },
    model: { type: 'string' },
    diagnostics: { type: 'array', required: true, items: { type: 'string' } },
  },
} as const

/** Expose the member name as its model-facing target. */
function modelMember(member: TeamMemberView): InferValue<typeof MEMBER_VIEW_SCHEMA> {
  const { id: _id, name, ...details } = member
  return { target: name, ...details }
}

/** One shared task, matching the public `TeamTaskView`. */
const TASK_VIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', required: true },
    revision: { type: 'integer', required: true },
    subject: { type: 'string', required: true },
    description: { type: 'string', required: true },
    status: { type: 'string', required: true, enum: ['pending', 'in_progress', 'completed', 'deleted'] },
    ownerName: { type: 'string' },
    blockedBy: { type: 'array', required: true, items: { type: 'string' } },
    writeScopes: { type: 'array', required: true, items: { type: 'string' } },
    ready: { type: 'boolean', required: true },
    writeScopeWarnings: { type: 'array', required: true, items: { type: 'string' } },
  },
} as const

const SPAWN_VALUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    member: { ...MEMBER_VIEW_SCHEMA, required: true },
  },
} as const

const MEMBER_LIST_VALUE_SCHEMA = { type: 'array', items: MEMBER_VIEW_SCHEMA } as const

const SEND_VALUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    sent: { type: 'boolean', required: true, const: true },
  },
} as const

/** `noProgress` is present only on the model-only shortcut that skips the wait. */
const WAIT_VALUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    timedOut: { type: 'boolean', required: true },
    noProgress: {
      type: 'object',
      additionalProperties: false,
      properties: {
        reason: { type: 'string', required: true, const: 'no-active-peer' },
        message: { type: 'string', required: true },
      },
    },
  },
} as const

const INTERRUPT_VALUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    previousStatus: { type: 'string', required: true, enum: ['running', 'inactive'] },
  },
} as const

const TASK_LIST_VALUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tasks: { type: 'array', required: true, items: TASK_VIEW_SCHEMA },
    nextCursor: { type: 'integer' },
  },
} as const

/**
 * Declare one canonical output schema with compact model-facing JSON. Every
 * Team result is a fixed record, so the declared schema is what makes the
 * compiler check `execute` against the value the model is promised.
 * @param schema - canonical value schema for one tool.
 * @returns the `output` declaration accepted by {@link defineTool}.
 */
function jsonOutput<const S extends ValueSchemaSpec>(schema: S): {
  schema: S
  render: (args: unknown, value: InferValue<S>) => [{ type: 'text'; text: string }]
} {
  return {
    schema,
    render: (_args: unknown, value: InferValue<S>) => [{ type: 'text', text: JSON.stringify(value) }],
  }
}

/** Recover the exact caller guaranteed by Agent-scoped tool discovery. */
function callingAgent(agent: Agent | undefined, toolName: string): Agent {
  /* v8 ignore next 2 -- Team tools are registered only in an exact Agent scope, so discovery supplies this carrier. */
  if (agent === undefined) throw new Error(`${toolName} requires a calling Agent`)
  return agent
}

/** Team tools that share their model-visible name with a subagent-control tool. */
type ControlName = 'send_message' | 'list_agents' | 'interrupt_agent'

/** Read one declared parameter of a registered definition. */
function parameterOf(definition: ToolDefinition, key: string): JsonSchemaNode | undefined {
  return (definition.parameters as JsonSchemaNode).properties?.[key]
}

/**
 * The subagent-control definition a Team tool shadows in one Agent scope: what
 * the scope inherits for the name without its own Team registration. Only the
 * documented control contracts qualify — `agent_id` addressing, and an array of
 * declared rows for `list_agents` — so any other inherited tool stays shadowed.
 */
function shadowedControl(ctx: Context, agent: Agent, name: ControlName): ToolDefinition | undefined {
  const definition = ctx.tools.get(name, scopeParentOf(agent))
  if (definition === undefined) return undefined
  if (name === 'list_agents') {
    const schema = definition.output.schema
    return schema.type === 'array' && schema.items !== undefined ? definition : undefined
  }
  return parameterOf(definition, 'agent_id') === undefined ? undefined : definition
}

/** Session ids of every Team member, including the Lead, as the caller's Team sees them. */
function rosterIds(ctx: Context, caller: Agent): ReadonlySet<string> {
  return new Set(ctx.agentTeams.listMembers(caller).map(member => member.id))
}

/** Combined descriptions used when a Team tool also routes to the subagent control it shadows. */
const ROUTED_DESCRIPTIONS: Readonly<Record<ControlName, string>> = {
  send_message: 'Send one message to another Team member by target, or to a subagent you started by agent_id; pass exactly one. A running recipient receives it at the nearest step boundary; an inactive one starts or resumes a turn.',
  interrupt_agent: 'Interrupt one teammate\'s current turn by target while preserving its pending inbox (Team Lead only), or ask a subagent you started to stop by agent_id; pass exactly one. A local subagent can be continued later with send_message.',
  list_agents: 'List the Lead and every durable teammate with an addressable target and current availability, followed by the subagents you started, each with kind, id, and status. inactive means no turn is executing, not a task result. provisioning and failed describe member creation. Address teammates by target and subagents by agent_id.',
}

/**
 * Accept the shadowed control's `agent_id` addressee beside the Team `target`.
 * A `target` call runs the unchanged Team definition; an `agent_id` call
 * executes and renders through the control definition the scope currently
 * inherits, so subagent residency, cold resume, and authorization stay with
 * the subagent service. Team members remain addressable only by target.
 */
function routeAgentId(
  ctx: Context, agent: Agent, team: ToolDefinition, control: ToolDefinition, agentId: JsonSchemaNode,
): ToolDefinition {
  const name = team.name as ControlName
  const teamParameters = team.parameters as JsonSchemaNode
  const controlParameters = control.parameters as JsonSchemaNode
  const controlKeys = new Set(Object.keys(controlParameters.properties ?? {}))
  const required = (teamParameters.required ?? []).filter(key => key !== 'target')
  const parameters: JsonSchemaNode = {
    type: 'object',
    properties: { ...teamParameters.properties, agent_id: agentId },
    ...required.length === 0 ? {} : { required },
  }
  const current = (): ToolDefinition => shadowedControl(ctx, agent, name) ?? control
  const record = (args: unknown): Record<string, unknown> =>
    typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
  const controlArgs = (args: unknown): Record<string, unknown> =>
    Object.fromEntries(Object.entries(record(args)).filter(([key]) => controlKeys.has(key)))
  const routed = (args: unknown): boolean => record(args)['agent_id'] !== undefined
  return {
    ...team,
    description: ROUTED_DESCRIPTIONS[name],
    parameters: parameters as Record<string, unknown>,
    output: {
      schema: { oneOf: [team.output.schema, control.output.schema] },
      render: (args, value) => routed(args)
        ? current().output.render(controlArgs(args), value)
        : team.output.render(args, value),
    },
    async execute(args, exec) {
      const fields = record(args)
      if ((fields['target'] === undefined) === (fields['agent_id'] === undefined)) {
        throw new ToolArgsError([`${name} requires exactly one of target (a Team member) or agent_id (a subagent you started)`])
      }
      if (!routed(args)) return await team.execute(args, exec)
      const caller = callingAgent(exec.agent, name)
      if (typeof fields['agent_id'] === 'string' && rosterIds(ctx, caller).has(fields['agent_id'])) {
        throw new Error(`agent_id ${JSON.stringify(fields['agent_id'])} is a Team member; address it with its target from list_agents`)
      }
      return await current().execute(controlArgs(args), exec)
    },
  }
}

/**
 * Append the shadowed control's subagent rows to the Team roster. Roster
 * members are continuable children too, so their rows stay Team-only.
 */
function appendSubagentRows(
  ctx: Context, agent: Agent, team: ToolDefinition, control: ToolDefinition, items: [JsonSchemaNode, JsonSchemaNode],
): ToolDefinition {
  return {
    ...team,
    description: ROUTED_DESCRIPTIONS.list_agents,
    parameters: control.parameters,
    output: {
      schema: { type: 'array', items: { oneOf: items } },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args, exec) {
      const caller = callingAgent(exec.agent, 'list_agents')
      const members = await team.execute({}, exec) as unknown[]
      const rows = await (shadowedControl(ctx, agent, 'list_agents') ?? control).execute(args, exec) as unknown[]
      const roster = rosterIds(ctx, caller)
      return [...members, ...rows.filter((row) => {
        const id = typeof row === 'object' && row !== null ? (row as { id?: unknown }).id : undefined
        return typeof id !== 'string' || !roster.has(id)
      })]
    },
  }
}

/**
 * The Team definition one scope registers: routed to the qualifying control it
 * shadows, or the unchanged Team definition when it inherits none.
 */
function scopedDefinition(ctx: Context, agent: Agent, team: ToolDefinition): { definition: ToolDefinition; routed: boolean } {
  const control = shadowedControl(ctx, agent, team.name as ControlName)
  let definition: ToolDefinition | undefined
  if (control !== undefined && team.name === 'list_agents') {
    const teamItems = team.output.schema.items
    const controlItems = control.output.schema.items
    if (teamItems !== undefined && controlItems !== undefined) {
      definition = appendSubagentRows(ctx, agent, team, control, [teamItems, controlItems])
    }
  } else if (control !== undefined) {
    const agentId = parameterOf(control, 'agent_id')
    if (agentId !== undefined) definition = routeAgentId(ctx, agent, team, control, agentId)
  }
  return definition === undefined ? { definition: team, routed: false } : { definition, routed: true }
}

/** One installed Team scope: its disposer and the re-check of shadowed controls. */
interface InstalledScope {
  readonly dispose: () => void
  readonly refresh: () => void
}

/** Register the complete Team tool set in one exact Agent scope. */
function install(agent: Agent, ctx: Context, config: Required<Config>): InstalledScope {
  const scoped = agent.ctx
  const disposers: Array<() => unknown> = []
  const register = (disposer: () => unknown): void => { disposers.push(disposer) }
  // Same-name Team tools shadow inherited subagent controls; each one also
  // routes to the control it shadows, so the scope keeps one tool per name.
  const routes = new Map<ControlName, { team: ToolDefinition; routed: boolean; dispose: () => unknown }>()
  const mount = (team: ToolDefinition): void => {
    const name = team.name as ControlName
    routes.delete(name)
    const { definition, routed } = scopedDefinition(ctx, agent, team)
    routes.set(name, { team, routed, dispose: scoped.tools.register(definition) })
  }
  const route = (team: ToolDefinition): void => {
    mount(team)
    register(() => routes.get(team.name as ControlName)?.dispose())
  }
  let refreshing = false
  const refresh = (): void => {
    // Re-registration emits tools/change synchronously.
    if (refreshing) return
    refreshing = true
    try {
      for (const [name, entry] of routes) {
        if ((shadowedControl(ctx, agent, name) !== undefined) === entry.routed) continue
        void entry.dispose()
        mount(entry.team)
      }
    } catch (error: unknown) {
      ctx.logger.warn(`Agent Teams tools for "${agent.id}" could not follow a subagent-control change: ${String(error)}`)
    } finally {
      refreshing = false
    }
  }
  try {
    register(scoped.systemPrompt.section({
      name: 'team:policy',
      order: scoped.systemPrompt.getSectionOrder('TEAM_POLICY'),
      text: teamPolicy(config.interrupt),
    }))
    register(scoped.systemPrompt.context({
      name: 'team:identity',
      order: scoped.systemPrompt.getContextOrder('TEAM_IDENTITY'),
      required: true,
      text: () => {
        const { role, name } = ctx.agentTeams.membership(agent)
        return `${role === 'lead'
          ? 'You are the Team Lead named "lead".'
          : `You are teammate "${name}".\nYour Team Lead is named "lead".\nTo message your Team Lead, use send_message({ target: "lead", message: "..." }).`}
Use list_agents({}) to find your teammates and their names.
To message another teammate, use send_message({ target: "<teammate name>", message: "..." }).`
      },
    }))

    register(scoped.tools.register(defineTool({
      name: 'spawn_teammate',
      description: 'Create one named, durable teammate. Only the Team Lead may call this tool.',
      parameters: {
        name: { type: 'string', required: true, description: 'Unique lower-kebab-case teammate name.' },
        description: { type: 'string', required: true, description: 'Short description of the delegated responsibility.' },
        prompt: { type: 'string', required: true, description: 'Complete initial task for the teammate.' },
        context: {
          type: 'string',
          enum: ['fresh', 'fork'],
          description: 'fresh starts without Lead history; fork inherits completed Lead turns. Defaults to fresh.',
        },
      },
      output: jsonOutput(SPAWN_VALUE_SCHEMA),
      async execute(args, exec) {
        const agent = callingAgent(exec.agent, 'spawn_teammate')
        const context = args.context ?? 'fresh'
        const result = await ctx.agentTeams.spawnTeammate(agent, {
          name: args.name,
          description: args.description,
          prompt: [{ type: 'text', text: args.prompt }],
          context,
          provider: context === 'fork' ? config.forkProvider : config.freshProvider,
          signal: exec.signal,
        })
        return { member: modelMember(result.member) }
      },
    })))

    route(defineTool({
      name: 'send_message',
      description: 'Send one message to another Team member. A running target receives it at the nearest step boundary; an inactive target starts or resumes a turn.',
      parameters: {
        target: { type: 'string', required: true, description: 'Member target returned by spawn_teammate or list_agents, including lead.' },
        message: { type: 'string', required: true, description: 'Self-contained message for the target.' },
      },
      output: jsonOutput(SEND_VALUE_SCHEMA),
      async execute(args, exec) {
        await ctx.agentTeams.sendMessage(callingAgent(exec.agent, 'send_message'), {
          target: args.target,
          content: [{ type: 'text', text: args.message }],
          signal: exec.signal,
        })
        return { sent: true }
      },
    }))

    route(defineTool({
      name: 'list_agents',
      description: 'List the Lead and every durable teammate with an addressable target and current availability. inactive means no turn is executing, not a task result. provisioning and failed describe member creation.',
      parameters: {},
      output: jsonOutput(MEMBER_LIST_VALUE_SCHEMA),
      execute(_args, exec) {
        return Promise.resolve(ctx.agentTeams.listMembers(callingAgent(exec.agent, 'list_agents')).map(modelMember))
      },
    }))

    register(scoped.tools.register(defineTool({
      name: 'wait_agent',
      description: 'Wait for the next teammate status, message, or shared-task change after this call starts. This never wakes inactive members and returns noProgress immediately when no other member is running or provisioning. Re-list after wakeup or timeout instead of polling.',
      parameters: {
        timeout_ms: {
          type: 'integer',
          description: 'Wait duration in milliseconds, from 10000 through 3600000. Defaults to 30000.',
        },
      },
      output: jsonOutput(WAIT_VALUE_SCHEMA),
      async execute(args, exec) {
        const caller = callingAgent(exec.agent, 'wait_agent')
        const timeoutMs = args.timeout_ms ?? 30_000
        // Preserve TeamService's authoritative timeout validation before the
        // model-only no-progress shortcut.
        if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 10_000 || timeoutMs > 3_600_000) {
          return await ctx.agentTeams.waitForChange(caller, timeoutMs, exec.signal)
        }
        // The active-peer read and waiter registration must remain one synchronous
        // span; awaiting between them can lose the only peer-status edge.
        const hasActivePeer = ctx.agentTeams.listMembers(caller).some(member =>
          member.id !== caller.id && ACTIVE_WAIT_STATUSES.has(member.status))
        if (!hasActivePeer) {
          return {
            timedOut: false,
            noProgress: {
              reason: 'no-active-peer' as const,
              message: NO_ACTIVE_PEER_MESSAGE,
            },
          }
        }
        return await ctx.agentTeams.waitForChange(caller, timeoutMs, exec.signal)
      },
    })))

    if (config.interrupt) {
      route(defineTool({
        name: 'interrupt_agent',
        description: 'Interrupt one teammate\'s current turn while preserving its pending inbox. Team Lead only.',
        parameters: {
          target: { type: 'string', required: true, description: 'Teammate target returned by spawn_teammate or list_agents.' },
        },
        output: jsonOutput(INTERRUPT_VALUE_SCHEMA),
        execute(args, exec) {
          return Promise.resolve(ctx.agentTeams.interrupt(callingAgent(exec.agent, 'interrupt_agent'), args.target))
        },
      }))
    }

    register(scoped.tools.register(defineTool({
      name: 'team_task_create',
      description: 'Create one unowned pending task on the shared Team task board.',
      parameters: {
        subject: { type: 'string', required: true, description: 'Concise task title.' },
        description: { type: 'string', required: true, description: 'Complete task details and acceptance criteria.' },
        blocked_by: { type: 'array', items: { type: 'string' }, description: 'Task ids that must complete first.' },
        write_scopes: {
          type: 'array',
          items: { type: 'string' },
          description: 'Advisory workspace-relative file or directory prefixes this task expects to modify.',
        },
      },
      output: jsonOutput(TASK_VIEW_SCHEMA),
      async execute(args, exec) {
        return await ctx.agentTeams.createTask(callingAgent(exec.agent, 'team_task_create'), {
          subject: args.subject,
          description: args.description,
          ...args.blocked_by === undefined ? {} : { blockedBy: args.blocked_by.map(TeamTaskId) },
          ...args.write_scopes === undefined ? {} : { writeScopes: args.write_scopes },
        })
      },
    })))

    register(scoped.tools.register(defineTool({
      name: 'team_task_list',
      description: 'List shared tasks, including readiness, owner, revision, blockers, and write-scope warnings.',
      parameters: {
        status: {
          type: 'string',
          enum: ['pending', 'in_progress', 'completed'],
          description: 'Optional exact status filter.',
        },
        owner: { type: 'string', description: 'Optional member target from spawn_teammate or list_agents, matching ownerName; use unowned for tasks without an owner.' },
        ready: { type: 'boolean', description: 'Optional readiness filter.' },
        cursor: { type: 'integer', description: 'Zero-based result offset. Defaults to 0.' },
        limit: { type: 'integer', description: 'Number of rows, 1 through 100. Defaults to 50.' },
      },
      output: jsonOutput(TASK_LIST_VALUE_SCHEMA),
      execute(args, exec) {
        const status = args.status
        const filtered = ctx.agentTeams.listTasks(callingAgent(exec.agent, 'team_task_list')).filter(task =>
          (status === undefined || task.status === status)
          && (args.owner === undefined || (args.owner === 'unowned' ? task.ownerName === undefined : task.ownerName === args.owner))
          && (args.ready === undefined || task.ready === args.ready))
        const cursor = args.cursor ?? 0
        const limit = args.limit ?? 50
        if (!Number.isSafeInteger(cursor) || cursor < 0) throw new Error('cursor must be a non-negative safe integer')
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('limit must be an integer from 1 through 100')
        return Promise.resolve({
          tasks: filtered.slice(cursor, cursor + limit),
          ...(cursor + limit < filtered.length ? { nextCursor: cursor + limit } : {}),
        })
      },
    })))

    register(scoped.tools.register(defineTool({
      name: 'team_task_get',
      description: 'Read the complete latest value of one shared task before changing or executing it.',
      parameters: {
        task_id: { type: 'string', required: true, description: 'Shared task id.' },
      },
      output: jsonOutput(TASK_VIEW_SCHEMA),
      async execute(args, exec) {
        return Promise.resolve(ctx.agentTeams.getTask(
          callingAgent(exec.agent, 'team_task_get'),
          TeamTaskId(args.task_id),
        ))
      },
    })))

    register(scoped.tools.register(defineTool({
      name: 'team_task_update',
      description: 'Compare-and-set a shared task action using the latest revision from team_task_get or team_task_list.',
      parameters: {
        task_id: { type: 'string', required: true, description: 'Shared task id.' },
        expected_revision: { type: 'integer', required: true, description: 'Current task revision used as the CAS precondition.' },
        action: {
          type: 'string',
          required: true,
          enum: ['claim', 'release', 'edit', 'set_dependencies', 'complete', 'reopen', 'reassign', 'delete'],
          description: 'Task transition to apply.',
        },
        subject: { type: 'string', description: 'Replacement title for edit.' },
        description: { type: 'string', description: 'Replacement details for edit.' },
        blocked_by: { type: 'array', items: { type: 'string' }, description: 'Complete blocker list for set_dependencies.' },
        write_scopes: { type: 'array', items: { type: 'string' }, description: 'Replacement advisory write scopes for edit.' },
        owner: { type: 'string', description: 'Member target from spawn_teammate or list_agents for Lead-only reassign; omit to unassign.' },
      },
      output: jsonOutput(TASK_VIEW_SCHEMA),
      async execute(args, exec) {
        return await ctx.agentTeams.updateTask(callingAgent(exec.agent, 'team_task_update'), {
          taskId: TeamTaskId(args.task_id),
          expectedRevision: args.expected_revision,
          action: args.action,
          ...args.subject === undefined ? {} : { subject: args.subject },
          ...args.description === undefined ? {} : { description: args.description },
          ...args.blocked_by === undefined ? {} : { blockedBy: args.blocked_by.map(TeamTaskId) },
          ...args.write_scopes === undefined ? {} : { writeScopes: args.write_scopes },
          ...args.owner === undefined ? {} : { owner: args.owner },
        })
      },
    })))
  } catch (error: unknown) {
    for (const dispose of disposers.reverse()) void dispose()
    throw error
  }
  return {
    dispose: () => {
      for (const dispose of disposers.reverse()) void dispose()
    },
    refresh,
  }
}

/** Install Team tools in every live or subsequently published Team member scope. */
export function apply(ctx: Context, config: Config = {}): void {
  const resolved: Required<Config> = {
    interrupt: config.interrupt ?? true,
    freshProvider: config.freshProvider ?? 'spawn',
    forkProvider: config.forkProvider ?? 'fork',
  }
  const installed = new Map<Agent, InstalledScope>()
  const maybeInstall = (agent: Agent): void => {
    if (installed.has(agent) || ctx.agentTeams.tryMembership(agent) === undefined) return
    installed.set(agent, install(agent, ctx, resolved))
  }
  for (const agent of ctx.agents.list()) maybeInstall(agent)
  ctx.on('agent/created', ({ agent }) => { maybeInstall(agent) })
  ctx.on('agent/disposed', ({ agent }) => {
    installed.get(agent)?.dispose()
    installed.delete(agent)
  })
  // Preset recomposition and control (un)registration change what a scope inherits.
  ctx.on('tools/change', () => {
    for (const scope of installed.values()) scope.refresh()
  })
  ctx.effect(() => () => {
    for (const scope of installed.values()) scope.dispose()
    installed.clear()
  }, 'tool-team.scopedTools()')
}
