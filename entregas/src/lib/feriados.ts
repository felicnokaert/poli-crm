// Feriados (26/11, Felipe: «que el calendario de Entregas marque los feriados como el de Tareas del CRM»).
// 4/12 (feriados de un solo lugar): la lista viene del servidor del CRM (/api/feriados/AAAA: feriados nacionales + días
// cerrados de la empresa). FERIADOS queda solo de RESPALDO si el servidor no responde; es la misma lista que PLAN_HOLIDAYS
// de src/plan-calendar.mjs del CRM (test/entregas-feriados.test.mjs falla si no coinciden).
export const FERIADOS = ['2026-11-09', '2026-11-23', '2026-12-08', '2026-12-25']

const URL_FERIADOS = 'https://poli-crm.vercel.app/api/feriados/'

/** Tipos que NO cierran el día (se trabaja): «puente» turístico y medio día de la empresa. */
const abierto = (tipo: string) => tipo === 'puente' || tipo === 'empresa-medio-dia'

const cache = new Map<number, Promise<string[]>>()

/** Días cerrados de ese año según el servidor; si no responde, el respaldo a mano. Nunca falla. */
export function cargarFeriados(anio: number, http: typeof fetch = fetch): Promise<string[]> {
  const hit = cache.get(anio)
  if (hit) return hit
  const respaldo = FERIADOS.filter((f) => f.startsWith(`${anio}-`))
  const p = (async () => {
    try {
      const r = await http(`${URL_FERIADOS}${anio}`, { headers: { Accept: 'application/json' } })
      if (!r.ok) throw new Error(String(r.status))
      const body = await r.json() as { holidays?: { fecha?: string; tipo?: string }[] }
      const lista = (body.holidays ?? [])
        .filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(String(h.fecha ?? '')) && !abierto(String(h.tipo ?? '')))
        .map((h) => String(h.fecha))
      if (!lista.length) throw new Error('vacío')
      return lista
    } catch {
      cache.delete(anio) // que vuelva a probar la próxima vez
      return respaldo
    }
  })()
  cache.set(anio, p)
  return p
}

export const esFeriado = (iso: string, lista: readonly string[] = FERIADOS): boolean => lista.includes(iso)
