/** Fork: a plugin panel whose id starts with `left-` opens in the left column, from its own rail button. */
export function isLeftPluginPanel(panelId: string): boolean {
  return panelId.startsWith('left-')
}
