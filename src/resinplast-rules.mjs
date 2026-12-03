// Reglas del cotizador público de Resinplast (https://resinplast-cotizador.netlify.app, leído el 3/12) que el catálogo
// del CRM no tenía, para usarlas en Ventas → Mostrador. NO trae precios: los precios salen siempre de la lista vigente
// del CRM (price_lists / variant_prices). Las diferencias de precio entre el cotizador público y el CRM están en
// docs/MOSTRADOR_PLAN_2026-12-03.md (sección «Cotizador de Resinplast»); no se pisa ningún precio.
//
// Lo que se trae:
// 1. Lista automática: el cotizador cobra Consumidor Final (minorista) hasta USD 1.815 de compra (con IVA) y, desde ahí,
//    TODA la compra va a precio Mayorista (el producto que no tiene mayorista sigue con su precio de lista).
// 2. Tramos por cantidad (0,1 · 1 · 5 · 10 · 25 · tambor/rollo): si la cantidad no llega al primer tramo con precio
//    (ej. 0,5 kg de resina que arranca en 1 kg), se cobra el primer tramo que SÍ tiene precio, nunca el más barato.
// 3. Subfamilias (Resinas y catalizadores, Fibras, Gel coats…), presentación (tambor / rollo) y datos técnicos por SKU.
// 4. Dosificación de la resina poliéster: R-11 lleva acelerador 2 % + catalizador MEK 2 %; R-29 (pre-acelerada) solo MEK 2 %.
// 5. Formato del presupuesto (encabezado «RESINPLAST · Cotización», lista usada, neto + IVA 21 %, pesos al BNA y
//    «faltan USD X para mayorista»).

export const RESINPLAST_COTIZADOR_URL = 'https://resinplast-cotizador.netlify.app/';
/** Desde este total (USD, con IVA, a precio minorista) la compra entera va a lista mayorista. */
export const WHOLESALE_THRESHOLD_USD = 1815;
export const RESINPLAST_VAT = 0.21;

