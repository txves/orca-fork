import { afterEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { usePluginPanelsStore } from '@/store/plugins/catalog/plugin-contribution-catalog'
import { useLeftPluginPanelStore } from '@/components/left-plugin-panel/left-plugin-panel-state'
import { handlePluginViewRequest } from './plugin-view-request-handler'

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
