// Cobros → Cuentas (6/12, Felipe): un color por banco, y ordenar / filtrar por empresa y por banco.
// El mapa se edita acá: agregá una línea { key, label, match } y su color en styles.css (.banco-<key>, --banco-<key>).
// Los colores se usan como punto y borde (nunca como color de texto), así se leen igual en modo oscuro.
export const BANK_COLORS = [
  { key: 'galicia', label: 'Galicia', match: /galicia/i, color: '#f28c28' }, // naranja
  { key: 'icbc', label: 'ICBC', match: /icbc/i, color: '#c8102e' }, // rojo
  { key: 'macro', label: 'Macro', match: /macro/i, color: '#2aa7df' }, // celeste
];
export const BANK_OTHER = { key: 'otro', label: 'Otro banco', color: '#8a8d93' }; // gris neutro

export function bankTone(banco = '') {
  const text = String(banco || '');
  return BANK_COLORS.find((item) => item.match.test(text)) || BANK_OTHER;
}

export const CUENTAS_ORDEN = [['empresa', 'Empresa'], ['banco', 'Banco'], ['moneda', 'Moneda']];
const plain = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Bancos que aparecen en las cuentas (sin repetir, ordenados) para el filtro. */
export function bancosDe(cuentas = []) {
  return [...new Map((cuentas || []).filter((c) => plain(c.banco)).map((c) => [plain(c.banco), String(c.banco).trim()])).values()].sort((a, b) => a.localeCompare(b, 'es'));
}

/**
 * Filtra y ordena las cuentas. empresa = id de unidad ('' = todas); banco = nombre exacto ('' = todos);
 * orden = empresa | banco | moneda (siempre desempata por empresa y banco).
 * @returns {object[]} cuentas con `empresa` (código de la unidad) agregado.
 */
export function filtrarCuentas(cuentas = [], unidades = [], { empresa = '', banco = '', orden = 'empresa', verInactivas = false } = {}) {
  const codigo = new Map((unidades || []).map((u) => [u.id, u.codigo || '']));
  const rows = (cuentas || [])
    .filter((c) => (verInactivas || c.activa !== false) && (!empresa || c.unidad_id === empresa) && (!banco || plain(c.banco) === plain(banco)))
    .map((c) => ({ ...c, empresa: codigo.get(c.unidad_id) || '' }));
  const keyOf = { empresa: (c) => plain(c.empresa), banco: (c) => plain(c.banco), moneda: (c) => `${c.moneda === 'USD' ? 1 : 0}` };
  const main = keyOf[orden] || keyOf.empresa;
  return rows.sort((a, b) => main(a).localeCompare(main(b), 'es') || plain(a.empresa).localeCompare(plain(b.empresa), 'es') || plain(a.banco).localeCompare(plain(b.banco), 'es') || String(a.moneda).localeCompare(String(b.moneda)));
}
