// Cotizador nativo (28/11): plantillas = un grupo de productos con sus cantidades para volver a cotizar con un toque
// (los precios se toman del día). Se guardan en este navegador (como en el cotizador de siempre); compartirlas entre
// el equipo necesitaría una tabla.
const KEY = 'poliplast-quote-templates-v1';

export function readTemplates(storage = globalThis.localStorage) {
  try { const list = JSON.parse(storage?.getItem(KEY) || '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
}

export function templateFrom(name, lines = []) {
  const items = lines.filter((line) => line.id).map((line) => ({ id: line.id, product_id: line.product_id, sku: line.sku || '', name: line.name, brand: line.brand || '', family: line.family || '', unit: line.unit || '', attributes: line.attributes || null, quantity: Number(line.quantity) || 1, mode: line.mode || 'minorista' }));
  return { id: `t${Date.now()}`, name: String(name || '').trim().slice(0, 60), items, at: new Date().toISOString() };
}

export function saveTemplate(template, storage = globalThis.localStorage) {
  const list = readTemplates(storage).filter((item) => item.name.toLowerCase() !== template.name.toLowerCase());
  const next = [template, ...list].slice(0, 30);
  try { storage?.setItem(KEY, JSON.stringify(next)); } catch { /* sin almacenamiento: no se guarda */ }
  return next;
}

export function deleteTemplate(id, storage = globalThis.localStorage) {
  const next = readTemplates(storage).filter((item) => item.id !== id);
  try { storage?.setItem(KEY, JSON.stringify(next)); } catch { /* idem */ }
  return next;
}
