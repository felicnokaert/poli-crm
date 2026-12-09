// 9/12 (Felipe: «Catálogo era la lista para imprimir y pasar a los clientes de los productos, no lo veo más»): la lista
// de precios imprimible del cotizador viejo (poliplast-cotizador, CatalogBrowser.tsx) vuelve como pestaña «Catálogo
// para clientes» de Vender → Presupuestos. Lógica pura (sin pantalla ni base):
// - Mismos datos y regla de precios que Presupuestos: listas vigentes y precios confirmados (currentListPrices) y el tramo
//   con pickRow (cantidad 1 = el precio de lista). Importes FINALES con IVA. Nunca costos ni márgenes.
// - Lista minorista: todos los productos (sin precio = «Consultar»). Lista mayorista: solo lo que tiene precio mayorista.
// - Precio por unidad = precio del SKU ÷ unidades del pack (attributes.units_per_pack o «X 12» al final del nombre).
// - En pesos (opcional): USD × dólar BNA del día.
// - Formato con fotos: por familia · subfamilia; juntan en una ficha los colores del mismo producto y precio, las
//   variantes por medida debajo de la foto y, en PURMAC, la pieza original con la PURMAC (PM).
import { currentListPrices } from "./assistant-prices.mjs";
import { pickRow } from "./quote-model.mjs";

export const CATALOG_MODES = [["minorista", "Lista minorista"], ["mayorista", "Lista mayorista"]];
export const CATALOG_LAYOUTS = [["lista", "Formato tabla"], ["fotos", "Formato catálogo con fotos"]];
export const CATALOG_CURRENCIES = [["USD", "Precios en dólares"], ["ARS", "Precios en pesos (dólar BNA de hoy)"]];

// Logos de marca en public/brands (los mismos del cotizador viejo).
export const BRAND_LOGOS = { penosil: "/brands/penosil.png", purmac: "/brands/purmac.png", resinplast: "/brands/resinplast.jpg" };
const THEMES = {
  grupopoliplast: ["#b4231d", "#f8e7e5"],
  penosil: ["#de3d28", "#fbe6e2"],
  purmac: ["#194f7a", "#e4ecf2"],
  resinplast: ["#0071bc", "#e3f0fa"],
};

export const plain = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const brandKey = (brand) => plain(brand).replace(/[^a-z0-9]/g, "");
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** Unidades por pack del SKU: atributo cargado o «X 12» al final del nombre (sin combos «+»). */
export function unitsPerPack(variant = {}) {
  const persisted = Number(variant.attributes?.units_per_pack);
  if (Number.isFinite(persisted) && persisted > 0) return Math.round(persisted);
  const name = String(variant.name || "");
  if (/\+/.test(name)) return 1;
  const match = name.match(/(?:\(|\s)X\s*(\d{1,3})\)?\s*$/i);
  const value = match ? Number(match[1]) : 0;
  return value > 0 ? value : 1;
}

/** SKU sin el sufijo de cantidad por caja (-1, -12…). */
export const baseSku = (sku) => String(sku || "").replace(/-\d+$/, "");

/**
 * Arma el catálogo: productos no excluidos con sus variantes activas y sus filas de precio vigentes.
 * photos: catalog_product_photos (url); photoUrl(path): url pública del bucket para catalog_products.photo_path.
 */
export function buildClientCatalog({ products = [], variants = [], prices = [], lists = [], photos = [], today, photoUrl = (path) => path } = {}) {
  const live = products.filter((product) => product.status !== "excluido");
  const liveIds = new Set(live.map((product) => product.id));
  const active = variants.filter((variant) => variant.active !== false && liveIds.has(variant.product_id));
  const rowsByVariant = new Map(currentListPrices({ variants: active, prices, lists, today }).map((entry) => [entry.variant.id, entry.rows]));
  const approved = new Map();
  for (const photo of photos) if (photo?.url && !approved.has(photo.product_id)) approved.set(photo.product_id, photo.url);
  const byProduct = new Map();
  for (const variant of active) {
    const list = byProduct.get(variant.product_id) || [];
    list.push({ id: variant.id, sku: variant.sku || "", name: variant.name || "", pack: unitsPerPack(variant), rows: rowsByVariant.get(variant.id) || [] });
    byProduct.set(variant.product_id, list);
  }
  const out = live
    .map((product) => {
      const own = String(product.photo_path || "").trim();
      const photo = own ? (/^https?:\/\//i.test(own) ? own : photoUrl(own)) : approved.get(product.id) || "";
      const productVariants = (byProduct.get(product.id) || []).sort((a, b) => a.sku.localeCompare(b.sku, "es-AR", { numeric: true }));
      return { id: product.id, name: product.name || "", brand: product.brand || "", family: product.family || "", subfamily: product.subfamily || "", photo, variants: productVariants };
    })
    .filter((product) => product.variants.length)
    .sort((a, b) => a.family.localeCompare(b.family, "es-AR") || a.subfamily.localeCompare(b.subfamily, "es-AR") || a.name.localeCompare(b.name, "es-AR", { numeric: true }));
  const uniq = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, "es-AR"));
  return { products: out, families: uniq(out.map((p) => p.family)), brands: uniq(out.map((p) => p.brand)) };
}

