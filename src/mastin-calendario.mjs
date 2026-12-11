// 9/12 (Felipe): MAS TIN → Calendario. Lógica pura: qué pasó (y qué va a pasar) cada día con los sistemas de MAS TIN.
// Pedidos (el día que se cargó y, si lo dice, para cuándo lo necesita), facturas 0003, remitos armados, LP armadas y
// despachos (el día de salida que marca Abigail).
import { anuladoInfo, esRemitoAnulado } from './mastin-anular.mjs';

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
    if (esRemitoAnulado(r)) { add(dia(r.fecha) || diaAR(r.created_at), { tipo: 'remito', texto: `Remito ${r.numero || 's/n'} ANULADO · ${r.cliente || ''}`, detalle: anuladoInfo(r)?.motivo || '' }); continue; }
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

// ── 9/12 (noche, Felipe: «calendario pasado/futuro, muy importante el seguimiento»): arriba del calendario, qué está
// atrasado, qué hay que hacer hoy y qué viene en los próximos 7 días, en toda la cadena pedido → factura → remito →
// salida → LP. Solo cuenta desde que MAS TIN está en la app (DESDE_APP): lo anterior se hizo en las planillas.
export const DESDE_APP = '2026-12-07';
const DIAS_FACTURAR = 2; // un pedido sin facturar más de 2 días, atrasado
const DIAS_SIN_FECHA = 3; // un remito sin fecha de salida más de 3 días, atrasado
const DIAS_LP = 7; // LP semanal: una factura sin LP más de 7 días, atrasada
const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const ddmm = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : '');
const masDias = (f, n) => new Date(Date.parse(f) + n * 86400000).toISOString().slice(0, 10);

/**
 * { atrasado, hoy, viene }: listas de { tipo, texto, detalle, fecha }. pedidos (mastin_pedidos), facturas 0003
 * ({ id, numero, fecha, cliente }), remitos (mastin_remitos con pedido_id si está), lps (docs.lps).
 */
export function seguimiento({ pedidos = [], facturas = [], remitos = [], lps = [], hoy = '', desde = DESDE_APP } = {}) {
  const atrasado = [];
  const paraHoy = [];
  const viene = [];
  const remitoDe = new Map();
  const vivos = (remitos || []).filter((r) => !esRemitoAnulado(r)); // 11/12: los anulados no cuentan
  for (const r of vivos) {
    if (r.pedido_id) remitoDe.set(String(r.pedido_id), r);
    for (const m of String(r.sistemas || '').matchAll(/Pedido #(\d+)/g)) remitoDe.set(`n:${m[1]}`, r);
  }
  const remitoDelPedido = (p) => remitoDe.get(String(p.id)) || remitoDe.get(`n:${p.numero}`) || null;
  const facturasDesde = (facturas || []).filter((f) => String(f.fecha || '').slice(0, 10) >= desde);

  for (const p of pedidos || []) {
    if (p.estado === 'cancelado') continue;
    const cargado = diaAR(p.created_at);
    if (cargado < desde) continue;
    const quien = `#${p.numero} · ${p.cliente_nombre}`;
    if (p.estado === 'para-facturar' || p.estado === 'devuelto') {
      const d = diasEntre(cargado, hoy);
      const item = { tipo: 'pedido', fecha: cargado, texto: `${p.estado === 'devuelto' ? 'Devuelto para editar' : 'Falta facturar'}: pedido ${quien}`, detalle: p.estado === 'devuelto' ? `lo tiene que corregir ${p.vendedor_nombre || 'el comercial'}` : `lo factura Nicolás · cargado hace ${d} día${d === 1 ? '' : 's'}` };
      (d > DIAS_FACTURAR ? atrasado : paraHoy).push(item);
    }
    const remito = remitoDelPedido(p);
    if (!remito && ['para-facturar', 'facturado'].includes(p.estado)) {
      paraHoy.push({ tipo: 'remito', fecha: cargado, texto: `Falta el remito: pedido ${quien}`, detalle: p.estado === 'facturado' ? `facturado ${p.factura_numero || ''}`.trim() : 'se puede armar con lo pedido' });
    }
    const salio = remito?.estado === 'salio';
    const lo = dia(p.entrega_fecha);
    if (lo && !salio) {
      if (lo < hoy) atrasado.push({ tipo: 'entrega', fecha: lo, texto: `Lo necesitaba el ${ddmm(lo)} y no salió: pedido ${quien}`, detalle: remito ? `remito ${remito.numero || 's/n'}` : 'sin remito' });
      else if (lo === hoy) paraHoy.push({ tipo: 'entrega', fecha: lo, texto: `Lo necesita hoy: pedido ${quien}`, detalle: remito ? `remito ${remito.numero || 's/n'}` : 'sin remito' });
      else if (lo <= masDias(hoy, 7)) viene.push({ tipo: 'entrega', fecha: lo, texto: `Lo necesita el ${ddmm(lo)}: pedido ${quien}`, detalle: remito ? `remito ${remito.numero || 's/n'}` : 'todavía sin remito' });
    }
  }

  for (const r of vivos) {
    const hecho = dia(r.fecha) || diaAR(r.created_at);
    if (!hecho || hecho < desde || r.estado === 'salio') continue;
    const quien = `remito ${r.numero || 's/n'} · ${r.cliente || ''}`;
    const sale = dia(r.fecha_estimada);
    if (r.estado === 'sale' && sale) {
      if (sale < hoy) atrasado.push({ tipo: 'despacho', fecha: sale, texto: `Tenía que salir el ${ddmm(sale)}: ${quien}`, detalle: 'Abigail no marcó «Salió»: preguntarle' });
      else if (sale === hoy) paraHoy.push({ tipo: 'despacho', fecha: sale, texto: `Sale hoy: ${quien}`, detalle: r.transporte || '' });
      else if (sale <= masDias(hoy, 7)) viene.push({ tipo: 'despacho', fecha: sale, texto: `Sale el ${ddmm(sale)}: ${quien}`, detalle: r.transporte || '' });
    } else if (diasEntre(hecho, hoy) > DIAS_SIN_FECHA) {
      atrasado.push({ tipo: 'despacho', fecha: hecho, texto: `Sin fecha de salida: ${quien}`, detalle: `armado el ${ddmm(hecho)} · MAS TIN todavía no dijo cuándo sale` });
    }
  }

  const usadas = new Set((lps || []).flatMap((l) => (l.facturas || []).map((f) => String(f.id ?? f.numero))));
  const sinLp = facturasDesde.filter((f) => !usadas.has(String(f.id)) && !usadas.has(String(f.numero)));
  const viejas = sinLp.filter((f) => diasEntre(String(f.fecha).slice(0, 10), hoy) > DIAS_LP);
  for (const f of viejas) atrasado.push({ tipo: 'lp', fecha: String(f.fecha).slice(0, 10), texto: `Factura ${f.numero} sin LP hace más de una semana`, detalle: f.cliente || '' });
  const nuevas = sinLp.length - viejas.length;
  if (nuevas > 0) paraHoy.push({ tipo: 'lp', fecha: hoy, texto: `${nuevas} factura${nuevas === 1 ? '' : 's'} para la LP de esta semana`, detalle: 'la arma Nicolás (jueves o viernes) en Liquidación (LP)' });

  const orden = (a, b) => a.fecha.localeCompare(b.fecha) || TIPOS_EVENTO[a.tipo].orden - TIPOS_EVENTO[b.tipo].orden;
  return { atrasado: atrasado.sort(orden), hoy: paraHoy.sort(orden), viene: viene.sort(orden) };
}
