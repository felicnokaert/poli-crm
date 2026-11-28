// Cotizador nativo (28/11): reglas comerciales por cantidad (tabla commercial_rules), con la MISMA lógica que el
// cotizador de siempre (poliplast-cotizador src/lib/commercialRules.ts y quote.ts resolvedLinePrice):
// - Solo reglas «confirmado», vigentes y completas; una regla reemplazada (supersedes_rule_id) no cuenta.
// - Orden: SKU puntual (cantidad propia) > SKU por grupo de presentaciones (pack_group) > SKU con cantidad sumada
//   por familia > familia completa. Dentro del mismo tipo gana el umbral más alto que se cumple.
// - El monto de la regla es por UNIDAD FÍSICA (final con IVA): se multiplica por las unidades del pack.
// - Penosil no usa reglas (va por su lista mayorista con mínimo por marca).
// Si no hay regla, la línea sigue con el precio de lista: nunca se inventa una condición.

const num = (value) => (typeof value === 'number' ? value : Number(value));
const arToday = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

export function mapRule(row = {}) {
  return {
    ...row,
    min_quantity: num(row.min_quantity), max_quantity: row.max_quantity == null ? null : num(row.max_quantity),
    net_amount: num(row.net_amount), vat_rate: num(row.vat_rate), gross_amount: num(row.gross_amount),
    aggregate_by_family: Boolean(row.aggregate_by_family), aggregate_by_pack_group: Boolean(row.aggregate_by_pack_group),
  };
}

const valid = (rule, today) => rule.status === 'confirmado' && String(rule.valid_from || '') <= today && (!rule.valid_until || rule.valid_until >= today);
const complete = (rule) => {
  const scope = rule.scope_type === 'family' ? !!rule.family : rule.aggregate_by_pack_group ? !!rule.pack_group : !!rule.variant_id;
  return [rule.min_quantity, rule.net_amount, rule.vat_rate, rule.gross_amount].every(Number.isFinite) && !!rule.currency && scope;
};
const meets = (rule, qty) => (rule.quantity_comparator === 'gt' ? qty > rule.min_quantity : qty >= rule.min_quantity) && (rule.max_quantity == null || qty <= rule.max_quantity);

export function resolveRule(rules = [], { variantId, family, packGroup = null, quantity }, today = arToday()) {
  const superseded = new Set(rules.filter((rule) => rule.supersedes_rule_id && valid(rule, today) && complete(rule)).map((rule) => rule.supersedes_rule_id));
  const candidates = rules.filter((rule) => {
    if (superseded.has(rule.id) || !valid(rule, today) || !complete(rule) || !meets(rule, quantity)) return false;
    if (rule.scope_type === 'sku') return rule.aggregate_by_pack_group ? !!packGroup && rule.pack_group === packGroup : rule.variant_id === variantId;
    return rule.family === family;
  });
  candidates.sort((a, b) => (a.scope_type === 'sku' ? 0 : 1) - (b.scope_type === 'sku' ? 0 : 1) || b.min_quantity - a.min_quantity || String(b.valid_from).localeCompare(String(a.valid_from)));
  return candidates[0] || null;
}

/** Unidades físicas de una unidad de venta: atributo units_per_pack o «X 12» al final del nombre (no en combos con «+»). */
export function unitsPerPack(variant = {}) {
  const persisted = Math.round(Number(variant.attributes?.units_per_pack));
  if (Number.isFinite(persisted) && persisted > 0) return persisted;
  const name = String(variant.name || '');
  if (/\+/.test(name)) return 1;
  const match = name.match(/(?:\(|\s)X\s*(\d{1,3})\)?\s*$/i);
  const value = match ? Number(match[1]) : 0;
  return value > 0 ? value : 1;
}
export const packGroupOf = (variant = {}) => (typeof variant.attributes?.pack_group === 'string' && variant.attributes.pack_group.trim()) || null;
const isPenosil = (line) => /penosil/i.test(String(line.brand || '')) || /^PS-/i.test(String(line.sku || ''));

function ruleLabel(rule) {
  const scope = rule.scope_type === 'family' ? `Mayorista ${rule.family}` : rule.aggregate_by_pack_group ? `Mayorista por caja (${rule.pack_group})` : rule.aggregate_by_family ? `Mayorista ${rule.family || ''} por tramo`.replace('  ', ' ') : 'Precio especial por SKU';
  const qty = rule.max_quantity != null ? `de ${rule.min_quantity} a ${rule.max_quantity} unidades` : `${rule.quantity_comparator === 'gt' ? 'más de' : 'desde'} ${rule.min_quantity} unidades`;
  return `${scope} · ${qty}`;
}

/**
 * Precio por regla comercial de cada línea (o null si no aplica). lines: [{ id, name, sku, brand, family, attributes, quantity }].
 * Devuelve un mapa key → row con la misma forma que las filas de lista ({ gross, net, vat, list, wholesale, rule: true }).
 */
export function ruleRows(lines = [], rules = [], { rate = 0, today = arToday() } = {}) {
  const out = new Map();
  const physical = (line) => (Number(line.quantity) || 0) * unitsPerPack(line);
  for (const line of lines) {
    if (!line.id || isPenosil(line)) continue;
    const sameFamily = lines.filter((item) => item.family === line.family);
    const familyQty = sameFamily.reduce((sum, item) => sum + physical(item), 0);
    const group = packGroupOf(line);
    const groupQty = group ? sameFamily.filter((item) => packGroupOf(item) === group).reduce((sum, item) => sum + physical(item), 0) : 0;
    const base = { variantId: line.id, family: line.family };
    const rule = resolveRule(rules.filter((r) => r.scope_type === 'sku' && !r.aggregate_by_family && !r.aggregate_by_pack_group), { ...base, quantity: physical(line) }, today)
      || (group ? resolveRule(rules.filter((r) => r.scope_type === 'sku' && r.aggregate_by_pack_group), { ...base, packGroup: group, quantity: groupQty }, today) : null)
      || resolveRule(rules.filter((r) => r.scope_type === 'sku' && r.aggregate_by_family), { ...base, quantity: familyQty }, today)
      || resolveRule(rules.filter((r) => r.scope_type === 'family'), { ...base, quantity: familyQty }, today);
    if (!rule) continue;
    if (rule.currency === 'ARS' && !(rate > 0)) continue;
    const toUsd = rule.currency === 'ARS' ? rate : 1;
    const gross = (rule.gross_amount * unitsPerPack(line)) / toUsd;
    out.set(line.key, { gross, net: gross / (1 + rule.vat_rate), vat: rule.vat_rate, list: ruleLabel(rule), wholesale: true, currency: 'USD', rule: true, ruleId: rule.id, from: rule.min_quantity, to: rule.max_quantity });
  }
  return out;
}

export async function loadRules(supabase) {
  try {
    const { data, error } = await supabase.from('commercial_rules').select('*').eq('status', 'confirmado');
    if (error) throw error;
    return (data || []).map(mapRule);
  } catch { return []; }
}
