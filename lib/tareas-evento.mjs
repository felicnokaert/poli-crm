// 11/12 (Felipe: «que la app arme sola las tareas de cada persona a partir de lo que pasa, y las cierre sola cuando se hace»).
// Tres eventos, sin IA y sin costo:
//   1. Presupuesto ENVIADO → «Seguimiento del presupuesto N° … a <cliente>» para su dueño, a 2 días hábiles. Se cierra cuando
//      el presupuesto deja de estar enviado (aceptado, rechazado, facturado…).
//   2. Orden de compra pedida o en camino CON fecha de llegada → «Cargar la factura de compra de <proveedor>» para quien la armó,
//      con vencimiento la fecha de llegada. Se cierra cuando la orden tiene número de factura.
//   3. Pedido de MAS TIN FACTURADO sin remito → «Armar el remito de MAS TIN del pedido N° …» para quien cargó el pedido (o la
//      casilla configurada). Se cierra cuando el remito existe.
// Viene APAGADO (crm_system_status 'tareas-por-evento'.detail.enabled). Corre dentro del cron de alertas (cada hora).
// Las tareas entran con append_workspace_task (no duplica por externalId). Cerrarlas pide close_workspace_task
// (migración 20261211_tareas_por_evento.sql); sin ella, se crean igual y el cierre queda pendiente (se avisa).
import { buildIntakeTask, insertIntakeTaskAtomically } from './tasks-intake.mjs';
import { serviceHeaders } from './corporate-auth.mjs';
import { userIdByEmail } from './stock-conciliar.mjs';

export const KEY = 'tareas-por-evento';
const ORIGEN = 'Tareas automáticas';

