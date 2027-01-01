import type { PluginActiveTab } from '#shared/plugins/workers/plugin-host-api-fork'
import { editorModelRegistry } from '@/lib/editor/monaco/editor-model-registry'
import { useAppStore } from '@/store/index'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'

/** Fork: what `tabs.readActive` and `norca.openProjectSettings` do in this window. */

/** xterm draws its own selection; a copy event is how it hands that text out, and writes nothing to the clipboard. */
function terminalSelection(tabId: string): string {
  const screens = document.querySelectorAll(`[data-terminal-tab-id="${CSS.escape(tabId)}"] .xterm`)
  for (const screen of screens) {
    const clipboardData = new DataTransfer()
    screen.dispatchEvent(new ClipboardEvent('copy', { clipboardData, cancelable: true }))
    const text = clipboardData.getData('text/plain')
    if (text) {
      return text
    }
  }
  return ''
}

function codeEditorSelection(): string {
  for (const editor of editorModelRegistry.get()?.editor.getEditors() ?? []) {
    const selection = editor.getSelection()
    if (selection && !selection.isEmpty() && editor.getDomNode()?.checkVisibility()) {
      return editor.getModel()?.getValueInRange(selection) ?? ''
    }
  }
  return ''
}

export function readActiveTab(): PluginActiveTab | null {
  const tab = selectFrontTab(useAppStore.getState())
  if (!tab) {
    return null
  }
  const selectedText =
    (tab.contentType === 'terminal' ? terminalSelection(tab.entityId) : '') ||
    (tab.contentType === 'editor' || tab.contentType === 'diff' ? codeEditorSelection() : '') ||
    (window.getSelection()?.toString() ?? '')
  return {
    id: tab.id,
    entityId: tab.entityId,
    workspaceId: tab.worktreeId,
    contentType: tab.contentType,
    title: tab.customLabel ?? tab.generatedLabel ?? tab.label,
    selectedText
  }
}

export function openProjectSettings(projectId: string): void {
  const store = useAppStore.getState()
  store.openSettingsTarget({ pane: 'repo', repoId: projectId })
  store.openSettingsPage()
}
