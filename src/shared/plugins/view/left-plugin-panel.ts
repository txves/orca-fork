/** Fork: a plugin panel whose id starts with `left-` opens in the left column, from its own rail button. */
export function isLeftPluginPanel(panelId: string): boolean {
  return panelId.startsWith('left-')
}

/** Fork: sidebar colors panels get beside the public set, so a left panel matches the column it sits in. */
export const LEFT_PANEL_TOKENS = [
  '--worktree-sidebar',
  '--worktree-sidebar-foreground',
  '--worktree-sidebar-accent',
  '--worktree-sidebar-border'
] as const
