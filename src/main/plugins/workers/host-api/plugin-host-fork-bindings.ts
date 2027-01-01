import { PLUGIN_HOST_API } from '#shared/plugins/workers/plugin-host-api'
import { NORCA_PLUGIN_KEY } from '#shared/plugins/workers/plugin-host-api-fork'
import { errorMessage } from '#shared/errors/error-message'
import {
  bind,
  type BoundPluginHostMethod,
  type PluginHostMethodContext
} from './plugin-host-method-bind'
import { PluginHostCallError } from './plugin-host-call-scope'
import { pluginHostRenderer } from './plugin-host-runtime-call'

function requireNorca(ctx: PluginHostMethodContext): void {
  if (ctx.pluginId !== NORCA_PLUGIN_KEY) {
    throw new PluginHostCallError('not_permitted', 'only Norca may call this')
  }
}

/** The runtime's own refusal wording reaches Norca: it tells `thread_running` (retry) from the rest. */
async function runtimeCall(
  ctx: PluginHostMethodContext,
  call: { method: string; params: unknown }
): Promise<unknown> {
  requireNorca(ctx)
  const rpc = ctx.services.runtimeRpc
  if (!rpc) {
    throw new PluginHostCallError('unavailable', 'this Orca host cannot run workspace actions')
  }
  ctx.scope.assertActive()
  return rpc(call.method, call.params, {
    ...(ctx.scope.signal ? { signal: ctx.scope.signal } : {}),
    beforeEffect: () => ctx.scope.assertActive(),
    plugin: { key: ctx.pluginId, name: ctx.scope.pluginName ?? ctx.pluginId }
  }).catch((error: unknown) => {
    throw error instanceof PluginHostCallError ||
      (error instanceof Error && error.name === 'AbortError')
      ? error
      : new PluginHostCallError('action_failed', errorMessage(error))
  })
}

export const PLUGIN_FORK_HANDLERS = {
  'tabs.readActive': bind(PLUGIN_HOST_API['tabs.readActive'], async (_params, { services }) => ({
    tab: await pluginHostRenderer(services).readActiveTab()
  })),
  'norca.read': bind(PLUGIN_HOST_API['norca.read'], (call, ctx) => runtimeCall(ctx, call)),
  'norca.change': bind(PLUGIN_HOST_API['norca.change'], (call, ctx) => runtimeCall(ctx, call)),
  'norca.openChat': bind(PLUGIN_HOST_API['norca.openChat'], async (chat, ctx) => {
    requireNorca(ctx)
    await pluginHostRenderer(ctx.services).openChat(chat)
    return { ok: true as const }
  }),
  'norca.draftChat': bind(PLUGIN_HOST_API['norca.draftChat'], async (draft, ctx) => {
    requireNorca(ctx)
    await pluginHostRenderer(ctx.services).draftChat(draft)
    return { ok: true as const }
  }),
  'norca.startChat': bind(PLUGIN_HOST_API['norca.startChat'], (start, ctx) => {
    requireNorca(ctx)
    return pluginHostRenderer(ctx.services).startChat(start)
  }),
  'norca.startedChat': bind(PLUGIN_HOST_API['norca.startedChat'], ({ page }, ctx) => {
    requireNorca(ctx)
    return pluginHostRenderer(ctx.services).startedChat(page)
  }),
  'norca.discardStart': bind(PLUGIN_HOST_API['norca.discardStart'], ({ page }, ctx) => {
    requireNorca(ctx)
    return pluginHostRenderer(ctx.services).discardStart(page)
  }),
  'norca.openProjectSettings': bind(
    PLUGIN_HOST_API['norca.openProjectSettings'],
    async ({ projectId }, ctx) => {
      requireNorca(ctx)
      await pluginHostRenderer(ctx.services).openProjectSettings(projectId)
      return { ok: true as const }
    }
  )
} satisfies Record<string, BoundPluginHostMethod>
