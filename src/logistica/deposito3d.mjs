// Depósito 3D (01/12, Felipe): maqueta esquemática de Villa Domínico y Mar del Plata, dividida en las zonas A, B, C, D y P
// con sus pasillos (etq_config «ubicaciones»: por SKU o por prefijo de familia, ver preparar.mjs). En cada pasillo, lo
// contado en ese depósito, ordenado por familia. Lo que todavía no tiene zona/pasillo va a «Sin ubicar», agrupado por
// familia. Versión 1 sin medidas reales (llegan con las fotos). Lógica pura: la escena 3D solo dibuja esto.
import { ZONAS, ubicacionDe } from './preparar.mjs';

const norm = (sku) => String(sku || '').trim().toUpperCase();
const plain = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const numPasillo = (p) => { const n = parseFloat(String(p).replace(',', '.')); return Number.isFinite(n) ? n : Infinity; };
const porFamilia = (a, b) => plain(a.familia).localeCompare(plain(b.familia), 'es') || plain(a.nombre).localeCompare(plain(b.nombre), 'es');

/**
 * conteos: [{sku, name, depot, count, unit, kgNow, at, by}] (último conteo por depósito y SKU)
 * dep: 'vd' | 'mdq' · ubic: ubicacionesDe(...) · familiaDe(sku) → nombre de familia ('' si no hay)
 */
export function armarDeposito({ conteos = [], dep = 'vd', ubic = null, familiaDe = () => '', slotDe = () => '' } = {}) {
  const zonas = new Map(ZONAS.map((z) => [z, new Map()]));
  const sinUbicar = new Map();
  let total = 0;
  for (const c of conteos) {
    if (slotDe(c.depot) !== dep) continue;
    const sku = norm(c.sku);
    if (!sku) continue;
    const u = ubicacionDe(sku, ubic);
    const prod = { sku, nombre: c.name || sku, cantidad: c.kgNow != null ? c.kgNow : Number(c.count) || 0, unidad: c.kgNow != null ? 'kg' : String(c.unit || '').toLowerCase(), familia: familiaDe(sku) || 'Sin familia', prep: u.prep || '', at: c.at || '', por: c.by || '' };
    total += 1;
    if (u.zona && zonas.has(u.zona)) {
      const pasillos = zonas.get(u.zona);
      const p = u.pasillo || '—';
      if (!pasillos.has(p)) pasillos.set(p, []);
      pasillos.get(p).push(prod);
    } else {
      const fam = prod.familia;
      if (!sinUbicar.has(fam)) sinUbicar.set(fam, []);
      sinUbicar.get(fam).push(prod);
    }
  }
  // También se dibujan los pasillos cargados en la configuración aunque hoy no tengan nada contado.
  for (const fila of [...Object.values(ubic?.skus || {}), ...(ubic?.familias || [])]) {
    if (fila.zona && zonas.has(fila.zona) && fila.pasillo && !zonas.get(fila.zona).has(fila.pasillo)) zonas.get(fila.zona).set(fila.pasillo, []);
  }
  const lista = [...zonas.entries()].map(([zona, pasillos]) => ({
    zona,
    pasillos: [...pasillos.entries()]
      .sort(([a], [b]) => numPasillo(a) - numPasillo(b) || String(a).localeCompare(String(b)))
      .map(([num, productos]) => ({ id: `${zona}-${num}`, zona, num, titulo: `Zona ${zona} · pasillo ${num}`, productos: productos.sort(porFamilia) })),
  }));
  const familias = [...sinUbicar.entries()].sort(([a], [b]) => plain(a).localeCompare(plain(b), 'es'))
    .map(([familia, productos]) => ({ id: `SU-${familia}`, zona: 'Sin ubicar', num: familia, titulo: `Sin ubicar · ${familia}`, productos: productos.sort(porFamilia) }));
  return { zonas: lista, sinUbicar: familias, total, ubicados: lista.reduce((n, z) => n + z.pasillos.reduce((m, p) => m + p.productos.length, 0), 0) };
}

