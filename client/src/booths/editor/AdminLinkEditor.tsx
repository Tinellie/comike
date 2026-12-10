import { useState } from 'react'
import { Box, Button, TextField } from '@mui/material'
import type { BoothListItem } from '../api'
import { BoothLinks } from '../BoothMedia'
import type { BoothLinkField } from '../BoothMedia'
import { realCircleId } from '../circleId'

export interface AdminLinkEditorProps {
  booth: BoothListItem
  disabled: boolean
  onSaveLink: (field: BoothLinkField, value: string | null) => void
}

export default function AdminLinkEditor({ booth, disabled, onSaveLink }: AdminLinkEditorProps) {
  const [field, setField] = useState<BoothLinkField | null>(null)
  const [linkValue, setLinkValue] = useState('')

  const fieldLabel = field === 'circle_id' ? 'Circle.ms' : field === 'pixiv_id' ? 'Pixiv' : 'Twitter / X'

  return <>
    <BoothLinks
      booth={booth}
      onEdit={next => {
        setField(next)
        setLinkValue((next === 'circle_id' ? realCircleId(booth.circle_id) : booth[next]) ?? '')
      }}
    />
    {field && <Box
      component="form"
      onSubmit={event => {
        event.preventDefault()
        onSaveLink(field, linkValue.trim() || null)
      }}
      sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
    >
      <TextField
        key={field}
        autoFocus
        fullWidth
        size="small"
        label={`${fieldLabel} ID`}
        value={linkValue}
        onChange={event => setLinkValue(event.target.value)}
      />
      <Button type="submit" disabled={disabled}>保存</Button>
    </Box>}
  </>
}
