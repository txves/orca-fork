import { defineFixture } from '../../../component-fixtures/component-fixture'
import type {
  ProviderRateLimits,
  RateLimitWindow
} from '#shared/agent-usage/rate-limits/rate-limit-types'
import { createEmptyRateLimitState } from '#shared/agent-usage/rate-limits/rate-limit-state-factory'
import { StatusBarUsageArea } from '../StatusBarUsageArea'
import type { StatusBarUsageView } from './status-bar-usage-view'

const NOW = Date.now()
const HOUR = 60 * 60_000

const win = (usedPercent: number, windowMinutes: number, hours: number): RateLimitWindow => ({
  usedPercent,
  windowMinutes,
  resetsAt: NOW + hours * HOUR + 30_000,
  resetDescription: null
})
const pool = (group: string, used: number, minutes: number, hours: number) => ({
  ...win(used, minutes, hours),
  name: `${group} ${minutes}`,
  group
})
const provider = (
  id: ProviderRateLimits['provider'],
  windows: Partial<ProviderRateLimits>
): ProviderRateLimits => ({
  provider: id,
  session: null,
  weekly: null,
  updatedAt: NOW,
  error: null,
  status: 'ok',
  ...windows
})

// Seeded out of order: the bar always shows Codex, Claude, Antigravity, OpenCode, then the rest.
const PROVIDERS = [
  // A spent week leaves the 5h window no room.
  provider('kimi', { session: win(5, 300, 2), weekly: win(100, 10_080, 72) }),
  provider('opencode-go', { session: win(70, 300, 3), weekly: win(41, 10_080, 144) }),
  provider('claude', {
    session: win(55, 300, 1.2),
    weekly: win(62, 10_080, 47.1),
    fableWeekly: win(88, 10_080, 47.1)
  }),
  provider('antigravity', {
    buckets: [
      pool('Gemini models', 9, 300, 3.5),
      pool('Gemini models', 36, 10_080, 120),
      pool('Claude and GPT models', 60, 300, 3.5),
      pool('Claude and GPT models', 18, 10_080, 30)
    ]
  }),
  // Not started, so nothing counts down.
  provider('codex', {
    session: { ...win(0, 300, 0), resetsAt: null },
    weekly: win(35, 10_080, 35.2)
  }),
  provider('grok', { status: 'error', error: 'timeout' })
]

const viewOf = (list: ProviderRateLimits[]): StatusBarUsageView => ({
  answeredUsageProviders: list,
  availableUsageProviders: list,
  rosterProviders: list,
  expectedUsageProviders: [],
  pendingUsageProviders: [],
  anyFetching: false,
  anyVisible: true,
  isEmptyUsageState: false,
  isRefreshing: false,
  remoteOwner: null,
  showEmptyUsageCta: false,
  statusBarUsageMode: 'verbose',
  usageLoading: false,
  usageSurface: 'menu',
  usagePercentageDisplay: 'remaining',
  ownerUsage: { rateLimits: createEmptyRateLimitState({}), remoteUnreachable: false }
})

const FOUR_AGENTS = PROVIDERS.filter(({ provider }) => provider !== 'kimi' && provider !== 'grok')

/** Widths for each form: long bars, short bars, bars alone, then agents folded from the end. */
export const widths = defineFixture({
  width: 1120,
  render: () => (
    <div className="flex flex-col gap-2 bg-background p-3">
      {[
        { width: 1087, list: FOUR_AGENTS },
        { width: 831, list: FOUR_AGENTS },
        { width: 1087, list: PROVIDERS },
        { width: 640, list: PROVIDERS },
        { width: 400, list: PROVIDERS }
      ].map(({ width, list }) => (
        <div key={`${width} ${list.length}`} className="flex h-6 bg-shell-frame" style={{ width }}>
          <StatusBarUsageArea view={viewOf(list)} />
        </div>
      ))}
    </div>
  )
})