export function sumarHabiles(iso, dias) {
  const d = new Date(`${String(iso).slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  let quedan = dias;
  while (quedan > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const dia = d.getUTCDay();
    if (dia !== 0 && dia !== 6) quedan -= 1;
  }
  return d.toISOString().slice(0, 10);
}

export function cleanConfig(detail = {}) {
  const abiertas = detail.abiertas && typeof detail.abiertas === 'object' ? detail.abiertas : {};
  return {
    enabled: detail.enabled === true,
    eventos: { presupuesto: detail.eventos?.presupuesto !== false, compra: detail.eventos?.compra !== false, mastin: detail.eventos?.mastin !== false },
    mastinPara: /^[^@\s]+@grupopoliplast\.com\.ar$/i.test(detail.mastinPara || '') ? String(detail.mastinPara).toLowerCase() : '',
    abiertas,
    lastRun: detail.lastRun || null,
    by: detail.by || '',
    at: detail.at || '',
  };
}

const corto = (texto, n = 40) => { const t = String(texto || '').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// Lógica pura: qué tareas tienen que existir hoy (abrir) y cuáles de las que creamos ya se pueden cerrar.
export function planTareas({ quotes = [], orders = [], mastin = [], remitos = [], config, mastinUserId = '', today }) {
  const abrir = [];
  if (config.eventos.presupuesto) {
    for (const q of quotes) {
      if (q.status !== 'enviada' || !q.owner_id) continue;
      const desde = q.issued_at || q.updated_at || q.created_at || today;
      abrir.push({ userId: q.owner_id, externalId: `evento-presupuesto-${q.id}`, title: `Seguimiento del presupuesto${q.quote_number ? ` N° ${q.quote_number}` : ''} a ${corto(q.client_name) || 'el cliente'}`,
        description: 'Se envió el presupuesto: preguntá si lo recibió y si tiene dudas. Se cierra sola cuando el presupuesto pasa a aceptado, rechazado o facturado.', dueDate: sumarHabiles(desde, 2), priority: 'Media' });
    }
  }
  if (config.eventos.compra) {
    for (const o of orders) {
      if (o.is_test || !o.created_by || !o.eta || String(o.invoice_ref || '').trim()) continue;
      if (!['pedida', 'en_camino', 'recibida_parcial', 'recibida'].includes(o.status)) continue;
      abrir.push({ userId: o.created_by, externalId: `evento-compra-${o.id}`, title: `Cargar la factura de compra de ${corto(o.supplier) || 'el proveedor'}${o.number ? ` (orden ${o.number})` : ''}`,
        description: 'Cuando llegue la mercadería, cargá la factura del proveedor en la orden (Compras → la orden → Comparar con la factura). Se cierra sola cuando la orden tiene el número de factura.', dueDate: String(o.eta).slice(0, 10), priority: 'Media' });
    }
  }
  if (config.eventos.mastin) {
    const conRemito = new Set(remitos.map((r) => r.pedido_id).filter(Boolean));
    for (const p of mastin) {
      if (p.estado !== 'facturado' || conRemito.has(p.id)) continue;
      const userId = mastinUserId || p.created_by;
      if (!userId) continue;
      abrir.push({ userId, externalId: `evento-mastin-${p.id}`, title: `Armar el remito de MAS TIN del pedido N° ${p.numero} (${corto(p.cliente_nombre, 30) || 'cliente'})`,
        description: `Ya está facturado${p.factura_numero ? ` (${p.factura_numero})` : ''}. Armá el remito en Entregas → MAS TIN. Se cierra sola cuando el remito existe.`, dueDate: today, priority: 'Alta' });
    }
  }
  const vivas = new Set(abrir.map((t) => t.externalId));
  const cerrar = Object.entries(config.abiertas || {}).filter(([externalId]) => !vivas.has(externalId)).map(([externalId, userId]) => ({ externalId, userId }));
  return { abrir, cerrar };
}

function rest(environment, http) {
  const base = `${environment.SUPABASE_URL}/rest/v1`;
  return {
    async select(path) {
      const res = await http(`${base}/${path}`, { headers: serviceHeaders(environment) });
      if (!res.ok) return [];
      return res.json();
    },
    async rpc(name, args) {
      const res = await http(`${base}/rpc/${name}`, { method: 'POST', headers: serviceHeaders(environment, { 'Content-Type': 'application/json' }), body: JSON.stringify(args) });
      return { ok: res.ok, status: res.status, body: await res.json().catch(() => null) };
    },
    async upsert(row) {
      await http(`${base}/crm_system_status?on_conflict=key`, { method: 'POST', headers: serviceHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify(row) });
    },
  };
}

export async function readConfig(store) {
  const [row] = await store.select(`crm_system_status?select=detail&key=eq.${KEY}&limit=1`);
  return cleanConfig(row?.detail || {});
}


export async function runTareasEvento({ environment = process.env, http = fetch, now = Date.now(), force = false } = {}) {
  const store = rest(environment, http);
  const config = await readConfig(store);
  if (!config.enabled && !force) return { ok: true, skipped: 'apagado' };
  const today = new Date(now - 3 * 3600000).toISOString().slice(0, 10);
  const desde = new Date(now - 120 * 86400000).toISOString();
  const [quotes, orders, mastin, remitos, mastinUserId] = await Promise.all([
    store.select(`sales_quotes?select=id,quote_number,owner_id,client_name,status,issued_at,updated_at,created_at&status=eq.enviada&created_at=gte.${encodeURIComponent(desde)}&limit=500`),
    store.select('purchase_orders?select=id,number,supplier,status,eta,invoice_ref,created_by,is_test&status=in.(pedida,en_camino,recibida_parcial,recibida)&limit=500'),
    store.select(`mastin_pedidos?select=id,numero,cliente_nombre,estado,factura_numero,created_by&estado=eq.facturado&factura_at=gte.${encodeURIComponent(desde)}&limit=300`),
    store.select(`mastin_remitos?select=pedido_id&pedido_id=not.is.null&created_at=gte.${encodeURIComponent(desde)}&limit=1000`),
    config.mastinPara ? userIdByEmail(environment, http, config.mastinPara).catch(() => '') : '',
  ]);
  const { abrir, cerrar } = planTareas({ quotes, orders, mastin, remitos, config, mastinUserId, today });
  const abiertas = { ...config.abiertas };
  let creadas = 0; let cerradas = 0; let sinCierre = false; const errores = [];
  for (const t of abrir) {
    if (abiertas[t.externalId]) continue;
    try {
      const task = buildIntakeTask({ externalId: t.externalId, origin: ORIGEN, title: t.title, description: t.description, dueDate: t.dueDate, priority: t.priority, category: 'Tarea automática' }, new Date(now).toISOString());
      const { wasNew } = await insertIntakeTaskAtomically(environment, t.userId, task, http);
      abiertas[t.externalId] = t.userId;
      if (wasNew) creadas += 1;
    } catch (error) { errores.push(String(error?.message || error).slice(0, 120)); }
  }
  for (const c of cerrar) {
    const res = await store.rpc('close_workspace_task', { p_workspace_key: c.userId, p_external_id: c.externalId });
    if (res.status === 404) { sinCierre = true; break; }
    if (res.ok) { delete abiertas[c.externalId]; if (res.body === true) cerradas += 1; }
  }
  const lastRun = { at: new Date(now).toISOString(), creadas, cerradas, abiertas: Object.keys(abiertas).length, sinCierre, errores: errores.slice(0, 3) };
  await store.upsert({ key: KEY, ok: !errores.length, last_run_at: new Date(now).toISOString(), detail: { ...config, abiertas, lastRun } });
  return { ok: !errores.length, ...lastRun };
}

// Configuración → Datos → Conexiones → «Tareas automáticas» (solo administradores).
export async function tareasEventoAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin } = {}) {
  const user = await authenticate(request, environment, http);
  if (!user) return { status: 401, body: { error: 'Iniciá sesión.' } };
  if (!isAdmin(user.email)) return { status: 403, body: { error: 'Solo administradores.' } };
  const store = rest(environment, http);
  const op = request.body?.op || 'status';
  const config = await readConfig(store);
  if (op === 'status') return { status: 200, body: { ok: true, config: { ...config, abiertas: Object.keys(config.abiertas).length } } };
  if (op === 'set') {
    const body = request.body || {};
    const next = cleanConfig({ ...config, enabled: body.enabled === true, eventos: body.eventos || config.eventos, mastinPara: body.mastinPara ?? config.mastinPara, by: user.email, at: new Date().toISOString() });
    await store.upsert({ key: KEY, ok: true, last_run_at: new Date().toISOString(), detail: next });
    return { status: 200, body: { ok: true, config: { ...next, abiertas: Object.keys(next.abiertas).length } } };
  }
  if (op === 'run') return { status: 200, body: await runTareasEvento({ environment, http, force: true }) };
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
