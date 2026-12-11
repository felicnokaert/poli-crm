// 11/12 (Felipe): dos pedidos sobre Ventas. Lógica pura (sin red).
//
// 1) «En Ventas, que no se puedan ver las de los otros comerciales.» Un solo lugar dice quién ve las ventas de todos
//    (administradores, Gerencia y Jefe de ventas): lo usan Mis ventas, Embudo y Deudores. La base aplica la misma regla
//    (puede_ver_ventas_de_todos, migración 20261209_mis_ventas_propias).
//
// 2) «Ventas POLIOCHO 0003: lo factura todo una persona, por eso sale sin vendedor. Que se pueda asignar el vendedor
//    real a esas ventas.» Ventas → «Ventas 0003»: la lista de lo facturado en el punto de venta 0003 por alguien que no es
//    comercial (Nicolás 18003, Nahuel 27102 o sin vendedor), con una sugerencia (el comercial de la ficha del cliente o,
//    si no tiene, el que más le vendió en 24 meses) y asignar de a una o en lote. La asignación queda en
//    comprobante_vendedor y la base la escribe en contabilium_comprobantes.vendedor: manda sobre el reparto por ficha en
//    todas las cuentas (Mis ventas, Gerencia → Por vendedor, Explorar, comisiones, aviso de deudas, Deudores).

/** Perfiles que ven las ventas, deudores y embudo de TODOS los comerciales. */
export const SALES_SEE_ALL_ROLES = ['admin', 'gerencia', 'jefe_ventas'];
/** Perfiles que asignan el vendedor real de una venta 0003 (la base: puede_asignar_venta). */
export const SALES_ASSIGN_ROLES = ['admin', 'gerencia', 'jefe_ventas', 'administrativo'];

export const canSeeAllSales = (role = '') => SALES_SEE_ALL_ROLES.includes(String(role || ''));
export const canAssignSales = (role = '') => SALES_ASSIGN_ROLES.includes(String(role || ''));

export const ESTADOS = [['sin', 'Sin asignar'], ['asignadas', 'Asignadas'], ['todas', 'Todas']];

const num = (value) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };
const fold = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Filas de ventas_0003_vendedor → filas limpias con `key` única (empresa|id). */
export function normalizeRows(rows = []) {
  return (rows || []).map((row) => ({
    key: `${row.company}|${row.id}`,
    company: String(row.company || ''),
    id: String(row.id || ''),
    numero: String(row.numero || ''),
    fecha: String(row.fecha || '').slice(0, 10),
    tipo: String(row.tipo || ''),
    cliente: String(row.cliente || '').trim() || 'Sin nombre',
    clienteKey: String(row.cliente_key || ''),
    usd: num(row.usd),
    original: String(row.original || '0'),
    vendedor: String(row.vendedor || ''),
    asignado: Boolean(row.asignado),
    origen: String(row.origen || ''),
    asignadoPor: String(row.asignado_por || ''),
    asignadoAt: row.asignado_at || null,
    sugerido: String(row.sugerido || ''),
    sugeridoPor: String(row.sugerido_por || ''),
  }));
}

/** Comerciales a los que se puede asignar: los que tienen mail en Datos → Contabilium → Vendedores. */
export function sellerChoices({ names = {}, emails = {} } = {}) {
  return Object.entries(emails || {})
    .filter(([id, mail]) => /^\d+$/.test(String(id)) && String(mail || '').trim())
    .map(([id, mail]) => ({ id: String(id), name: String(names?.[id] || '').trim() || String(mail).split('@')[0] }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

/** Nombre de un número de vendedor; «Sin vendedor» si es 0 o vacío. */
export function sellerName(id = '', names = {}) {
  const key = String(id || '').trim();
  if (!key || key === '0' || key === 'sin-vendedor') return 'Sin vendedor';
  return String(names?.[key] || '').trim() || `Vendedor ${key}`;
}

/** Filtra por estado (sin | asignadas | todas) y texto (cliente o número). */
export function filterRows(rows = [], { estado = 'sin', texto = '' } = {}) {
  const q = fold(texto);
  return rows.filter((row) => {
    if (estado === 'sin' && row.asignado) return false;
    if (estado === 'asignadas' && !row.asignado) return false;
    if (q && !fold(`${row.cliente} ${row.numero}`).includes(q)) return false;
    return true;
  });
}

/** Totales para la línea de arriba. */
export function summarize(rows = []) {
  const out = { count: rows.length, usd: 0, sinAsignar: 0, sinAsignarUsd: 0, asignadas: 0, conSugerencia: 0 };
  for (const row of rows) {
    out.usd += row.usd;
    if (row.asignado) out.asignadas += 1;
    else { out.sinAsignar += 1; out.sinAsignarUsd += row.usd; if (row.sugerido) out.conSugerencia += 1; }
  }
  out.usd = Math.round(out.usd * 100) / 100;
  out.sinAsignarUsd = Math.round(out.sinAsignarUsd * 100) / 100;
  return out;
}

/** «ficha» | «historial» → texto corto de por qué se sugiere. */
export const suggestionReason = (por = '') => (por === 'ficha' ? 'es el de la ficha del cliente' : por === 'historial' ? 'es el que más le vendió en 24 meses' : '');

/** Las seleccionadas que tienen sugerencia, agrupadas por el vendedor sugerido: [{ vendedor, items: [{company,id}] }]. */
export function planBySuggestion(rows = [], selected = new Set()) {
  const groups = new Map();
  for (const row of rows) {
    if (!selected.has(row.key) || !row.sugerido || row.vendedor === row.sugerido) continue;
    if (!groups.has(row.sugerido)) groups.set(row.sugerido, []);
    groups.get(row.sugerido).push({ company: row.company, id: row.id });
  }
  return [...groups.entries()].map(([vendedor, items]) => ({ vendedor, items }));
}

/** Las seleccionadas como pide la base: [{ company, id }]. */
export const itemsOf = (rows = [], selected = new Set()) => rows.filter((row) => selected.has(row.key)).map((row) => ({ company: row.company, id: row.id }));

/** Una nota de crédito suele anular una factura del mismo cliente e importe: se avisa para asignarlas juntas. */
export function pairedCredit(rows = [], row = null) {
  if (!row || !/^NC/i.test(row.tipo)) return null;
  return rows.find((other) => other !== row && !/^NC/i.test(other.tipo) && other.clienteKey === row.clienteKey && Math.abs(other.usd + row.usd) < 0.01) || null;
}
