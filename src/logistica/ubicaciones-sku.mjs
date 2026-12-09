// 02/12 (Felipe, Stock → Clasificar: «columnas ZONA y PASILLO por SKU, editables ahí mismo»). La ubicación vive en UN solo
// lugar: etq_config.ubicaciones de la base de conteo ({ skus: {SKU: {prep, zona, pasillo}}, familias: [{prefijo, …}] }),
// la misma que leen Etiquetas (Qué falta preparar y la planilla impresa) y el Depósito 3D. Lo del SKU «pisa» a la familia;
// si se borra, vuelve a valer la familia. Lógica pura.
import { conFamilias, conUbicDeposito, nombrePrep, ubicDeposito, ubicacionDe, ubicacionesDe } from './preparar.mjs';

const normSku = (s) => String(s || '').trim().toUpperCase();
const limpio = (v) => String(v ?? '').trim().slice(0, 20);

/** Cambia zona, pasillo y/o preparador de varios SKU sobre el valor CRUDO guardado (las familias no se tocan). */
export function conUbicacion(valor = {}, skus = [], cambio = {}, dep = 'vd') {
  const v = ubicDeposito(valor, dep); // 03/12: cada depósito con su ubicación
  const lista = { ...(v.skus || {}) };
  for (const s of skus) {
    const k = normSku(s);
    if (!k) continue;
    const antes = lista[k] || {};
    const fila = { ...antes };
    if ('zona' in cambio) fila.zona = limpio(cambio.zona).toUpperCase();
    if ('pasillo' in cambio) fila.pasillo = limpio(cambio.pasillo);
    if ('prep' in cambio) fila.prep = nombrePrep(cambio.prep); // 6/12: el preparador del SKU (Diego lo elige en Clasificar)
    if (!fila.zona) delete fila.zona;
    if (!fila.pasillo) delete fila.pasillo;
    if (!fila.prep) delete fila.prep;
    if (Object.keys(fila).length) lista[k] = fila; else delete lista[k];
  }
  return conUbicDeposito(valor, dep, { ...v, skus: lista });
}

/** Zona y pasillo de un SKU: { zona, pasillo, propia (lo del SKU), deFamilia (lo que valdría sin lo del SKU) }. */
export function ubicacionSku(sku, valor = {}, dep = 'vd') {
  const ubic = ubicacionesDe(ubicDeposito(valor, dep));
  const k = normSku(sku);
  const propia = ubic.skus[k] || {};
  const deFamilia = ubicacionDe(k, { skus: {}, familias: ubic.familias });
  const efectiva = ubicacionDe(k, ubic);
  return { zona: efectiva.zona, pasillo: efectiva.pasillo, prep: efectiva.prep || '', propia: { zona: propia.zona || '', pasillo: propia.pasillo || '', prep: propia.prep || '' }, deFamilia: { zona: deFamilia.zona, pasillo: deFamilia.pasillo, prep: deFamilia.prep || '' } };
}

/** Zonas y pasillos que ya existen (de los SKU y de «Ubicación por familia»), para elegir de una lista. */
export function zonasYPasillos(valor = {}) {
  const ubic = ubicacionesDe(valor);
  const filas = [...Object.values(ubic.skus), ...ubic.familias];
  const zonas = [...new Set(filas.map((f) => f.zona).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
  const pasillos = {};
  for (const f of filas) if (f.zona && f.pasillo) (pasillos[f.zona] ||= new Set()).add(f.pasillo);
  return { zonas, pasillos: Object.fromEntries(Object.entries(pasillos).map(([z, s]) => [z, [...s].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))])) };
}

// 9/12 (Felipe: «elegís la zona, después qué familias van en esa zona y después su pasillo»). Familias = prefijo del SKU
// (lo que va antes del primer guion: «PG-30GR-NE» → «PG-»). Mismo lugar que «Ubicación por familia» de Etiquetas.
const prefijoDe = (sku) => { const k = normSku(sku); const i = k.indexOf('-'); return i > 0 ? k.slice(0, i + 1) : ''; };

/** Familias de la lista de productos (prefijo, cuántos productos y un ejemplo de nombre), las de más productos primero. */
export function familiasDeProductos(rows = []) {
  const m = new Map();
  for (const r of rows) {
    const p = prefijoDe(r?.sku);
    if (!p) continue;
    const f = m.get(p) || { prefijo: p, productos: 0, ejemplo: '' };
    f.productos += 1;
    if (!f.ejemplo) f.ejemplo = String(r?.nombre || r?.name || r?.producto || '').slice(0, 50);
    m.set(p, f);
  }
  return [...m.values()].sort((a, b) => b.productos - a.productos || a.prefijo.localeCompare(b.prefijo));
}

/** Familias guardadas de un depósito (forma pareja). */
export const familiasGuardadas = (valor = {}, dep = 'vd') => ubicacionesDe(ubicDeposito(valor, dep)).familias;

/** Guarda (o borra, si queda sin zona, pasillo ni preparador) la ubicación de UNA familia, sin tocar las otras. */
export function conFamilia(valor = {}, familia = {}, dep = 'vd') {
  const prefijo = normSku(familia.prefijo);
  if (!prefijo) return valor;
  const otras = familiasGuardadas(valor, dep).filter((f) => f.prefijo !== prefijo);
  const fila = { prefijo, prep: nombrePrep(familia.prep), zona: limpio(familia.zona).toUpperCase(), pasillo: limpio(familia.pasillo) };
  const lista = fila.prep || fila.zona || fila.pasillo ? [...otras, fila] : otras;
  return conFamilias(valor, lista, dep);
}
