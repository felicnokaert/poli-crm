// Depósito 3D (01/12, Felipe): maqueta esquemática de Villa Domínico y Mar del Plata, dividida en las zonas A, B, C, D y P
// con sus pasillos (etq_config «ubicaciones»: por SKU o por prefijo de familia, ver preparar.mjs). En cada pasillo, lo
// contado en ese depósito, ordenado por familia. Lo que todavía no tiene zona/pasillo va a «Sin ubicar», agrupado por
// familia. Versión 1 sin medidas reales (llegan con las fotos). Lógica pura: la escena 3D solo dibuja esto.
import { ZONAS, ubicacionDe } from './preparar.mjs';
import { pasilloBase } from './zonas-deposito.mjs';

const norm = (sku) => String(sku || '').trim().toUpperCase();
const plain = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const numPasillo = (p) => { const n = parseFloat(String(p).replace(',', '.')); return Number.isFinite(n) ? n : Infinity; };
const porFamilia = (a, b) => plain(a.familia).localeCompare(plain(b.familia), 'es') || plain(a.nombre).localeCompare(plain(b.nombre), 'es');

/**
 * conteos: [{sku, name, depot, count, unit, kgNow, at, by}] (último conteo por depósito y SKU)
 * dep: 'vd' | 'mdq' · ubic: ubicacionesDe(...) · familiaDe(sku) → nombre de familia ('' si no hay)
 */
