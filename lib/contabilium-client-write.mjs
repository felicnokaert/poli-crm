// 3/12 (Felipe): «si la app tiene teléfono o mail que Contabilium no tiene, sugerir el traspaso a Contabilium».
// PREPARADO Y APAGADO: solo corre si en Vercel está CONTABILIUM_CLIENT_WRITE=1 (lo prende Felipe cuando lo pruebe).
// Nunca pisa: lee la ficha (GET /api/clientes/{id}), completa SOLO Telefono y/o Email si están vacíos y la manda entera
// con PUT /api/clientes/{id}. La ruta PUT no está confirmada (la API de Contabilium no la documenta para nosotros y no
// se probó ninguna escritura): si Contabilium contesta 404/405, el botón lo dice y no se reintenta.
const API = 'https://rest.contabilium.com';
const TIMEOUT = 12000;

export const writeEnabled = (environment = process.env) => String(environment.CONTABILIUM_CLIENT_WRITE || '') === '1';

const clean = (value) => String(value ?? '').trim();

// Qué cambiaría (puro): solo lo vacío en la ficha y con un valor que mandar.
export function contactPatch(ficha = {}, { telefono = '', email = '' } = {}) {
  const patch = {};
  if (clean(telefono) && !clean(ficha.Telefono)) patch.Telefono = clean(telefono).slice(0, 60);
  if (clean(email) && !clean(ficha.Email) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(email))) patch.Email = clean(email).slice(0, 120);
  return patch;
}

export async function pushClientContact({ company, clienteId, telefono, email, credentials, token, http = fetch }) {
  if (!credentials) return { error: 'Faltan las claves de esa empresa en Vercel.' };
  const accessToken = await token(credentials, http);
  const headers = { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' };
  const read = await http(`${API}/api/clientes/${encodeURIComponent(clienteId)}`, { headers, signal: AbortSignal.timeout(TIMEOUT) });
  if (!read.ok) return { error: `No se pudo leer la ficha en Contabilium (HTTP ${read.status}).` };
  const ficha = await read.json().catch(() => null);
  if (!ficha || typeof ficha !== 'object') return { error: 'Contabilium devolvió una ficha vacía.' };
  const patch = contactPatch(ficha, { telefono, email });
  if (!Object.keys(patch).length) return { ok: true, changed: [], note: 'Contabilium ya tenía esos datos: no se cambió nada.' };
  const write = await http(`${API}/api/clientes/${encodeURIComponent(clienteId)}`, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...ficha, ...patch }),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!write.ok) return { error: `Contabilium no aceptó el cambio (HTTP ${write.status}). No se tocó nada más.` };
  return { ok: true, company, clienteId, changed: Object.keys(patch) };
}
