import { expect, it, vi } from 'vitest'
import type { PluginHostMethodContext } from './plugin-host-method-bind'
import { PLUGIN_FORK_HANDLERS } from './plugin-host-fork-bindings'
import { THREAD_METHODS } from '../../../runtime/rpc/methods/threads/threads'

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

it('lets only Norca, of all plugins, change a thread', () => {
  const change = vi.fn(() => 'changed')
  const method = THREAD_METHODS.find(({ name }) => name === 'threads.change')
  const run = (key: string) => {
    const context = {
      caller: { kind: 'local-cli' },
      plugin: { key, name: key, assertActive: () => {} },
      runtime: { parts: { threads: { change } } }
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handler reads only the caller, plugin and threads part.
    return method?.handler(done.params as never, context as never)
  }
  expect(() => run('local.other')).toThrow('Only a person can change threads.')
  expect(run('local.norca')).toBe('changed')
})
