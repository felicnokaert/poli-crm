// Ventas → Mostrador: lectura del catálogo por familia y pedidos de mostrador (tabla mostrador_pedidos, migración
// 20261203_mostrador_pedidos.sql SIN APLICAR: sin la tabla, la pantalla arma presupuestos y avisa «falta activar»).
// Regla del repo: try/await con Supabase, nunca .catch() sobre la consulta.
import { currentListPrices } from './assistant-prices.mjs';
import { historyEntry, missingTable } from './mostrador.mjs';

const plain = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const arToday = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const TABLE = 'mostrador_pedidos';

// Productos y variantes activas de una familia (Resinplast tiene ~490 productos).
export async function loadFamily(supabase, family) {
  try {
    const { data: products, error } = await supabase.from('catalog_products').select('id,name,brand,family,status').eq('family', family).limit(1000);
    if (error) return { items: [], error: error.message };
    const byId = new Map((products || []).filter((product) => product.status !== 'excluido').map((product) => [product.id, product]));
    const ids = [...byId.keys()];
    const variants = [];
    for (let start = 0; start < ids.length; start += 150) {
      const { data, error: variantError } = await supabase.from('catalog_variants').select('id,sku,name,product_id,unit').eq('active', true).in('product_id', ids.slice(start, start + 150)).limit(1000);
      if (variantError) return { items: [], error: variantError.message };
      variants.push(...(data || []));
    }
    const items = variants.map((variant) => {
      const product = byId.get(variant.product_id) || {};
      const base = product.name || '';
      const name = base && !plain(variant.name).includes(plain(base)) ? `${base} · ${variant.name}` : (variant.name || base);
      return { key: variant.id, variant_id: variant.id, sku: variant.sku || '', name, unit: variant.unit || '', family: product.family || family, search: plain(`${name} ${variant.sku}`) };
    }).sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return { items, error: '' };
  } catch (caught) {
    return { items: [], error: String(caught?.message || caught) };
  }
}

export function filterItems(items = [], text = '') {
  const words = plain(text).split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  return items.filter((item) => words.every((word) => item.search.includes(word)));
}

export async function loadLists(supabase) {
  try {
    const { data } = await supabase.from('price_lists').select('id,name,currency,vat_rate,valid_from,valid_until,status');
    return data || [];
  } catch { return []; }
}

// Precios vigentes de unas variantes: Map variant_id → rows (las de currentListPrices).
export async function loadPrices(supabase, variants = [], lists = []) {
  const out = new Map();
  if (!variants.length) return out;
  for (const variant of variants) out.set(variant.variant_id, []); // sin precio = no se vuelve a pedir
  try {
    const { data } = await supabase.from('variant_prices').select('price_list_id,variant_id,min_quantity,max_quantity,amount,status').in('variant_id', variants.map((item) => item.variant_id)).limit(2000);
    const entries = currentListPrices({ variants: variants.map((item) => ({ id: item.variant_id })), prices: data || [], lists, today: arToday() });
    for (const entry of entries) out.set(entry.variant.id, entry.rows);
  } catch { /* sin precios: se cotiza igual, «precio a confirmar» */ }
  return out;
}

// ---------- Pedidos ----------
export async function listOrders(supabase) {
  try {
    const { data, error } = await supabase.from(TABLE).select('*').order('created_at', { ascending: false }).limit(150);
    if (error) return { orders: [], missing: missingTable(error), error: missingTable(error) ? '' : error.message };
    return { orders: data || [], missing: false, error: '' };
  } catch (caught) {
    return { orders: [], missing: false, error: String(caught?.message || caught) };
  }
}

export async function createOrder(supabase, order, who = '') {
  try {
    const row = { ...order, historial: [historyEntry('Pedido enviado al depósito', who)] };
    const { data, error } = await supabase.from(TABLE).insert(row).select('*').single();
    if (error) return { error: missingTable(error) ? 'Falta activar Mostrador en la base (migración sin aplicar).' : error.message };
    return { order: data };
  } catch (caught) { return { error: String(caught?.message || caught) }; }
}

// 5/12: ¿ya se mandó este presupuesto al depósito? (la nota del pedido lleva «Desde el presupuesto <número>.»).
// Devuelve el pedido vivo (no cancelado) o null. Si no se puede leer, null: se pide confirmación igual.
export async function findOrderFromQuote(supabase, marker = '') {
  if (!marker) return null;
  try {
    const { data, error } = await supabase.from(TABLE).select('id,numero,estado').ilike('nota', `%${marker}%`).neq('estado', 'cancelado').limit(1);
    if (error) return null;
    return data?.[0] || null;
  } catch { return null; }
}

export async function updateOrder(supabase, order, patch, what = '', who = '') {
  try {
    const historial = what ? [...(order.historial || []), historyEntry(what, who)] : order.historial;
    // 5/12 (QA): solo se guarda si el pedido sigue en el mismo estado que se ve en pantalla (si el depósito respondió en el
    // medio, no se pisa su respuesta: se avisa y se recarga).
    let query = supabase.from(TABLE).update({ ...patch, historial, updated_at: new Date().toISOString() }).eq('id', order.id);
    if (order.estado) query = query.eq('estado', order.estado);
    const { data, error } = await query.select('*').maybeSingle();
    if (error) return { error: error.message };
    if (!data) return { error: 'el pedido cambió mientras tanto (el depósito respondió o lo tocó otra persona). Tocá «Actualizar» y volvé a intentar.', stale: true };
    return { order: data };
  } catch (caught) { return { error: String(caught?.message || caught) }; }
}

// ---------- Caja (Cobros → Cajas) ----------
// Cajas activas de Cobros (schema recibos), en pesos y en dólares. Si la persona no tiene Cobros o no existen las cajas del
// mostrador, el cobro queda guardado solo en el pedido (reporte «Caja de mostrador»). cajaFor elige la de cada moneda.
export async function loadCajas(supabase) {
  try {
    const { data, error } = await supabase.schema('recibos').from('cajas').select('id,nombre,moneda,activa').order('nombre');
    if (error) return [];
    return (data || []).filter((caja) => caja.activa !== false);
  } catch { return []; }
}

// Registra el cobro en movimientos_caja. Devuelve { id } o { error } (si falla, el cobro igual queda en el pedido).
export async function insertCajaMovement(supabase, movimiento) {
  if (!movimiento) return { id: null };
  try {
    const { data, error } = await supabase.schema('recibos').from('movimientos_caja').insert(movimiento).select('id').single();
    if (error) return { error: error.message };
    return { id: data?.id || null };
  } catch (caught) { return { error: String(caught?.message || caught) }; }
}

// Formas de pago del sistema (payment_policies, las del cotizador). Sin permiso o sin tabla: lista fija de mostrador.mjs.
export async function loadPaymentPolicies(supabase) {
  try {
    const { data, error } = await supabase.from('payment_policies').select('id,name,active,sort_order').eq('active', true).order('sort_order');
    if (error) return [];
    return data || [];
  } catch { return []; }
}
