import { MenuItem, Paper, Stack, TextField, Typography } from '@mui/material'

export interface DashboardUser {
  id: string
  username: string
  permissionLevel: number
}

export default function UserPermissionsCard({ users, currentUserId, onChangeLevel }: {
  users: DashboardUser[]
  currentUserId: string | undefined
  onChangeLevel: (id: string, permissionLevel: number) => void
}) {
  return <Paper variant="outlined" sx={{ p: 2 }}>
    <Typography variant="h6">用户权限</Typography>
    <Stack spacing={1} sx={{ mt: 1 }}>
      {users.map(item => <Stack key={item.id} direction="row" spacing={2} sx={{ alignItems: 'center' }}>
        <Typography sx={{ minWidth: 140 }}>{item.username}</Typography>
        <TextField
          select
          size="small"
          value={item.permissionLevel}
          disabled={item.id === currentUserId}
          onChange={event => onChangeLevel(item.id, Number(event.target.value))}
        >
          <MenuItem value={0}>新用户</MenuItem>
          <MenuItem value={1}>认证用户</MenuItem>
          <MenuItem value={2}>管理员</MenuItem>
        </TextField>
      </Stack>)}
    </Stack>
  </Paper>
}