/**
 * Fila de precio de la lista elegida (cantidad 1). En mayorista, sin precio mayorista = null (no entra en esa lista).
 * En minorista, sin precio minorista = null («Consultar»): nunca se muestra el mayorista al cliente (Felipe 9/12).
 */
export function listRow(variant, mode = "minorista") {
  const rows = variant?.rows || [];
  if (!rows.length) return null;
  const wholesale = mode === "mayorista";
  if (!rows.some((row) => Boolean(row.wholesale) === wholesale)) return null;
  return pickRow(rows, mode, 1);
}

/**
 * Importe por unidad (o del SKU entero si perUnit es false) en la moneda pedida. null = «Consultar».
 * dollar: pesos por dólar (BNA). Una lista en pesos se pasa a dólares con el mismo dólar.
 */
export function amountOf(variant, { mode = "minorista", currency = "USD", dollar = null, perUnit = true } = {}) {
  const row = listRow(variant, mode);
  if (!row) return null;
  const rate = Number(dollar) > 0 ? Number(dollar) : null;
  let value = Number(row.gross);
  if (!(value > 0)) return null;
  if (row.currency === "ARS" && currency === "USD") { if (!rate) return null; value /= rate; }
  if (row.currency !== "ARS" && currency === "ARS") { if (!rate) return null; value *= rate; }
  return perUnit ? value / (variant.pack || 1) : value;
}

export function formatMoney(value, currency = "USD") {
  if (value == null || !Number.isFinite(value)) return "Consultar";
  if (currency === "ARS") return `$ ${Math.round(value).toLocaleString("es-AR")}`;
  return `USD ${value.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Filtros: texto (nombre, SKU, familia, subfamilia, marca; todas las palabras), familia, subfamilia, marca y precio. */
export function filterClientCatalog(products = [], { search = "", family = "", subfamily = "", brand = "", priced = "todos", mode = "minorista" } = {}) {
  const words = plain(search).split(/\s+/).filter(Boolean);
  return products
    .filter((product) => (!family || product.family === family) && (!subfamily || product.subfamily === subfamily) && (!brand || product.brand === brand))
    .filter((product) => {
      if (!words.length) return true;
      const text = plain([product.name, product.family, product.subfamily, product.brand, ...product.variants.map((v) => `${v.sku} ${v.name}`)].join(" "));
      return words.every((word) => text.includes(word));
    })
    .map((product) => {
      // En la mayorista solo entra lo que tiene precio mayorista (como el cotizador de siempre).
      let variants = mode === "mayorista" ? product.variants.filter((variant) => listRow(variant, "mayorista")) : product.variants;
      if (priced === "con_precio") variants = variants.filter((variant) => listRow(variant, mode));
      if (priced === "sin_precio") variants = variants.filter((variant) => !listRow(variant, mode));
      return variants.length ? { ...product, variants } : null;
    })
    .filter(Boolean);
}

export const subfamiliesOf = (products = [], family = "") => [...new Set(products.filter((p) => !family || p.family === family).map((p) => p.subfamily).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es-AR"));

/** Renglones del formato tabla (uno por SKU). */
export function tableRows(products = [], opts = {}) {
  return products.flatMap((product) => product.variants.map((variant) => ({
    id: variant.id, sku: variant.sku, product: product.name, presentation: variant.pack > 1 ? `Caja x ${variant.pack}` : "Unidad",
    amount: amountOf(variant, opts),
  })));
}

// ---- Colores (del cotizador viejo, src/lib/colorVariants.ts) ----
const COLOR_WORDS = ["rojo", "roja", "azul", "verde", "amarillo", "amarilla", "negro", "negra", "blanco", "blanca", "naranja", "celeste", "gris", "rosa", "violeta", "lavanda", "marron", "turquesa"];
function findColorWord(name) {
  const text = plain(name);
  return COLOR_WORDS.find((word) => new RegExp(`\\b${word}\\b`).test(text)) || null;
}
const accentPattern = (word) => word.replace(/[aeiou]/g, (l) => `[${{ a: "aá", e: "eé", i: "ií", o: "oó", u: "uúü" }[l]}]`);
export function stripColorWord(name) {
  const word = findColorWord(name);
  if (!word) return name;
  return String(name).replace(new RegExp(`\\b${accentPattern(word)}\\b`, "i"), "").replace(/\s{2,}/g, " ").trim();
}
/** Junta el mismo artículo en distintos colores (mismo nombre sin el color y mismo precio). Sin color o con otro precio, ficha propia. */
export function groupByColor(products, priceKeyOf) {
  const buckets = new Map();
  let solo = 0;
  for (const product of products) {
    const word = findColorWord(product.name);
    const key = word ? `${plain(product.name).replace(new RegExp(`\\b${word}\\b`, "g"), "").replace(/\s+/g, " ").trim()}__${priceKeyOf(product)}` : `__solo__${solo++}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(product);
  }
  return [...buckets.values()].map((list) => ({ representative: list[0], colors: list.length > 1 ? list.map((product) => ({ color: findColorWord(product.name), product })) : [] }));
}

