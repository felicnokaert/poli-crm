// Pedidos trabados (5/12, testeo de Felipe): «Impreso hace más de 3 días hábiles» y «Despachado hace más de 5 días hábiles
// sin pasar a Entregado». Mismo criterio que el aviso del CRM (src/entregas-trabados.mjs, alertas entregas-* en la campanita
// de Diego, expedición y administradores). Días hábiles = lunes a viernes sin feriados.
import { FERIADOS } from './feriados'
import type { Pedido } from './types'

export const LIMITE_IMPRESO = 3
export const LIMITE_DESPACHADO = 5

const DIA = 86_400_000

/** Día argentino (UTC-3) de un instante ISO. */
const diaAr = (iso: string): string => {
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? '' : new Date(ms - 3 * 3_600_000).toISOString().slice(0, 10)
}

/** Días hábiles completos entre dos días 'AAAA-MM-DD' (no cuenta el de inicio). */
export function diasHabilesSinFeriados(desde: string, hasta: string, feriados: readonly string[] = FERIADOS): number {
  if (!desde || !hasta || hasta <= desde) return 0
  let dias = 0
  let cursor = Date.parse(`${desde}T12:00:00Z`)
  const fin = Date.parse(`${hasta}T12:00:00Z`)
  while (cursor < fin) {
    cursor += DIA
    const d = new Date(cursor)
    const s = d.getUTCDay()
    if (s !== 0 && s !== 6 && !feriados.includes(d.toISOString().slice(0, 10))) dias += 1
  }
  return dias
}

export interface Trabados { impresos: number; despachados: number; total: number }

export function contarTrabados(pedidos: Pick<Pedido, 'estado' | 'estado_desde' | 'fecha_despacho'>[], ahora: Date = new Date(), feriados: readonly string[] = FERIADOS): Trabados {
  const hoy = diaAr(ahora.toISOString())
  let impresos = 0
  let despachados = 0
  for (const p of pedidos) {
    if (p.estado === 'impreso') {
      if (diasHabilesSinFeriados(diaAr(p.estado_desde), hoy, feriados) > LIMITE_IMPRESO) impresos += 1
    } else if (p.estado === 'despachado') {
      const desde = p.fecha_despacho ? p.fecha_despacho.slice(0, 10) : diaAr(p.estado_desde)
      if (diasHabilesSinFeriados(desde, hoy, feriados) > LIMITE_DESPACHADO) despachados += 1
    }
  }
  return { impresos, despachados, total: impresos + despachados }
}
