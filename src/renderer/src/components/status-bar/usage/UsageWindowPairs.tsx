import React from 'react'
import type { Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type {
  ProviderRateLimits,
  RateLimitWindow
} from '#shared/agent-usage/rate-limits/rate-limit-types'
import { getBlockedUsageWindows } from '#shared/agent-usage/rate-limits/rate-limit-spent-windows'
import { getProviderDisplayName } from '#shared/agent-usage/display/usage-provider-windows'
import {
  getDisplayedUsagePercentage,
  type UsagePercentageDisplay
} from '#shared/agent-usage/display/usage-percentage-display'
import { getEarlierReadingLabel } from '#shared/agent-usage/status-copy/earlier-reading-copy'
import { formatUsageReading } from './usage-percentage-label'
import { usedSections } from './usage-headline-sections'
import { formatBlockedUsageReason } from './usage-blocked-reason'
import { formatUsageClock, usageTimeLeft, type UsagePair } from './usage-window-pairs'

const SMALL = 'text-left text-[9px] leading-[10px] text-muted-foreground'

/** Names the two rows once, ahead of every agent. */
export function UsageRowLabels(): React.JSX.Element {
  return (
    <span className={cn('inline-grid', SMALL)}>
      {['5h', '7d'].map((unit) => (
        <span key={unit}>{unit}</span>
      ))}
    </span>
  )
}

/** The displayed % with a mark at an even pace's %; green is what that pace would leave unused. */
function PacedUsageBar({
  window,
  isBlocked,
  display,
  now,
  widthClass
}: {
  window: RateLimitWindow
  isBlocked: boolean
  display: UsagePercentageDisplay
  now: number
  widthClass: string
}): React.JSX.Element {
  const shown = getDisplayedUsagePercentage(window.usedPercent, display)
  const timeLeft = usageTimeLeft(window, now)
  const even = 100 * (display === 'used' ? 1 - timeLeft : timeLeft)
  const isSpare = display === 'used' ? shown < even : shown > even
  return (
    <span
      data-usage-bar
      className={cn(
        'relative h-1 rounded-[2px] bg-foreground/10 ring-1 ring-foreground/25',
        widthClass
      )}
    >
      {/* Rounds the fill at the bar's ends; the mark below reaches past them. */}
      <span className="absolute inset-0 overflow-hidden rounded-[2px]">
        <span
          className="absolute inset-y-0 left-0 bg-muted-foreground/70"
          style={{ width: `${shown}%` }}
        />
        {isSpare && !isBlocked ? (
          <span
            className="absolute inset-y-0 bg-status-success"
            style={{ left: `${Math.min(shown, even)}%`, width: `${Math.abs(shown - even)}%` }}
          />
        ) : null}
      </span>
      {isBlocked ? null : (
        <span
          className="absolute -inset-y-[2px] -ml-px w-[2px] bg-foreground"
          style={{ left: `${even}%` }}
        />
      )}
    </span>
  )
}

/** An agent's limits: each one's 5h bar over its 7d bar, with the time to each reset. */
export function UsageWindowPairs({
  p,
  pairs,
  display,
  now,
  narrow,
  showTime
}: {
  p: ProviderRateLimits
  pairs: readonly UsagePair[]
  display: UsagePercentageDisplay
  now: number
  narrow: boolean
  showTime: boolean
}): React.JSX.Element {
  const blocked = getBlockedUsageWindows(p)
  // 70px, then 50px, then 32px: the row takes the next form down when they don't fit.
  const widthClass = !showTime ? 'w-8' : narrow ? 'w-12.5' : 'w-17.5'
  return (
    <>
      {pairs.map(({ name, rows }) => {
        // A lone window leaves its other row free for the name.
        const nameInRow = rows.includes(undefined)
        return (
          <React.Fragment key={name}>
            {name && !nameInRow ? <span className={SMALL}>{name}</span> : null}
            <span className={cn('inline-grid', SMALL)}>
              {rows.map((window, row) =>
                window ? (
                  <span
                    key={row}
                    className={cn(
                      'flex h-[10px] items-center gap-1',
                      blocked.has(window) && 'opacity-45'
                    )}
                  >
                    <PacedUsageBar
                      window={window}
                      isBlocked={blocked.has(window)}
                      display={display}
                      now={now}
                      widthClass={widthClass}
                    />
                    {showTime ? (
                      <span className="tabular-nums">
                        {formatUsageClock(window.resetsAt, now) ?? '--'}
                      </span>
                    ) : null}
                  </span>
                ) : (
                  <span key={row} className="h-[10px]">
                    {name}
                  </span>
                )
              )}
            </span>
          </React.Fragment>
        )
      })}
    </>
  )
}

/** Hover text: the percentages the bars leave out. */
export function formatUsagePairsReading(
  p: ProviderRateLimits,
  display: UsagePercentageDisplay,
  t: Translate,
  locale: string
): string {
  const blocked = getBlockedUsageWindows(p)
  const readings = usedSections(p, t).map((section) =>
    formatUsageReading(
      p,
      section,
      display,
      t,
      formatBlockedUsageReason(p, blocked.get(section.window), Date.now(), t)
    )
  )
  return [getProviderDisplayName(p.provider), ...readings, getEarlierReadingLabel(p, t, locale)]
    .filter(Boolean)
    .join('\n')
}
