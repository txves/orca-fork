import { afterEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { usePluginPanelsStore } from '@/store/plugins/catalog/plugin-contribution-catalog'
import { useLeftPluginPanelStore } from '@/components/left-plugin-panel/left-plugin-panel-state'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import { readNativeChatDraftCache } from '@/store/native-chat/drafts/native-chat-draft-views'
import { openAiVaultSessionLazily } from '@/lib/agent-session/open/open-ai-vault-session-lazily'
import { handlePluginViewRequest } from './plugin-view-request-handler'

vi.mock('@/lib/agent-session/open/open-ai-vault-session-lazily', () => ({
  openAiVaultSessionLazily: vi.fn(async () => true)
}))

const plugin = (panelId: string) => ({
  pluginKey: 'local.norca',
  panels: [{ id: panelId, tabKey: `plugin:local.norca/${panelId}` }]
})

afterEach(() => {
  useAppStore.setState(useAppStore.getInitialState(), true)
  useLeftPluginPanelStore.setState({ tabKey: null })
})

it.each([
  ['left-tasks', true],
  ['tasks', false]
])('opens panel %s on its own side', async (panelId, left) => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: opening a panel reads only its plugin key and tab keys.
  usePluginPanelsStore.setState({
    plugins: [plugin(panelId)],
    fetchPlugins: vi.fn(async () => {})
  } as never)
  useAppStore.setState({
    activeView: 'terminal',
    activeWorktreeId: 'w1',
    sidebarOpen: true,
    rightSidebarOpen: false
  })
  const reply = await handlePluginViewRequest({
    requestId: '1',
    kind: 'open-panel',
    pluginKey: 'local.norca',
    panelId
  })
  expect(reply).toEqual({ requestId: '1', ok: true })
  expect(useLeftPluginPanelStore.getState().tabKey).toBe(
    left ? 'plugin:local.norca/left-tasks' : null
  )
  expect(useAppStore.getState().sidebarOpen).toBe(!left)
  expect(useAppStore.getState().rightSidebarOpen).toBe(!left)
})

it('opens a chat as the history list does, and reports one that did not open', async () => {
  const chat = { sessionId: 's1', workspaceId: 'w1' }
  const open = () => handlePluginViewRequest({ requestId: '1', kind: 'open-chat', chat })
  expect(await open()).toEqual({ requestId: '1', ok: true })
  expect(openAiVaultSessionLazily).toHaveBeenCalledWith(
    expect.objectContaining({ structuredSession: chat })
  )
  vi.mocked(openAiVaultSessionLazily).mockResolvedValueOnce(false)
  expect(await open()).toMatchObject({ ok: false, code: 'chat_not_opened' })
})

it("puts a chat's draft in its composer before the tab is drawn", async () => {
  const draft = { sessionId: 's1', workspaceId: 'w1', text: 'First line\n\n- a point' }
  expect(await handlePluginViewRequest({ requestId: '1', kind: 'draft-chat', draft })).toEqual({
    requestId: '1',
    ok: true
  })
  expect(readNativeChatDraftCache(structuredAgentSessionDraftScopeKey('s1'))).toBe(draft.text)
})