// ---- PURMAC: pieza original + PURMAC (PM) en una ficha (del cotizador viejo, src/lib/purmacPairs.ts) ----
const PM_PREFIX = /^PM[\s-]*/i;
export function pairPurmac(products, skuOf) {
  const purmac = new Map();
  const generic = new Map();
  for (const product of products) {
    const sku = String(skuOf(product) || "").trim();
    const isPm = PM_PREFIX.test(sku);
    const code = (isPm ? sku.replace(PM_PREFIX, "") : sku).replace(/-1$/, "").toUpperCase();
    if (!code) continue;
    const bucket = isPm ? purmac : generic;
    if (!bucket.has(code)) bucket.set(code, product);
  }
  const pairs = new Map();
  const absorbed = new Set();
  for (const [code, pm] of purmac) {
    const original = generic.get(code);
    if (!original || original.id === pm.id) continue;
    const main = pm.photo && !original.photo ? pm : original;
    pairs.set(main.id, { generic: original, purmac: pm });
    absorbed.add(main.id === original.id ? pm.id : original.id);
  }
  return { mains: products.filter((product) => !absorbed.has(product.id)), pairs };
}

// Prefijo común por tramos del SKU (PS-PU46-1 y PS-PU46-12 → PS-PU46; nunca corta un tramo por la mitad).
function commonPrefix(skus) {
  if (!skus.length) return "";
  const parts = skus.map((sku) => String(sku).split("-"));
  const out = [];
  for (let i = 0; i < parts[0].length; i += 1) {
    if (parts.some((list) => list[i] !== parts[0][i])) break;
    out.push(parts[0][i]);
  }
  return out.join("-");
}

/** Fichas del formato con fotos, agrupadas por familia · subfamilia. */
export function photoSections(products = [], opts = {}) {
  const pricedOf = (product) => product.variants.filter((variant) => listRow(variant, opts.mode));
  const shownOf = (product) => { const priced = pricedOf(product); return priced.find((v) => v.pack === 1) || priced[0] || product.variants[0]; };
  const unitOf = (product) => amountOf(shownOf(product), opts);
  const groups = new Map();
  for (const product of products) {
    const key = `${product.family}::${product.subfamily || "Sin subfamilia"}`;
    if (!groups.has(key)) groups.set(key, { family: product.family, subfamily: product.subfamily || "Sin subfamilia", products: [] });
    groups.get(key).products.push(product);
  }
  return [...groups.values()].map((group) => {
    const { mains, pairs } = plain(group.family) === "purmac" ? pairPurmac(group.products, (p) => shownOf(p).sku) : { mains: group.products, pairs: new Map() };
    const cards = groupByColor(mains, (p) => unitOf(p)?.toFixed(2) ?? "sin-precio").map(({ representative: product, colors }) => {
      const pair = pairs.get(product.id);
      if (pair) return { id: product.id, photo: product.photo || pair.purmac.photo || pair.generic.photo, pair: [pair.generic, pair.purmac].map((item) => ({ name: item.name, sku: shownOf(item).sku, amount: unitOf(item) })) };
      const priced = pricedOf(product);
      const sizes = !colors.length && priced.length > 1;
      const shown = shownOf(product);
      return {
        id: product.id, photo: product.photo,
        name: colors.length ? stripColorWord(product.name) : product.name,
        // Con medidas, el SKU común (si dice algo: «PS» solo no sirve); cada medida lleva su SKU abajo.
        sku: sizes ? (commonPrefix(priced.map((v) => v.sku)).split("-").length >= 2 ? commonPrefix(priced.map((v) => v.sku)) : "") : baseSku(shown.sku),
        amount: colors.length || sizes ? null : unitOf(product),
        options: colors.length
          ? colors.map(({ color }) => ({ label: color.charAt(0).toUpperCase() + color.slice(1), amount: unitOf(product) }))
          : sizes ? priced.map((v) => ({ label: v.pack > 1 ? `${v.sku} · caja x ${v.pack}` : v.sku, amount: amountOf(v, { ...opts, perUnit: false }) })).sort((a, b) => (a.amount ?? 0) - (b.amount ?? 0)) : [],
      };
    });
    return { family: group.family, subfamily: group.subfamily, cards };
  });
}

