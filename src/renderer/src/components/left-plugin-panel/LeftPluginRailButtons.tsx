import type React from 'react'
import { resolvePluginPanelIcon } from '@/components/right-sidebar/plugin-panels/plugin-panel-activity-items'
import { navigateFromRail } from '@/components/app-rail/app-rail-navigation'
import {
  APP_RAIL_ICON_SIZE,
  AppRailButton,
  RailItem,
  type AppRailItemId
} from '@/components/app-rail/AppRailButton'
import {
  showLeftPluginPanel,
  useLeftPluginPanelStore
} from '@/components/app-rail/left-plugin-panel-state'
import { useLeftPluginPanels } from '@/components/app-rail/use-left-plugin-panels'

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
              // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only names the element; the rail's own items never start with `plugin:`.
              itemId={`plugin:${panel.tabKey}` as AppRailItemId}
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
