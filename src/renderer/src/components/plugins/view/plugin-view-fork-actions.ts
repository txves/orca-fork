import { structuredAgentSessionTabId } from '#shared/agent-session/view/chat-pane-address'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import type {
  PluginChat,
  PluginChatDraft,
  PluginChatStart,
  PluginForkAction,
  PluginStartPage
} from '#shared/plugins/workers/plugin-host-api-fork'
import { openAiVaultSessionLazily } from '@/lib/agent-session/open/open-ai-vault-session-lazily'
import { requestNativeChatComposerFocus } from '@/lib/text-input/focus/native-chat-composer-focus-intent'
import { readStartPageChat } from '@/lib/workspace/creation/start-page-chats'
import type { ComposerModalData } from '@/components/new-workspace/composer/composer-modal-data'
import { reopenStartPage } from '@/components/start-page/start-page-drafts'
import { appStoreActions } from '@/store/actions'
import { useAppStore } from '@/store/index'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import { appendNativeChatDraftCache } from '@/store/native-chat/drafts/native-chat-draft-views'
import {
  findStartPage,
  isStartPageHandingOver,
  shownStartPage,
  startPageDraftScope
} from '@/store/slices/ui/start-page-state'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'

/** Fork: what the window actions of `norca.*` do in this window. */

function openProjectSettings(projectId: string): void {
  const store = useAppStore.getState()
  store.openSettingsTarget({ pane: 'repo', repoId: projectId })
  store.openSettingsPage()
}

/** Opens a chat as a click in Orca's history does, workspace switch and failure notice included. */
async function openChat(chat: PluginChat): Promise<boolean> {
  const opened = await openAiVaultSessionLazily({
    structuredSession: chat,
    executionHostId: LOCAL_EXECUTION_HOST_ID
  })
  // Orca takes its own move to the chat's half of a split for the person moving on, and answers false.
  return opened || selectFrontTab(useAppStore.getState())?.entityId === chat.sessionId
}

/** Held by the draft store, so it also reaches a chat whose tab has not been drawn yet. */
function draftChat({ sessionId, workspaceId, text }: PluginChatDraft): void {
  appendNativeChatDraftCache(structuredAgentSessionDraftScopeKey(sessionId), text, {
    workspaceId,
    executionHostId: LOCAL_EXECUTION_HOST_ID
  })
  requestNativeChatComposerFocus(structuredAgentSessionTabId(sessionId), { revealDraft: true })
}

/** Opens Orca's new-thread page with the workspace, or No project, picked and the text typed in; null without the unified sidebar. */
function startChat(start: PluginChatStart): PluginStartPage | null {
  const store = useAppStore.getState()
  if (store.settings?.experimentalUnifiedSidebar !== true) {
    return null
  }
  if (start.page && reopenStartPage(start.page)) {
    return readStartPage(start.page)
  }
  const preferred = store.settings.defaultTuiAgent
  const agent = preferred && preferred !== 'blank' ? preferred : start.agent
  const { projectId, workspaceId } = start
  const data: ComposerModalData = {
    initialRepoId: projectId,
    initialPrompt: start.text,
    resumed: {
      places:
        projectId && workspaceId
          ? { [`${LOCAL_EXECUTION_HOST_ID} ${projectId}`]: workspaceId }
          : {},
      command: '',
      projectless: !projectId,
      ...(!projectId && { projectlessHostId: LOCAL_EXECUTION_HOST_ID }),
      // A terminal agent has no chat to name; without its target the page drops the surface.
      ...(agent && {
        agent: {
          agent,
          surface: 'chat',
          target: { projectId: null, hostId: LOCAL_EXECUTION_HOST_ID }
        }
      })
    },
    telemetrySource: 'unknown'
  }
  store.openStartPage(data)
  const page = shownStartPage(useAppStore.getState().startPages)
  return page ? readStartPage(startPageDraftScope(page)) : null
}

function readStartPage(page: string): PluginStartPage {
  const chat = readStartPageChat(page)
  if (chat) {
    return { page, state: 'started', chat }
  }
  if (chat === null) {
    return { page, state: 'starting' }
  }
  return { page, state: findStartPage(useAppStore.getState().startPages, page) ? 'open' : 'gone' }
}

/** Closing the page drops its saved text too. What was sent from it is still on its way, so that page stays. */
function discardStart(page: string): PluginStartPage {
  const { startPages, pendingWorktreeCreations } = useAppStore.getState()
  const open = findStartPage(startPages, page)
  if (
    open &&
    readStartPageChat(page) === undefined &&
    !isStartPageHandingOver(open, pendingWorktreeCreations)
  ) {
    appStoreActions.closeStartPage(open.id)
  }
  return readStartPage(page)
}

type ForkReply =
  | { ok: true; startPage?: PluginStartPage }
  | { ok: false; code: string; message: string }

const fail = (code: string, message: string): ForkReply => ({ ok: false, code, message })

export async function runForkAction(action: PluginForkAction): Promise<ForkReply> {
  switch (action.kind) {
    case 'open-project-settings':
      openProjectSettings(action.projectId)
      return { ok: true }
    case 'open-chat':
      return (await openChat(action.chat))
        ? { ok: true }
        : fail('chat_not_opened', 'Orca did not open this chat.')
    case 'draft-chat':
      draftChat(action.draft)
      return { ok: true }
    case 'start-chat': {
      const startPage = startChat(action.start)
      return startPage
        ? { ok: true, startPage }
        : fail(
            'action_unavailable',
            "Turn on the unified sidebar in Orca's settings to use its new-thread page."
          )
    }
    case 'started-chat':
      return { ok: true, startPage: readStartPage(action.page) }
    case 'discard-start':
      return { ok: true, startPage: discardStart(action.page) }
  }
}
