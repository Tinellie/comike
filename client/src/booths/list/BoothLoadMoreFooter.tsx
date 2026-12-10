import type { RefObject } from 'react'
import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material'

export interface BoothLoadMoreFooterProps {
  sentinelRef: RefObject<HTMLDivElement | null>
  loading: boolean
  error: string | null
  hasMore: boolean
  hasItems: boolean
  onLoadMore: () => void
}

export default function BoothLoadMoreFooter({
  sentinelRef, loading, error, hasMore, hasItems, onLoadMore,
}: BoothLoadMoreFooterProps) {
  return <Box ref={sentinelRef} sx={{ py: 3, textAlign: 'center' }}>
    {loading && <CircularProgress size={24} aria-label="加载社团列表" />}
    {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
    {!loading && hasMore && <Button onClick={onLoadMore}>{error ? '重试加载' : '加载更多'}</Button>}
    {!loading && !hasMore && hasItems && <Typography variant="body2" color="text.secondary">已加载全部匹配社团</Typography>}
  </Box>
}
