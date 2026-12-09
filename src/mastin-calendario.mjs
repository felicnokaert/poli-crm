// 9/12 (Felipe): MAS TIN → Calendario. Lógica pura: qué pasó (y qué va a pasar) cada día con los sistemas de MAS TIN.
// Pedidos (el día que se cargó y, si lo dice, para cuándo lo necesita), facturas 0003, remitos armados, LP armadas y
// despachos (el día de salida que marca Abigail).

export const TIPOS_EVENTO = {
  pedido: { label: 'Pedido', orden: 1 },
  entrega: { label: 'Lo necesita', orden: 2 },
  factura: { label: 'Factura 0003', orden: 3 },
  remito: { label: 'Remito', orden: 4 },
  lp: { label: 'LP', orden: 5 },
  despacho: { label: 'Despacho', orden: 6 },
};

const dia = (v) => { const m = String(v || '').match(/^(\d{4}-\d{2}-\d{2})/); return m ? m[1] : ''; };
// created_at viene en UTC: el día argentino es 3 h antes.
const diaAR = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? new Date(t - 3 * 3600000).toISOString().slice(0, 10) : dia(iso); };

/** Map 'AAAA-MM-DD' → [{ tipo, texto, detalle }] ordenado. */
export function eventosCalendario({ pedidos = [], facturas = [], remitos = [], lps = [] } = {}) {
  const por = new Map();
  const add = (fecha, ev) => { if (!fecha) return; if (!por.has(fecha)) por.set(fecha, []); por.get(fecha).push(ev); };
  for (const p of pedidos) {
    if (p.estado === 'cancelado') continue;
    add(diaAR(p.created_at), { tipo: 'pedido', texto: `Pedido #${p.numero} · ${p.cliente_nombre}`, detalle: [p.vendedor_nombre && `vendió ${p.vendedor_nombre}`, p.estado === 'facturado' ? `facturado ${p.factura_numero || ''}`.trim() : 'para facturar'].filter(Boolean).join(' · ') });
    if (p.entrega_fecha) add(dia(p.entrega_fecha), { tipo: 'entrega', texto: `Lo necesita: #${p.numero} · ${p.cliente_nombre}`, detalle: p.entrega === 'retira' ? 'Retira el cliente' : (p.expreso ? `Expreso ${p.expreso}` : '') });
  }
  for (const f of facturas) add(dia(f.fecha), { tipo: 'factura', texto: `${f.numero} · ${f.cliente}`, detalle: '' });
  for (const r of remitos) {
    add(dia(r.fecha) || diaAR(r.created_at), { tipo: 'remito', texto: `Remito ${r.numero || 's/n'} · ${r.cliente || ''}`, detalle: r.transporte ? `Transporte ${r.transporte}` : '' });
    if (r.fecha_estimada && ['sale', 'salio'].includes(r.estado)) add(dia(r.fecha_estimada), { tipo: 'despacho', texto: `${r.estado === 'salio' ? 'Salió' : 'Sale'} · ${r.cliente || ''}`, detalle: `Remito ${r.numero || 's/n'}${r.transporte ? ` · ${r.transporte}` : ''}` });
  }
  for (const l of lps) add(dia(l.fecha), { tipo: 'lp', texto: `LP ${l.numero}`, detalle: (l.facturas || []).map((f) => f.cliente).filter(Boolean).join(', ') });
  for (const lista of por.values()) lista.sort((a, b) => TIPOS_EVENTO[a.tipo].orden - TIPOS_EVENTO[b.tipo].orden);
  return por;
}

/** Semanas del mes (lunes a domingo) con los días; los de otros meses vienen con `fuera: true`. mes = 'AAAA-MM'. */
export function semanasDelMes(mes) {
  const [y, m] = mes.split('-').map(Number);
  const primero = new Date(Date.UTC(y, m - 1, 1));
  const corrimiento = (primero.getUTCDay() + 6) % 7; // lunes = 0
  const inicio = new Date(primero.getTime() - corrimiento * 86400000);
  const semanas = [];
  for (let s = 0; s < 6; s += 1) {
    const semana = [];
    for (let d = 0; d < 7; d += 1) {
      const f = new Date(inicio.getTime() + (s * 7 + d) * 86400000);
      semana.push({ fecha: f.toISOString().slice(0, 10), numero: f.getUTCDate(), fuera: f.getUTCMonth() !== m - 1 });
    }
    if (s >= 4 && semana.every((x) => x.fuera)) break;
    semanas.push(semana);
  }
  return semanas;
}

export function moverMes(mes, delta) {
  const [y, m] = mes.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const nombreMes = (mes) => { const [y, m] = mes.split('-').map(Number); return `${MESES[m - 1]} ${y}`; };
