import type React from 'react'
import { resolvePluginPanelIcon } from '@/components/right-sidebar/plugin-panels/plugin-panel-activity-items'
import { navigateFromRail } from './app-rail-navigation'
import { APP_RAIL_ICON_SIZE, AppRailButton, RailItem } from './AppRailButton'
import { showLeftPluginPanel, useLeftPluginPanelStore } from './left-plugin-panel-state'
import { useLeftPluginPanels } from './use-left-plugin-panels'

/** One App Rail button per left plugin panel. Arrow keys reach them; the rail's tab stop stays on Orca's own items. */
export function LeftPluginRailButtons(): React.JSX.Element {
  const { panels, shown } = useLeftPluginPanels()
  return (
    <>
      {panels.map((panel) => {
        const Icon = resolvePluginPanelIcon(panel.icon, panel.iconPath)
        const active = panel.tabKey === shown
        return (
          <RailItem key={panel.tabKey} tooltip={panel.title}>
            <AppRailButton
              itemId={`plugin:${panel.tabKey}`}
              icon={<Icon size={APP_RAIL_ICON_SIZE} />}
              label={panel.title}
              active={active}
              tabStop={false}
              onClick={() =>
                navigateFromRail(() =>
                  active
                    ? useLeftPluginPanelStore.setState({ tabKey: null })
                    : showLeftPluginPanel(panel.tabKey)
                )
              }
            />
          </RailItem>
        )
      })}
    </>
  )
}
