import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createPluginFrameEnvelopeHandler,
  type PluginFrameHostOptions
} from '@/components/plugins/frames/plugin-frame-host'
import { useAppStore } from '@/store/index'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import { makeOpenFile } from '@/store/slices/editor/types/open-file.test-fixture'
import { pluginRequest } from '#shared/plugins/frames/plugin-protocol'
import { readPluginEditorFile } from './plugin-editor-file'

const openFile = (folder: string, over: Partial<OpenFile> = {}): OpenFile =>
  makeOpenFile({
    id: `file-${folder}`,
    filePath: `C:\\repo\\${folder}\\same.do`,
    worktreeId: `workspace-${folder}`,
    ...over
  })

/** An open editor's frame; every one of a plugin in a window has the same session. */
function editorFrame(folder: string) {
  const callHostMethod = vi.fn<NonNullable<PluginFrameHostOptions['callHostMethod']>>(async () => ({
    ok: true,
    value: null
  }))
  const handle = createPluginFrameEnvelopeHandler({
    surface: 'editor',
    getFrameWindow: () => ({ postMessage: () => {} }),
    getSessionToken: () => 'one-session-for-the-window',
    callHostMethod,
    editor: {
      claim: () => false,
      onReady: () => {},
      onEvent: () => {},
      onResponse: () => {},
      readFile: () => readPluginEditorFile({ fileId: `file-${folder}`, tabId: `tab-${folder}` })
    }
  })
  return {
    callHostMethod,
    request: (method: string, params: unknown) =>
      handle(pluginRequest(1, method, params), { userActivation: false, transport: 'iframe' })
  }
}

afterEach(() => useAppStore.setState({ openFiles: [] }))

describe('the file behind a custom editor request', () => {
  it('is that of the editor that asked, whichever tab is in front', () => {
    useAppStore.setState({
      openFiles: [openFile('a'), openFile('b', { externalSshTargetId: 'box' })]
    })
    const [a, b] = [editorFrame('a'), editorFrame('b')]
    a.request('plugin.request', { name: 'run' })
    b.request('plugin.request', { name: 'run' })
    expect(a.callHostMethod).toHaveBeenCalledWith(
      expect.objectContaining({
        editorFile: expect.objectContaining({
          filePath: 'C:\\repo\\a\\same.do',
          workspaceId: 'workspace-a',
          tabId: 'tab-a'
        })
      })
    )
    expect(b.callHostMethod).toHaveBeenCalledWith(
      expect.objectContaining({
        editorFile: {
          filePath: 'C:\\repo\\b\\same.do',
          workspaceId: 'workspace-b',
          tabId: 'tab-b',
          hostId: 'ssh:box'
        }
      })
    )
  })

  it('follows a move, and is left out of other calls and once the file is closed', () => {
    useAppStore.setState({ openFiles: [openFile('a', { filePath: 'C:\\repo\\moved.do' })] })
    const editor = editorFrame('a')
    editor.request('plugin.request', { name: 'run' })
    expect(editor.callHostMethod).toHaveBeenLastCalledWith(
      expect.objectContaining({
        editorFile: expect.objectContaining({ filePath: 'C:\\repo\\moved.do' })
      })
    )
    editor.request('storage.get', { key: 'k' })
    useAppStore.setState({ openFiles: [] })
    editor.request('plugin.request', { name: 'run' })
    const sent = editor.callHostMethod.mock.calls.map(([call]) => 'editorFile' in call)
    expect(sent).toEqual([true, false, false])
  })
})
