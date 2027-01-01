import { structuredAgentSessionTabId } from '#shared/agent-session/view/chat-pane-address'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import type {
  PluginActiveTab,
  PluginChat,
  PluginChatDraft,
  PluginChatStart,
  PluginStartPage
} from '#shared/plugins/workers/plugin-host-api-fork'
import { openAiVaultSessionLazily } from '@/lib/agent-session/open/open-ai-vault-session-lazily'
import { editorModelRegistry } from '@/lib/editor/monaco/editor-model-registry'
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

/** Fork: what `tabs.readActive` and the window actions of `norca.*` do in this window. */

/** xterm draws its own selection; a copy event is how it hands that text out, and writes nothing to the clipboard. */
function terminalSelection(tabId: string): string {
  const screens = document.querySelectorAll(`[data-terminal-tab-id="${CSS.escape(tabId)}"] .xterm`)
  for (const screen of screens) {
    const clipboardData = new DataTransfer()
    screen.dispatchEvent(new ClipboardEvent('copy', { clipboardData, cancelable: true }))
    const text = clipboardData.getData('text/plain')
    if (text) {
      return text
    }
  }
  return ''
}

function codeEditorSelection(): string {
  for (const editor of editorModelRegistry.get()?.editor.getEditors() ?? []) {
    const selection = editor.getSelection()
    if (selection && !selection.isEmpty() && editor.getDomNode()?.checkVisibility()) {
      return editor.getModel()?.getValueInRange(selection) ?? ''
    }
  }
  return ''
}

export function readActiveTab(): PluginActiveTab | null {
  const tab = selectFrontTab(useAppStore.getState())
  if (!tab) {
    return null
  }
  const selectedText =
    (tab.contentType === 'terminal' ? terminalSelection(tab.entityId) : '') ||
    (tab.contentType === 'editor' || tab.contentType === 'diff' ? codeEditorSelection() : '') ||
    (window.getSelection()?.toString() ?? '')
  return {
    id: tab.id,
    entityId: tab.entityId,
    workspaceId: tab.worktreeId,
    contentType: tab.contentType,
    title: tab.customLabel ?? tab.generatedLabel ?? tab.label,
    selectedText
  }
}

export function openProjectSettings(projectId: string): void {
  const store = useAppStore.getState()
  store.openSettingsTarget({ pane: 'repo', repoId: projectId })
  store.openSettingsPage()
}

/** Opens a chat as a click in Orca's history does, workspace switch and failure notice included. */
export async function openChat(chat: PluginChat): Promise<boolean> {
  const opened = await openAiVaultSessionLazily({
    structuredSession: chat,
    executionHostId: LOCAL_EXECUTION_HOST_ID
  })
  // Orca takes its own move to the chat's half of a split for the person moving on, and answers false.
  return opened || selectFrontTab(useAppStore.getState())?.entityId === chat.sessionId
}

/** Held by the draft store, so it also reaches a chat whose tab has not been drawn yet. */
export function draftChat({ sessionId, workspaceId, text }: PluginChatDraft): void {
  appendNativeChatDraftCache(structuredAgentSessionDraftScopeKey(sessionId), text, {
    workspaceId,
    executionHostId: LOCAL_EXECUTION_HOST_ID
  })
  requestNativeChatComposerFocus(structuredAgentSessionTabId(sessionId), { revealDraft: true })
}

/** Opens Orca's new-thread page with the workspace picked and the text typed in; null without the unified sidebar. */
export function startChat(start: PluginChatStart): PluginStartPage | null {
  const store = useAppStore.getState()
  if (store.settings?.experimentalUnifiedSidebar !== true) {
    return null
  }
  if (start.page && reopenStartPage(start.page)) {
    return readStartPage(start.page)
  }
  const preferred = store.settings.defaultTuiAgent
  const agent = preferred && preferred !== 'blank' ? preferred : start.agent
  const data: ComposerModalData = {
    initialRepoId: start.projectId,
    initialPrompt: start.text,
    resumed: {
      places: { [`${LOCAL_EXECUTION_HOST_ID} ${start.projectId}`]: start.workspaceId },
      command: '',
      projectless: false,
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

export function readStartPage(page: string): PluginStartPage {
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
export function discardStart(page: string): PluginStartPage {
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
