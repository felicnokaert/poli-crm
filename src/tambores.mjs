// 02/12 (Diego, vía orquestador): «Tambores y máquinas» = los SKU tildados en Stock → Clasificar. Para Gerencia y
// Expedición (y administradores): lo último contado en cada depósito con la presentación al lado, p. ej.
// «3 × 250 kg = 750 kg». Lógica pura (la pantalla es TamboresMaquinas.jsx).
const norm = (sku) => String(sku || '').trim().toUpperCase();
const nf = (n) => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 1 });

/** Kilos (o litros/metros) de UNA presentación, si se puede leer: «250 kg» → {n: 250, u: 'kg'}. */
export function medidaDe(presentacion = '') {
  const m = String(presentacion).replace(',', '.').match(/(\d+(?:\.\d+)?)\s*(kg|l|lts?|litros?|m|mts?|metros?|unidades|u)\b/i);
  if (!m) return null;
  const u = /^l/i.test(m[2]) ? 'L' : /^m/i.test(m[2]) ? 'm' : /^(u|unidades)$/i.test(m[2]) ? 'u' : 'kg';
  return { n: Number(m[1]), u };
}

/** «3 × 250 kg = 750 kg» a partir de un conteo ({count, unit, cap, kg}) y la presentación. */
export function textoConteo(conteo, presentacion = '', um = '') {
  if (!conteo) return 'Sin contar';
  const med = medidaDe(presentacion);
  const enKg = /kg|kilo/i.test(conteo.unit || '');
  const envase = (um || 'unidad').toLowerCase();
  if (med && enKg && med.u === 'kg') {
    const n = Math.round((conteo.count / med.n) * 10) / 10;
    const plural = n === 1 ? envase : /[aeiouáéó]$/i.test(envase) ? `${envase}s` : `${envase}es`;
    return `${nf(conteo.count)} kg ≈ ${nf(n)} ${plural} de ${presentacion}`;
  }
  if (med && !enKg) return `${nf(conteo.count)} × ${presentacion} = ${nf(conteo.count * med.n)} ${med.u}`;
  return `${nf(conteo.count)} ${conteo.unit || ''}`.trim();
}

/** Filas: los SKU con tambor_maquina, con lo último contado en cada depósito. config: Map sku → fila; counts: latestCounts(). */
export function filasTambores(config = new Map(), counts = []) {
  const porSku = new Map();
  for (const c of counts) {
    const k = norm(c.sku);
    if (!porSku.has(k)) porSku.set(k, []);
    porSku.get(k).push(c);
  }
  const out = [];
  for (const [sku, fila] of config) {
    if (fila?.tambor_maquina !== true) continue;
    const contados = (porSku.get(norm(sku)) || []).sort((a, b) => String(a.depot).localeCompare(String(b.depot), 'es'));
    out.push({
      sku: norm(sku), nombre: contados[0]?.name || '', um: fila.um || '', presentacion: fila.presentacion || '',
      depositos: contados.map((c) => ({ deposito: c.depot, texto: textoConteo(c, fila.presentacion, fila.um), at: c.at, por: c.by })),
    });
  }
  return out.sort((a, b) => (a.um || '').localeCompare(b.um || '', 'es') || a.sku.localeCompare(b.sku));
}

/** Filtro de Conteo/Dosificado según los tildes: lo destildado nunca; si hay alguno tildado, solo los tildados. */
export function filtroTildes(config = new Map(), campo = 'conteo') {
  const si = new Set(); const no = new Set();
  for (const [sku, fila] of config) { if (fila?.[campo] === true) si.add(norm(sku)); else if (fila?.[campo] === false) no.add(norm(sku)); }
  if (!si.size && !no.size) return null;
  return (sku) => { const k = norm(sku); return si.size ? si.has(k) : !no.has(k); };
}
