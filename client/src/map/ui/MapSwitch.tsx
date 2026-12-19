import { Box, Switch, Typography } from '@mui/material'

interface Props {
  label: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}

export default function MapSwitch({ label, checked, disabled, onChange }: Props) {
  return (
    <Box
      component="label"
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 1,
        minHeight: 30,
        px: 0.5,
        borderRadius: 1.5,
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        userSelect: 'none',
        '&:hover': disabled ? undefined : { bgcolor: 'action.hover' },
      }}
    >
      <Typography variant="body2" sx={{ fontSize: '0.8125rem' }}>{label}</Typography>
      <Switch
        size="small"
        checked={checked}
        disabled={disabled}
        onChange={(_, value) => onChange(value)}
      />
    </Box>
  )
}