// Subfamilias y productos del cotizador público (sin precios). sku '' = el cotizador no le puso SKU.
export const RESINPLAST_CATEGORIES = [
  { id: "resinas-catalizadores", title: "Resinas y catalizadores", products: [
    { sku: "R-11", name: "Resina náutica R-11", unit: "kg",pack: "Tambor 220 kg",tamborSize: 220,tip: "No viene acelerada. Recomendado: 2% de acelerador 2% + 2% de catalizador MEK sobre el peso de resina."},
    { sku: "R-29", name: "Resina pre-acelerada R-29", unit: "kg",pack: "Tambor 220 kg",tamborSize: 220,tip: "Ya incluye acelerador — NO agregar acelerador adicional. Recomendado: 2% de catalizador MEK sobre el peso de resina."},
    { sku: "MH1001", name: "Acelerador 2%", unit: "lt",tip: "Dosificar 0,3–0,5% sobre el peso de resina (o 2% según receta de R-11). NUNCA mezclar acelerador y catalizador directos — peligro de reacción violenta."},
    { sku: "MH1010", name: "Acelerador 10%", unit: "lt",tip: "Versión concentrada — usar 0,1–0,2% sobre la resina."},
    { sku: "1001-MEK", name: "Catalizador MEK", unit: "lt",tip: "Peróxido MEK. Dosificar 2% sobre el peso de la resina. Mezclar bien antes de aplicar."},
  ] },
  { id: "diluyentes", title: "Diluyentes y solventes", products: [
    { sku: "PR859", name: "Monómero Sty", unit: "lt",pack: "Tambor 220 lt",tamborSize: 220,tip: "Diluyente para resinas poliéster. Recomendado: hasta 10% del peso de la resina. Más de eso baja la resistencia mecánica."},
    { sku: "IQ1002", name: "Antitacking", unit: "lt",tip: "Aditivo para evitar pegajosidad superficial del laminado curado."},
    { sku: "DL-TT354-1", name: "Diluyente de limpieza", unit: "lt",tip: "Limpieza de pinceles, rodillos y herramientas."},
    { sku: "SDLIQ", name: "Solvente de limpieza", unit: "lt",tip: "Alternativa más económica para lavado de utensilios."},
  ] },
  { id: "desmoldantes", title: "Desmoldantes", products: [
    { sku: "MD0105", name: "Agente de despegue", unit: "lt",tip: "Aplicar 4–5 manos finas dejando secar entre cada una."},
    { sku: "840T", name: "Cera desmoldante 840", unit: "u",flat: true,tip: "Cera en pasta. 1 lata rinde aprox. 8–10 m² aplicando 5 manos."},
    { sku: "122028-20", name: "Cera Desmoplast 808", unit: "u",tip: "Cera carnauba premium. Mejor terminación."},
    { sku: "MD-CERAGLOSS8-1", name: "Cera Mirror Glaze", unit: "u",flat: true,tip: "Top de gama para moldes nuevos o pulidos a espejo."},
  ] },
  { id: "fibras", title: "Fibras y tejidos", products: [
    { sku: "FV-300", name: "Fibra de vidrio 300", unit: "kg",pack: "Rollo 45 kg",tamborSize: 45,tip: "300 g/m². Mat de hilos cortados — uso general para laminado manual."},
    { sku: "FV-450", name: "Fibra de vidrio 450", unit: "kg",pack: "Rollo 50 kg",tamborSize: 50,tip: "450 g/m². Mat de hilos cortados — mayor espesor por capa."},
    { sku: "RV-330", name: "Roving 330 gr · 15 cabos", unit: "m²",tip: "Tejido tipo woven roving — alta resistencia, menos resina."},
    { sku: "RV-600", name: "Roving 600 gr · 30 cabos", unit: "m²",tip: "Tejido pesado — laminados estructurales grandes."},
    { sku: "TN4", name: "Tela 4 oz nacional", unit: "m²",pack: "Rollo 50 m × 60 cm  (30 m²)",tamborSize: 30,tip: "Tela liviana para acabados finos. Rollo de 50 m × 0,60 m = 30 m²."},
    { sku: "TN6", name: "Tela 6 oz nacional", unit: "m²",pack: "Rollo 50 m × 1 m  (50 m²)",tamborSize: 50,tip: "Tela media. Rollo de 50 m × 1 m = 50 m²."},
    { sku: "TI6", name: "Tela 6 oz importada", unit: "m²",pack: "Rollo 136 m × 60 cm  (81,6 m²)",tamborSize: 81,tip: "Tela importada premium. Rollo de 136 m × 0,60 m = 81,6 m²."},
    { sku: "T22", name: "Tela 220", unit: "m²",tip: "220 g/m² — refuerzo intermedio."},
    { sku: "IQ-VL12", name: "Velo", unit: "m²",tip: "Velo de superficie para barrera anticorrosiva. Primera capa contra el gel-coat."},
  ] },
  { id: "cargas", title: "Cargas y aditivos", products: [
    { sku: "IQ1001", name: "Aerosil", unit: "kg",tip: "Sílice pirogénica. Agente tixotrópico — 1–3% para evitar escurrido vertical."},
    { sku: "IQ1003", name: "Pregel", unit: "kg",tip: "Espesante para masilla de relleno. Mezclar con resina catalizada."},
    { sku: "MD0102", name: "Microesfera", unit: "kg",tip: "Microesferas de vidrio huecas. Reducen peso y crean masilla liviana fácil de lijar."},
    { sku: "TALCO", name: "Talco industrial", unit: "kg",tip: "Carga económica. Mezclar 30–40% en peso para masilla de relleno básica."},
  ] },
  { id: "gelcoat", title: "Gel coats", products: [
    { sku: "", name: "Gelcoat Negro / Blanco Matricero", unit: "kg",tip: "Aplicar 600–800 gr/m². Espesor recomendado 0,4–0,6 mm. Catalizar 1,5–2% MEK."},
    { sku: "", name: "Gelcoat Blanco Común con UV", unit: "kg",tip: "Aplicar 600–800 gr/m². Espesor recomendado 0,4–0,6 mm. Catalizar 1,5–2% MEK."},
    { sku: "GC1030", name: "Gelcoat Azul / Celeste / Verde Piletero", unit: "kg",tip: "Para piletas y náutica."},
    { sku: "", name: "Gelcoat Naranja / Matricero", unit: "kg",tip: "Color matricero para tooling."},
    { sku: "GC1010", name: "Gelcoat Negro / Blanco / Gris", unit: "kg"},
    { sku: "", name: "Gelcoat Naranja / Rojo / Verde / Amarillo", unit: "kg"},
    { sku: "", name: "Gelcoat Verde / Azul / Amarillo / Rojo Sanitario", unit: "kg"},
  ] },
  { id: "pinceles", title: "Pinceles y rodillos", products: [
    { sku: "RODILLOANTIGOTA10CM-1", name: "Rodillo Antigota 10 cm (completo)", unit: "u",flat: true},
    { sku: "RODILLOANTIGOTA22CM-1", name: "Rodillo Antigota 22 cm (completo)", unit: "u",flat: true},
    { sku: "RODILLOEPOXI10CM-1", name: "Rodillo Epoxi 10 cm (completo)", unit: "u",flat: true},
    { sku: "RODILLOEPOXI22CM-1", name: "Rodillo Epoxi 22 cm (completo)", unit: "u",flat: true},
    { sku: "RODILLOLANA10CM-1", name: "Rodillo Simil Lana 10 cm (completo)", unit: "u",flat: true},
    { sku: "RODILLOLANA17CM-1", name: "Rodillo Simil Lana 17 cm (completo)", unit: "u",flat: true},
    { sku: "P1001", name: "Pincel 2", unit: "u",flat: true},
    { sku: "PC-N15H-1", name: "Pincel N°15 Línea Hogareña", unit: "u",flat: true},
  ] },
  { id: "surf", title: "Foam y accesorios surf", products: [
    { sku: "P-103", name: "Pitero (plug de pita)", unit: "u",flat: true},
    { sku: "", name: "Fusion Plugs Sistema FSC x1 unidad", unit: "u",flat: true},
    { sku: "", name: "Fusion Plugs Sistema FSC x3 unidad", unit: "u",flat: true},
    { sku: "", name: "Plugs Compatibles Futures x1", unit: "u",flat: true},
    { sku: "", name: "Plugs Compatibles Futures x3", unit: "u",flat: true},
    { sku: "", name: "Plugs Compatibles FSC x2 = 1 unidad", unit: "u",flat: true},
    { sku: "", name: "Plugs Compatibles FSC x2 = 6 unidad", unit: "u",flat: true},
  ] },
  { id: "otros", title: "Otros", products: [
    { sku: "PXB", name: "Peróxido de benzoilo", unit: "kg",tip: "Alternativa al MEK para gel-coats matriceros. Pasta blanca."},
    { sku: "ADHEP", name: "Adheplast", unit: "kg",tip: "Adhesivo estructural — alta resistencia mecánica."},
    { sku: "", name: "UV", unit: "u",flat: true},
    { sku: "", name: "Balde Negro 10 L c/tapa", unit: "u",flat: true},
    { sku: "", name: "Balde Negro 20 L c/tapa", unit: "u",flat: true},
    { sku: "", name: "Balde Blanco 4 L c/tapa", unit: "u",flat: true},
    { sku: "", name: "Balde Blanco 10 L c/tapa", unit: "u",flat: true},
    { sku: "", name: "Balde Blanco 20 L c/tapa", unit: "u",flat: true},
    { sku: "", name: "DMA (Di Metil Anilina)", unit: "u",flat: true,ask: true,tip: "Precio a consultar."},
  ] },
  { id: "resina-epoxi", title: "Resina epoxi", products: [
    { sku: "RE-608-1", name: "Resina epoxi", unit: "kg",pack: "Tambor 200 kg",tamborSize: 200,tip: "Se combina con Catalizador Epoxi en relación 2:1 en peso (2 kg de resina por 1 kg de catalizador). Pot life ~30 min a 20 °C."},
    { sku: "RE-608-CAT", name: "Catalizador epoxi", unit: "kg",tip: "Parte B para Resina Epoxi RE-608. Mezcla 2:1 en peso (resina:catalizador)."},
    { sku: "", name: "Pigmento Pasta al 2% (AM/AZ/BL/NE/RO)", unit: "kg",tip: "Colores: amarillo, azul, blanco, negro, rojo."},
  ] },
  { id: "kits-epoxi", title: "Kits resina epoxi", products: [
    { sku: "KIT-EPX-1.6", name: "Kit epoxi 1,6 kg  (1 + 0,6)", unit: "u",flat: true,tip: "1 kg resina + 0,6 kg catalizador. Pot life ~30 min a 20 °C."},
    { sku: "KIT-EPX-3.2", name: "Kit epoxi 3,2 kg  (2 + 1,2)", unit: "u",flat: true},
    { sku: "KIT-EPX-8", name: "Kit epoxi 8 kg  (5 + 3)", unit: "u",flat: true},
    { sku: "KIT-EPX-12.5", name: "Kit epoxi 12,5 kg  (7,5 + 5)", unit: "u",flat: true},
    { sku: "KIT-EPX-25", name: "Kit epoxi 25 kg  (15 + 10)", unit: "u",flat: true},
  ] },
];

