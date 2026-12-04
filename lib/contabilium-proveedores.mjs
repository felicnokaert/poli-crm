// Compras → Proveedores (4/12): la lista de proveedores de Contabilium de las 4 empresas, SOLO LECTURA
// (GET /api/proveedores/search, ruta confirmada el 30/11 y el 3/12: POLIPLAST 477, FOAMFACTORY 415). La API no da
// saldos ni compras: solo la ficha (razón social, CUIT, ciudad, teléfono, mail). Sirve para completar el CUIT y el
// contacto de cada proveedor de la libreta. Lo pide quien tiene Compras (action 'purchase-read', op 'proveedores').
import { ITEM_COMPANIES, contabiliumToken } from './contabilium-items.mjs';

const API = 'https://rest.contabilium.com';
const PAGE_SIZE = 50;
const MAX_PAGES = 30;
const CALL_MS = 8000;

const listOf = (body) => (Array.isArray(body) ? body : Array.isArray(body?.Items) ? body.Items : Array.isArray(body?.items) ? body.items : []);
const str = (value, max = 120) => String(value ?? '').trim().slice(0, max);

/** Una fila de Contabilium → lo que usa la libreta (nada más). */
export function directoryRow(item = {}, company = '') {
  const name = str(item.RazonSocial || item.NombreFantasia, 160);
  if (!name) return null;
  return {
    company, id: str(item.Id ?? item.ID, 20), name, fantasia: str(item.NombreFantasia, 160),
    cuit: str(item.NroDoc, 20).replace(/[^0-9]/g, ''), ciudad: str(item.Ciudad, 80), provincia: str(item.Provincia, 80),
    telefono: str(item.Telefono, 60), email: str(item.Email, 120),
  };
}

async function getJson(http, url, accessToken) {
  const response = await http(url, { method: 'GET', headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(CALL_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/** Todas las páginas de una empresa (hasta MAX_PAGES o el tiempo). */
export async function companySuppliers(company, environment, http, { deadline = Infinity, now = Date.now } = {}) {
  const token = await contabiliumToken(environment, company, http);
  const rows = [];
  for (let page = 1; page <= MAX_PAGES && now() < deadline; page += 1) {
    const list = listOf(await getJson(http, `${API}/api/proveedores/search?filtro=&page=${page}&pageSize=${PAGE_SIZE}`, token));
    rows.push(...list.map((item) => directoryRow(item, company)).filter(Boolean));
    if (list.length < PAGE_SIZE) return { rows, complete: true };
  }
  return { rows, complete: false };
}

/** Las 4 empresas en paralelo; una que falla no frena a las otras. Une el mismo proveedor (CUIT) entre empresas. */
export async function supplierDirectory(environment = process.env, http = fetch, { now = Date.now, budgetMs = 40000 } = {}) {
  const deadline = now() + budgetMs;
  const results = await Promise.all(ITEM_COMPANIES.map(async (company) => {
    try { return { company, ...(await companySuppliers(company, environment, http, { deadline, now })) }; }
    catch (error) { return { company, rows: [], error: String(error?.message || error).slice(0, 120) }; }
  }));
  const byKey = new Map();
  for (const result of results) {
    for (const row of result.rows) {
      const key = row.cuit || `${row.name.toLowerCase()}`;
      const prev = byKey.get(key);
      byKey.set(key, prev ? { ...prev, companies: [...prev.companies, row.company], telefono: prev.telefono || row.telefono, email: prev.email || row.email } : { ...row, companies: [row.company] });
    }
  }
  return {
    rows: [...byKey.values()],
    errors: results.filter((result) => result.error).map((result) => `${result.company}: ${result.error}`),
    incomplete: results.filter((result) => !result.error && !result.complete).map((result) => result.company),
  };
}
