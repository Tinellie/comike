import { Fab, SvgIcon, Tooltip, Zoom } from '@mui/material'

function ArrowUpIcon() {
  return (
    <SvgIcon sx={{ fontSize: 20 }} viewBox="0 0 24 24">
      <path d="M7.41 15.41 12 10.83l4.59 4.58L18 14l-6-6-6 6z" />
    </SvgIcon>
  )
}

export interface ScrollToTopButtonProps {
  visible: boolean
}

export default function ScrollToTopButton({ visible }: ScrollToTopButtonProps) {
  return (
    <Zoom in={visible} unmountOnExit>
      <Tooltip title="回到顶部" placement="right">
        <Fab
          size="small"
          aria-label="回到顶部"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          sx={{
            position: 'fixed',
            left: { xs: 14, md: 20 },
            bottom: { xs: 'calc(70px + env(safe-area-inset-bottom))', md: 20 },
            zIndex: 1090,
            bgcolor: 'background.paper',
            color: 'text.primary',
            border: '1px solid',
            borderColor: 'divider',
            boxShadow: 3,
            '&:hover': { bgcolor: 'action.hover' },
          }}
        >
          <ArrowUpIcon />
        </Fab>
      </Tooltip>
    </Zoom>
  )
}
