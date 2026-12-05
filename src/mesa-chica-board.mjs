// Mesa chica: el TABLERO de cada área, armado con datos reales de la base y SIN IA (lógica pura, sin red).
// Solo números agregados y lo necesario: nombres de empresas clientes sí (son datos del negocio), datos de personas no.
// RRHH: solo conteos por sector (nunca nombres, sueldos ni fechas de nacimiento).
import { compNetUsd } from './gerencia-vendedores.mjs';
import { NO_COMERCIALES } from './commissions.mjs';
import { clientBalances } from './client-balances.mjs';
import { AGENT_BY_ID } from './agent-desk.mjs';

const DAY = 86400000;
const day = (value) => String(value || '').slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(`${day(to)}T12:00:00Z`) - Date.parse(`${day(from)}T12:00:00Z`)) / DAY);
export const addDays = (today, n) => new Date(Date.parse(`${today}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const usd = (n) => `US$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;
const clip = (text, max) => { const value = String(text || '').trim(); return value.length > max ? `${value.slice(0, max)}…` : value; };
const count = (rows, keyOf) => { const out = new Map(); for (const row of rows) { const key = keyOf(row); out.set(key, (out.get(key) || 0) + 1); } return [...out.entries()].sort((a, b) => b[1] - a[1]); };
const section = (title, lines) => (lines.filter(Boolean).length ? `## ${title}\n${lines.filter(Boolean).join('\n')}` : `## ${title}\n(sin datos)`);

/** Ventas de los últimos 30 días contra los 30 anteriores, por vendedor y los clientes que más compraron (en US$ netos). */
export function salesSection(comps = [], { today, names = {} } = {}) {
  const cut = addDays(today, -30);
  const from = addDays(today, -60);
  const byVendor = new Map();
  const byClient = new Map();
  let now = 0; let before = 0;
  for (const comp of comps) {
    const date = day(comp.fecha);
    if (date < from || date > today) continue;
    const value = compNetUsd(comp);
    if (!value) continue;
    const recent = date >= cut;
    if (recent) now += value; else before += value;
    // 5/12: quien factura POLIOCHO 0003 (18003) o administración (27102) NO es vendedor: son ventas de varios comerciales
    // todavía sin asignar (cliente_vendedores). Se rotula así para que la mesa no lo trate como «un vendedor que concentra».
    const id = String(comp.vendedor || '');
    const vendor = NO_COMERCIALES.has(id) ? 'Facturado por administración / POLIOCHO 0003 (ventas de varios comerciales, sin asignar)'
      : names[id] || (comp.vendedor ? `vendedor ${comp.vendedor}` : 'sin vendedor asignado');
    const row = byVendor.get(vendor) || { now: 0, before: 0 };
    row[recent ? 'now' : 'before'] += value;
    byVendor.set(vendor, row);
    if (recent) byClient.set(comp.cliente || 'sin nombre', (byClient.get(comp.cliente || 'sin nombre') || 0) + value);
  }
  const pct = (a, b) => (b ? `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)} %` : 's/d');
  return section('Ventas (neto en dólares, últimos 30 días vs 30 anteriores)', [
    `Total: ${usd(now)} (antes ${usd(before)}, ${pct(now, before)})`,
    ...[...byVendor.entries()].sort((a, b) => b[1].now - a[1].now).slice(0, 8).map(([name, row]) => `- ${name}: ${usd(row.now)} (antes ${usd(row.before)}, ${pct(row.now, row.before)})`),
    byClient.size ? `Clientes que más compraron: ${[...byClient.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, value]) => `${clip(name, 40)} ${usd(value)}`).join('; ')}` : '',
  ]);
}

/** Clientes que compraban seguido (3+ compras) y llevan de 90 a 365 días sin comprar. */
export function dormantSection(rows = [], { today } = {}) {
  const dormant = rows.filter((row) => row.ultima_compra && Number(row.compras_total) >= 3)
    .map((row) => ({ ...row, gap: daysBetween(row.ultima_compra, today) }))
    .filter((row) => row.gap >= 90 && row.gap <= 365)
    .sort((a, b) => Number(b.compras_total) - Number(a.compras_total));
  const active6 = rows.filter((row) => Number(row.compras_6m) > 0).length;
  return section('Clientes (Contabilium)', [
    `Compraron en los últimos 6 meses: ${active6}. Dormidos (3+ compras, 90 a 365 días sin comprar): ${dormant.length}.`,
    ...dormant.slice(0, 8).map((row) => `- ${clip(row.razon_social, 50)} (${row.company}): ${row.compras_total} compras, la última hace ${row.gap} días`),
  ]);
}

/** Deuda de clientes en dólares por antigüedad (misma cuenta que Facturación → Saldos) y los que más deben. */
export function debtSection(rows = [], { today } = {}) {
  const { clients, totals } = clientBalances(rows, { today });
  const owing = clients.filter((client) => client.owes && client.debeUsd > 0).sort((a, b) => b.debeUsd - a.debeUsd);
  const d = totals.debenUsd;
  return section('Saldos de clientes (en dólares)', [
    `Deben: ${usd(d.total)} en ${owing.length} clientes · hasta 30 días ${usd(d.b30)} · 31 a 60 ${usd(d.b60)} · más de 60 ${usd(d.mas)}${d.partial ? ' (parcial: hay comprobantes en pesos sin tipo de cambio)' : ''}`,
    ...owing.slice(0, 8).map((client) => `- ${clip(client.cliente, 45)} (${client.company}): ${usd(client.debeUsd)}, lo más viejo hace ${client.days} días`),
  ]);
}

const OPEN_ENTREGAS = ['cargado', 'impreso', 'bloqueado', 'incidencia'];
export function entregasSection(rows = [], { today } = {}) {
  const open = rows.filter((row) => OPEN_ENTREGAS.includes(row.estado));
  const stuck = open.filter((row) => row.estado === 'bloqueado' || row.estado === 'incidencia' || daysBetween(row.estado_desde || row.created_at, today) >= 3);
  return section('Entregas', [
    `Pendientes: ${open.length} (${count(open, (row) => row.estado).map(([estado, n]) => `${estado} ${n}`).join(', ') || 'ninguno'}).`,
    `Trabados (bloqueados, con incidencia o 3+ días en el mismo estado): ${stuck.length}.`,
    ...count(stuck, (row) => row.bloqueo_motivo || row.incidencia_motivo || row.estado).slice(0, 5).map(([motivo, n]) => `- ${clip(motivo, 60)}: ${n}`),
  ]);
}

/** Alertas abiertas (crm_alerts), opcionalmente solo las de ciertos tipos. */
export function alertsSection(rows = [], { match = null, title = 'Alertas abiertas', today } = {}) {
  const open = rows.filter((row) => !row.resolved_at && (!match || match.test(String(row.type || ''))));
  const rank = { alta: 0, media: 1, baja: 2, info: 3 };
  return section(title, [
    open.length ? `${open.length} abiertas (${count(open, (row) => row.severity || 'media').map(([s, n]) => `${s} ${n}`).join(', ')}).` : 'Ninguna abierta.',
    ...open.sort((a, b) => (rank[a.severity] ?? 1) - (rank[b.severity] ?? 1) || String(a.first_seen || '').localeCompare(String(b.first_seen || ''))).slice(0, 10)
      .map((row) => `- [${row.severity || 'media'}] ${clip(row.title, 140)}${row.first_seen && today ? ` (hace ${Math.max(0, daysBetween(row.first_seen, today))} días)` : ''}`),
  ]);
}

const CLOSED_PO = /recib|cancel|anul|cerrad/i;
export function ordersSection(rows = [], { today } = {}) {
  const real = rows.filter((row) => !row.is_test);
  const open = real.filter((row) => !CLOSED_PO.test(String(row.status || '')));
  const late = open.filter((row) => row.eta && day(row.eta) < today);
  return section('Órdenes de compra', [
    `Abiertas: ${open.length} (${count(open, (row) => row.status || 'sin estado').map(([s, n]) => `${s} ${n}`).join(', ') || 'ninguna'}). Con la fecha de llegada vencida: ${late.length}.`,
    `Recibidas sin pagar: ${real.filter((row) => /recib/i.test(String(row.status || '')) && !row.paid).length}.`,
    ...count(open, (row) => row.supplier || 'sin proveedor').slice(0, 5).map(([supplier, n]) => `- ${clip(supplier, 40)}: ${n} abiertas`),
  ]);
}

export function mostradorSection(rows = [], { today } = {}) {
  const recent = rows.filter((row) => day(row.created_at) >= addDays(today, -30));
  return section('Mostrador (30 días)', [`Pedidos: ${recent.length} (${count(recent, (row) => row.estado || 'sin estado').map(([s, n]) => `${s} ${n}`).join(', ') || 'ninguno'}).`]);
}

export function shopifySection(rows = [], { today } = {}) {
  const recent = rows.filter((row) => !row.cancelado && day(row.created_at) >= addDays(today, -30));
  return section('Pedidos de la tienda web (30 días)', [
    `Pedidos: ${recent.length}. Sin factura: ${recent.filter((row) => !row.factura_at).length}. Sin remito: ${recent.filter((row) => !row.remito_at).length}.`,
  ]);
}

/** Lo que anotó el equipo (contactos de la Cola del día): solo cuántos y con qué resultado. */
export function notesSection(rows = [], { today, byPerson = true } = {}) {
  const recent = rows.filter((row) => day(row.noted_at) >= addDays(today, -14));
  return section('Lo que anotó el equipo (14 días)', [
    `Anotaciones: ${recent.length}.`,
    `Resultados: ${count(recent.filter((row) => row.outcome), (row) => row.outcome).slice(0, 8).map(([o, n]) => `${clip(o, 40)} ${n}`).join(', ') || 'sin resultados marcados'}.`,
    // El coach no ve quién anotó cuánto (habla de prácticas, no de personas).
    byPerson ? `Por persona: ${count(recent, (row) => String(row.author_name || row.author_email || '?').split(/[ @]/)[0]).slice(0, 8).map(([who, n]) => `${who} ${n}`).join(', ') || '—'}.` : '',
  ]);
}

export function recibosSection(pagos = [], cheques = [], { today } = {}) {
  const pending = pagos.filter((row) => !/confirm|descart/i.test(String(row.estado || '')));
  const cartera = cheques.filter((row) => row.estado === 'en_cartera');
  const soon = cartera.filter((row) => row.fecha_pago && day(row.fecha_pago) <= addDays(today, 15));
  return section('Cobros (comprobantes de pago y cheques)', [
    `Comprobantes de pago por revisar: ${pending.length}.`,
    `Cheques en cartera: ${cartera.length}; vencen en 15 días o antes: ${soon.length}.`,
  ]);
}

/** RRHH: SOLO conteos por sector, sin nombres. */
export function rrhhSection(legajos = [], vacaciones = [], { today } = {}) {
  const active = legajos.filter((row) => row.estado === 'activo');
  const sectorOf = new Map(legajos.map((row) => [row.id, row.sector || 'sin sector']));
  const pending = vacaciones.filter((row) => /pend|pedid/i.test(String(row.estado || '')));
  const approved = vacaciones.filter((row) => /aprob/i.test(String(row.estado || '')));
  const onLeave = approved.filter((row) => day(row.desde) <= today && day(row.hasta) >= today);
  const next30 = approved.filter((row) => day(row.desde) > today && day(row.desde) <= addDays(today, 30));
  const bajas = legajos.filter((row) => row.estado === 'baja' && row.baja_fecha && day(row.baja_fecha) >= addDays(today, -90));
  return section('RRHH (solo conteos)', [
    `Personas activas: ${active.length} (${count(active, (row) => row.sector || 'sin sector').map(([s, n]) => `${s} ${n}`).join(', ')}).`,
    `Pedidos de vacaciones por aprobar: ${pending.length}.`,
    `De vacaciones hoy: ${onLeave.length} (${count(onLeave, (row) => sectorOf.get(row.legajo_id) || 'sin sector').map(([s, n]) => `${s} ${n}`).join(', ') || '—'}).`,
    `Salen de vacaciones en los próximos 30 días: ${next30.length} (${count(next30, (row) => sectorOf.get(row.legajo_id) || 'sin sector').map(([s, n]) => `${s} ${n}`).join(', ') || '—'}).`,
    `Bajas en los últimos 90 días: ${bajas.length}.`,
  ]);
}

/** Cómo está la Mesa: propuestas sin resolver por agente y lo más viejo (para el CEO y el coach). */
export function deskSection(items = [], { today } = {}) {
  const pending = items.filter((row) => row.estado === 'pendiente' && (row.tipo === 'propuesta' || row.tipo === 'pregunta') && row.agente !== 'rrhh');
  const oldest = pending.reduce((min, row) => (!min || String(row.creado) < min ? String(row.creado) : min), '');
  return section('Mesa de agentes', [
    `Sin resolver: ${pending.length} (${count(pending, (row) => AGENT_BY_ID[row.agente]?.name || row.agente).map(([a, n]) => `${a} ${n}`).join(', ') || 'nada'}).`,
    oldest ? `La más vieja espera hace ${Math.max(0, daysBetween(oldest, today))} días.` : '',
  ]);
}

/** Lo que el control de cierre de mes (sin IA, agente 'tesorero' = Administración y finanzas) dejó pendiente. */
export function closeSection(items = []) {
  const mine = items.filter((row) => row.agente === 'tesorero' && row.tipo === 'propuesta' && row.estado === 'pendiente');
  const last = items.filter((row) => row.agente === 'tesorero' && row.tipo === 'hecho' && row.grupo !== 'arena').sort((a, b) => String(b.creado).localeCompare(String(a.creado)))[0];
  return section('Control de cierre de mes (automático, sin IA)', [
    last ? `Última revisión: ${clip(last.titulo, 200)}` : 'Todavía no corrió.',
    `Avisos pendientes: ${mine.length} (${count(mine, (row) => row.grupo || 'otros').map(([g, n]) => `${g} ${n}`).join(', ') || 'ninguno'}).`,
  ]);
}

export function countSection(title, pairs = []) {
  return section(title, pairs.filter(([, n]) => n !== null && n !== undefined).map(([label, n]) => `${label}: ${n}`));
}

// --- Producción (07/12, Felipe: «experto en producción como si fuera Henry Ford») ---

/** Dosificado de la app de conteo (otra base): kits armados en 30 días por SKU y por depósito. Solo cantidades. */
export function dosificadoSection(planillas = [], lineas = [], { today } = {}) {
  const since = addDays(today, -30);
  const isoOf = (fecha) => { const text = String(fecha || ''); const m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : text.slice(0, 10); };
  const recent = new Map(planillas.filter((row) => isoOf(row.fecha) >= since && isoOf(row.fecha) <= today).map((row) => [String(row.id), row]));
  const mine = lineas.filter((row) => recent.has(String(row.planilla_id)));
  const bySku = new Map();
  for (const row of mine) bySku.set(String(row.sku || '?').toUpperCase(), (bySku.get(String(row.sku || '?').toUpperCase()) || 0) + (Number(row.cantidad) || 0));
  const total = [...bySku.values()].reduce((sum, n) => sum + n, 0);
  return section('Dosificado (app de conteo, 30 días)', [
    `Planillas: ${recent.size}; kits armados: ${Math.round(total)} (${count([...recent.values()], (row) => row.deposito || 'sin depósito').map(([d, n]) => `${d} ${n} planillas`).join(', ') || '—'}).`,
    ...[...bySku.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([sku, n]) => `- ${sku}: ${Math.round(n)} kits`),
  ]);
}

/** Venta de kits y productos dosificados (contabilium_ventas_por_codigo): último mes contra el promedio de 3 meses. */
export function kitsSection(ventas = [], config = []) {
  const dosif = new Set(config.filter((row) => row?.dosificado || row?.es_tambor).map((row) => String(row.sku || '').toUpperCase()));
  const kits = ventas.filter((row) => dosif.has(String(row.codigo || '').toUpperCase()) || /^KT-/i.test(String(row.codigo || '')))
    .map((row) => ({ codigo: row.codigo, nombre: row.nombre, mes: Number(row.unidades_1m) || 0, prom: (Number(row.unidades_3m) || 0) / 3 }))
    .filter((row) => row.mes || row.prom).sort((a, b) => b.mes - a.mes);
  return section('Kits y productos dosificados vendidos (unidades)', [
    `Con ventas: ${kits.length}. Suben fuerte (último mes 1,5× el promedio de 3 meses): ${kits.filter((row) => row.prom && row.mes >= 1.5 * row.prom).length}.`,
    ...kits.slice(0, 10).map((row) => `- ${row.codigo} ${clip(row.nombre, 40)}: ${row.mes} el último mes (promedio ${Math.round(row.prom)})`),
  ]);
}

// El proceso de carrozados (Imperpur: planchas de poliuretano para cajas) lo explica Felipe más adelante (07/12).
export const CARROZADOS_PENDIENTE = 'Proceso de CARROZADOS (Imperpur: planchas de poliuretano para cajas): todavía NO está descripto. Felipe lo va a explicar; hasta entonces no supongas cómo es: preguntá.';
export const carrozadosSection = () => section('Carrozados (Imperpur)', [CARROZADOS_PENDIENTE]);

/** Actualizaciones automáticas (crm_system_status integration:*): las que fallaron, se cortaron o no corren hace 26 h. */
export function integrationsSection(rows = [], { now = Date.now() } = {}) {
  const parsed = rows.map((row) => ({ name: String(row.key || '').replace(/^integration:/, ''), ok: row.ok !== false, running: Boolean(row.detail?.running), at: Date.parse(row.last_run_at || '') || 0, problems: row.detail?.problems }));
  const bad = parsed.filter((row) => !row.ok || row.running || !row.at || now - row.at > 26 * 3600000);
  return section('Actualizaciones automáticas (Conexiones)', [
    `Revisadas: ${parsed.length}. Con problema: ${bad.length}.`,
    ...bad.slice(0, 10).map((row) => `- ${row.name}: ${!row.ok ? 'falló' : row.running ? 'quedó corriendo (se cortó)' : 'no corre hace más de 26 h'}${Array.isArray(row.problems) && row.problems.length ? ` (${clip(row.problems.join('; '), 100)})` : ''}`),
  ]);
}

// Qué secciones ve cada área (las lee lib/mesa-chica.mjs y arma el texto con estas funciones).
// 5/12: el CEO ve todo el negocio; Administración y finanzas (tesorero) suma lo que veía Administración; el coach ve
// cómo fluye el trabajo (mesa, alertas, entregas, contactos) pero sin quién anotó cuánto.
export const AREA_SECTIONS = {
  lider: ['desk', 'alerts', 'entregas', 'sales', 'debt', 'orders', 'close', 'calidad'],
  // 05/12: + Salud del cliente (foto diaria compacta, crm_system_status 'salud-clientes').
  ventas: ['sales', 'dormant', 'riesgo-ventas', 'notes', 'mostrador', 'alerts-ml'],
  cobranzas: ['debt', 'riesgo-cobranzas', 'recibos', 'sales'],
  compras: ['orders', 'alerts-stock', 'entregas'],
  // 07/12: + Genio CM (contenido por cuenta, temporada, Notion), tendencias y preguntas de Mercado Libre.
  marketing: ['alerts-canales', 'ml-counts', 'shopify', 'contenido', 'tendencias', 'ml-preguntas'],
  // 05/12: + controles del agente contador; 07/12: + calidad de datos.
  // 07/12: + plata sin usar y mercado (especialistas Inversiones y Mercado y coyuntura).
  tesorero: ['close', 'controles', 'debt', 'recibos', 'sales', 'shopify', 'calidad', 'inversiones'],
  rrhh: ['rrhh'],
  coach: ['desk', 'alerts', 'entregas', 'team-notes'],
  // 07/12: Producción (dosificado, kits, stock, entregas, órdenes) y Sistemas y procesos (conexiones, calidad, mesa).
  produccion: ['carrozados', 'dosificado', 'kits', 'stock-neg', 'entregas', 'alerts-stock', 'orders'],
  sistemas: ['integraciones', 'calidad', 'desk', 'alerts'],
  // 07/12: Imaginación e ideas (src/mesa-ideas.mjs): matriz de Automatizaciones, lo que propone la mesa y Sistemas,
  // alertas, tendencias y preguntas de ML, y el gusto de Felipe (lo aprobado y descartado).
  ideas: ['automatizaciones', 'mesa-ideas', 'gusto', 'alerts', 'tendencias', 'ml-preguntas'],
};
