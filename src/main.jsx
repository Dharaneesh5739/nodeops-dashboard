import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import OpsDashboard from './OpsDashboard.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <OpsDashboard />
  </StrictMode>,
)
