import { afterEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { usePluginPanelsStore } from '@/store/plugins/catalog/plugin-contribution-catalog'
import { useLeftPluginPanelStore } from '@/components/app-rail/left-plugin-panel-state'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import { readNativeChatDraftCache } from '@/store/native-chat/drafts/native-chat-draft-views'
import { openAiVaultSessionLazily } from '@/lib/agent-session/open/open-ai-vault-session-lazily'
import { noteStartPageChat } from '@/lib/workspace/creation/start-page-chats'
import { shownStartPage } from '@/store/slices/ui/start-page-state'
import type { PluginForkAction } from '#shared/plugins/workers/plugin-host-api-fork'
import { handlePluginViewRequest } from './plugin-view-request-handler'

vi.mock('@/lib/agent-session/open/open-ai-vault-session-lazily', () => ({
  openAiVaultSessionLazily: vi.fn(async () => true)
}))

const fork = (action: PluginForkAction) =>
  handlePluginViewRequest({ requestId: '1', kind: 'fork', action })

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
  const open = () => fork({ kind: 'open-chat', chat })
  expect(await open()).toEqual({ requestId: '1', ok: true })
  expect(openAiVaultSessionLazily).toHaveBeenCalledWith(
    expect.objectContaining({ structuredSession: chat })
  )
  vi.mocked(openAiVaultSessionLazily).mockResolvedValueOnce(false)
  expect(await open()).toMatchObject({ ok: false, code: 'chat_not_opened' })

  // In the other half of a split it comes forward, yet counts as superseded.
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the front tab is read from these ids only.
  useAppStore.setState({
    activeView: 'terminal',
    activeWorktreeId: 'w1',
    activeGroupIdByWorktree: { w1: 'g1' },
    groupsByWorktree: { w1: [{ id: 'g1', activeTabId: 't1' }] },
    unifiedTabsByWorktree: { w1: [{ id: 't1', entityId: 's1' }] }
  } as never)
  vi.mocked(openAiVaultSessionLazily).mockResolvedValueOnce(false)
  expect(await open()).toEqual({ requestId: '1', ok: true })
})

it("puts a chat's draft in its composer before the tab is drawn", async () => {
  const draft = { sessionId: 's1', workspaceId: 'w1', text: 'First line\n\n- a point' }
  expect(await fork({ kind: 'draft-chat', draft })).toEqual({ requestId: '1', ok: true })
  expect(readNativeChatDraftCache(structuredAgentSessionDraftScopeKey('s1'))).toBe(draft.text)
})

it('opens the new-thread page filled in, shows it again, and names the chat it became', async () => {
  const start = {
    projectId: 'p1',
    workspaceId: 'p1::D:/work',
    text: 'Read the notes',
    agent: 'claude' as const
  }
  const open = (page?: string) =>
    fork({ kind: 'start-chat', start: { ...start, ...(page ? { page } : {}) } })
  const became = (page: string) => fork({ kind: 'started-chat', page })
  expect(await open()).toMatchObject({ ok: false, code: 'action_unavailable' })

  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the page actions read only this setting.
  useAppStore.setState({ settings: { experimentalUnifiedSidebar: true } } as never)
  const reply = await open()
  const page = (reply.ok && reply.startPage?.page) || ''
  expect(reply).toMatchObject({ ok: true, startPage: { page, state: 'open' } })
  const shown = () => shownStartPage(useAppStore.getState().startPages)
  expect(shown()?.data).toMatchObject({
    initialRepoId: 'p1',
    initialPrompt: 'Read the notes',
    resumed: {
      places: { 'local p1': 'p1::D:/work' },
      agent: { agent: 'claude', surface: 'chat', target: { hostId: 'local' } }
    }
  })

  // Without a project: the page's own No project choice, on this computer.
  await fork({ kind: 'start-chat', start: { text: 'Loose', agent: 'claude' } })
  expect(shown()?.data).toMatchObject({
    initialPrompt: 'Loose',
    resumed: { places: {}, projectless: true, projectlessHostId: 'local' }
  })
  await open(page)

  const first = shown()?.id
  await open(page)
  expect(shown()?.id).toBe(first)

  const discard = (name: string) => fork({ kind: 'discard-start', page: name })
  const launch = Promise.resolve({ kind: 'structured', sessionId: 's1' } as const)
  noteStartPageChat(page, 'w2', launch)
  expect(await discard(page)).toMatchObject({ startPage: { state: 'starting' } })
  expect(shown()?.id).toBe(first)
  await launch
  expect(await became(page)).toMatchObject({
    startPage: { state: 'started', chat: { sessionId: 's1', workspaceId: 'w2' } }
  })
  expect(await became('another')).toMatchObject({ startPage: { state: 'gone' } })

  for (const [defaultTuiAgent, agent] of [
    ['blank', 'claude'],
    ['codex', 'codex']
  ]) {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the page actions read only these settings.
    const settings = { experimentalUnifiedSidebar: true, defaultTuiAgent } as never
    useAppStore.setState({ settings })
    await open()
    expect(shown()?.data).toMatchObject({ resumed: { agent: { agent, surface: 'chat' } } })
  }

  const unsent = await open()
  const other = (unsent.ok && unsent.startPage?.page) || ''
  expect(await discard(other)).toMatchObject({ startPage: { page: other, state: 'gone' } })
  expect(await became(other)).toMatchObject({ startPage: { state: 'gone' } })
})
