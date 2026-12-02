// 01/12 (Felipe, boceto de Stock unificado): la hoja tiene columnas que cada persona elige con «Columnas ▾» y que se
// recuerdan en su navegador. Producto/SKU y Estado van siempre. Costo y margen solo para administradores; precios con el
// permiso de precios. Lógica pura (la usa StockView).
export const COLUMN_GROUPS = [
  { id: 'stock', label: 'Stock', columns: [['vd', 'V. Domínico (conteo)'], ['mdq', 'MDQ (conteo)'], ['cbVd', 'V. Domínico (Contabilium)'], ['cbMdq', 'MDQ (Contabilium)'], ['lastAt', 'Último conteo']] },
  { id: 'ventas', label: 'Ventas', columns: [['ventas', 'Ventas del período'], ['lastSale', 'Última venta']] },
  // 02/12 (Felipe: «Se termina es prácticamente lo mismo que la Hoja»): pasa a ser una columna. Solo Compras o admin.
  { id: 'compras', label: 'Compras', need: 'compras', columns: [['alcanza', 'Se termina (alcanza)']] },
  { id: 'datos', label: 'Datos', columns: [['family', 'Familia'], ['companies', 'Empresa']] },
  { id: 'precios', label: 'Precios', need: 'prices', columns: [['minorista', 'Minorista USD'], ['contabilium', 'Contabilium USD'], ['mayorista', 'Mayorista USD']] },
  { id: 'costo', label: 'Costo', need: 'admin', columns: [['costo', 'Costo USD'], ['margen', 'Margen %']] },
];
export const DEFAULT_COLUMNS = ['vd', 'mdq', 'cbVd', 'cbMdq', 'lastAt', 'ventas', 'lastSale', 'alcanza'];
// Ancho de cada columna en la grilla (la primera, Producto, y la última, Estado, van siempre).
const WIDTH = { vd: 'minmax(0, 1fr)', mdq: 'minmax(0, 1fr)', cbVd: 'minmax(0, .9fr)', cbMdq: 'minmax(0, .9fr)', lastAt: '64px', ventas: 'minmax(0, .8fr)', lastSale: '72px', family: 'minmax(0, 1.1fr)', companies: 'minmax(0, .9fr)', minorista: 'minmax(0, .9fr)', contabilium: 'minmax(0, .9fr)', mayorista: 'minmax(0, .9fr)', costo: 'minmax(0, .9fr)', margen: '64px', alcanza: '92px' };

export function allowedGroups({ isAdmin = false, canPrices = false, hasSales = true, canCompras = false } = {}) {
  return COLUMN_GROUPS.filter((group) => (group.need === 'admin' ? isAdmin : group.need === 'prices' ? canPrices || isAdmin : group.need === 'compras' ? (canCompras || isAdmin) && hasSales : true))
    .filter((group) => group.id !== 'ventas' || hasSales);
}

/** Columnas visibles, en el orden de los grupos: lo elegido (o lo de fábrica) que esta persona puede ver. */
export function visibleColumns(chosen, access = {}) {
  const want = new Set(Array.isArray(chosen) ? chosen : DEFAULT_COLUMNS);
  return allowedGroups(access).flatMap((group) => group.columns).filter(([key]) => want.has(key));
}

export const gridTemplate = (columns = []) => ['minmax(0, 2fr)', ...columns.map(([key]) => WIDTH[key] || 'minmax(0, 1fr)'), '96px'].join(' ');

export function toggleColumn(chosen, key) {
  const list = Array.isArray(chosen) ? chosen : DEFAULT_COLUMNS;
  return list.includes(key) ? list.filter((item) => item !== key) : [...list, key];
}

const KEY = (who) => `poliplast-stock-columnas:${String(who || 'yo').toLowerCase()}`;
// 02/12 (testeo del orquestador): una columna NUEVA de fábrica («Se termina») se suma sola a quien ya tenía guardadas sus
// columnas; si después la saca, no vuelve. Se recuerda qué columnas existían cuando guardó.
const CONOCIDAS = (who) => `${KEY(who)}:conocidas`;
const HASTA_0212 = ['vd', 'mdq', 'cbVd', 'cbMdq', 'lastAt', 'ventas', 'lastSale', 'family', 'companies', 'minorista', 'contabilium', 'mayorista', 'costo', 'margen'];
const TODAS = () => COLUMN_GROUPS.flatMap((group) => group.columns.map(([key]) => key));
export function readColumns(who, storage = globalThis.localStorage) {
  try {
    const value = JSON.parse(storage?.getItem(KEY(who)) || 'null');
    if (!Array.isArray(value)) return null;
    const lista = value.filter((item) => typeof item === 'string');
    const conocidas = new Set(JSON.parse(storage?.getItem(CONOCIDAS(who)) || 'null') || HASTA_0212);
    const nuevas = DEFAULT_COLUMNS.filter((key) => !conocidas.has(key) && !lista.includes(key));
    return [...lista, ...nuevas];
  } catch { return null; }
}
export function saveColumns(who, list, storage = globalThis.localStorage) {
  try { storage?.setItem(KEY(who), JSON.stringify(list)); storage?.setItem(CONOCIDAS(who), JSON.stringify(TODAS())); } catch { /* sin memoria: vale para esta visita */ }
}