/** Marca del encabezado: si todo es de una sola marca, esa (con su logo y color); si no, Grupo Poliplast. */
export function printBrand(products = []) {
  const brands = [...new Set(products.map((p) => p.brand).filter(Boolean))];
  const brand = brands.length === 1 ? brands[0] : "Grupo Poliplast";
  const key = brandKey(brand);
  const [accent, soft] = THEMES[key] || THEMES.grupopoliplast;
  return { brand, logo: BRAND_LOGOS[key] || "", accent, soft };
}

export function currencyNote({ currency = "USD", dollar = null, dollarDate = "" } = {}) {
  if (currency === "ARS") return `Valores finales en pesos con IVA · dólar oficial billete BNA $ ${Number(dollar || 0).toLocaleString("es-AR", { maximumFractionDigits: 2 })}${dollarDate ? ` del ${dollarDate}` : ""}`;
  return "Valores finales en USD con IVA · TC oficial billete BNA";
}

const PRINT_CSS = `
@page { size: A4; margin: 12mm 10mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #111; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.cat-head { display: flex; align-items: center; justify-content: space-between; gap: 24px; margin-bottom: 14px; padding: 10px 14px; border-bottom: 4px solid var(--accent); border-radius: 8px 8px 0 0; background: var(--soft); }
.cat-logos { display: flex; align-items: center; gap: 18px; height: 46px; }
.cat-logos img { height: 46px; width: auto; max-width: 190px; object-fit: contain; }
.cat-brand { padding-left: 18px; border-left: 1px solid #bbb; font-size: 17pt; letter-spacing: -.04em; color: var(--accent); }
.cat-head h1 { margin: 0; font-size: 16pt; line-height: 1.05; color: var(--accent); text-align: right; }
.cat-head p { margin: 3px 0 0; font-size: 9pt; text-align: right; }
table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th { padding: 5px 6px; border-bottom: 2px solid var(--accent); text-align: left; color: var(--accent); text-transform: uppercase; font-size: 7.5pt; letter-spacing: .03em; }
td { padding: 4px 6px; border-bottom: 1px solid #eee; text-align: left; }
tbody tr:nth-child(even) td { background: var(--soft); }
th:last-child, td:last-child { text-align: right; font-weight: 700; white-space: nowrap; }
td.consultar { color: #777; font-weight: 400; }
.sec { margin-top: 14px; }
.sec h2 { font-size: 11pt; margin: 0 0 7px; padding: 3px 8px; border-radius: 4px; background: var(--soft); color: var(--accent); border-bottom: 2px solid var(--accent); break-after: avoid; break-inside: avoid; }
.grid { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 8px; }
.card { flex: 0 0 calc((100% - 40px) / 6); min-width: 0; overflow: hidden; break-inside: avoid; page-break-inside: avoid; display: flex; flex-direction: column; gap: 2px; padding: 5px; border: 1px solid #e5e5e5; border-top: 3px solid var(--accent); border-radius: 6px; }
.card img, .nophoto { display: block; width: 100%; max-width: 100%; height: auto; aspect-ratio: 1; object-fit: contain; border-radius: 4px; background: #fff; }
.nophoto { background: #f3f3f2; }
.nophoto { display: flex; align-items: center; justify-content: center; color: #999; font-size: 6.5pt; }
.card strong { font-size: 7.3pt; line-height: 1.22; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.card .sku { font-size: 6.6pt; color: #777; overflow-wrap: anywhere; }
.card em { font-style: normal; font-weight: 700; font-size: 8pt; color: var(--accent); }
.card em.consultar { color: #777; font-weight: 400; }
.pair + .pair { margin-top: 3px; padding-top: 3px; border-top: 1px dashed #ddd; }
.pair { display: grid; gap: 1px; }
ul { list-style: none; margin: 2px 0 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 1px; }
li { display: flex; gap: 3px; font-size: 6.4pt; color: #444; }
li span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
li b { flex: 0 0 auto; color: var(--accent); white-space: nowrap; }
.empty { font-size: 10pt; color: #666; }
.foot { margin-top: 12px; font-size: 7.5pt; color: #666; }
`;