const plain = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const skuKey = (sku) => String(sku || '').trim().toUpperCase();

const BY_SKU = new Map();
for (const category of RESINPLAST_CATEGORIES) {
  for (const product of category.products) if (product.sku) BY_SKU.set(skuKey(product.sku), { ...product, category: category.id, categoryTitle: category.title });
}

/** Datos del cotizador para un SKU (subfamilia, presentación, consejo técnico) o null. */
export function resinplastInfo(sku) { return BY_SKU.get(skuKey(sku)) || null; }

/** Subfamilia de un producto del catálogo del CRM: por SKU y, si no, por palabras del nombre. */
const NAME_HINTS = [
  ['kits-epoxi', /\bkit\b.*epox/], ['resina-epoxi', /epox/], ['gelcoat', /gel ?coat/], ['fibras', /fibra|roving|tela|velo|mat\b/],
  ['desmoldantes', /cera|desmold|despegue/], ['diluyentes', /diluyente|solvente|monomero|antitack/],
  ['cargas', /aerosil|pregel|microesfera|talco|carga/], ['pinceles', /pincel|rodillo/], ['surf', /plug|pitero|surf/],
  ['resinas-catalizadores', /resina|catalizador|acelerador|mek/],
];
export function resinplastCategory(item = {}) {
  const info = resinplastInfo(item.sku);
  if (info) return info.category;
  const name = plain(item.name);
  return NAME_HINTS.find(([, pattern]) => pattern.test(name))?.[0] || 'otros';
}
export const categoryTitle = (id) => RESINPLAST_CATEGORIES.find((category) => category.id === id)?.title || 'Otros';

