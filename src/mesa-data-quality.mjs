// Calidad de datos para la mesa chica (Felipe, 07/12: «productos sin rubro que sí tienen rubro: esas cosas las tienen que
// detectar los agentes»). Controles BARATOS y deterministas, sin IA: se corren antes de llamar al modelo y el resultado va
// (1) como sección «Calidad de datos» del tablero del CEO, Administración y finanzas y Sistemas y procesos, y (2) como
// propuestas concretas, con cuántos y ejemplos, que quedan en estudio para el filtro del CEO. Lógica pura, sin red.
// Solo nombres de productos, empresas clientes y SKU; de RRHH, solo conteos (nunca nombres).
import { catalogIndex, rubroLegible } from './product-ranking.mjs';
import { isNonProduct, markedNonProducts } from './non-product.mjs';
import { compNetUsd, clientKeyOf } from './gerencia-vendedores.mjs';
import { NO_COMERCIALES } from './commissions.mjs';
import { contabiliumByCode } from './stock-model.mjs';

const code = (value = '') => String(value || '').trim().toUpperCase().replace(/\s+/g, '');
const alnum = (value = '') => code(value).replace(/[^A-Z0-9]/g, '');
const clip = (text, max) => { const value = String(text || '').trim(); return value.length > max ? `${value.slice(0, max)}…` : value; };
const usd = (n) => `US$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;
const isSale = (tipo = '') => /^(FC|COT)/i.test(String(tipo || ''));

/**
 * Productos vendidos en 3 meses que el ranking muestra «Sin rubro». Para cada uno busca la pista de que SÍ tiene rubro:
 * un SKU casi igual del catálogo con familia (770IR ↔ 770-IR), la ficha de Contabilium con el rubro como número (falta el
 * nombre) o la familia cargada en Stock → Clasificar.
 * sold: contabilium_ventas_por_codigo [{codigo,nombre,unidades_3m}] · catalog: [{sku,family}] · costs: [{sku,rubro}]
 * config: stock_sku_config [{sku,familia,tipo}]
 */
export function rubroCheck({ sold = [], catalog = [], costs = [], config = [] } = {}) {
  const withRubro = [...catalog];
  for (const row of costs) { const rubro = rubroLegible(row?.rubro); if (rubro) withRubro.push({ sku: row.sku, family: rubro }); }
  const index = catalogIndex(withRubro.filter((row) => row.family));
  const near = new Map();
  for (const row of withRubro) if (row.family && alnum(row.sku)) near.set(alnum(row.sku), row);
  const rawRubro = new Map(costs.filter((row) => row?.rubro && !rubroLegible(row.rubro)).map((row) => [code(row.sku), String(row.rubro)]));
  const configFamily = new Map(config.filter((row) => row?.familia).map((row) => [code(row.sku), row.familia]));
  const marked = markedNonProducts(config);
  const missing = [];
  for (const row of sold) {
    const sku = code(row?.codigo);
    if (!sku || !(Number(row.unidades_3m) > 0) || isNonProduct({ codigo: row.codigo, nombre: row.nombre }, marked)) continue;
    if (index.get(sku)?.family) continue;
    const twin = near.get(alnum(sku));
    const pista = twin ? `en el catálogo está como ${twin.sku} con rubro «${twin.family}» (el código no coincide exacto)`
      : rawRubro.has(sku) ? `Contabilium tiene el rubro cargado como número (${rawRubro.get(sku)}), sin nombre`
        : configFamily.has(sku) ? `en Stock → Clasificar figura en la familia «${configFamily.get(sku)}»` : '';
    missing.push({ sku, nombre: clip(row.nombre, 60), unidades: Number(row.unidades_3m) || 0, pista });
  }
  missing.sort((a, b) => Number(Boolean(b.pista)) - Number(Boolean(a.pista)) || b.unidades - a.unidades);
  return { total: missing.length, conPista: missing.filter((row) => row.pista).length, ejemplos: missing.slice(0, 6) };
}

/**
 * Clientes que compraron en 90 días y no tienen comercial: todas sus ventas salieron sin vendedor o por administración /
 * POLIOCHO 0003 (18003, 27102) y no tienen reparto en cliente_vendedores.
 * comps: [{company,cliente_id,cliente,tipo,neto,total,moneda,tc,vendedor}] · assigned: Set de cliente_key · cuitOf(company,id)
 */
export function sellerCheck({ comps = [], assigned = new Set(), cuitOf = () => '' } = {}) {
  const byClient = new Map();
  for (const comp of comps) {
    if (!isSale(comp.tipo) || !comp.cliente_id) continue;
    const key = `${comp.company}|${comp.cliente_id}`;
    const row = byClient.get(key) || { company: comp.company, id: comp.cliente_id, cliente: comp.cliente || '', real: false, usd: 0 };
    const vendor = String(comp.vendedor || '');
    if (vendor && !NO_COMERCIALES.has(vendor)) row.real = true;
    row.usd += Number(compNetUsd(comp)) || 0;
    byClient.set(key, row);
  }
  const missing = [...byClient.values()].filter((row) => !row.real
    && !assigned.has(clientKeyOf({ company: row.company, clienteId: row.id, cuit: cuitOf(row.company, row.id) }))
    && !assigned.has(clientKeyOf({ company: row.company, clienteId: row.id })))
    .sort((a, b) => b.usd - a.usd);
  return { total: missing.length, usd: missing.reduce((sum, row) => sum + row.usd, 0), ejemplos: missing.slice(0, 6).map((row) => ({ cliente: clip(row.cliente, 50), company: row.company, usd: Math.round(row.usd) })) };
}

/** Comprobantes en pesos sin tipo de cambio (no se pueden pasar a dólares) y renglones sin dólar calculado. */
export function usdCheck({ comps = [], itemsWithoutUsd = 0 } = {}) {
  const missing = comps.filter((comp) => compNetUsd(comp) === null);
  return { total: missing.length, renglones: Number(itemsWithoutUsd) || 0, ejemplos: missing.slice(0, 5).map((comp) => ({ comprobante: `${comp.tipo || ''} ${comp.numero || comp.id || ''}`.trim(), company: comp.company, fecha: String(comp.fecha || '').slice(0, 10) })) };
}

/** Publicaciones ACTIVAS de Mercado Libre con un SKU que no está en el catálogo (ni en sus variaciones), y sin SKU. */
export function mlSkuCheck({ items = [], catalogSkus = [] } = {}) {
  const known = new Set(catalogSkus.map(code).filter(Boolean));
  const knownNear = new Set([...known].map(alnum));
  const noMatch = []; let noSku = 0;
  for (const item of items) {
    const skus = [item.sku, ...(Array.isArray(item.variation_skus) ? item.variation_skus.map((row) => row?.sku) : [])].map(code).filter(Boolean);
    if (!skus.length) { noSku += 1; continue; }
    if (skus.some((sku) => known.has(sku))) continue;
    noMatch.push({ sku: skus[0], titulo: clip(item.title, 60), vendidas: Number(item.sold_quantity) || 0, casi: skus.some((sku) => knownNear.has(alnum(sku))) });
  }
  noMatch.sort((a, b) => b.vendidas - a.vendidas);
  return { total: noMatch.length, sinSku: noSku, casiIguales: noMatch.filter((row) => row.casi).length, ejemplos: noMatch.slice(0, 6) };
}

/** Legajos ACTIVOS con datos que faltan. Solo conteos por dato (nunca nombres: RRHH es privado). */
export function legajoCheck(legajos = []) {
  const active = legajos.filter((row) => row && row.estado !== 'baja' && !row.baja_fecha);
  const fields = [['cuil', 'CUIL'], ['ingreso_real', 'fecha de ingreso'], ['sector', 'sector'], ['razon_social', 'razón social'], ['fecha_nacimiento', 'fecha de nacimiento']];
  const faltan = fields.map(([field, label]) => ({ dato: label, cuantos: active.filter((row) => !String(row[field] ?? '').trim()).length })).filter((row) => row.cuantos);
  return { activos: active.length, conFaltantes: active.filter((row) => fields.some(([field]) => !String(row[field] ?? '').trim())).length, faltan };
}

/** SKU con stock NEGATIVO en Contabilium (detail de crm_system_status 'contabilium-stock'). */
export function negativeStockCheck(detail = {}) {
  const rows = [...contabiliumByCode(detail).entries()].filter(([, row]) => row.total != null && row.total < 0)
    .map(([sku, row]) => ({ sku, total: Math.round(row.total * 100) / 100 })).sort((a, b) => a.total - b.total);
  return { total: rows.length, ejemplos: rows.slice(0, 6) };
}

/** Las 6 miradas juntas (cada una puede faltar si no se pudo leer: queda null). */
export function qualityFindings(input = {}) {
  const safe = (fn) => { try { return fn(); } catch { return null; } };
  return {
    rubro: input.sold ? safe(() => rubroCheck(input)) : null,
    vendedor: input.comps ? safe(() => sellerCheck(input)) : null,
    dolar: input.comps ? safe(() => usdCheck(input)) : null,
    ml: input.mlItems ? safe(() => mlSkuCheck({ items: input.mlItems, catalogSkus: (input.catalog || []).map((row) => row.sku) })) : null,
    legajos: input.legajos ? safe(() => legajoCheck(input.legajos)) : null,
    stock: input.stockDetail ? safe(() => negativeStockCheck(input.stockDetail)) : null,
  };
}

/** Sección del tablero con lo encontrado (va a los especialistas y a la síntesis). */
export function qualitySection(findings = {}) {
  const lines = [];
  const { rubro, vendedor, dolar, ml, legajos, stock } = findings;
  if (rubro) lines.push(`Productos vendidos en 3 meses que el ranking muestra «Sin rubro»: ${rubro.total} (${rubro.conPista} con pista de que SÍ tienen rubro)${rubro.ejemplos.length ? `: ${rubro.ejemplos.map((row) => `${row.sku} ${row.nombre}${row.pista ? ` → ${row.pista}` : ''}`).join('; ')}` : ''}`);
  if (vendedor) lines.push(`Clientes que compraron en 90 días sin comercial asignado: ${vendedor.total} (${usd(vendedor.usd)})${vendedor.ejemplos.length ? `: ${vendedor.ejemplos.map((row) => `${row.cliente} (${row.company}) ${usd(row.usd)}`).join('; ')}` : ''}`);
  if (dolar) lines.push(`Comprobantes en pesos sin tipo de cambio (no pasan a dólares): ${dolar.total}; renglones sin dólar calculado: ${dolar.renglones}${dolar.ejemplos.length ? `: ${dolar.ejemplos.map((row) => `${row.comprobante} ${row.company} ${row.fecha}`).join('; ')}` : ''}`);
  if (ml) lines.push(`Publicaciones activas de Mercado Libre con SKU que no está en el catálogo: ${ml.total} (${ml.casiIguales} casi iguales a uno del catálogo); sin SKU: ${ml.sinSku}${ml.ejemplos.length ? `: ${ml.ejemplos.map((row) => `${row.sku} «${row.titulo}» ${row.vendidas} vendidas`).join('; ')}` : ''}`);
  if (legajos) lines.push(`Legajos activos con datos que faltan: ${legajos.conFaltantes} de ${legajos.activos}${legajos.faltan.length ? ` (${legajos.faltan.map((row) => `${row.cuantos} sin ${row.dato}`).join(', ')})` : ''}`);
  if (stock) lines.push(`Productos con stock NEGATIVO en Contabilium: ${stock.total}${stock.ejemplos.length ? `: ${stock.ejemplos.map((row) => `${row.sku} ${row.total}`).join('; ')}` : ''}`);
  return `## Calidad de datos (controles automáticos, sin IA)\n${lines.length ? lines.map((line) => `- ${line}`).join('\n') : '(no se pudo leer)'}`;
}

