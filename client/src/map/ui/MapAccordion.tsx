import type { ReactNode } from 'react'
import { Accordion, AccordionDetails, AccordionSummary, SvgIcon, Typography } from '@mui/material'
import type { SxProps, Theme } from '@mui/material'
import { mapCollapsibleBodySx } from './tokens'

function ExpandMoreIcon() {
  return (
    <SvgIcon sx={{ fontSize: 18 }} viewBox="0 0 24 24">
      <path d="M16.59 8.59 12 13.17 7.41 8.59 6 10l6 6 6-6z" />
    </SvgIcon>
  )
}

interface Props {
  id: string
  controlsId: string
  label: string
  children: ReactNode
  detailsSx?: SxProps<Theme>
  expanded?: boolean
  defaultExpanded?: boolean
  hideSummary?: boolean
  onChange?: (expanded: boolean) => void
}

export default function MapAccordion({
  id,
  controlsId,
  label,
  children,
  detailsSx,
  expanded,
  defaultExpanded,
  hideSummary,
  onChange,
}: Props) {
  return (
    <Accordion
      disableGutters
      elevation={0}
      expanded={expanded}
      defaultExpanded={defaultExpanded}
      onChange={onChange ? (_, value) => onChange(value) : undefined}
      sx={{ bgcolor: 'transparent', '&::before': { display: 'none' } }}
    >
      <AccordionSummary
        id={id}
        aria-controls={controlsId}
        expandIcon={<ExpandMoreIcon />}
        sx={{
          display: hideSummary ? 'none' : undefined,
          minHeight: 32,
          px: 0.5,
          borderRadius: 1.5,
          '&.Mui-expanded': { minHeight: 32 },
          '&:hover': { bgcolor: 'action.hover' },
          '& .MuiAccordionSummary-content, & .MuiAccordionSummary-content.Mui-expanded': { my: 0.5 },
        }}
      >
        <Typography variant="body2" sx={{ fontWeight: 500, fontSize: '0.8125rem' }}>{label}</Typography>
      </AccordionSummary>
      <AccordionDetails
        sx={[
          !hideSummary && { ...mapCollapsibleBodySx, pt: 0.25, pb: 0.25, pr: 0.25 },
          ...(Array.isArray(detailsSx) ? detailsSx : detailsSx ? [detailsSx] : []),
        ]}
      >
        {children}
      </AccordionDetails>
    </Accordion>
  )
}
