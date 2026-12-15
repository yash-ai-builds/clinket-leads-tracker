import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import AuthGate from './components/AuthGate.tsx'
import { CLOUD } from './lib/supabase.ts'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {CLOUD ? (
      <AuthGate>
        <App />
      </AuthGate>
    ) : (
      <App />
    )}
  </StrictMode>,
)
