// Avisos en espera (5/12, Felipe: «sábados, domingos y feriados no sale nada a la gente»). Lo que llega en un día no hábil
// y le avisaría a alguien (pedido nuevo de Shopify, mail de Logística, recibo a un cliente) NO se manda: queda acá y sale
// el próximo día hábil desde las 8 (lib/pending-notices-flush.mjs, cron ?cron=avisos-pendientes 08:00 y, de respaldo,
// el de alertas). Sin tabla nueva: crm_system_status key 'avisos-pendientes' (escribe solo el servidor).
export const PENDING_KEY = 'avisos-pendientes';
export const MAX_PENDING = 300;
export const MAX_TRIES = 4;

export async function readPending(store) {
  try {
    const rows = await store.select(`crm_system_status?select=detail&key=eq.${PENDING_KEY}`);
    return Array.isArray(rows?.[0]?.detail?.items) ? rows[0].detail.items : [];
  } catch { return []; }
}

export async function writePending(store, items, now = new Date()) {
  await store.upsert('crm_system_status', [{ key: PENDING_KEY, ok: true, last_run_at: new Date(now).toISOString(), detail: { items: items.slice(-MAX_PENDING) } }]);
}

/** Deja un aviso en espera. id evita repetirlo (p. ej. el mismo pedido de Shopify dos veces). */
export async function enqueueNotice(store, { id, tipo, payload = {}, motivo = '' }, now = new Date()) {
  const items = await readPending(store);
  const key = String(id || `${tipo}:${new Date(now).getTime()}:${Math.random().toString(36).slice(2, 7)}`);
  if (items.some((item) => item.id === key)) return { queued: true, id: key, repeated: true };
  await writePending(store, [...items, { id: key, tipo, payload, motivo, at: new Date(now).toISOString(), tries: 0 }], now);
  return { queued: true, id: key };
}

/** Núcleo puro: con lo que devolvió cada intento, qué queda en espera (los que fallaron, hasta MAX_TRIES). */
export function afterFlush(items = [], results = new Map()) {
  return items.flatMap((item) => {
    const result = results.get(item.id);
    if (!result) return [item];
    if (result.ok) return [];
    const tries = (item.tries || 0) + 1;
    return tries >= MAX_TRIES ? [] : [{ ...item, tries, error: String(result.error || '').slice(0, 200) }];
  });
}
