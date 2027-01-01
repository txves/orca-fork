import React, { useLayoutEffect } from 'react'
import { RecoverableRenderErrorBoundary } from '@/components/error-boundaries/RecoverableRenderErrorBoundary'
import { RetainedPluginPanels } from '@/components/right-sidebar/plugin-panels/RetainedPluginPanels'
import { SidebarResizeSeam } from '@/components/sidebar/chrome/SidebarResizeSeam'
import { SYNC_FIT_PANES_EVENT } from '@/constants/terminal'
import { useSidebarResize } from '@/hooks/useSidebarResize'
import { cn } from '@/lib/class-names'
import {
  LEFT_PLUGIN_PANEL_MAX_WIDTH,
  LEFT_PLUGIN_PANEL_MIN_WIDTH,
  useLeftPluginPanelStore
} from '@/components/app-rail/left-plugin-panel-state'
import { useLeftPluginPanels } from '@/components/app-rail/use-left-plugin-panels'

/** The panel's column. It stays mounted at zero width while hidden, so a kept panel's guest never reloads. */
export function LeftPluginPanel({
  style
}: {
  style?: React.CSSProperties
}): React.JSX.Element | null {
  const { panels, shown } = useLeftPluginPanels()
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