export function armarDeposito({ conteos = [], dep = 'vd', ubic = null, familiaDe = () => '', slotDe = () => '', zonasDep = null } = {}) {
  // 03/12 (Diego): las zonas salen de «Zonas del depósito» (también las desactivadas, para no perder lo asignado);
  // un depósito sin zonas cargadas sigue con las de siempre. Cada zona lleva su color.
  const lista0 = Array.isArray(zonasDep) && zonasDep.length ? zonasDep : ZONAS.map((codigo) => ({ codigo, color: '' }));
  const colorDe = new Map(lista0.map((z) => [z.codigo, z.color || '']));
  const zonas = new Map(lista0.map((z) => [z.codigo, new Map()]));
  const sinUbicar = new Map();
  let total = 0;
  for (const c of conteos) {
    if (slotDe(c.depot) !== dep) continue;
    const sku = norm(c.sku);
    if (!sku) continue;
    const u = ubicacionDe(sku, ubic);
    const prod = { sku, nombre: c.name || sku, cantidad: c.kgNow != null ? c.kgNow : Number(c.count) || 0, unidad: c.kgNow != null ? 'kg' : String(c.unit || '').toLowerCase(), unidadConteo: String(c.unit || ''), familia: familiaDe(sku) || 'Sin familia', prep: u.prep || '', at: c.at || '', por: c.by || '' };
    total += 1;
    if (u.zona && zonas.has(u.zona)) {
      const pasillos = zonas.get(u.zona);
      const p = pasilloBase(u.pasillo) || '—'; // 03/12: «3-2» (pasillo 3, nivel 2) va al pasillo 3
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
    const pb = pasilloBase(fila.pasillo);
    if (fila.zona && zonas.has(fila.zona) && pb && !zonas.get(fila.zona).has(pb)) zonas.get(fila.zona).set(pb, []);
  }
  const lista = [...zonas.entries()].map(([zona, pasillos]) => ({
    zona,
    color: colorDe.get(zona) || '',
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

/**
 * Maqueta v3 (02/12, Felipe: videos + dibujo de Villa Domínico): el galpón real (ver GALPONES en deposito3d-config.mjs).
 * Coordenadas en metros: x de la pared izquierda (0) a la derecha (ancho); z del fondo (0) al frente (largo), del lado de
 * la cámara. Cada hilera es una zona (A, B, C, D); los pasillos cargados de esa zona ocupan tramos de la hilera desde el
 * frente hacia el fondo, con lo contado en pallets del color de su familia. La zona P va arriba de la losa. Lo sin
 * ubicar, en pallets en el piso cerca del frente. Devuelve lo mismo que maqueta() + `edificio` (losa, escalera, paredes).
 */
export function maquetaGalpon(dep, medidas, galpon) {
  const m = medidas;
  const g = galpon;
  const paso = m.moduloLargo + m.columna;
  const largoPallet = (m.moduloLargo - 0.1 * (m.palletsPorNivel + 1)) / m.palletsPorNivel;
  const racks = [];
  const etiquetas = [];
  let fueraDeLugar = 0;
  const losa = {
    x0: g.ancho - g.losa.fondo, x1: g.ancho,
    z1: g.largo - g.escalera.desdeFrente - g.escalera.ancho, alto: g.losa.alto, espesor: g.losa.espesor || 0.25,
  };
  losa.z0 = losa.z1 - g.losa.largo;
  const escalera = { x0: losa.x0, x1: g.ancho, z0: losa.z1, z1: losa.z1 + g.escalera.ancho, alto: losa.alto + losa.espesor };
  const pasillosDe = (zona) => (dep.zonas.find((z) => z.zona === zona)?.pasillos || []);

  // Llena una hilera (uno o dos lados) con los pasillos de la zona, del frente (z1) hacia el fondo (z0).
  function hilera({ zona, lados, z0, z1, alto, niveles, prof, y0 = 0, pasilloLado, modulos = 0 }) {
    const altoNivel = alto / niveles;
    const lugares = m.palletsPorNivel * niveles;
    const capacidad = modulos > 0 ? modulos : Math.max(1, Math.floor((z1 - z0 - m.columna) / paso));
    const cola = pasillosDe(zona).map((p) => ({ ...p }));
    for (let lado = 0; lado < lados.length; lado += 1) {
      const x = lados[lado];
      let usados = 0;
      while (cola.length && usados < capacidad) {
        const p = cola.shift();
        const quiere = Math.max(1, Math.ceil(p.productos.length / lugares));
        const mods = Math.min(quiere, capacidad - usados);
        const entran = p.productos.slice(0, mods * lugares);
        fueraDeLugar += p.productos.length - entran.length;
        const segZ0 = z1 - (usados + mods) * paso - m.columna;
        const cajas = entran.map((prod, i) => {
          const modulo = Math.floor(i / lugares);
          const resto = i % lugares;
          const nivel = Math.floor(resto / m.palletsPorNivel);
          const lugar = resto % m.palletsPorNivel;
          return {
            sku: prod.sku, familia: prod.familia, color: colorFamilia(prod.familia),
            x: x + prof / 2,
            y: y0 + nivel * altoNivel + 0.08 + (altoNivel * 0.62) / 2,
            z: segZ0 + modulo * paso + m.columna + 0.1 + lugar * (largoPallet + 0.1) + largoPallet / 2,
            w: prof * 0.9, h: altoNivel * 0.62, d: largoPallet,
          };
        });
        racks.push({ id: p.id, zona, etiqueta: String(p.num).slice(0, 14), x, ancho: prof, z0: segZ0, y0, largo: mods * paso + m.columna, modulos: mods, niveles, alto, altoNivel, paso, columna: m.columna, cajas, vacio: !cajas.length, tocable: true, pasilloLado: lados.length === 2 ? (lado === 0 ? -1 : 1) : pasilloLado });
        usados += mods;
      }
      // el resto de la hilera: racks vacíos (no se tocan)
      if (usados < capacidad) {
        const mods = capacidad - usados;
        const segZ0 = z1 - capacidad * paso - m.columna;
        racks.push({ id: `vacio-${zona}-${lado}`, zona, etiqueta: '', x, ancho: prof, z0: segZ0, y0, largo: mods * paso + m.columna, modulos: mods, niveles, alto, altoNivel, paso, columna: m.columna, cajas: [], vacio: true, tocable: false, pasilloLado });
      }
    }
    for (const p of cola) fueraDeLugar += p.productos.length; // no entró en la hilera
  }

  // Hileras de racks altos, de izquierda a derecha
  const p1 = m.profundidad;
  let x = g.margenPared;
  const zFrente = g.largo - g.frenteLibre;
  for (const f of g.filas) {
    const ancho = f.lados === 2 ? p1 * 2 + 0.1 : p1;
    const x0 = f.contra === 'derecha' ? g.ancho - g.margenPared - ancho : x;
    const lados = f.lados === 2 ? [x0, x0 + p1 + 0.1] : [x0];
    // con `modulos`, la hilera arranca en la pared del fondo y tiene solo esos racks; sin, ocupa hasta el frente
    const z1 = f.modulos ? g.fondoLibre + f.modulos * paso + m.columna : f.hastaLosa ? losa.z0 - 0.5 : zFrente;
    hilera({ zona: f.zona, lados, z0: g.fondoLibre, z1, alto: m.alto, niveles: m.niveles, prof: p1, pasilloLado: f.contra === 'derecha' ? -1 : 1, modulos: f.modulos || 0 });
    etiquetas.push({ texto: `Zona ${f.zona}`, x: x0 + ancho / 2, z: z1 + 1.6, y: m.alto + 1.9, vacio: !pasillosDe(f.zona).length });
    x = x0 + ancho + m.pasillo;
  }

  // Zonas que todavía no tienen hilera dibujada (p. ej. D): lo suyo no entra en el plano (se avisa)
  for (const z of dep.zonas) {
    if (z.zona === g.zonaLosa || g.filas.some((f) => f.zona === z.zona)) continue;
    for (const p of z.pasillos) fueraDeLugar += p.productos.length;
  }

  // Abajo de la losa: las estanterías de 2 m (todavía sin zona)
  const bl = g.bajoLosa;
  for (let i = 0; i < bl.filas; i += 1) {
    const bx = g.ancho - g.margenPared - bl.profundidad - i * (bl.profundidad + 2.4);
    const mods = bl.modulos || Math.max(1, Math.floor((losa.z1 - losa.z0 - 1 - m.columna) / paso));
    racks.push({ id: `bajo-losa-${i}`, zona: 'Bajo losa', etiqueta: '', x: bx, ancho: bl.profundidad, z0: losa.z1 - 0.5 - mods * paso - m.columna, y0: 0, largo: mods * paso + m.columna, modulos: mods, niveles: bl.niveles, alto: bl.alto, altoNivel: bl.alto / bl.niveles, paso, columna: m.columna, cajas: [], vacio: true, tocable: false, pasilloLado: -1 });
  }
  etiquetas.push({ texto: 'Bajo losa', x: losa.x0 + 1.2, z: losa.z1 - 0.3, y: losa.alto - 0.6, vacio: true });

  // Arriba de la losa: la zona P, en pallets apoyados sobre la losa (sin estantería: en el video la mercadería está suelta)
  const yLosa = losa.alto + losa.espesor;
  const porFilaLosa = Math.max(1, Math.floor((losa.z1 - losa.z0 - 0.6) / 1.4));
  const filasLosa = Math.max(1, Math.floor((g.losa.fondo - 1.2) / 1.3));
  let kl = 0;
  for (const p of pasillosDe(g.zonaLosa)) {
    const cajas = [];
    for (const prod of p.productos) {
      if (kl >= porFilaLosa * filasLosa) { fueraDeLugar += 1; continue; }
      const fila = Math.floor(kl / porFilaLosa);
      cajas.push({ sku: prod.sku, familia: prod.familia, color: colorFamilia(prod.familia), x: g.ancho - 0.9 - fila * 1.3, y: yLosa + 0.08 + 0.45, z: losa.z0 + 0.9 + (kl % porFilaLosa) * 1.4, w: 1.0, h: 0.9, d: 1.2 });
      kl += 1;
    }
    if (cajas.length) {
      const xs = cajas.map((c) => c.x); const zs = cajas.map((c) => c.z);
      racks.push({ id: p.id, zona: g.zonaLosa, etiqueta: String(p.num).slice(0, 14), tipo: 'piso', x: Math.min(...xs) - 0.5, ancho: 1, z0: Math.min(...zs) - 0.6, y0: yLosa, largo: Math.max(...zs) - Math.min(...zs) + 1.2, modulos: 0, niveles: 1, alto: 1.1, altoNivel: 1.1, paso, columna: m.columna, cajas, vacio: false, tocable: true, pasilloLado: -1 });
    }
  }
  etiquetas.push({ texto: `Zona ${g.zonaLosa} (losa)`, x: losa.x0 + g.losa.fondo / 2, z: losa.z1 + 0.2, y: yLosa + 2.6, vacio: !pasillosDe(g.zonaLosa).length });

  // Sin ubicar: pallets en el piso cerca del frente, una fila por familia (dos filas de lugares como máximo)
  const porFila = Math.max(1, Math.floor((losa.x0 - 2) / 1.3));
  let k = 0;
  for (const fam of dep.sinUbicar) {
    const cajas = [];
    for (const prod of fam.productos) {
      if (k >= porFila * 2) { fueraDeLugar += 1; continue; }
      const fila = Math.floor(k / porFila);
      cajas.push({ sku: prod.sku, familia: prod.familia, color: colorFamilia(prod.familia), x: 1.5 + (k % porFila) * 1.3, y: 0.08 + 0.5, z: g.largo - 2.6 + fila * 1.3, w: 1.0, h: 1.0, d: 1.2 });
      k += 1;
    }
    if (cajas.length) racks.push({ id: fam.id, zona: 'Sin ubicar', etiqueta: '', tipo: 'piso', x: Math.min(...cajas.map((c) => c.x)) - 0.5, ancho: 1, z0: g.largo - 3.3, y0: 0, largo: 2.6, modulos: 0, niveles: 1, alto: 1.2, altoNivel: 1.2, paso, columna: m.columna, cajas, vacio: false, tocable: true, pasilloLado: 1 });
  }
  if (dep.sinUbicar.length) etiquetas.push({ texto: 'Sin ubicar', x: 1.5 + Math.min(porFila, k) * 0.65, z: g.largo - 0.8, y: 2.6, vacio: false });

  return {
    racks, etiquetas, ancho: g.ancho, largo: g.largo, alto: m.alto, pasillo: m.pasillo, fueraDeLugar,
    edificio: { ancho: g.ancho, largo: g.largo, losa, escalera },
  };
}
