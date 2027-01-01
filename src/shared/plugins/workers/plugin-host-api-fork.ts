import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { pluginAgentSchema } from './plugin-host-api-workspace-methods'
import { spec, WORKER_ONLY } from './plugin-host-method-spec'

/** Methods only the txves/orca-fork build has. `proposed` offers them to development plugins alone and keeps them
 *  out of the published method list, docs, typings and `api.minor`. */

/** The plugin that may act on chats through this build. */
export const NORCA_PLUGIN_KEY = 'local.norca'

const params = lazyZodSchema(() => z.record(z.string(), z.unknown()).default({}))
const runtimeAnswer = lazyZodSchema(() => z.unknown())

export const pluginActiveTabSchema = lazyZodSchema(() =>
  z.object({
    /** Names this tab until it is closed, restarts included. */
    id: z.string(),
    /** What the tab shows: a terminal tab id, file path or chat session id. */
    entityId: z.string(),
    workspaceId: z.string(),
    contentType: z.string(),
    title: z.string(),
    /** Empty when nothing is selected, or the selection is inside another frame. */
    selectedText: z.string()
  })
)
export type PluginActiveTab = z.output<typeof pluginActiveTabSchema>

const noParams = lazyZodSchema(() => z.undefined().or(z.strictObject({})))
const activeTabResult = lazyZodSchema(() => z.object({ tab: pluginActiveTabSchema.nullable() }))
const readParams = lazyZodSchema(() =>
  z.strictObject({ method: z.enum(['worktree.ps', 'threads.list']), params })
)
const changeParams = lazyZodSchema(() =>
  z.strictObject({
    method: z.enum([
      'agent.launch',
      'agentActivity.setRead',
      'agentSession.rename',
      'agentSession.close',
      'agentSession.delete',
      'threads.change'
    ]),
    params
  })
)
const projectParams = lazyZodSchema(() =>
  z.strictObject({ projectId: z.string().min(1).max(4096) })
)
const chatParams = lazyZodSchema(() =>
  z.strictObject({
    sessionId: z.string().min(1).max(256),
    workspaceId: z.string().min(1).max(4096)
  })
)
export type PluginChat = z.output<typeof chatParams>
const draftParams = lazyZodSchema(() => chatParams.extend({ text: z.string().min(1).max(200_000) }))
export type PluginChatDraft = z.output<typeof draftParams>
const startPageId = lazyZodSchema(() => z.string().min(1).max(256))
const startChatParams = lazyZodSchema(() =>
  z.strictObject({
    projectId: z.string().min(1).max(4096),
    /** The workspace picked on the page; the user can pick another or a new one there. */
    workspaceId: z.string().min(1).max(4096),
    text: z.string().max(200_000),
    /** Used where Orca's default agent is Auto or Blank Terminal. The page asks for a chat either way. */
    agent: pluginAgentSchema.optional(),
    /** A page this method opened before: shown again, as it was left, while it exists. */
    page: startPageId.optional()
  })
)
export type PluginChatStart = z.output<typeof startChatParams>
export const pluginStartPageSchema = lazyZodSchema(() =>
  z.object({
    page: z.string(),
    /** `gone`: closed without sending, or sent more than one app run ago. */
    state: z.enum(['open', 'starting', 'started', 'gone']),
    chat: chatParams.optional()
  })
)
export type PluginStartPage = z.output<typeof pluginStartPageSchema>
const startedChatParams = lazyZodSchema(() => z.strictObject({ page: startPageId }))
const okResult = lazyZodSchema(() => z.object({ ok: z.literal(true) }))

export const PLUGIN_FORK_API = {
  'tabs.readActive': spec({
    summary:
      "The tab in front of Orca's window and the text selected in it; `tab` is null while none is in front.",
    since: 0,
    proposed: true,
    scope: 'active-workspace',
    capability: 'workspace:read',
    mutation: false,
    surfaces: WORKER_ONLY,
    params: noParams,
    result: activeTabResult
  }),
  'norca.read': spec({
    summary: 'Norca only: reads agent rows and closed threads.',
    since: 0,
    proposed: true,
    scope: 'any-workspace',
    capability: 'workspace:read',
    mutation: false,
    surfaces: WORKER_ONLY,
    params: readParams,
    result: runtimeAnswer
  }),
  'norca.change': spec({
    summary:
      'Norca only: starts, names, closes, deletes, completes and snoozes chats, and marks them read or unread.',
    since: 0,
    proposed: true,
    scope: 'any-workspace',
    capability: 'agent:launch',
    mutation: true,
    surfaces: WORKER_ONLY,
    params: changeParams,
    result: runtimeAnswer
  }),
  'norca.openChat': spec({
    summary: "Norca only: brings a chat's tab to the front, closed or completed ones too.",
    since: 0,
    proposed: true,
    scope: 'desktop',
    capability: 'agent:launch',
    mutation: true,
    surfaces: WORKER_ONLY,
    params: chatParams,
    result: okResult
  }),
  'norca.draftChat': spec({
    summary:
      "Norca only: adds unsent text to a chat's composer. `agent.launch` leaves a chat's draft to its caller.",
    since: 0,
    proposed: true,
    scope: 'desktop',
    capability: 'agent:launch',
    mutation: true,
    surfaces: WORKER_ONLY,
    params: draftParams,
    result: okResult
  }),
  'norca.startChat': spec({
    summary:
      "Norca only: opens Orca's new-thread page with a project, workspace and unsent text filled in. Nothing starts until the user sends it. Needs the unified sidebar; `unavailable` without it.",
    since: 0,
    proposed: true,
    scope: 'desktop',
    capability: 'agent:launch',
    mutation: true,
    surfaces: WORKER_ONLY,
    params: startChatParams,
    result: pluginStartPageSchema
  }),
  'norca.startedChat': spec({
    summary: 'Norca only: what became of a page `norca.startChat` opened, its chat once sent.',
    since: 0,
    proposed: true,
    scope: 'desktop',
    capability: 'agent:launch',
    mutation: false,
    surfaces: WORKER_ONLY,
    params: startedChatParams,
    result: pluginStartPageSchema
  }),
  'norca.discardStart': spec({
    summary:
      'Norca only: closes a page `norca.startChat` opened and deletes its unsent text. A page being sent stays.',
    since: 0,
    proposed: true,
    scope: 'desktop',
    capability: 'agent:launch',
    mutation: true,
    surfaces: WORKER_ONLY,
    params: startedChatParams,
    result: pluginStartPageSchema
  }),
  'norca.openProjectSettings': spec({
    summary: "Norca only: opens a project's page in Orca's settings.",
    since: 0,
    proposed: true,
    scope: 'desktop',
    capability: 'workspace:write',
    mutation: false,
    surfaces: WORKER_ONLY,
    params: projectParams,
    result: okResult
  })
}
