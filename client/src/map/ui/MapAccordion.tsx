import type { ReactNode } from 'react'
import { Accordion, AccordionDetails, AccordionSummary, Box, Typography } from '@mui/material'
import type { SxProps, Theme } from '@mui/material'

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

export default function MapAccordion({ id, controlsId, label, children, detailsSx, expanded, defaultExpanded, hideSummary, onChange }: Props) {
  return <Accordion disableGutters elevation={0} expanded={expanded} defaultExpanded={defaultExpanded}
    onChange={onChange ? (_, value) => onChange(value) : undefined}
    sx={{ '&::before': { display: 'none' } }}>
    <AccordionSummary id={id} aria-controls={controlsId}
      sx={{ display: hideSummary ? 'none' : undefined, minHeight: 30, px: 0.5, '&.Mui-expanded': { minHeight: 30 },
        '& .MuiAccordionSummary-content, & .MuiAccordionSummary-content.Mui-expanded': { my: 0.5 } }}
      expandIcon={<Box sx={{ width: 7, height: 7, borderRight: '1px solid', borderBottom: '1px solid',
        transform: 'rotate(45deg)' }} />}>
      <Typography variant="body2">{label}</Typography>
    </AccordionSummary>
    <AccordionDetails sx={detailsSx}>{children}</AccordionDetails>
  </Accordion>
}
