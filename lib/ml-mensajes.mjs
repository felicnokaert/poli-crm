// «Problemas que llegan por MENSAJES» (02/12, Felipe: «que sea automático y se detecte; la idea NO es que Brenda traiga y
// cargue: son 6 cuentas, lo hace la app»). Caso real: envío 48683186551, el cliente escribió «no es lo que pedí» por la
// post-venta y nunca abrió reclamo. Lee (SOLO LECTURA, sin marcar nada como leído) los mensajes de post-venta de las 6 cuentas:
//   1) las conversaciones con mensajes sin leer (/messages/unread), que es barato;
//   2) y, de a poco, las de los pedidos de los últimos 12 días (rotando: primero las que hace más que no se miran), para
//      encontrar también las que Brenda ya leyó.
// Si el comprador escribe una queja («no es lo que pedí», «me llegó otro», «falta», «vino roto»…) crea el caso en
// ml_reclamos (tipo 'mensaje') con el pedido, el envío, los productos y quién lo preparó. Si ese pedido ya tiene un reclamo
// de ML o un caso cargado, no lo duplica.
import { lineasDelPedido, preparadores } from './ml-reclamos.mjs';

const API = 'https://api.mercadolibre.com';
const ESTADO_KEY = 'ml-mensajes-revisados';
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const digits = (v) => String(v ?? '').replace(/\D/g, '');
const sinTilde = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

async function mlGet(http, path, token) {
  try {
    const r = await http(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
    return { ok: r.ok, status: r.status, body: await r.json().catch(() => null) };
  } catch { return { ok: false, status: 0, body: null }; }
}

// Quejas del comprador → [tipo, texto para el caso]. El orden importa (lo más específico primero).
const QUEJAS = [
  ['roto', /\b(llego|vino|esta|estan|vinieron|llegaron)\s+(rot[oa]s?|danad[oa]s?|abiert[oa]s?|golpead[oa]s?|pinchad[oa]s?|vaci[oa]s?)\b|\bse (salio|derramo|rompio|volco)\b|\bderramad|\brot[oa]s? (el|la|los|las)\b/, 'Llegó roto, abierto o derramado'],
  ['faltante', /\b(falta|faltan|faltaba|faltaban|faltante)\b|\bme (llegaron|vinieron|mandaron) (solo|solamente)\b|\bincomplet[oa]\b|\b(llego|vino) (solo|solamente) (una|uno|\d+)\b/, 'Falta mercadería'],
  ['color', /\b(otro|otra|distinto|distinta|diferente|equivocado|equivocada) (color|talle|tamano|medida|modelo)\b|\b(color|talle|tamano|medida|modelo) (equivocad[oa]|distint[oa]|incorrect[oa])\b|\bpedi (el|la|uno|una) (blanc|negr|roj|azul|verde|gris|amarill)/, 'Otro color, tamaño o modelo'],
  ['otro', /\bno es (lo|el|la) que (pedi|compre|encargue)\b|\bno (era|es) lo que\b|\b(me )?(llego|mandaron|enviaron|vino) (otro|otra|mal|cualquier|algo distinto|equivocad)|\bproducto (equivocado|incorrecto|distinto)\b|\bse equivocaron\b/, 'Le llegó otro producto'],
];
/** Tipo de queja en el texto del comprador, o null. */
export function quejaEn(texto = '') {
  const t = ` ${sinTilde(texto).replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ')} `;
  for (const [tipo, re, motivo] of QUEJAS) if (re.test(t)) return { tipo, motivo };
  return null;
}

/** Los mensajes del comprador (no los nuestros), del más viejo al más nuevo. */
export function mensajesDelComprador(body, sellerId) {
  return list(body?.messages)
    .filter((m) => m?.text && String(m?.from?.user_id || '') !== String(sellerId))
    .sort((a, b) => String(a?.message_date?.created || '').localeCompare(String(b?.message_date?.created || '')));
}

async function pool(items, size, job, deadline) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => { while (queue.length && Date.now() < deadline) await job(queue.shift()); }));
}

