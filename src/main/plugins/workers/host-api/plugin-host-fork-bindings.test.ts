import { expect, it, vi } from 'vitest'
import type { PluginHostMethodContext } from './plugin-host-method-bind'
import { PLUGIN_FORK_HANDLERS } from './plugin-host-fork-bindings'
import { THREAD_METHODS } from '../../../runtime/rpc/methods/threads/threads'
import { STRUCTURED_AGENT_SESSION_DELETE_METHOD } from '../../../runtime/rpc/methods/structured-sessions/conversation/structured-agent-session-delete-method'

vi.mock('../../../native-chat/chat-deletion/orca-chat-delete', () => ({
  deleteOrcaChat: () => ({ outcome: 'deleted' })
}))
vi.mock(
  '../../../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-gate',
  () => ({ requireStructuredCapability: () => {} })
)

const call = (pluginId: string, runtimeRpc: unknown, params: unknown) => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the fork bindings read only these services and the active scope.
  const ctx = {
    pluginId,
    surface: 'worker',
    services: { runtimeRpc },
    scope: { assertActive: () => {} }
  } as unknown as PluginHostMethodContext
  const prepared = PLUGIN_FORK_HANDLERS['norca.change'].prepare(params)
  return prepared.ok ? prepared.execute(ctx) : Promise.reject(new Error(prepared.issue))
}
const done = { method: 'threads.change', params: { id: 't1', action: 'done' } }

it("runs Norca's listed runtime calls and keeps the runtime's refusal wording", async () => {
  const rpc = vi.fn(async () => ({ change: 'c1' }))
  await expect(call('local.norca', rpc, done)).resolves.toEqual({ value: { change: 'c1' } })
  expect(rpc).toHaveBeenCalledWith(done.method, done.params, expect.anything())
  const unread = { method: 'agentActivity.setRead', params: { paneKeys: ['p'], read: false } }
  await call('local.norca', rpc, unread)
  expect(rpc).toHaveBeenLastCalledWith(unread.method, unread.params, expect.anything())
  const refused = vi.fn(() => Promise.reject(new Error('thread_running')))
  await expect(call('local.norca', refused, done)).rejects.toMatchObject({
    code: 'action_failed',
    message: 'thread_running'
  })
})

it('refuses another plugin and any unlisted runtime method', async () => {
  const rpc = vi.fn()
  await expect(call('local.other', rpc, done)).rejects.toMatchObject({ code: 'not_permitted' })
  await expect(call('local.norca', rpc, { method: 'worktree.rm', params: {} })).rejects.toThrow()
  expect(rpc).not.toHaveBeenCalled()
})

it('lets only Norca, of all plugins and agents, change a thread and delete a chat', async () => {
  const change = vi.fn(() => 'changed')
  const method = THREAD_METHODS.find(({ name }) => name === 'threads.change')
  const answerLayoutWrite = async (request: () => Promise<object>) => ({
    ...(await request()),
    frameSeq: 1
  })
  const context = (key?: string) => ({
    caller: { kind: 'local-cli' },
    ...(key ? { plugin: { key, name: key, assertActive: () => {} } } : {}),
    runtime: { parts: { threads: { change }, layout: { answerLayoutWrite } } }
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handlers read only the caller, plugin and these parts.
  const run = (key?: string) => method?.handler(done.params as never, context(key) as never)
  const remove = (key?: string) =>
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: as above.
    STRUCTURED_AGENT_SESSION_DELETE_METHOD.handler({ sessionId: 's' }, context(key) as never)
  for (const key of ['local.other', undefined]) {
    expect(() => run(key)).toThrow('Only a person can change threads.')
    await expect(remove(key)).rejects.toThrow('Only the owner deletes chats')
  }
  expect(run('local.norca')).toBe('changed')
  await expect(remove('local.norca')).resolves.toEqual({ outcome: 'deleted' })
})
