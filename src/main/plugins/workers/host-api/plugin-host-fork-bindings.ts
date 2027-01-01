import { PLUGIN_HOST_API } from '#shared/plugins/workers/plugin-host-api'
import {
  NORCA_PLUGIN_KEY,
  type PluginForkAction,
  type PluginStartPage
} from '#shared/plugins/workers/plugin-host-api-fork'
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

async function inWindow(
  ctx: PluginHostMethodContext,
  action: PluginForkAction
): Promise<{ ok: true }> {
  requireNorca(ctx)
  await pluginHostRenderer(ctx.services).fork(action)
  return { ok: true }
}

async function startPage(
  ctx: PluginHostMethodContext,
  action: PluginForkAction
): Promise<PluginStartPage> {
  requireNorca(ctx)
  const page = await pluginHostRenderer(ctx.services).fork(action)
  if (!page) {
    throw new PluginHostCallError('action_failed', 'Orca did not name the page')
  }
  return page
}

export const PLUGIN_FORK_HANDLERS = {
  'norca.read': bind(PLUGIN_HOST_API['norca.read'], (call, ctx) => runtimeCall(ctx, call)),
  'norca.change': bind(PLUGIN_HOST_API['norca.change'], (call, ctx) => runtimeCall(ctx, call)),
  'norca.openChat': bind(PLUGIN_HOST_API['norca.openChat'], (chat, ctx) =>
    inWindow(ctx, { kind: 'open-chat', chat })
  ),
  'norca.draftChat': bind(PLUGIN_HOST_API['norca.draftChat'], (draft, ctx) =>
    inWindow(ctx, { kind: 'draft-chat', draft })
  ),
  'norca.startChat': bind(PLUGIN_HOST_API['norca.startChat'], (start, ctx) =>
    startPage(ctx, { kind: 'start-chat', start })
  ),
  'norca.startedChat': bind(PLUGIN_HOST_API['norca.startedChat'], ({ page }, ctx) =>
    startPage(ctx, { kind: 'started-chat', page })
  ),
  'norca.discardStart': bind(PLUGIN_HOST_API['norca.discardStart'], ({ page }, ctx) =>
    startPage(ctx, { kind: 'discard-start', page })
  ),
  'norca.openProjectSettings': bind(
    PLUGIN_HOST_API['norca.openProjectSettings'],
    ({ projectId }, ctx) => inWindow(ctx, { kind: 'open-project-settings', projectId })
  )
} satisfies Record<string, BoundPluginHostMethod>
