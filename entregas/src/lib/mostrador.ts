// Pedidos de mostrador para el depósito (3/12, Felipe). Reglas sin pantalla: quién los ve y cómo se arma la respuesta
// (mismo formato que el CRM: src/mostrador.mjs buildResponse). Por ahora solo Mar del Plata.
import type { LineaMostrador, PedidoMostrador, Rol } from './types'

export const DEPOSITO_MOSTRADOR = 'Mar del Plata'
const plano = (s: string | null | undefined) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** Expedición de Mar del Plata y los administradores (en el CRM) ven los pedidos de mostrador. Vendedores no. */
export function veMostrador(rol: Rol, deposito: string | null): boolean {
  if (rol === 'admin') return true
  return rol === 'expedicion' && plano(deposito) === plano(DEPOSITO_MOSTRADOR)
}

/** Lo que hay que responder primero, después lo respondido (más nuevo arriba). */
export function ordenarMostrador(lista: PedidoMostrador[]): PedidoMostrador[] {
  const pend = lista.filter((p) => p.estado === 'pendiente').sort((a, b) => a.created_at.localeCompare(b.created_at))
  const resto = lista.filter((p) => p.estado !== 'pendiente').sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  return [...pend, ...resto]
}

export interface RespuestaArmada { kind: 'ok' | 'faltantes'; lines: { key: string; available: number }[]; nota: string }

/** «Hay» por renglón → respuesta. Solo cuentan los renglones con menos de lo pedido; sin faltantes = «Todo ok». */
export function armarRespuesta(lineas: LineaMostrador[], hay: Record<string, string | number>, nota = ''): RespuestaArmada {
  const lines = lineas
    .filter((l) => hay[l.key] !== undefined && hay[l.key] !== '' && Number(hay[l.key]) >= 0 && Number(hay[l.key]) < l.quantity)
    .map((l) => ({ key: l.key, available: Math.round(Number(hay[l.key]) * 1000) / 1000 }))
  return { kind: lines.length ? 'faltantes' : 'ok', lines, nota: nota.trim().slice(0, 300) }
}

/** Texto corto de lo que contestó el depósito. */
export function resumenRespuesta(p: PedidoMostrador): string {
  const r = p.respuesta
  if (!r) return ''
  if (r.kind === 'ok') return `Todo ok${r.by ? ` · ${r.by}` : ''}`
  const nombres = new Map(p.lineas.map((l) => [l.key, l]))
  const faltan = r.lines.map((x) => { const l = nombres.get(x.key); return l ? `${l.name}: hay ${String(x.available).replace('.', ',')} de ${String(l.quantity).replace('.', ',')}` : '' }).filter(Boolean)
  return `Faltantes${r.by ? ` · ${r.by}` : ''}: ${faltan.join(' · ')}`
}

export const ESTADO_MOSTRADOR: Record<PedidoMostrador['estado'], string> = {
  pendiente: 'Para revisar', respondido: 'Respondido', confirmado: 'El comercial aceptó', rechazado: 'El comercial rechazó', facturado: 'Facturado', cancelado: 'Cancelado',
}
