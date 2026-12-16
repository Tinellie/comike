import { useRef, useState } from 'react'
import {
  Alert, Box, Button, Checkbox, CircularProgress, FormControlLabel, InputAdornment, Popover, Stack, TextField, Typography,
} from '@mui/material'
import { saveBoothFavorite } from '../booths/api'
import { updatePlanItem } from './api'
import type { PlanBoothItem, PlanItemPatch } from './api'
import { formatBudgetDigits, parseBudgetDigits } from './budget'

export interface PlanItemEditorProps {
  planId: string
  item: PlanBoothItem
  anchor: HTMLElement
  onChange: (patch: Partial<PlanBoothItem>) => void
  onClose: () => void
}

export default function PlanItemEditor({ planId, item, anchor, onChange, onClose }: PlanItemEditorProps) {
  const [budgetText, setBudgetText] = useState(item.budget ? item.budget.toLocaleString('en-US') : '')
  const [buyNew, setBuyNew] = useState(item.buy_new)
  const [buyOld, setBuyOld] = useState(item.buy_old)
  const [buyOldCount, setBuyOldCount] = useState(item.buy_old_count)
  const [buySet, setBuySet] = useState(item.buy_set)
  const [buyOther, setBuyOther] = useState(item.buy_other)
  const [buyOtherText, setBuyOtherText] = useState(item.buy_other_text)
  const [memo, setMemo] = useState(item.memo ?? '')
  const [pending, setPending] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const lastMemo = useRef(item.memo ?? '')
  const lastPlanState = useRef({
    budget: item.budget,
    buy_new: item.buy_new,
    buy_old: item.buy_old,
    buy_old_count: item.buy_old_count,
    buy_set: item.buy_set,
    buy_other: item.buy_other,
    buy_other_text: item.buy_other_text,
  })
  const queue = useRef<Promise<boolean>>(Promise.resolve(true))

  function enqueue(task: () => Promise<void>): Promise<boolean> {
    setPending(n => n + 1)
    setSaved(false)
    const run = async () => {
      try {
        await task()
        setError(null)
        setSaved(true)
        return true
      } catch (reason) {
        console.error('Plan item edit failed:', reason)
        setError(reason instanceof Error ? reason.message : '保存失败')
        return false
      } finally {
        setPending(n => n - 1)
      }
    }
    const next = queue.current.then(run)
    queue.current = next
    return next
  }

  function savePlanPatch(patch: PlanItemPatch): Promise<boolean> {
    const entries = Object.entries(patch).filter(
      ([k, v]) => lastPlanState.current[k as keyof typeof lastPlanState.current] !== v,
    )
    if (!entries.length) return queue.current
    const diff = Object.fromEntries(entries) as PlanItemPatch
    lastPlanState.current = { ...lastPlanState.current, ...diff }
    onChange(diff)
    return enqueue(() => updatePlanItem(planId, item.id, diff))
  }

  function saveMemo(): Promise<boolean> {
    if (memo === lastMemo.current) return queue.current
    lastMemo.current = memo
    onChange({ memo })
    return enqueue(async () => { await saveBoothFavorite(item.id, { memo }) })
  }

  async function flushAndClose() {
    const budget = parseBudgetDigits(budgetText)
    const okPlan = await savePlanPatch({
      budget,
      buy_new: buyNew,
      buy_old: buyOld,
      buy_old_count: Math.max(1, Math.min(999, buyOldCount || 1)),
      buy_set: buySet,
      buy_other: buyOther,
      buy_other_text: buyOtherText,
    })
    const okMemo = await saveMemo()
    if (okPlan && okMemo) onClose()
  }

  return <Popover
    open
    anchorEl={anchor}
    onClose={() => { void flushAndClose() }}
    anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
    transformOrigin={{ vertical: 'top', horizontal: 'right' }}
  >
    <Stack role="dialog" aria-label={`${item.circle_name} 计划编辑`} spacing={1.5}
      sx={{ p: 2, width: 380, maxWidth: 'calc(100vw - 32px)', boxSizing: 'border-box' }}>
      <Typography variant="subtitle2" noWrap>{item.circle_name}</Typography>

      <TextField
        label="预计消费"
        size="small"
        value={budgetText}
        placeholder="0"
        onChange={event => {
          setBudgetText(formatBudgetDigits(event.target.value))
          setSaved(false)
        }}
        onBlur={() => { void savePlanPatch({ budget: parseBudgetDigits(budgetText) }) }}
        slotProps={{
          htmlInput: { inputMode: 'numeric' },
          input: { startAdornment: <InputAdornment position="start">¥</InputAdornment> },
        }}
      />

      <Stack spacing={0.5}>
        <Stack direction="row" sx={{ alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
          <FormControlLabel
            sx={{ mr: 0 }}
            control={<Checkbox size="small" checked={buyNew} onChange={(_, checked) => {
              setBuyNew(checked)
              void savePlanPatch({ buy_new: checked })
            }} />}
            label="新刊"
          />

          <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }}>
            <FormControlLabel
              sx={{ mr: 0 }}
              control={<Checkbox size="small" checked={buyOld} onChange={(_, checked) => {
                setBuyOld(checked)
                void savePlanPatch({ buy_old: checked, buy_old_count: Math.max(1, buyOldCount || 1) })
              }} />}
              label="既刊"
            />
            <TextField
              type="number"
              size="small"
              aria-label="既刊数量"
              value={buyOldCount}
              disabled={!buyOld}
              onChange={event => {
                const n = Math.max(1, Math.min(999, Number.parseInt(event.target.value, 10) || 1))
                setBuyOldCount(n)
                setSaved(false)
              }}
              onBlur={() => {
                if (buyOld) void savePlanPatch({ buy_old_count: Math.max(1, Math.min(999, buyOldCount || 1)) })
              }}
              slotProps={{ htmlInput: { min: 1, max: 999, style: { padding: '4px 6px', textAlign: 'center' } } }}
              sx={{ width: 64 }}
            />
          </Stack>

          <FormControlLabel
            sx={{ mr: 0 }}
            control={<Checkbox size="small" checked={buySet} onChange={(_, checked) => {
              setBuySet(checked)
              void savePlanPatch({ buy_set: checked })
            }} />}
            label="Set"
          />
        </Stack>

        <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
          <FormControlLabel
            sx={{ mr: 0, flexShrink: 0 }}
            control={<Checkbox size="small" checked={buyOther} onChange={(_, checked) => {
              setBuyOther(checked)
              void savePlanPatch({ buy_other: checked })
            }} />}
            label="其他"
          />
          <TextField
            size="small"
            fullWidth
            placeholder="填写其他物品"
            disabled={!buyOther}
            value={buyOtherText}
            onChange={event => { setBuyOtherText(event.target.value); setSaved(false) }}
            onBlur={() => {
              if (buyOther) void savePlanPatch({ buy_other_text: buyOtherText })
            }}
            slotProps={{ htmlInput: { maxLength: 255 } }}
          />
        </Stack>
      </Stack>

      <TextField
        label="Memo"
        size="small"
        multiline
        minRows={3}
        maxRows={8}
        value={memo}
        onChange={event => { setMemo(event.target.value); setSaved(false) }}
        onBlur={() => { void saveMemo() }}
      />

      {error && <Alert severity="error">{error}</Alert>}

      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', minHeight: 28 }}>
        <Box>
          {pending > 0
            ? <CircularProgress size={16} aria-label="正在保存" />
            : <Typography variant="caption" color="text.secondary">{saved ? '已保存' : ''}</Typography>}
        </Box>
        <Button size="small" disabled={pending > 0} onMouseDown={e => e.preventDefault()} onClick={() => { void flushAndClose() }}>
          完成
        </Button>
      </Stack>
    </Stack>
  </Popover>
}
