import type { StructuredAgentLaunchSettlement } from '@/lib/agent-session/launch/continuation/structured-agent-launch-settlement'
import type { PluginChat } from '#shared/plugins/workers/plugin-host-api-fork'

/** Fork: which chat each start page became, for `norca.startedChat`. In memory only: Norca asks within seconds. */
const chats = new Map<string, PluginChat | null>()

/** `scope` names the page (`startPageDraftScope`). A launch that opens a terminal, fails or is called off leaves none. */
export function noteStartPageChat(
  scope: string | undefined,
  workspaceId: string,
  settlement: Promise<StructuredAgentLaunchSettlement> | undefined
): void {
  if (!scope || !settlement) {
    return
  }
  chats.set(scope, null)
  const forget = (): void => void chats.delete(scope)
  void settlement.then((settled) => {
    if (settled.kind === 'structured' || settled.kind === 'visibility-unknown') {
      chats.set(scope, { sessionId: settled.sessionId, workspaceId })
    } else {
      forget()
    }
  }, forget)
}

/** Null while the launch is on its way; undefined when nothing was sent from that page. */
export function readStartPageChat(scope: string): PluginChat | null | undefined {
  return chats.get(scope)
}
