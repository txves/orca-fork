import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { returnToTerminalView } from '@/components/app-rail/app-rail-navigation'
import { useAppStore } from '@/store/index'

/** Fork: the left column for plugin panels whose id starts with `left-`. Its state stays out of Orca's own store and
 *  saved session, so a stock build reads the same profile unchanged. */

export const LEFT_PLUGIN_PANEL_MIN_WIDTH = 220
export const LEFT_PLUGIN_PANEL_MAX_WIDTH = 720

type LeftPluginPanelState = {
  /** The open panel's tab key; kept while Orca's own list covers it. */
  tabKey: string | null
  width: number
}

export const useLeftPluginPanelStore = create<LeftPluginPanelState>()(
  persist((): LeftPluginPanelState => ({ tabKey: null, width: 300 }), {
    name: 'orca-fork.left-plugin-panel'
  })
)

/** Shows the panel in the workspace list's place; opening that list again covers the panel. */
export function showLeftPluginPanel(tabKey: string): void {
  returnToTerminalView({ getState: useAppStore.getState, setState: useAppStore.setState })
  useAppStore.getState().setSidebarOpen(false)
  useLeftPluginPanelStore.setState({ tabKey })
}
