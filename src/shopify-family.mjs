// Familia y subfamilia de un producto de Shopify (30/11, Felipe: «que traiga por familia y subfamilia: Hogar, Penosil…»).
// Familia = la marca o línea grande (sale de la marca y del tipo de producto); subfamilia = el tipo de producto tal como
// está en Shopify, prolijo. Solo para ordenar la pantalla: no cambia nada en la tienda.
import { plain } from './knowledge-search.mjs';

export const FAMILIES = ['Poliuretano', 'Penosil', 'Resinas y fibras', 'Baldes y envases', 'PVC y pisos', 'PURMAC y máquinas', 'EPP', 'Hogar', 'Otros'];

const RULES = [
  ['Penosil', (v, t) => /penosil/.test(v) || /penosil/.test(t)],
  ['EPP', (v, t) => /\b(3m|msa)\b/.test(v) || /\bepp\b|proteccion|seguridad/.test(t)],
  ['Hogar', (v, t) => /comarg|foam factory|foamhome/.test(v) || /hogar/.test(t)],
  ['PURMAC y máquinas', (v, t) => /purmac/.test(v) || /purmac|airless|maquina|agitador|pistola|calefaccion/.test(t)],
  ['Baldes y envases', (v, t) => /balde|botella|envase|bidon/.test(t)],
  ['PVC y pisos', (v, t) => /pvc|cortina|piso|rollos/.test(t)],
  ['Resinas y fibras', (v, t) => /resina|epoxi|poliester|gelcoat|pigment|fibra|tejido|desmoldante|silicona|alcohol|pincel|limpieza/.test(t)],
  ['Poliuretano', (v, t) => /espuma|poliuretano|rigido|flexible|aislacion|poliurea|impermeabiliz|adhesivo|sellante|plancha/.test(t)],
];

const tidy = (value = '') => {
  const clean = String(value).trim().replace(/\s+/g, ' ');
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : '';
};

export function familyOf(product = {}) {
  const vendor = plain(product.vendor || '');
  const type = plain(product.product_type || '');
  const family = RULES.find(([, test]) => test(vendor, type))?.[0] || 'Otros';
  return { family, subfamily: tidy(product.product_type) || 'Sin tipo' };
}

export const familyRank = (family) => { const index = FAMILIES.indexOf(family); return index === -1 ? FAMILIES.length : index; };

/** 01/12 (Felipe): para «Ordenar catálogo» con TODOS los productos. Sin familia (tipo vacío o «Otros») → «General», con
 *  «Familia sugerida» si el título hace pensar en una (mismas reglas, mirando el título). */
export function familiaConSugerencia(product = {}) {
  const base = familyOf(product);
  if (base.family !== 'Otros' && plain(product.product_type || '')) return { ...base, sugerida: '' };
  const titulo = plain(product.title || '');
  const sugerida = RULES.find(([, test]) => test(plain(product.vendor || ''), titulo))?.[0] || '';
  return { family: 'General', subfamily: tidy(product.product_type) || 'Sin tipo', sugerida };
}
