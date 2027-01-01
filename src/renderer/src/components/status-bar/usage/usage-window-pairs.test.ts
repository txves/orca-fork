import { describe, expect, it } from 'vitest'
import { translate } from '@/i18n/i18n'
import type {
  ProviderRateLimits,
  RateLimitWindow
} from '#shared/agent-usage/rate-limits/rate-limit-types'
import {
  formatUsageClock,
  getUsagePairs,
  inFixedAgentOrder,
  usageTimeLeft
} from './usage-window-pairs'

const NOW = 1_800_000_000_000
const MINUTE = 60_000

const win = (windowMinutes: number, minutesLeft: number | null = 60): RateLimitWindow => ({
  usedPercent: 40,
  windowMinutes,
  resetsAt: minutesLeft === null ? null : NOW + minutesLeft * MINUTE,
  resetDescription: null
})
const provider = (
  id: ProviderRateLimits['provider'],
  windows: Partial<ProviderRateLimits> = {}
): ProviderRateLimits => ({
  provider: id,
  session: null,
  weekly: null,
  updatedAt: NOW,
  error: null,
  status: 'ok',
  ...windows
})
const pairsOf = (p: ProviderRateLimits) => getUsagePairs(p, translate, 'verbose', undefined)

describe('usage window pairs', () => {
  it("puts an agent's 5h over its 7d, without one model's own limit", () => {
    const [session, weekly, fableWeekly] = [win(300), win(10_080), win(10_080)]
    expect(pairsOf(provider('claude', { session, weekly, fableWeekly }))).toEqual([
      { name: null, rows: [session, weekly] }
    ])
  })

  it('pairs each pool on its own', () => {
    const pool = (group: string, minutes: number) => ({ ...win(minutes), name: group, group })
    const buckets = [
      pool('Gemini models', 300),
      pool('Gemini models', 10_080),
      pool('Claude and GPT models', 300),
      pool('Claude and GPT models', 10_080)
    ]
    expect(pairsOf(provider('antigravity', { buckets })).map(({ rows }) => rows)).toEqual([
      [buckets[0], buckets[1]],
      [buckets[2], buckets[3]]
    ])
  })

  it('leaves the other forms of the chip alone', () => {
    const p = provider('codex', { session: win(300), weekly: win(10_080) })
    expect(getUsagePairs(p, translate, 'compact', undefined)).toEqual([])
    expect(getUsagePairs(p, translate, undefined, undefined)).toEqual([])
    expect(getUsagePairs(p, translate, 'verbose', { template: '{session}' })).toEqual([])
    expect(pairsOf(provider('codex', { session: win(0) }))).toEqual([])
  })

  it('reads the time left as days, hours and minutes', () => {
    expect(formatUsageClock(NOW + (26 * 60 + 5) * MINUTE, NOW)).toBe('1d 2:05')
    expect(formatUsageClock(NOW + 270 * MINUTE, NOW)).toBe('4:30')
    expect(formatUsageClock(NOW + MINUTE / 2, NOW)).toBe('0:01')
    expect(formatUsageClock(null, NOW)).toBeNull()
    expect(formatUsageClock(NOW, NOW)).toBeNull()
  })

  it('has the whole window left before it starts', () => {
    expect(usageTimeLeft(win(300, 75), NOW)).toBe(0.25)
    expect(usageTimeLeft(win(300, null), NOW)).toBe(1)
  })

  it('keeps one order whatever is left', () => {
    const ids = ['kimi', 'opencode-go', 'antigravity', 'grok', 'claude', 'codex'] as const
    expect(inFixedAgentOrder(ids.map((id) => provider(id))).map((p) => p.provider)).toEqual([
      'codex',
      'claude',
      'antigravity',
      'opencode-go',
      'grok',
      'kimi'
    ])
  })
})