/**
 * HTML completo para imprimir o guardar como PDF (printHtml lo imprime desde un marco escondido, sin pestaña nueva).
 * origin: para que las imágenes de /public se vean dentro del marco.
 */
export function catalogPrintHtml(products = [], { mode = "minorista", layout = "lista", currency = "USD", dollar = null, dollarDate = "", family = "", origin = "", date = "" } = {}) {
  const opts = { mode, currency, dollar };
  const head = printBrand(products);
  const title = `${layout === "fotos" ? "Catálogo" : "Lista de precios"}${mode === "mayorista" ? " mayorista" : ""}`;
  const url = (path) => (/^https?:/i.test(path) ? path : `${origin}${path}`);
  const brandMark = head.logo ? `<img src="${esc(url(head.logo))}" alt="${esc(head.brand)}">` : head.brand !== "Grupo Poliplast" ? `<strong class="cat-brand">${esc(head.brand)}</strong>` : "";
  const header = `<header class="cat-head"><div class="cat-logos"><img src="${esc(url("/poliplast-logo.png"))}" alt="Grupo Poliplast">${brandMark}</div><div><h1>${esc(title)}</h1><p>${esc(family || "Todas las familias")} · ${esc(currencyNote({ currency, dollar, dollarDate }))}</p></div></header>`;
  const money = (value) => esc(formatMoney(value, currency));
  let body = "";
  if (layout === "fotos") {
    const sections = photoSections(products, opts);
    body = sections.length ? sections.map((section) => `<section class="sec"><h2>${esc(section.family)} · ${esc(section.subfamily)}</h2><div class="grid">${section.cards.map((card) => {
      const img = card.photo ? `<img src="${esc(card.photo)}" alt="">` : `<div class="nophoto">Sin foto</div>`;
      if (card.pair) return `<article class="card">${img}${card.pair.map((item) => `<div class="pair"><strong>${esc(item.name)}</strong><span class="sku">${esc(item.sku)}</span><em${item.amount == null ? ' class="consultar"' : ""}>${item.amount == null ? "Consultar" : `${money(item.amount)} / unidad`}</em></div>`).join("")}</article>`;
      const price = card.options.length ? `<ul>${card.options.map((o) => `<li><span>${esc(o.label)}</span><b>${money(o.amount)}</b></li>`).join("")}</ul>` : `<em${card.amount == null ? ' class="consultar"' : ""}>${card.amount == null ? "Consultar" : `${money(card.amount)} / unidad`}</em>`;
      return `<article class="card">${img}<strong>${esc(card.name)}</strong><span class="sku">${esc(card.sku)}</span>${price}</article>`;
    }).join("")}</div></section>`).join("") : `<p class="empty">No hay productos para esta selección.</p>`;
  } else {
    const rows = tableRows(products, opts);
    body = rows.length ? `<table><thead><tr><th>SKU</th><th>Producto</th><th>Presentación</th><th>Precio ${currency === "ARS" ? "en pesos" : "USD"} (por unidad)</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${esc(row.sku)}</td><td>${esc(row.product)}</td><td>${esc(row.presentation)}</td><td${row.amount == null ? ' class="consultar"' : ""}>${money(row.amount)}</td></tr>`).join("")}</tbody></table>` : `<p class="empty">No hay productos para esta selección.</p>`;
  }
  const foot = `<p class="foot">Grupo Poliplast${date ? ` · Precios al ${esc(date)}` : ""} · Sujetos a cambio sin previo aviso. Consultá por cantidades.</p>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(title)} · Grupo Poliplast</title><style>:root{--accent:${head.accent};--soft:${head.soft}}${PRINT_CSS}</style></head><body>${header}${body}${foot}</body></html>`;
}