/** Familias presentes en un pasillo, en orden, con cuántos productos (para los colores de los estantes). */
export const familiasDe = (productos = []) => {
  const out = [];
  for (const p of productos) { const last = out[out.length - 1]; if (last && last.familia === p.familia) last.n += 1; else out.push({ familia: p.familia, n: 1 }); }
  return out;
};

// Color estable por familia (paleta de la app, legible en claro y oscuro).
const PALETA = ['#ed1c24', '#2563eb', '#d97706', '#16a34a', '#7c3aed', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#4f46e5', '#0d9488', '#9333ea'];
export function colorFamilia(familia = '') {
  let h = 0;
  for (const ch of plain(familia)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETA[h % PALETA.length];
}

/**
 * Maqueta v2 (02/12): racks de verdad. Cada pasillo de la configuración es una fila de rack de N módulos (largo a lo
 * largo de z) con columnas, largueros y `niveles` niveles; cada producto contado ocupa un lugar de pallet (2 por nivel y
 * módulo), con el color de su familia, en el orden del pasillo (por familia). Las filas de una zona van una al lado de la
 * otra (x) separadas por el pasillo; entre zonas, `separacionZonas`. «Sin ubicar» va al final, una fila por familia.
 * Devuelve todo en metros; la escena solo lo dibuja.
 */
export function maqueta(dep, medidas) {
  const m = medidas;
  const paso = m.moduloLargo + m.columna; // largo de un módulo con su columna
  const lugaresPorModulo = m.palletsPorNivel * m.niveles;
  const altoNivel = m.alto / m.niveles;
  const largoPallet = (m.moduloLargo - 0.1 * (m.palletsPorNivel + 1)) / m.palletsPorNivel;
  const racks = [];
  const etiquetas = [];
  const zonas = [...dep.zonas, ...(dep.sinUbicar.length ? [{ zona: 'Sin ubicar', pasillos: dep.sinUbicar }] : [])];
  let x = 0;
  let fondo = 0;
  for (const z of zonas) {
    const x0 = x;
    const filas = z.pasillos.length ? z.pasillos : [{ id: `vacio-${z.zona}`, num: '', productos: [], vacio: true }];
    for (const p of filas) {
      const modulos = Math.max(1, Math.ceil(p.productos.length / lugaresPorModulo));
      const largo = modulos * paso + m.columna;
      const cajas = p.productos.map((prod, i) => {
        const modulo = Math.floor(i / lugaresPorModulo);
        const resto = i % lugaresPorModulo;
        const nivel = Math.floor(resto / m.palletsPorNivel);
        const lugar = resto % m.palletsPorNivel;
        return {
          sku: prod.sku, familia: prod.familia, color: colorFamilia(prod.familia),
          x: x + m.profundidad / 2,
          y: nivel * altoNivel + 0.08 + (altoNivel * 0.62) / 2,
          z: modulo * paso + m.columna + 0.1 + lugar * (largoPallet + 0.1) + largoPallet / 2,
          w: m.profundidad * 0.9, h: altoNivel * 0.62, d: largoPallet,
        };
      });
      racks.push({ id: p.vacio ? p.id : p.id, zona: z.zona, etiqueta: p.vacio ? '' : String(p.num).slice(0, 14), x, ancho: m.profundidad, largo, modulos, niveles: m.niveles, alto: m.alto, altoNivel, paso, columna: m.columna, cajas, vacio: p.vacio || !p.productos.length, tocable: !p.vacio });
      fondo = Math.max(fondo, largo);
      x += m.profundidad + m.pasillo;
    }
    etiquetas.push({ texto: z.zona === 'Sin ubicar' ? 'Sin ubicar' : `Zona ${z.zona}`, x: (x0 + x - m.pasillo) / 2, z: null, vacio: !z.pasillos.length });
    x += m.separacionZonas;
  }
  const ancho = Math.max(x - m.separacionZonas - m.pasillo, m.profundidad);
  const largo = Math.max(fondo, paso);
  // Los carteles de zona van al frente (del lado de la cámara), un poco delante de los racks.
  for (const e of etiquetas) e.z = largo + 1.6;
  return { racks, etiquetas, ancho, largo, alto: m.alto, pasillo: m.pasillo };
}
