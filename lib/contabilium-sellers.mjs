// Vendedores de Contabilium (1/12, pedido de Felipe y del chat de Gerencia): cada comprobante trae raw.IDVendedor, un ID
// numérico de usuario de Contabilium. Acá se prueba (solo lectura) si la API da el nombre de cada usuario y, si no,
// un administrador carga los nombres a mano. Se guarda en crm_system_status key contabilium-vendedores:
// { names: { '34829': 'Brenda', … }, probe: [{ company, path, status, found }], at }.
export const SELLERS_KEY = 'contabilium-vendedores';
const API = 'https://rest.contabilium.com';
const PATHS = ['/api/usuarios', '/api/usuarios/search?page=1&pageSize=50', '/api/vendedores', '/api/vendedores/search?page=1&pageSize=50'];

// De una respuesta cualquiera (lista o {Items}), pares id → nombre.
export function namesFromBody(body) {
  const list = Array.isArray(body) ? body : Array.isArray(body?.Items) ? body.Items : Array.isArray(body?.items) ? body.items : [];
  const out = {};
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const id = row.Id ?? row.ID ?? row.id ?? row.IdUsuario ?? row.IDUsuario ?? row.IDVendedor;
    const name = [row.Nombre ?? row.nombre ?? row.Name, row.Apellido ?? row.apellido].filter(Boolean).join(' ').trim() || row.Email || row.email || '';
    if (id != null && name) out[String(id)] = String(name).slice(0, 80);
  }
  return out;
}

export async function probeSellers({ companies, credentialsOf, token, http, store, now = Date.now }) {
  const probe = [];
  const names = {};
  for (const company of companies) {
    const credentials = credentialsOf(company.key);
    if (!credentials) continue;
    let accessToken;
    try { accessToken = await token(credentials, http); } catch (error) { probe.push({ company: company.key, path: '/token', status: 0, found: 0, error: String(error?.message || error).slice(0, 120) }); continue; }
    for (const path of PATHS) {
      try {
        const response = await http(`${API}${path}`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' } });
        const body = response.ok ? await response.json().catch(() => null) : null;
        const found = namesFromBody(body);
        Object.assign(names, found);
        probe.push({ company: company.key, path, status: response.status, found: Object.keys(found).length });
        if (Object.keys(found).length) break;
      } catch (error) { probe.push({ company: company.key, path, status: 0, found: 0, error: String(error?.message || error).slice(0, 120) }); }
    }
  }
  const previous = (await store.select(`crm_system_status?select=detail&key=eq.${SELLERS_KEY}`).catch(() => []))?.[0]?.detail || {};
  // Lo cargado a mano manda sobre lo que trae la API.
  const merged = { ...names, ...(previous.manual || {}) };
  const at = new Date(now()).toISOString();
  await store.upsert('crm_system_status', [{ key: SELLERS_KEY, ok: true, last_run_at: at, detail: { ...previous, names: merged, fromApi: names, probe, at } }]);
  return { names: merged, probe };
}

// Un administrador pone (o borra, con nombre vacío) el nombre de un ID.
export async function setSellerName({ id, name, store, now = Date.now }) {
  const key = String(id || '').replace(/\D/g, '');
  if (!key) throw new Error('Falta el número de vendedor.');
  const previous = (await store.select(`crm_system_status?select=detail&key=eq.${SELLERS_KEY}`).catch(() => []))?.[0]?.detail || {};
  const manual = { ...(previous.manual || {}) };
  const clean = String(name || '').trim().slice(0, 80);
  if (clean) manual[key] = clean; else delete manual[key];
  const names = { ...(previous.fromApi || {}), ...manual };
  const at = new Date(now()).toISOString();
  await store.upsert('crm_system_status', [{ key: SELLERS_KEY, ok: true, last_run_at: at, detail: { ...previous, manual, names, at } }]);
  return { names };
}
