// Cobros → Diagnóstico (03/12, portado de /diagnostico de PoliRecibos): consulta Contabilium EN VIVO (solo lectura) por un
// cliente y devuelve sus comprobantes recientes. La pantalla marca cuáles ya están en la copia de Cobros
// (recibos.comprobantes_cache) y en la del CRM: sirve para saber si algo que falta no existe en Contabilium o solo no se copió.
import { contabiliumSession } from './contabilium.mjs';

// Las empresas de Cobros (recibos.unidades_negocio.codigo) → las claves de Contabilium de la app (CONTABILIUM_<X>_*).
// BENOSILIO = David Alejandro Benosilio (en la app se llama FOAMFACTORY); FOAMFACTORY de Cobros = Foam Factory Latam (COMARG).
export const EMPRESA_CLAVES = { POLIPLAST: 'POLIPLAST', POLIOCHO: 'POLIOCHO', BENOSILIO: 'FOAMFACTORY', FOAMFACTORY: 'COMARG' };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PAGES = 12;
const MAX_WINDOW = 92;

const numero = (value) => {
  if (value == null || value === '') return null;
  const t = typeof value === 'string' && value.includes(',') ? value.replace(/\./g, '').replace(',', '.') : value;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
const sumar = (f, n) => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export function comprobanteDiag(x) {
  return {
    id: String(x?.Id ?? x?.ID ?? ''), tipo: x?.TipoFc || '', numero: x?.Numero || '', fecha: String(x?.FechaEmision || '').slice(0, 10),
    total: numero(x?.ImporteTotalNeto ?? x?.Total), saldo: numero(x?.Saldo), cliente_id: x?.IdCliente == null ? null : String(x.IdCliente),
  };
}

export async function diagnosticoContabilium(request, environment = process.env, http = fetch, { now = Date.now } = {}) {
  const empresa = String(request.body?.empresa || '').toUpperCase();
  const clave = EMPRESA_CLAVES[empresa];
  if (!clave) return { status: 400, body: { error: 'Elegí una empresa que emite recibos.' } };
  const q = String(request.body?.q || '').trim().slice(0, 80);
  if (q.length < 3) return { status: 400, body: { error: 'Escribí al menos 3 letras del cliente o su CUIT.' } };
  const hoy = new Date(now() - 3 * 3600000).toISOString().slice(0, 10);
  let desde = DATE.test(request.body?.desde || '') ? request.body.desde : sumar(hoy, -45);
  if (desde < sumar(hoy, -MAX_WINDOW)) desde = sumar(hoy, -MAX_WINDOW);
  const deadline = now() + 40000;
  try {
    const cb = await contabiliumSession(clave, environment, http);
    const digitos = q.replace(/\D/g, '');
    const filtro = encodeURIComponent(digitos.length >= 7 ? digitos : q);
    const r = await cb.get(`/api/clientes/search?filtro=${filtro}&page=1&pageSize=5`);
    const clientes = (r?.Items || []).map((c) => ({ id: String(c.Id), razon_social: c.RazonSocial || c.NombreFantasia || '', cuit: c.NroDoc || '' }));
    if (!clientes.length) return { status: 200, body: { ok: true, empresa, desde, clientes: [], comprobantes: [], total: 0 } };
    const ids = new Set(clientes.map((c) => c.id));
    const comprobantes = [];
    let total = 0;
    let cortado = false;
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      if (now() > deadline) { cortado = true; break; }
      const body = await cb.get(`/api/comprobantes/search?fechaDesde=${desde}&fechaHasta=${hoy}&page=${page}&pageSize=50`);
      const items = body?.Items || [];
      total += items.length;
      for (const x of items) if (ids.has(String(x?.IdCliente))) comprobantes.push(comprobanteDiag(x));
      if (items.length < 50) break;
      if (page === MAX_PAGES) cortado = true;
    }
    comprobantes.sort((a, b) => b.fecha.localeCompare(a.fecha));
    return { status: 200, body: { ok: true, empresa, desde, clientes, comprobantes, total, cortado } };
  } catch (error) {
    return { status: 502, body: { error: `No pude consultar Contabilium: ${String(error?.message || error).slice(0, 200)}` } };
  }
}
