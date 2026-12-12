import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { SpeedInsights } from '@vercel/speed-insights/react'
import { sanitizeVital } from './speedPrivacy.js'
import { migrateLegacyWallets } from './localWalletCache.js'
import './index.css'
import App from './App.jsx'

migrateLegacyWallets()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
    {import.meta.env.PROD && <SpeedInsights beforeSend={sanitizeVital} debug={false} route="/" />}
  </StrictMode>,
)
