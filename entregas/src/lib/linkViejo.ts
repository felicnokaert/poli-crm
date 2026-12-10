// Link viejo (5/12, Felipe: «desde el lunes 7/12 nadie usa los links viejos; todo adentro de Poliplast App»).
// Poli-Entregas SUELTA (https://poli-entregas.vercel.app abierta directo, sin iframe ni parámetro de embed) muestra un
// cartel «Entregas ahora está en Poliplast App» y a los 5 s pasa sola a https://app.grupopoliplast.com.ar/.
// NO cambia nada de lo incrustado: el CRM (?embed=1), la app de conteo (?embed=app, también el tablero en pestaña
// aparte), Poliplast App (?marco=poliplast), la pantalla nativa (nativo.tsx no pasa por acá), la versión de conteo
// (`vite build --mode conteo`) ni la maqueta.
// Salidas de emergencia: `?vieja=1` en la dirección deja usar la app vieja (p. ej. una compu que imprime sola).

export const DESTINO_POLIPLAST_APP = 'https://app.grupopoliplast.com.ar/'
export const GUIA_POLIPLAST_APP = 'https://app.grupopoliplast.com.ar/guia/#entregas'
export const SEGUNDOS_REDIRECCION = 5

const PARAMS_INCRUSTADA = ['embed', 'marco']

/** ¿Esta carga es la Poli-Entregas suelta, abierta por el link viejo? */
export function esLinkViejo(win: Window = window, modo: string = import.meta.env.MODE): boolean {
  if (modo !== 'production') return false // conteo, maqueta, dev y pruebas: nunca
  try {
    if (win.self !== win.top) return false // dentro de un iframe: la usa otra app
  } catch {
    return false // un padre de otro origen que no deja mirar = también incrustada
  }
  try {
    const query = new URLSearchParams(win.location.search)
    if (PARAMS_INCRUSTADA.some((p) => query.has(p))) return false
    if (query.get('vieja') === '1') return false
    const hash = win.location.hash || ''
    // Links de Supabase (recuperar contraseña, confirmar mail): que terminen de entrar.
    if (/access_token=|type=recovery|error_description=/.test(hash)) return false
    return true
  } catch {
    return false
  }
}

/** A dónde se lo manda: la guía si pidió la guía; si no, Poliplast App. */
export function destinoPara(win: Window = window): string {
  try {
    const camino = `${win.location.pathname}${win.location.hash}`.toLowerCase()
    if (/(^|\/|#\/?)guia\b/.test(camino)) return GUIA_POLIPLAST_APP
  } catch { /* sin dirección */ }
  return DESTINO_POLIPLAST_APP
}
