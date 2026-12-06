// Mesa de agentes (3/12, Felipe): el servidor hace el trabajo de los agentes que corren solos y deja lo que encontró en
// agent_items para que una persona lo apruebe o lo descarte. Primer agente que trabaja solo: Tesorero + Contador, que
// corre el control de cierre de mes (src/close-checks.mjs) sobre contabilium_comprobantes. Sin IA y sin costo.
// NUNCA corrige nada en Contabilium: solo lee y avisa con el número de comprobante.
import { db } from './mercadolibre.mjs';
import { sameKeys } from './rest-rows.mjs';
import { arToday } from '../src/ar-date.mjs';
import { closeReview, closeVerdict, monthsToReview } from '../src/close-checks.mjs';

const MISSING = 'Falta aplicar la migración de la Mesa de agentes (supabase/migrations/20261203_mesa_agentes.sql).';
const COLUMNS = 'company,id,tipo,numero,fecha,cliente,total,neto,saldo';

function monthRange(month) {
  const [year, mm] = month.split('-').map(Number);
  const next = mm === 12 ? `${year + 1}-01` : `${year}-${String(mm + 1).padStart(2, '0')}`;
  return { from: `${month}-01`, to: `${next}-01` };
}

async function readComprobantes(store, months) {
  const rows = [];
  for (const month of months) {
    const { from, to } = monthRange(month);
    for (let offset = 0; offset < 20000; offset += 1000) {
      const page = await store.select(`contabilium_comprobantes?select=${COLUMNS}&fecha=gte.${from}&fecha=lt.${to}&order=fecha.asc,id.asc&limit=1000&offset=${offset}`);
      rows.push(...page);
      if (page.length < 1000) break;
    }
  }
  return rows;
}

// Productos de las facturas al 10,5 % (para que administración confirme con la lista a la vista).
async function attachProducts(store, rows, review) {
  const ids = review.findings.filter((finding) => finding.check === 'factura-105').map((finding) => rows.find((row) => row.company === finding.datos.company && row.numero === finding.datos.numero && row.tipo === finding.datos.tipo)?.id).filter(Boolean);
  if (!ids.length) return rows;
  const items = await store.select(`contabilium_items?select=company,comprobante_id,codigo,nombre&comprobante_id=in.(${ids.map((id) => `"${String(id).replace(/"/g, '')}"`).join(',')})&limit=500`).catch(() => []);
  return rows.map((row) => {
    const mine = items.filter((item) => item.company === row.company && String(item.comprobante_id) === String(row.id));
    return mine.length ? { ...row, products: mine.map((item) => `${item.codigo || ''} ${String(item.nombre || '').slice(0, 40)}`.trim()) } : row;
  });
}

export async function tesoreroRun(environment = process.env, http = fetch, { store = db(environment, http), now = Date.now() } = {}) {
  const today = arToday(now);
  let profile;
  try {
    profile = await store.select('agent_profiles?select=activo&agente=eq.tesorero');
  } catch {
    return { ok: false, error: MISSING };
  }
  if (profile?.[0] && profile[0].activo === false) return { ok: true, skipped: 'El Tesorero está apagado en la Mesa de agentes.' };
  const months = monthsToReview(today);
  let rows = await readComprobantes(store, months);
  let review = closeReview(rows);
  rows = await attachProducts(store, rows, review);
  review = closeReview(rows);

  // Lo que ya está en la mesa no se repite (aunque se haya descartado). Lo pendiente que ya no falla = se corrigió.
  const existing = await store.select("agent_items?select=id,clave,estado,datos&agente=eq.tesorero&tipo=eq.propuesta&limit=5000");
  const known = new Set(existing.map((item) => item.clave));
  const current = new Set(review.findings.map((finding) => finding.clave));
  const fresh = review.findings.filter((finding) => !known.has(finding.clave)).map((finding) => ({
    agente: 'tesorero', tipo: 'propuesta', clave: finding.clave, titulo: finding.titulo, detalle: finding.detalle,
    prioridad: finding.prioridad, grupo: finding.grupo, para_quien: 'Administración', datos: { ...finding.datos, check: finding.check },
  }));
  for (let index = 0; index < fresh.length; index += 200) await store.upsert('agent_items?on_conflict=clave', sameKeys(fresh.slice(index, index + 200)));
  const fixed = existing.filter((item) => item.estado === 'pendiente' && !current.has(item.clave) && months.includes(String(item.datos?.fecha || '').slice(0, 7)));
  for (const item of fixed) await store.update('agent_items', `id=eq.${item.id}`, { estado: 'resuelto', resuelto_por: 'tesorero (ya no falla en Contabilium)', resuelto_at: new Date(now).toISOString() });

  const verdict = closeVerdict(review);
  const summary = `Revisé ${review.reviewed} comprobantes (${months.join(' y ')}): ${review.errors} para corregir, ${review.confirm} para confirmar, ${review.info} informativos.`;
  await store.upsert('agent_items?on_conflict=clave', [{
    agente: 'tesorero', tipo: 'hecho', clave: `tesorero:hecho:${today}`, titulo: summary, detalle: verdict, prioridad: 'baja', grupo: 'hecho',
    estado: 'resuelto', datos: { months, reviewed: review.reviewed, byCheck: review.byCheck, nuevos: fresh.length, resueltos: fixed.length }, creado: new Date(now).toISOString(),
  }]);
  return { ok: true, months, reviewed: review.reviewed, errors: review.errors, confirm: review.confirm, info: review.info, nuevos: fresh.length, resueltos: fixed.length, verdict };
}

export async function tesoreroCron(request, environment = process.env, http = fetch) {
  const result = await tesoreroRun(environment, http);
  return { status: 200, body: result };
}

// action 'agents' (solo administradores): op 'run-tesorero' corre el control ahora.
export async function agentsAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  if (!isAdmin(caller.email)) return { status: 403, body: { error: 'Solo administradores.' } };
  if (request.body?.op === 'run-tesorero') {
    const result = await tesoreroRun(environment, http);
    return { status: result.ok ? 200 : 400, body: result };
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
