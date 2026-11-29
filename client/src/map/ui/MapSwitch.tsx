import { FormControlLabel, Switch } from '@mui/material'

interface Props {
  label: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}

export default function MapSwitch({ label, checked, disabled, onChange }: Props) {
  return <FormControlLabel label={label} sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: 13 } }}
    control={<Switch size="small" checked={checked} disabled={disabled}
      onChange={(_, value) => onChange(value)} />} />
}
