import { resolveEditorModelOwner } from '@/lib/editor/monaco/editor-model-owner'
import type { EditorTabViewStateOwner } from '@/lib/editor/view-state/editor-view-state-cache'
import { useAppStore } from '@/store/index'
import type { PluginEditorFile } from '#shared/plugins/frames/plugin-editor-file'

/** Fork: the file a custom editor's tab shows now, after a rename or move too; undefined once it is closed. */
export function readPluginEditorFile({
  fileId,
  tabId
}: EditorTabViewStateOwner): PluginEditorFile | undefined {
  const state = useAppStore.getState()
  const file = state.openFiles.find((open) => open.id === fileId)
  return (
    file && {
      filePath: file.filePath,
      workspaceId: file.worktreeId,
      tabId,
      hostId: resolveEditorModelOwner(file, state).hostId
    }
  )
}
