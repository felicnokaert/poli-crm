// 10/12 (Diego: «de la R529 o R29 dosifican de 1 kg, de 500 cm3 y de 2 kilos: eso quiero que carguen… es para mí,
// para ver qué cantidad dosifican»): Dosificado → «Qué se dosifica». Por producto, las cantidades en que se dosifica.
// Solo consulta: no toca kits, stock ni costos. Se guarda en la base de la app de conteo (kv_store, clave
// «dosif_cantidades»: { SKU: ['500 cm3', '1 kg', '2 kg'] }). Lógica pura (la pantalla está en Dosificado.jsx).
export const CLAVE_CANTIDADES = 'dosif_cantidades';

const UNIDADES = [
  [/^(kg|kgs|kilo|kilos|k)$/, 'kg', 1000],
  [/^(g|gr|grs|gramo|gramos)$/, 'g', 1],
  [/^(cm3|cc|ml|mililitro|mililitros)$/, 'cm3', 1],
  [/^(l|lt|lts|litro|litros)$/, 'L', 1000],
  [/^(u|un|unid|unidad|unidades)$/, 'u', 1],
];

/** Normaliza lo escrito: «1kg» → «1 kg», «500cc» → «500 cm3», «1,5 litros» → «1,5 L». '' si está vacío. */
export function limpiarCantidad(texto = '') {
  const s = String(texto).trim().replace(/\s+/g, ' ');
  if (!s) return '';
  const m = s.match(/^(\d+(?:[.,]\d+)?)\s*([a-zA-Z³0-9]*)$/);
  if (!m) return s.slice(0, 30);
  const unidadTxt = m[2].toLowerCase().replace('³', '3');
  const u = UNIDADES.find(([re]) => re.test(unidadTxt));
  const n = m[1].replace('.', ',');
  return u ? `${n} ${u[1]}` : unidadTxt ? `${n} ${m[2]}` : n;
}

/** Valor para ordenar (gramos o cm3; los sin unidad conocida van al final). */
export function pesoOrden(cantidad = '') {
  const m = String(cantidad).match(/^(\d+(?:,\d+)?)\s*(.*)$/);
  if (!m) return Infinity;
  const u = UNIDADES.find(([, nombre]) => nombre === m[2]);
  return Number(m[1].replace(',', '.')) * (u ? u[2] : 1e9);
}

/** Lista limpia de un producto: sin repetidos, de la más chica a la más grande. */
export function ordenarCantidades(lista = []) {
  const vistas = new Set();
  return lista.map(limpiarCantidad).filter((c) => c && !vistas.has(c.toLowerCase()) && vistas.add(c.toLowerCase())).sort((a, b) => pesoOrden(a) - pesoOrden(b));
}

/** Normaliza lo guardado: { SKU: [cantidades] } sin productos vacíos. */
export function cantidadesDe(valor) {
  const out = {};
  if (!valor || typeof valor !== 'object') return out;
  for (const [sku, lista] of Object.entries(valor)) {
    const k = String(sku || '').trim().toUpperCase();
    const l = Array.isArray(lista) ? ordenarCantidades(lista) : [];
    if (k && l.length) out[k] = l;
  }
  return out;
}

export function conCantidad(valor, sku, cantidad) {
  const v = cantidadesDe(valor);
  const k = String(sku || '').trim().toUpperCase();
  const c = limpiarCantidad(cantidad);
  if (!k || !c) return v;
  v[k] = ordenarCantidades([...(v[k] || []), c]);
  return v;
}

export function sinCantidad(valor, sku, cantidad) {
  const v = cantidadesDe(valor);
  const k = String(sku || '').trim().toUpperCase();
  if (!v[k]) return v;
  v[k] = v[k].filter((c) => c !== cantidad);
  if (!v[k].length) delete v[k];
  return v;
}

export const SUGERIDAS = ['250 g', '500 g', '1 kg', '2 kg', '5 kg', '500 cm3', '1 L'];