/**
 * Elige el precio del tramo. Igual que pickRow del cotizador del CRM, salvo cuando la cantidad no llega al primer
 * tramo con precio: el cotizador de Resinplast cobra el primer tramo que tiene precio (el más caro de los que hay),
 * mientras que pickRow caía en el más barato (ej. 0,5 kg de R-11 a precio de tambor).
 */
export function pickTier(rows = [], mode = 'minorista', quantity = 1) {
  const wholesale = mode === 'mayorista';
  const candidates = rows.filter((row) => row.wholesale === wholesale);
  const pool = candidates.length ? candidates : rows;
  if (!pool.length) return null;
  const qty = Number(quantity) || 1;
  const fits = pool.filter((row) => qty >= row.from && (row.to == null || qty <= row.to));
  const sorted = pool.slice().sort((a, b) => a.from - b.from);
  const chosen = fits.length ? fits.slice().sort((a, b) => b.from - a.from)[0] : (qty < sorted[0].from ? sorted[0] : sorted[sorted.length - 1]);
  return { ...chosen, fallback: !candidates.length, belowMin: !fits.length && qty < sorted[0].from };
}

/**
 * Lista automática del cotizador: con el total minorista (USD con IVA) decide la lista de TODA la compra.
 * Devuelve { mode, falta, ahorro } — falta = cuánto le falta para mayorista; ahorro = cuánto ahorra con mayorista.
 */
export function autoList(minoristaGross = 0, mayoristaGross = null) {
  const total = Number(minoristaGross) || 0;
  if (total >= WHOLESALE_THRESHOLD_USD) {
    const may = Number(mayoristaGross);
    return { mode: 'mayorista', falta: 0, ahorro: Number.isFinite(may) ? Math.max(0, total - may) : 0 };
  }
  return { mode: 'minorista', falta: Math.max(0, WHOLESALE_THRESHOLD_USD - total), ahorro: 0 };
}

/** Aviso de presentación: «Tambor 220 kg» y si la cantidad ya llega al precio de tambor/rollo. */
export function packHint(sku, quantity = 0) {
  const info = resinplastInfo(sku);
  if (!info?.pack) return null;
  const qty = Number(quantity) || 0;
  return { pack: info.pack, size: info.tamborSize || null, reached: Boolean(info.tamborSize && qty >= info.tamborSize) };
}

