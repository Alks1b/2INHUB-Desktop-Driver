import { StrictMode } from 'react'
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import * as ReactDOM from 'react-dom'
import * as ReactJSXRuntime from 'react/jsx-runtime'

import App from './App'
import { toast } from './store/toast'
import './styles/global.css'
import './styles/glass.css'
import './styles/theme.css'
import './styles/modules.css'
import './styles/settings.css'
import './styles/settings-center.css'
import './styles/profiles.css'
import './styles/risk-notice.css'
import './styles/performance.css'

// Shared runtime for feature module bundles: same React instance + shell toast queue.
;(window as unknown as Record<string, unknown>).React = React
;(window as unknown as Record<string, unknown>).ReactDOM = ReactDOM
;(window as unknown as Record<string, unknown>).ReactJSXRuntime = ReactJSXRuntime
;(window as unknown as Record<string, unknown>).__2INHUB_CORE__ = { toast }

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
