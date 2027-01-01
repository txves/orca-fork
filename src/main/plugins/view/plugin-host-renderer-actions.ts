import {
  PLUGIN_VIEW_NO_WORKSPACE_CODE,
  type PluginViewReply,
  type PluginViewWslHost,
  type PluginViewRequestBody
} from '../../../shared/plugins/view/plugin-view-protocol'
import type {
  PluginActiveTab,
  PluginChat,
  PluginChatDraft,
  PluginChatStart,
  PluginStartPage
} from '#shared/plugins/workers/plugin-host-api-fork'
import type { PluginCommandAliasActionId } from '../../../shared/plugins/contributions/plugin-command-actions'
import { errorMessage } from '../../../shared/errors/error-message'
import {
  PluginHostCallError,
  type PluginHostCallScope
} from '../workers/host-api/plugin-host-call-scope'

type WslHosts = readonly PluginViewWslHost[] | null

/** What a worker's `editor.open` and `commands.run` ask of Orca's window. */
export type PluginHostRendererActions = {
  openFile(worktreeId: string, relativePath: string, wslHosts: WslHosts): Promise<void>
  runAction(action: PluginCommandAliasActionId): Promise<void>
  openFolderWorkspace(folderWorkspaceId: string, wslHosts: WslHosts): Promise<void>
  openWslHostWorkspace(workspaceId: string, wslHosts: WslHosts): Promise<void>
  readActiveTab(): Promise<PluginActiveTab | null>
  openProjectSettings(projectId: string): Promise<void>
  openChat(chat: PluginChat): Promise<void>
  draftChat(draft: PluginChatDraft): Promise<void>
  startChat(start: PluginChatStart): Promise<PluginStartPage>
  startedChat(page: string): Promise<PluginStartPage>
  discardStart(page: string): Promise<PluginStartPage>
}

/** Sends one request to the main window's renderer; null when there is no window to ask. */
export type PluginHostRendererRequest = (
  body: PluginViewRequestBody,
  pluginKey: string,
  scope: PluginHostCallScope
) => Promise<PluginViewReply> | null

// Set by the desktop app's view binding (Electron stays out of this module); null in headless serve.
let request: PluginHostRendererRequest | null = null

export function setPluginHostRendererRequest(next: PluginHostRendererRequest | null): void {
  request = next
}

export function getPluginHostRendererActions(
  pluginKey: string,
  scope: PluginHostCallScope
): PluginHostRendererActions | null {
  async function answer(body: PluginViewRequestBody) {
    const pending = request?.(body, pluginKey, scope) ?? null
    if (!pending) {
      throw new PluginHostCallError('unavailable', 'Orca has no window open to do this in')
    }
    const reply = await pending.catch((error: unknown) => {
      throw new PluginHostCallError('unavailable', errorMessage(error))
    })
    if (!reply.ok) {
      const unavailable =
        reply.code === PLUGIN_VIEW_NO_WORKSPACE_CODE || reply.code === 'action_unavailable'
      throw new PluginHostCallError(unavailable ? 'unavailable' : 'action_failed', reply.message)
    }
    return reply
  }
  async function ask(body: PluginViewRequestBody): Promise<void> {
    await answer(body)
  }
  async function startPage(body: PluginViewRequestBody): Promise<PluginStartPage> {
    const { startPage: page } = await answer(body)
    if (!page) {
      throw new PluginHostCallError('action_failed', 'Orca did not name the page')
    }
    return page
  }
  return request
    ? {
        openFile: (worktreeId, relativePath, wslHosts) =>
          ask({ kind: 'open-file', worktreeId, relativePath, wslHosts }),
        runAction: (action) => ask({ kind: 'run-action', action }),
        openFolderWorkspace: (folderWorkspaceId, wslHosts) =>
          ask({ kind: 'open-folder-workspace', folderWorkspaceId, wslHosts }),
        openWslHostWorkspace: (workspaceId, wslHosts) =>
          ask({ kind: 'open-wsl-host-workspace', workspaceId, wslHosts }),
        readActiveTab: async () => (await answer({ kind: 'read-active-tab' })).activeTab ?? null,
        openProjectSettings: (projectId) => ask({ kind: 'open-project-settings', projectId }),
        openChat: (chat) => ask({ kind: 'open-chat', chat }),
        draftChat: (draft) => ask({ kind: 'draft-chat', draft }),
        startChat: (start) => startPage({ kind: 'start-chat', start }),
        startedChat: (page) => startPage({ kind: 'started-chat', page }),
        discardStart: (page) => startPage({ kind: 'discard-start', page })
      }
    : null
}
