import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import GlobalToasts from './components/GlobalToasts'
import { installMutationToasts } from './lib/mutationToasts'

installMutationToasts()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <GlobalToasts />
  </StrictMode>,
)
