import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import './components/pantalla.css'
import App from './App.tsx'
import { MODO_CONTEO } from './lib/cliente'
import { seguirTemaDelCrm } from './lib/tema'
import { esLinkViejo } from './lib/linkViejo'
import LinkViejo from './components/LinkViejo'

seguirTemaDelCrm()
// Versión de la app de conteo (`vite build --mode conteo`): sus estilos propios (tablero del depósito, P de carga, firma).
if (MODO_CONTEO) void import('./conteo.css')

// 5/12: el link viejo (Poli-Entregas suelta, sin iframe ni embed) lleva a Poliplast App. Lo incrustado sigue igual.
const linkViejo = esLinkViejo()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {linkViejo ? <LinkViejo /> : <App />}
  </StrictMode>,
)