const round2 = (value) => Math.round(value * 100) / 100;
/**
 * Complementos para la resina poliéster (dosificación del cotizador, sobre el peso de resina; 1 lt ≈ 1 kg, aproximado):
 * R-11 → acelerador 2 % (MH1001) + catalizador MEK 2 % (1001-MEK); R-29 (pre-acelerada) → solo MEK 2 %.
 * No suma nada solo: es una sugerencia que el comercial agrega si quiere. No sugiere lo que ya está en el carrito.
 */
export function suggestComplements(cart = []) {
  const kg = (sku) => cart.filter((line) => skuKey(line.sku) === sku).reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
  const has = (sku) => cart.some((line) => skuKey(line.sku) === sku);
  const r11 = kg('R-11');
  const r29 = kg('R-29');
  const out = [];
  if ((r11 + r29) > 0 && !has('1001-MEK')) out.push({ sku: '1001-MEK', name: 'Catalizador MEK', quantity: round2((r11 + r29) * 0.02), unit: 'lt', why: `2 % sobre ${round2(r11 + r29)} kg de resina` });
  if (r11 > 0 && !has('MH1001')) out.push({ sku: 'MH1001', name: 'Acelerador 2%', quantity: round2(r11 * 0.02), unit: 'lt', why: `la R-11 no viene acelerada: 2 % sobre ${round2(r11)} kg` });
  return out.filter((item) => item.quantity > 0);
}

const fmtUsd = (value) => `USD ${(Number(value) || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtArs = (value) => `$ ${Math.round(Number(value) || 0).toLocaleString('es-AR')}`;
const fmtQty = (value) => String(Number(value) || 0).replace('.', ',');

/**
 * Presupuesto con el mismo formato que el cotizador de Resinplast (texto para WhatsApp).
 * lines: [{ quantity, name, sku, unit, row: { gross } | null }]; totals: { net, vat, gross }.
 */
export function resinplastQuoteText({ client = '', lines = [], totals = {}, mode = 'minorista', rate = null, falta = 0, ahorro = 0, nota = '', seller = '', today = new Date() } = {}) {
  const out = [];
  out.push('═══════════════════════════════');
  out.push('  RESINPLAST · Cotización');
  out.push(`  ${today.toLocaleDateString('es-AR', { day: '2-digit', month: 'long', year: 'numeric' })}`);
  if (client) out.push(`  Cliente: ${client}`);
  out.push(`  Lista: ${mode === 'mayorista' ? 'MAYORISTA (precios IVA incluido)' : 'CONSUMIDOR FINAL (precios c/IVA)'}`);
  out.push('═══════════════════════════════', '');
  for (const line of lines) {
    out.push(`• ${line.name}${line.sku ? `  [${line.sku}]` : ''}`);
    out.push(line.row ? `  ${fmtQty(line.quantity)} ${line.unit || ''} × ${fmtUsd(line.row.gross)} = ${fmtUsd(line.row.gross * line.quantity)}`.replace(/  +×/, ' ×') : `  ${fmtQty(line.quantity)} ${line.unit || ''} · precio a confirmar`);
    out.push('');
  }
  out.push('───────────────────────────────');
  out.push(`Neto (sin IVA) · ${fmtUsd(totals.net)}`);
  out.push(`IVA 21 %       · ${fmtUsd(totals.vat)}`);
  out.push(`TOTAL c/IVA    · ${fmtUsd(totals.gross)}`);
  if (Number(rate) > 0) out.push(`               · ${fmtArs((Number(totals.gross) || 0) * Number(rate))}  (dólar BNA ${fmtArs(rate)})`);
  out.push('');
  out.push(mode === 'mayorista'
    ? `✓ PRECIO MAYORISTA${ahorro > 0 ? ` · ahorro ${fmtUsd(ahorro)} contra consumidor final` : ''}`
    : `Lista consumidor final${falta > 0 ? ` · faltan ${fmtUsd(falta)} para mayorista` : ''}`);
  if (nota) out.push('', `Nota: ${nota}`);
  out.push('', 'Precios sujetos a confirmación y stock en Mar del Plata. IVA INCLUIDO (21 %).');
  if (seller) out.push(seller);
  return out.join('\n');
}
