import type { Translate } from '@/i18n/use-translate'
import type {
  ProviderRateLimits,
  RateLimitWindow
} from '#shared/agent-usage/rate-limits/rate-limit-types'
import { validResetAt } from '#shared/agent-usage/rate-limits/rate-limit-reset-format'
import type { StatusBarUsageMode } from '#shared/status-bar/status-bar-usage-mode'
import {
  resolveStatusBarUsageTemplate,
  type StatusBarUsageFormat
} from '#shared/status-bar/status-bar-usage-format'
import { antigravityChatBillingSource } from '@/components/provider-accounts/antigravity-chat-billing-words'
import { getStatusBarUsageSections } from '../composition/status-bar-usage-sections'
import { formatWindowLabel } from './rate-limit-window-localized-label'
import { formatSummaryPoolGroupLabel, formatStatusBarSectionLabel } from './usage-pool-label'

const MINUTE_MS = 60_000
const DAY_MINUTES = 24 * 60

/** A limit's 5h window over its 7d one. */
export type UsagePair = {
  /** Names a pool or another length; null for the agent's own 5h and 7d. */
  name: string | null
  rows: readonly [RateLimitWindow | undefined, RateLimitWindow | undefined]
}

/** What a Detailed chip draws as bars; none for other chips or when a window's length is unknown. */
export function getUsagePairs(
  p: ProviderRateLimits,
  t: Translate,
  barMode: StatusBarUsageMode | undefined,
  usageFormat: StatusBarUsageFormat | undefined
): UsagePair[] {
  const sections = getStatusBarUsageSections(p, 'verbose', t, undefined, false)
  if (
    barMode !== 'verbose' ||
    resolveStatusBarUsageTemplate(usageFormat, p.provider) ||
    p.apiSpend ||
    antigravityChatBillingSource(p.usageMetadata?.chatBilledMethod, t) ||
    sections.some(({ window }) => window.windowMinutes <= 0)
  ) {
    return []
  }
  // One model's own limit stays in the hover text and the popover, so the row has room for long bars.
  const shared = sections.filter(({ window }) => window !== p.fableWeekly)
  const named = shared.map((section) => {
    const { window } = section
    const isNamed = p.buckets?.some((bucket) => bucket === window)
    const ownName = [300, 7 * DAY_MINUTES].includes(window.windowMinutes)
      ? null
      : formatWindowLabel(window.windowMinutes)
    const name = isNamed
      ? (formatSummaryPoolGroupLabel(p, window) ?? formatStatusBarSectionLabel(p, section))
      : ownName
    return { name, window }
  })
  return [...Map.groupBy(named, ({ name }) => name)].map(([name, windows]) => ({
    name,
    rows: [
      windows.find(({ window }) => window.windowMinutes < DAY_MINUTES)?.window,
      windows.find(({ window }) => window.windowMinutes >= DAY_MINUTES)?.window
    ]
  }))
}

/** Share of the window still to run, 0–1; 1 before it starts. */
export function usageTimeLeft({ resetsAt, windowMinutes }: RateLimitWindow, now: number): number {
  const at = validResetAt(resetsAt)
  return at === null || at <= now ? 1 : Math.min(1, (at - now) / (windowMinutes * MINUTE_MS))
}

/** "1d 11:05", or "4:30" within a day; null when nothing is counting down. */
export function formatUsageClock(resetsAt: number | null, now: number): string | null {
  const at = validResetAt(resetsAt)
  if (at === null || at <= now) {
    return null
  }
  const minutes = Math.max(1, Math.floor((at - now) / MINUTE_MS))
  const days = Math.floor(minutes / DAY_MINUTES)
  const clock = `${Math.floor((minutes % DAY_MINUTES) / 60)}:${String(minutes % 60).padStart(2, '0')}`
  return days > 0 ? `${days}d ${clock}` : clock
}

/** One order for good, so each agent is always found in the same place. */
const FIRST_AGENTS: readonly string[] = ['codex', 'claude', 'antigravity', 'opencode-go']

export function inFixedAgentOrder(providers: readonly ProviderRateLimits[]): ProviderRateLimits[] {
  const rank = ({ provider }: ProviderRateLimits): number => {
    const index = FIRST_AGENTS.indexOf(provider)
    return index === -1 ? FIRST_AGENTS.length : index
  }
  return providers.toSorted((a, b) => rank(a) - rank(b) || a.provider.localeCompare(b.provider))
}