/** Propuestas concretas (sin IA) de lo que hay que corregir, con cuántos y ejemplos. Una por control con hallazgos. */
export function qualityProposals(findings = {}) {
  const out = [];
  const { rubro, vendedor, dolar, ml, legajos, stock } = findings;
  const add = (check, titulo, detalle, quien, prioridad = 'media') => out.push({ check, titulo, detalle, quien, prioridad });
  if (rubro?.conPista) add('rubro', `Corregir ${rubro.conPista} productos que salen «Sin rubro» en el ranking y sí tienen rubro`, `De ${rubro.total} productos vendidos sin rubro, ${rubro.conPista} tienen pista: ${rubro.ejemplos.filter((row) => row.pista).map((row) => `${row.sku} (${row.pista})`).join('; ')}. Cambio: unificar el código en el catálogo o cargar el nombre del rubro en Contabilium. Se mide: «Sin rubro» del ranking baja a 0 en estos.`, 'Administración (catálogo)', 'media');
  else if (rubro?.total >= 5) add('rubro', `Cargar rubro a ${rubro.total} productos vendidos que salen «Sin rubro»`, `Ejemplos: ${rubro.ejemplos.map((row) => `${row.sku} ${row.nombre}`).join('; ')}. Se mide: el ranking por rubro deja de tener «Sin rubro».`, 'Administración (catálogo)', 'baja');
  if (vendedor?.total) add('vendedor', `Asignar comercial a ${vendedor.total} clientes que compraron sin vendedor (${usd(vendedor.usd)})`, `Ejemplos: ${vendedor.ejemplos.map((row) => `${row.cliente} (${row.company}) ${usd(row.usd)}`).join('; ')}. Cambio: «Vendedor» en la ficha del cliente (o Facturación → Respuestas de comerciales → Sin comercial). Se mide: ventas «sin asignar» en Gerencia → Por vendedor.`, 'Jefa de ventas', vendedor.usd >= 5000 ? 'alta' : 'media');
  if (dolar?.total || dolar?.renglones >= 5) add('dolar', `Revisar ${dolar.total} comprobantes en pesos sin tipo de cambio${dolar.renglones ? ` y ${dolar.renglones} renglones sin dólar` : ''}`, `Sin tipo de cambio no entran en ventas en dólares ni en comisiones. Ejemplos: ${dolar.ejemplos.map((row) => `${row.comprobante} ${row.company} ${row.fecha}`).join('; ') || '—'}. Se mide: 0 comprobantes sin dólar.`, 'Administración', 'media');
  if (ml?.total) add('ml-sku', `Vincular ${ml.total} publicaciones activas de Mercado Libre cuyo SKU no está en el catálogo`, `${ml.casiIguales} son casi iguales a un SKU del catálogo (error de tipeo). Ejemplos: ${ml.ejemplos.map((row) => `${row.sku} «${row.titulo}» (${row.vendidas} vendidas)`).join('; ')}. Además ${ml.sinSku} sin SKU. Se mide: Canales → Productos sin «No está en el cotizador».`, 'Marketing / e-commerce', 'media');
  if (legajos?.conFaltantes) add('legajos', `Completar datos de ${legajos.conFaltantes} legajos activos`, `Faltan: ${legajos.faltan.map((row) => `${row.cuantos} sin ${row.dato}`).join(', ')}. Se ve en RRHH → «Datos que faltan».`, 'RRHH', 'baja');
  if (stock?.total) add('stock', `Ajustar ${stock.total} productos con stock negativo en Contabilium`, `Stock negativo = se vendió sin ingresar la compra o hubo un error de carga. Ejemplos: ${stock.ejemplos.map((row) => `${row.sku} (${row.total})`).join('; ')}. Cambio: registrar la compra o el ajuste. Se mide: 0 negativos.`, 'Depósito (Diego)', stock.total >= 10 ? 'alta' : 'media');
  return out;
}

/** Lunes de la semana (para que la propuesta de calidad sea una por semana, no una por corrida). */
export function weekOf(today = '') {
  const date = new Date(`${today}T12:00:00Z`);
  const shift = (date.getUTCDay() + 6) % 7;
  return new Date(date.getTime() - shift * 86400000).toISOString().slice(0, 10);
}
