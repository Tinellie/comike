import { Box, Divider, Stack, Typography } from '@mui/material'
import { compareHallNames, hallColor } from '../locations/hallColors'
import type { PlanBoothItem, PlanData } from './api'
import { budgetTierColor, formatYen } from './budget'

export interface PlanSummaryBarProps {
  plan: PlanData
  items?: PlanBoothItem[]
}

export default function PlanSummaryBar({ plan, items }: PlanSummaryBarProps) {
  const sourceItems = items ?? plan.items
  const enabledItems = sourceItems.filter(item => item.enabled)
  const purchasedCount = enabledItems.filter(item => item.purchased).length
  const totalBudget = enabledItems.reduce((sum, item) => sum + (item.budget ?? 0), 0)

  const hallCounts = new Map<string, number>()
  let newCount = 0
  let oldCount = 0
  let setCount = 0
  let otherCount = 0

  for (const item of enabledItems) {
    hallCounts.set(item.hall, (hallCounts.get(item.hall) ?? 0) + 1)
    if (item.buy_new) newCount += 1
    if (item.buy_old) oldCount += Math.max(1, item.buy_old_count || 1)
    if (item.buy_set) setCount += 1
    if (item.buy_other) otherCount += 1
  }

  const orderedHalls = [...hallCounts.entries()].sort(([a], [b]) => compareHallNames(a, b))
  const buySummary = [
    newCount > 0 ? `新刊 ${newCount}` : null,
    oldCount > 0 ? `既刊 ${oldCount}` : null,
    setCount > 0 ? `Set ${setCount}` : null,
    otherCount > 0 ? `其他 ${otherCount}` : null,
  ].filter(Boolean)

  return (
    <Box
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: 2,
        rowGap: 0.75,
        px: 1.5,
        py: 1,
        mb: 1.5,
        borderRadius: 2,
        bgcolor: 'action.hover',
      }}
    >
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'baseline' }}>
        <Typography variant="caption" color="text.secondary">预计</Typography>
        <Typography
          variant="body2"
          sx={{
            fontWeight: 700,
            fontVariantNumeric: 'tabular-nums',
            color: totalBudget > 0 ? budgetTierColor(totalBudget) : 'text.primary',
          }}
        >
          {totalBudget > 0 ? formatYen(totalBudget) : '¥0'}
        </Typography>
      </Stack>

      <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', sm: 'block' }, my: 0.25 }} />

      <Typography
        variant="body2"
        sx={{
          fontVariantNumeric: 'tabular-nums',
          fontSize: '0.8125rem',
          fontWeight: 600,
          color: purchasedCount > 0 && purchasedCount === enabledItems.length ? 'success.main' : 'text.secondary',
        }}
      >
        已购 {purchasedCount} / {enabledItems.length}
      </Typography>

      {orderedHalls.length > 0 && <>
        <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', sm: 'block' }, my: 0.25 }} />
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          {orderedHalls.map(([hall, count]) => (
            <Typography
              key={hall}
              variant="body2"
              sx={{
                fontSize: '0.8125rem',
                fontWeight: 600,
                fontVariantNumeric: 'tabular-nums',
                color: hallColor(hall) ?? 'text.primary',
              }}
            >
              {hall} {count}
            </Typography>
          ))}
        </Stack>
      </>}

      {buySummary.length > 0 && <>
        <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', sm: 'block' }, my: 0.25 }} />
        <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.8125rem', fontVariantNumeric: 'tabular-nums' }}>
          {buySummary.join(' · ')}
        </Typography>
      </>}

      {!plan.isOwner && (
        <Typography variant="caption" color="text.secondary" sx={{ ml: { xs: 0, sm: 'auto' } }}>
          来自 {plan.ownerUsername}
        </Typography>
      )}
    </Box>
  )
}
