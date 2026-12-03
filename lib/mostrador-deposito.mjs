// Pedidos de mostrador para el depósito (3/12, Felipe): Braian (Mar del Plata) es usuario de EXPEDICIÓN y no entra al
// CRM; ve los pedidos de mostrador en Entregas (app de conteo) y responde «Todo ok» o «Faltantes» por renglón. Lo usa
// lib/entregas-api.mjs (rutas /api/entregas/mostrador y /api/entregas/mostrador-respuesta, misma clave, operador y
// depósito que el resto de expedición). Las reglas de la respuesta son las MISMAS que las del CRM (src/mostrador.mjs).
import { buildResponse, historyEntry } from '../src/mostrador.mjs';

export const MOSTRADOR_TABLE = 'mostrador_pedidos';
// Sin precios: al depósito le alcanza con qué y cuánto.
export const MOSTRADOR_COLUMNS = 'id,numero,created_at,updated_at,vendedor_nombre,cliente,deposito,estado,linea,lineas,respuesta,nota';
const UUID = /^[0-9a-f-]{36}$/i;
const plain = (text = '') => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export const sameDeposito = (a, b) => plain(a) === plain(b);

/** ¿La base todavía no tiene la tabla? (migración sin aplicar). */
export const tablaFaltante = (error) => /PGRST205|42P01|mostrador_pedidos|\(404\)/.test(String(error?.message || error || ''));

/** Filtro de la lista: lo pendiente del depósito y lo respondido en los últimos 3 días (para ver qué se contestó). */
export function mostradorFilter(deposito, now = Date.now()) {
  const desde = new Date(Number(now) - 3 * 86400000).toISOString();
  const dep = deposito && deposito !== 'Todos' ? `&deposito=eq.${encodeURIComponent(deposito)}` : '';
  return `estado=neq.cancelado${dep}&or=(estado.eq.pendiente,updated_at.gte.${desde})&order=created_at.asc&limit=100`;
}

/** Renglones sin precio para el depósito. */
export function paraDeposito(row = {}) {
  const lineas = Array.isArray(row.lineas) ? row.lineas : [];
  return {
    id: row.id, numero: row.numero, created_at: row.created_at, updated_at: row.updated_at, vendedor: row.vendedor_nombre || '',
    cliente: row.cliente || '', deposito: row.deposito || '', estado: row.estado, linea: row.linea || '', nota: row.nota || '',
    respuesta: row.respuesta || null,
    lineas: lineas.map((line) => ({ key: String(line.key || ''), sku: line.sku || '', name: line.name || '', unit: line.unit || '', quantity: Number(line.quantity) || 0 })),
  };
}

/**
 * Valida la respuesta del depósito y arma el cambio. body: { pedido, kind: 'ok'|'faltantes', lines: [{ key, available }], nota }.
 * Devuelve { patch } o { error, status }.
 */
export function respuestaPatch(row, body = {}, who = {}, now = new Date()) {
  if (!row) return { error: 'Pedido de mostrador inexistente.', status: 404 };
  if (!sameDeposito(row.deposito, who.deposito)) return { error: `Ese pedido es de ${row.deposito}.`, status: 403 };
  if (row.estado !== 'pendiente') return { error: 'Ese pedido ya fue respondido.', status: 400 };
  const kind = body.kind === 'faltantes' ? 'faltantes' : body.kind === 'ok' ? 'ok' : '';
  if (!kind) return { error: 'Respuesta inválida: «ok» o «faltantes».', status: 400 };
  const lineas = Array.isArray(row.lineas) ? row.lineas : [];
  const byKey = {};
  if (kind === 'faltantes') {
    const keys = new Set(lineas.map((line) => String(line.key)));
    for (const item of Array.isArray(body.lines) ? body.lines.slice(0, 200) : []) {
      const key = String(item?.key || '');
      const available = Number(item?.available);
      if (!keys.has(key) || !Number.isFinite(available) || available < 0) return { error: 'Renglón inválido en la respuesta.', status: 400 };
      byKey[key] = available;
    }
  }
  const nota = String(body.nota || '').trim().slice(0, 300);
  const by = who.operador || '';
  const respuesta = { ...buildResponse(lineas, byKey, { by, nota, now }), deposito: who.deposito || row.deposito };
  if (kind === 'faltantes' && respuesta.kind === 'ok' && !nota) return { error: 'Marcá cuánto hay de lo que falta (o respondé «Todo ok»).', status: 400 };
  const what = respuesta.kind === 'ok' ? `Depósito: todo ok (${by})` : `Depósito: faltantes en ${respuesta.lines.length} (${by})`;
  return {
    patch: {
      estado: 'respondido', respuesta, updated_at: now.toISOString(),
      historial: [...(Array.isArray(row.historial) ? row.historial : []), historyEntry(what, `${by} · ${who.deposito || ''}`.trim(), now)],
    },
  };
}

export const validPedidoId = (id) => UUID.test(String(id || ''));
