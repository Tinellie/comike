import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Box, Button, CircularProgress, Stack, Typography, useMediaQuery, useTheme } from '@mui/material'
import type { BoothSummary } from '../booths/api'
import BoothDetail from '../booths/BoothDetail'
import type { PlanBoothItem } from '../plans/api'
import PlanCardList from '../plans/card/PlanCardList'
import PlanHeader from '../plans/PlanHeader'
import PlanItemEditor from '../plans/PlanItemEditor'
import PlanShareDialog from '../plans/PlanShareDialog'
import PlanSummaryBar from '../plans/PlanSummaryBar'
import PlanTable from '../plans/table/PlanTable'
import { usePlanData } from '../plans/usePlanData'

export default function Plan() {
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('md'))
  const data = usePlanData()

  const [selected, setSelected] = useState<BoothSummary | null>(null)
  const [editor, setEditor] = useState<{ item: PlanBoothItem; anchor: HTMLElement } | null>(null)
  const [shareOpen, setShareOpen] = useState(false)

  const title = data.isShareMode
    ? (data.plan ? `${data.plan.ownerUsername} 的 Plan` : 'Plan')
    : data.isUserMode
      ? `${data.username} 的 Plan`
      : 'Plan'

  return (
    <Box sx={{ maxWidth: 1400, mx: 'auto', p: { xs: 1.5, md: 3 } }}>
      <PlanHeader
        title={title}
        isShareMode={data.isShareMode}
        isUserMode={data.isUserMode}
        isLoggedIn={Boolean(data.user)}
        events={data.events}
        days={data.days}
        eventId={data.eventId}
        weekday={data.weekday}
        hasPlan={Boolean(data.plan)}
        syncing={data.syncing}
        copied={data.copied}
        onEventChange={data.changeEvent}
        onWeekdayChange={data.changeWeekday}
        onSync={() => { void data.syncFromRoute() }}
        onShare={() => {
          if (data.isShareMode || !data.plan?.isOwner) {
            void data.copyShareLink()
          } else {
            setShareOpen(true)
          }
        }}
      />

      {data.daysError && <Alert severity="error" sx={{ mb: 1.5 }}>{data.daysError}</Alert>}
      {data.error && <Alert severity="error" sx={{ mb: 1.5 }}>{data.error}</Alert>}
      {data.actionError && (
        <Alert severity="error" sx={{ mb: 1.5 }} onClose={data.clearActionError}>
          {data.actionError}
        </Alert>
      )}

      {!data.isShareMode && !data.isUserMode && !data.authLoading && !data.user && (
        <Alert severity="info" action={<Button component={Link} to="/login" size="small">登录</Button>}>
          登录后即可生成和编辑个人 Plan。
        </Alert>
      )}

      {data.loading && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
          <CircularProgress size={28} aria-label="加载 Plan" />
        </Box>
      )}

      {!data.loading && !data.error && !data.plan && (data.isShareMode || data.isUserMode || data.user) && (
        <Stack spacing={1.5} sx={{ alignItems: 'center', py: 6 }}>
          <Typography color="text.secondary">该活动尚未生成 Plan</Typography>
          {!data.isShareMode && !data.isUserMode && (
            <Stack direction="row" spacing={1}>
              <Button variant="contained" size="small" component={Link} to="/map">前往 Map 规划路线</Button>
              {data.eventId && (
                <Button size="small" disabled={data.syncing} onClick={() => { void data.syncFromRoute() }}>
                  从已有路线生成
                </Button>
              )}
            </Stack>
          )}
        </Stack>
      )}

      {!data.loading && data.plan && <>
        <PlanSummaryBar plan={data.plan} items={data.visibleItems} />

        {isMobile ? (
          <PlanCardList
            items={data.visibleItems}
            canEditProgress={data.canEditProgress}
            canEditItems={data.canEditItems}
            canReorder={data.canReorder}
            onSelectBooth={setSelected}
            onUpdateItem={(item, patch) => { void data.updateItem(item, patch) }}
            onToggleSkip={data.toggleSkip}
            onTogglePurchased={data.togglePurchased}
            onMarkPurchasedUpTo={index => { void data.markPurchasedUpTo(index) }}
            onResetItem={data.resetItem}
            onReorder={(from, to) => { void data.reorder(from, to) }}
            onOpenEditor={(item, anchor) => setEditor({ item, anchor })}
          />
        ) : (
          <PlanTable
            items={data.visibleItems}
            canEditProgress={data.canEditProgress}
            canEditItems={data.canEditItems}
            canReorder={data.canReorder}
            onSelectBooth={setSelected}
            onUpdateItem={(item, patch) => { void data.updateItem(item, patch) }}
            onToggleSkip={data.toggleSkip}
            onTogglePurchased={data.togglePurchased}
            onMarkPurchasedUpTo={index => { void data.markPurchasedUpTo(index) }}
            onResetItem={data.resetItem}
            onReorder={(from, to) => { void data.reorder(from, to) }}
            onOpenEditor={(item, anchor) => setEditor({ item, anchor })}
          />
        )}

        {editor && data.canEditItems && (
          <PlanItemEditor
            key={`${data.plan.id}:${editor.item.id}`}
            planId={data.plan.id}
            shareToken={data.isShareMode && !data.plan.isOwner ? data.shareToken : undefined}
            canEditMemo={data.plan.isOwner}
            item={editor.item}
            anchor={editor.anchor}
            onChange={patch => {
              data.patchItem(editor.item.id, patch)
              setEditor(previous => previous ? { ...previous, item: { ...previous.item, ...patch } } : null)
            }}
            onClose={() => setEditor(null)}
          />
        )}

        {shareOpen && data.plan.isOwner && (
          <PlanShareDialog
            key={data.plan.id}
            open
            planId={data.plan.id}
            defaultName={`${data.eventLabel} 分享`}
            onClose={() => setShareOpen(false)}
          />
        )}
      </>}

      <BoothDetail key={selected?.id ?? 'closed'} booth={selected} onClose={() => setSelected(null)} />
    </Box>
  )
}
