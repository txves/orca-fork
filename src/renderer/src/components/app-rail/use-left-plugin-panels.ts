import {
  usePluginPanels,
  type ActivePluginPanel
} from '@/store/plugins/catalog/plugin-contribution-catalog'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { isLeftPluginPanel } from '#shared/plugins/view/left-plugin-panel'
import { useLeftPluginPanelStore } from './left-plugin-panel-state'

/** The left panels, and the tab key of the one on screen: null while there is none, Orca's list covers it, or a full
 *  page is in front. */
export function useLeftPluginPanels(): { panels: ActivePluginPanel[]; shown: string | null } {
  const enabled = useAppStoreKey('settings', (settings) => settings?.pluginSystemEnabled === true)
  const all = usePluginPanels()
  const tabKey = useLeftPluginPanelStore((state) => state.tabKey)
  const listOpen = useAppStoreKey('sidebarOpen')
  const workspaceView = useAppStoreKey('activeView', (view) => view === 'terminal')
  const panels = enabled ? all.filter((panel) => isLeftPluginPanel(panel.id)) : []
  const onScreen = workspaceView && !listOpen && panels.some((panel) => panel.tabKey === tabKey)
  return { panels, shown: onScreen ? tabKey : null }
}
