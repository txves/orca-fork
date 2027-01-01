import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { panelActionCallSchema } from './plugin-frame-bridge'

/** Fork: the file and tab behind a custom editor's `plugin.request`, which its worker reads as `panel.editorFile`.
 *  `panel.id` cannot tell them apart: every open editor of a plugin in one window shares it. Orca's renderer fills it
 *  in, so a frame can neither supply nor read it, and main passes it on only to plugins with `workspace:read`. */
export const pluginEditorFileSchema = lazyZodSchema(() =>
  z.strictObject({
    /** Absolute, in the form of the computer the file is on. */
    filePath: z.string().min(1).max(32_768),
    workspaceId: z.string().max(4096),
    /** Names this tab until it is closed, restarts included. */
    tabId: z.string().max(4096),
    /** `local`, `ssh:…` or `runtime:…`; null while Orca cannot tell. */
    hostId: z.string().max(4096).nullable()
  })
)
export type PluginEditorFile = z.infer<typeof pluginEditorFileSchema>

/** A call from this machine's own window. Paired clients keep the published shape. */
export const desktopPanelActionCallSchema = lazyZodSchema(() =>
  panelActionCallSchema.extend({ editorFile: pluginEditorFileSchema.optional() })
)
export type DesktopPanelActionCall = z.infer<typeof desktopPanelActionCallSchema>
