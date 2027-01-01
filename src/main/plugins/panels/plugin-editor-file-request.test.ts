import { describe, expect, it, vi } from 'vitest'
import type { PluginCapabilityKind } from '#shared/plugins/capabilities/plugin-capabilities'
import type { ValidDiscoveredPlugin } from '../discovery/plugin-discovery'
import type { PluginWorkerHandle } from '../workers/parent-process/plugin-host-process-types'
import { PluginPanelBridge } from './plugin-panel-bridge'
import { PluginPanelController } from './plugin-panel-controller'

const editorFile = {
  filePath: 'C:\\repo\\a\\same.do',
  workspaceId: 'workspace',
  tabId: 'tab',
  hostId: 'local'
}
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the panel code under test reads only these fields of a plugin.
const plugin = {
  pluginKey: 'dev.editor',
  rootDir: 'C:\\plugin',
  manifest: {
    main: 'worker.mjs',
    contributes: {
      panels: [{ id: 'side', entry: 'side.html' }],
      customEditors: [{ id: 'do', entry: 'do.html' }]
    }
  }
} as unknown as ValidDiscoveredPlugin

/** Sends one call the way a window does and returns what the worker saw as `panel`. */
async function ask(options: {
  granted: PluginCapabilityKind[]
  desktop: boolean
  surface?: 'panel' | 'editor'
}) {
  const requestFromPanel = vi.fn(async (_request: { panel: unknown }) => null)
  const bridge = new PluginPanelBridge({
    findApprovedPlugin: () => plugin,
    grantedCapabilities: () => options.granted,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a panel request uses only this method of the worker.
    ensureWorker: async () => ({ requestFromPanel }) as unknown as PluginWorkerHandle,
    runningWorker: () => null,
    log: () => () => {}
  })
  const controller = new PluginPanelController({
    resolveApprovedPlugin: () => plugin,
    contentVerifier: { verify: async () => {} },
    log: () => () => {},
    executeHostCall: async (pluginKey, _method, _params, _surface, caller) => ({
      ok: true,
      value: await bridge.request({ pluginKey, caller: caller!.panel!, name: 'run', input: null })
    })
  })
  const frame =
    options.surface === 'panel'
      ? await controller.open('window', plugin.pluginKey, 'side', undefined, { shell: false })
      : await controller.openCustomEditor('window', plugin.pluginKey, 'do', undefined, {
          shell: false
        })
  const call = { sessionToken: frame!.sessionToken, action: 'plugin.request', editorFile }
  const outcome = await controller.execute('window', call, { desktop: options.desktop })
  return { outcome, panel: requestFromPanel.mock.calls[0]?.[0].panel }
}

describe('panel.editorFile', () => {
  it("reaches the worker of a plugin that may read workspaces, from this machine's window", async () => {
    const { panel } = await ask({ granted: ['workspace:read'], desktop: true })
    expect(panel).toMatchObject({ surface: 'editor', contributionId: 'do', editorFile })
  })

  it('stays out without that permission, and for a panel', async () => {
    const denied = await ask({ granted: [], desktop: true })
    expect(denied.outcome.ok).toBe(true)
    expect(denied.panel).not.toHaveProperty('editorFile')
    const side = await ask({ granted: ['workspace:read'], desktop: true, surface: 'panel' })
    expect(side.panel).not.toHaveProperty('editorFile')
  })

  it('is refused from a paired client', async () => {
    const { outcome, panel } = await ask({ granted: ['workspace:read'], desktop: false })
    expect(outcome).toMatchObject({ ok: false, code: 'invalid_request' })
    expect(panel).toBeUndefined()
  })
})
