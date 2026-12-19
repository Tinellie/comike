import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { CssBaseline, ThemeProvider, createTheme } from '@mui/material'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import AuthProvider from './auth/AuthProvider'
import GenreProvider from './genres/GenreProvider'
import LocationProvider from './locations/LocationProvider'
import ShinagakiProvider from './social/ShinagakiProvider'

const theme = createTheme({
  typography: {
    fontFamily: '"BIZ UDPGothic", "Yu Gothic", "Hiragino Kaku Gothic ProN", sans-serif',
  },
  palette: {
    primary: { main: '#1976d2' },
    background: { default: '#ffffff' },
  },
  components: {
    MuiLinearProgress: {
      styleOverrides: {
        root: {
          overflow: 'hidden',
          '@keyframes smoothLinearSlide': {
            '0%': { transform: 'translateX(-100%)' },
            '100%': { transform: 'translateX(250%)' },
          },
        },
        indeterminate: {
          '& .MuiLinearProgress-bar1': {
            width: '40%',
            left: 0,
            right: 'auto',
            animation: 'smoothLinearSlide 1.15s linear infinite',
            willChange: 'transform',
          },
          '& .MuiLinearProgress-bar2': {
            display: 'none',
          },
        },
      },
    },
  },
})

const root = document.getElementById('root')
if (!root) {
  throw new Error('Root element is missing')
}

createRoot(root).render(
  <StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <BrowserRouter>
        <AuthProvider><ShinagakiProvider><GenreProvider><LocationProvider><App /></LocationProvider></GenreProvider></ShinagakiProvider></AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  </StrictMode>,
)
