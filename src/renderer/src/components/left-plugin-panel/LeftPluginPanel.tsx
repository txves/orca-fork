import React, { useLayoutEffect } from 'react'
import { navigateFromRail } from '@/components/app-rail/app-rail-navigation'
import { APP_RAIL_ICON_SIZE, RailItem } from '@/components/app-rail/AppRailButton'
import { RecoverableRenderErrorBoundary } from '@/components/error-boundaries/RecoverableRenderErrorBoundary'
import { resolvePluginPanelIcon } from '@/components/right-sidebar/plugin-panels/plugin-panel-activity-items'
import { RetainedPluginPanels } from '@/components/right-sidebar/plugin-panels/RetainedPluginPanels'
import { SidebarResizeSeam } from '@/components/sidebar/chrome/SidebarResizeSeam'
import { SYNC_FIT_PANES_EVENT } from '@/constants/terminal'
import { useSidebarResize } from '@/hooks/useSidebarResize'
import { cn } from '@/lib/class-names'
import {
  usePluginPanels,
  type ActivePluginPanel
} from '@/store/plugins/catalog/plugin-contribution-catalog'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { isLeftPluginPanel } from '#shared/plugins/view/left-plugin-panel'
import {
  LEFT_PLUGIN_PANEL_MAX_WIDTH,
  LEFT_PLUGIN_PANEL_MIN_WIDTH,
  showLeftPluginPanel,
  useLeftPluginPanelStore
} from './left-plugin-panel-state'

function useLeftPluginPanels(): ActivePluginPanel[] {
  const enabled = useAppStoreKey('settings', (settings) => settings?.pluginSystemEnabled === true)
  const panels = usePluginPanels()
  return enabled ? panels.filter((panel) => isLeftPluginPanel(panel.id)) : []
}

/** The open left panel, or null while there is none, Orca's list covers it, or a full page is in front. */
function useShownLeftPluginPanel(panels: readonly ActivePluginPanel[]): string | null {
  const tabKey = useLeftPluginPanelStore((state) => state.tabKey)
  const listOpen = useAppStoreKey('sidebarOpen')
  const workspaceView = useAppStoreKey('activeView', (view) => view === 'terminal')
  return workspaceView && !listOpen && panels.some((panel) => panel.tabKey === tabKey)
    ? tabKey
    : null
}

/** One rail button per left plugin panel, above Orca's own rail items. */
export function LeftPluginRailButtons({
  style
}: {
  style?: React.CSSProperties
}): React.JSX.Element | null {
  const panels = useLeftPluginPanels()
  const shown = useShownLeftPluginPanel(panels)
  if (panels.length === 0) {
    return null
  }
  return (
    <div
      className="flex w-10 shrink-0 flex-col items-center gap-1 bg-worktree-sidebar pt-2"
      style={style}
    >
      {panels.map((panel) => {
        const Icon = resolvePluginPanelIcon(panel.icon, panel.iconPath)
        const active = panel.tabKey === shown
        return (
          <RailItem key={panel.tabKey} tooltip={panel.title}>
            <button
              type="button"
              aria-label={panel.title}
              aria-pressed={active}
              // AppRailButton's look; that component takes Orca's own item ids only.
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-muted-foreground',
                active
                  ? 'bg-worktree-sidebar-foreground/10 text-foreground'
                  : 'text-muted-foreground hover:bg-worktree-sidebar-foreground/6'
              )}
              onClick={() =>
                navigateFromRail(() =>
                  active
                    ? useLeftPluginPanelStore.setState({ tabKey: null })
                    : showLeftPluginPanel(panel.tabKey)
                )
              }
            >
              <Icon size={APP_RAIL_ICON_SIZE} />
            </button>
          </RailItem>
        )
      })}
    </div>
  )
}

/** The panel's column. It stays mounted at zero width while hidden, so a kept panel's guest never reloads. */
export function LeftPluginPanel({
  style
}: {
  style?: React.CSSProperties
}): React.JSX.Element | null {
  const panels = useLeftPluginPanels()
  const shown = useShownLeftPluginPanel(panels)
  const width = useLeftPluginPanelStore((state) => state.width)
  const open = shown !== null
  const { containerRef, onResizeStart } = useSidebarResize<HTMLDivElement>({
    isOpen: open,
    width,
    minWidth: LEFT_PLUGIN_PANEL_MIN_WIDTH,
    maxWidth: LEFT_PLUGIN_PANEL_MAX_WIDTH,
    deltaSign: 1,
    setWidth: (next) => useLeftPluginPanelStore.setState({ width: next })
  })
  // Terminals refit in the frame the width changes, as they do for Orca's own sidebars.
  useLayoutEffect(() => {
    window.dispatchEvent(new CustomEvent(SYNC_FIT_PANES_EVENT))
  }, [open, width])
  if (panels.length === 0) {
    return null
  }
  return (
    <div
      ref={containerRef}
      className={cn(
        'relative flex min-h-0 shrink-0 flex-col bg-worktree-sidebar',
        open && 'mt-(--app-header-height)'
      )}
      style={style}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <RecoverableRenderErrorBoundary
          boundaryId="left-plugin-panel"
          surface="sidebar"
          compact
          resetKey={shown}
        >
          <RetainedPluginPanels shownTabKey={shown} />
        </RecoverableRenderErrorBoundary>
      </div>
      {open ? <SidebarResizeSeam drawerCoversSeam={false} onResizeStart={onResizeStart} /> : null}
    </div>
  )
}
