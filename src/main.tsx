import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { BrowserPreferencesProvider } from './settings/browserPreferences'

import './index.css'

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <BrowserPreferencesProvider>
      <App />
    </BrowserPreferencesProvider>
  </React.StrictMode>,
)

postMessage({ payload: 'removeLoading' }, '*')