async function leerEstado(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${ESTADO_KEY}&limit=1`).catch(() => []);
  const d = rows?.[0]?.detail;
  return d && typeof d === 'object' && d.revisados ? d : { revisados: {} };
}
async function guardarEstado(store, estado) {
  // Se olvida lo de más de 20 días (ya no se mira).
  const limite = new Date(Date.now() - 20 * 86400000).toISOString();
  const revisados = Object.fromEntries(Object.entries(estado.revisados).filter(([, v]) => String(v) >= limite));
  await store.upsert('crm_system_status', [{ key: ESTADO_KEY, ok: true, detail: { revisados }, last_run_at: new Date().toISOString() }]).catch(() => null);
}

/** Revisa los mensajes y crea los casos. porCuenta = cuántas conversaciones «ya leídas» mira por cuenta en esta pasada. */
export async function revisarMensajes({ http, store, tokenFor, accounts, deadline = Date.now() + 45000, dias = 12, porCuenta = 30 }) {
  const estado = await leerEstado(store);
  const yaCasos = await store.select('ml_reclamos?select=order_id,shipment_id&limit=5000').catch(() => []);
  const conCaso = new Set(yaCasos.flatMap((r) => [r.order_id, r.shipment_id]).filter(Boolean).map(String));
  const ahora = new Date().toISOString();
  const desde = new Date(Date.now() - dias * 86400000).toISOString();
  const casos = []; const errores = []; let mirados = 0;
  await Promise.all(accounts.map(async (account) => {
    const label = account.nickname || String(account.seller_id);
    let token;
    try { token = await tokenFor(account); } catch { errores.push(`${label}: sin acceso`); return; }
    // 1) sin leer
    const sinLeer = await mlGet(http, '/messages/unread?role=seller&tag=post_sale', token);
    if (!sinLeer.ok && sinLeer.status === 403) { errores.push(`${label}: ML no deja leer los mensajes (403)`); return; }
    const packs = list(sinLeer.body?.results).map((r) => digits(String(r.resource || '').split('/packs/')[1]?.split('/')[0])).filter(Boolean);
    // 2) rotación de pedidos recientes (los que hace más que no se miran primero)
    const pedidos = [];
    for (let offset = 0; offset < 200 && Date.now() < deadline - 20000; offset += 50) {
      const page = await mlGet(http, `/orders/search?seller=${encodeURIComponent(account.seller_id)}&order.date_created.from=${encodeURIComponent(desde)}&sort=date_desc&limit=50&offset=${offset}`, token);
      if (!page.ok) break;
      const res = list(page.body?.results);
      pedidos.push(...res.map((o) => ({ pack: digits(o.pack_id) || digits(o.id), order: o })));
      if (res.length < 50) break;
    }
    const porPack = new Map(pedidos.map((p) => [p.pack, p.order]));
    const rotar = [...new Set(pedidos.map((p) => p.pack))]
      .filter((p) => !packs.includes(p))
      .sort((a, b) => String(estado.revisados[a] || '').localeCompare(String(estado.revisados[b] || '')))
      .slice(0, porCuenta);
    await pool([...packs, ...rotar], 4, async (pack) => {
      mirados += 1;
      const r = await mlGet(http, `/messages/packs/${pack}/sellers/${account.seller_id}?tag=post_sale&mark_as_read=false`, token);
      estado.revisados[pack] = ahora;
      if (!r.ok) return;
      const delComprador = mensajesDelComprador(r.body, account.seller_id);
      const conQueja = delComprador.find((m) => quejaEn(m.text));
      if (!conQueja) return;
      // el pedido: el de la búsqueda o, si vino de «sin leer», se pide (pack real → /packs/{id})
      let order = porPack.get(pack);
      if (!order?.order_items) {
        const o = await mlGet(http, `/orders/${pack}`, token);
        if (o.ok) order = o.body;
        else {
          const p = await mlGet(http, `/packs/${pack}`, token);
          const oid = digits(list(p.body?.orders)[0]?.id);
          if (oid) { const o2 = await mlGet(http, `/orders/${oid}`, token); if (o2.ok) order = o2.body; }
        }
      }
      if (!order?.id) return;
      const orderId = digits(order.id); const shipmentId = digits(order.shipping?.id);
      if (conCaso.has(orderId) || (shipmentId && conCaso.has(shipmentId))) return;
      // si ML ya tiene reclamo de ese pedido, lo trae la sincronización de reclamos: no se duplica
      const claims = await mlGet(http, `/post-purchase/v1/claims/search?resource=order&resource_id=${orderId}`, token);
      if (list(claims.body?.data).length) return;
      const q = quejaEn(conQueja.text);
      conCaso.add(orderId);
      casos.push({
        claim_id: `msg-${orderId}`,
        cuenta: label, tipo: 'mensaje', etapa: null, estado_ml: null, recurso: 'order',
        order_id: orderId, shipment_id: shipmentId || null,
        motivo_id: null, motivo_codigo: `mensaje_${q.tipo}`,
        motivo_cliente: q.motivo, categoria: 'preparacion',
        resumen: `Mensaje del cliente: ${delComprador.slice(0, 2).map((m) => String(m.text).replace(/\s+/g, ' ').trim()).join(' / ')}`.slice(0, 340),
        lineas: lineasDelPedido(order), cantidad_reclamada: null,
        fecha: conQueja.message_date?.created || ahora, actualizado_ml: null, synced_at: ahora,
      });
    }, deadline);
  }));
  if (casos.length) {
    const quien = await preparadores(http, casos.map((c) => c.shipment_id).filter(Boolean));
    for (const c of casos) {
      const s = c.shipment_id ? quien.get(c.shipment_id) : null;
      Object.assign(c, { preparo: s?.por || null, preparado_at: s?.creado || null, deposito: s?.deposito || null });
      if (s && Array.isArray(s.lineas)) marcarEscaneado(c.lineas, s.lineas);
    }
    await store.upsert('ml_reclamos', casos);
  }
  await guardarEstado(store, estado);
  return { ok: true, mirados, casos: casos.length, errores };
}

/** A cada línea vendida le pone el SKU que se escaneó (para detectar «SKU mal cargado»). */
export function marcarEscaneado(lineas = [], escaneadas = []) {
  for (const [i, l] of lineas.entries()) {
    const e = escaneadas.find((x) => x?.item_id && x.item_id === l.item_id) || escaneadas[i];
    if (e?.sku) l.sku_escaneado = String(e.sku).toUpperCase();
  }
  return lineas;
}
