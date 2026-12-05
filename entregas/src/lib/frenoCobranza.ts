// Mercadería frenada por deuda (04/12, Felipe: «si no paga, la mercadería no sale, salvo autorización del comercial,
// gerencia o David»). El CRM registra los reclamos de cobranza en cobranza_gestiones; la vista cobranza_frenos lista los
// clientes cuyo último reclamo fue nivel 4 sin prórroga ni autorización vigente. Entregas solo AVISA al cargar el pedido
// (no bloquea todavía). Expedición (app de conteo) nunca lo ve: no es su tema y la base no se lo deja leer.
// Para bloquear más adelante: en NuevoRemito.guardar (y en la función entregas_crear_pedido de la base) frenar si hay
// freno y no se tildó «autorizado por…».

export interface FrenoCobranza {
  cliente: string
  cuit: string | null
  frenado_at: string
  frenado_por: string | null
  /** 05/12: 'reclamo' (último reclamo nivel 4) o 'vencida' (facturas de más de 30 días). Sin la vista nueva, no viene. */
  motivo?: 'reclamo' | 'vencida' | null
  dias?: number | null
}

const plano = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/\b(s\.?a\.?|s\.?r\.?l\.?|sas)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim()

/** Busca el freno de un cliente por CUIT (11 números) o por el nombre exacto (sin acentos ni S.A./SRL). */
export function buscarFreno(frenos: FrenoCobranza[], cuit: string | null, cliente: string): FrenoCobranza | null {
  const digitos = String(cuit ?? '').replace(/\D/g, '')
  const nombre = plano(cliente ?? '')
  return frenos.find((f) => (digitos.length === 11 && String(f.cuit ?? '').replace(/\D/g, '') === digitos)
    || (nombre.length >= 4 && plano(f.cliente) === nombre)) ?? null
}

export function textoFreno(f: FrenoCobranza): string {
  const quien = 'No debería salir sin autorización del comercial, gerencia o David (se carga en Ventas → Deudores y queda anotado quién). '
    + 'Si ya pagó, que su comercial lo anote en Ventas → Deudores.'
  if (f.motivo === 'vencida') {
    return `${f.cliente} tiene facturas de más de 30 días sin pagar${f.dias ? ` (la más vieja, de hace ${f.dias} días)` : ''}. ${quien}`
  }
  const d = String(f.frenado_at ?? '').slice(0, 10)
  const fecha = d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : ''
  return `${f.cliente} tiene la mercadería frenada por deuda (reclamo${fecha ? ` del ${fecha}` : ''}${f.frenado_por ? `, ${f.frenado_por}` : ''}). ${quien}`
}
