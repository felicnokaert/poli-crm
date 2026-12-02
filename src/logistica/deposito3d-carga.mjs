// 02/12 (Felipe: «STOCK REAL dibujado»): lo que hay sobre cada pallet, a escala y en cantidad. Lógica pura.
//  - Tambores de 200 L (Ø 0,585 m, 0,88 m de alto), 4 por pallet: ISOCIANATO rojo, POLIOL azul, el resto plateado.
//  - Cajas con sus medidas reales (las de Stock → Clasificar: alto, ancho, profundidad y unidades por caja) o, si no hay,
//    las habituales de su unidad (lata/pomo en cajas de 12, balde, bidón, bolsa…), marcadas «sin medidas».
//  - Cantidad: lo contado. Bultos = unidades ÷ unidades por caja (redondeo para arriba: si quedan 201 y salen 200, se ve
//    1 cajita). Si son más de los que entran en el lugar del pallet, se dibujan los que entran y se avisa «+N».
// El stock no se toca: solo se dibuja.

const sinTilde = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const TAMBOR = { diametro: 0.585, alto: 0.88 };
export const COLOR_ISO = '#c0262d';
export const COLOR_POLIOL = '#1d4ed8';
export const COLOR_TAMBOR = '#c9ccd2';

// Medidas habituales por unidad (metros): ancho × profundidad × alto, y cuántas unidades trae cada bulto.
const POR_UNIDAD = {
  lata: { w: 0.33, d: 0.25, h: 0.27, u: 12 },
  pomo: { w: 0.33, d: 0.25, h: 0.27, u: 12 },
  balde: { w: 0.32, d: 0.32, h: 0.38, u: 1 },
  bidon: { w: 0.3, d: 0.2, h: 0.4, u: 1 },
  bolsa: { w: 0.6, d: 0.4, h: 0.15, u: 1 },
  rollo: { w: 0.3, d: 0.3, h: 1.0, u: 1 },
  tira: { w: 0.4, d: 0.3, h: 0.2, u: 1 },
  caja: { w: 0.4, d: 0.3, h: 0.3, u: 1 },
  kit: { w: 0.4, d: 0.3, h: 0.3, u: 1 },
  maquina: { w: 0.6, d: 0.5, h: 0.6, u: 1 },
};
const GENERICA = { w: 0.4, d: 0.3, h: 0.3, u: 1 };

/** ¿Es un tambor? Por la unidad clasificada, la unidad del conteo o el nombre. */
export function esTambor(p = {}, cfg = {}) {
  const t = sinTilde(`${p.nombre || ''} ${p.sku || ''}`);
  return sinTilde(cfg.um) === 'tambor' || /tambor/.test(sinTilde(p.unidadConteo || p.unidad)) || /\btambor|\btbr\b|\bdrum\b/.test(t);
}

/** Color del tambor: isocianato rojo, poliol azul, el resto plateado. */
export function colorTambor(p = {}) {
  const t = sinTilde(`${p.nombre || ''} ${p.sku || ''} ${p.familia || ''}`);
  if (/isocian|\biso\b|\bmdi\b|parte b|comp(onente)? b\b/.test(t)) return COLOR_ISO;
  if (/poliol|\bpol\b|parte a|comp(onente)? a\b/.test(t)) return COLOR_POLIOL;
  return COLOR_TAMBOR;
}

const kgDe = (presentacion) => { const m = String(presentacion || '').replace(',', '.').match(/(\d+(?:\.\d+)?)\s*kg/i); return m ? Number(m[1]) : 0; };

/** Cuántos bultos (tambores o cajas) hay de un producto, y de qué medida. cfg = fila de stock_sku_config (puede faltar). */
export function bultosDe(p = {}, cfg = {}) {
  const cant = Math.max(0, Number(p.cantidad) || 0);
  if (esTambor(p, cfg)) {
    // contado en kilos: tambores = kilos ÷ kilos por tambor (presentación o 200 kg)
    const porTambor = kgDe(cfg.presentacion) || 200;
    const n = Math.max(0, String(p.unidad || '').toLowerCase() === 'kg' ? Math.ceil(cant / porTambor - 1e-9) : Math.ceil(cant - 1e-9));
    return { forma: 'tambor', n, w: TAMBOR.diametro, d: TAMBOR.diametro, h: TAMBOR.alto, color: colorTambor(p), sinMedidas: false };
  }
  const propias = Number(cfg.caja_ancho_cm) > 0 && Number(cfg.caja_largo_cm) > 0 && Number(cfg.caja_alto_cm) > 0;
  const base = propias
    ? { w: cfg.caja_ancho_cm / 100, d: cfg.caja_largo_cm / 100, h: cfg.caja_alto_cm / 100, u: Number(cfg.unidades_por_caja) || 1 }
    : POR_UNIDAD[sinTilde(cfg.um || p.unidad).replace(/s$/, '')] || GENERICA;
  const u = Math.max(1, Number(cfg.unidades_por_caja) || base.u || 1);
  return { forma: 'caja', n: Math.max(0, Math.ceil(cant / u - 1e-9)), w: base.w, d: base.d, h: base.h, color: null, sinMedidas: !propias && !POR_UNIDAD[sinTilde(cfg.um || p.unidad).replace(/s$/, '')], porCaja: u };
}

/**
 * Acomoda los bultos sobre el pallet: grilla en planta dentro de ancho × largo del lugar y pisos hasta altoMax.
 * Devuelve { items: [{ forma, x, y, z, w, h, d }] (relativos al centro de la tabla del pallet, y = base), extra }.
 */
export function acomodar(b, { ancho = 1.0, largo = 1.2, altoMax = 1.2 } = {}) {
  if (!b || b.n <= 0) return { items: [], extra: 0 };
  // tambores: 2 × 2 por pallet (como en las fotos), aunque sobresalgan apenas
  const nx = b.forma === 'tambor' ? 2 : Math.max(1, Math.floor((ancho + 0.02) / b.w));
  const nz = b.forma === 'tambor' ? 2 : Math.max(1, Math.floor((largo + 0.02) / b.d));
  const pisos = Math.max(1, Math.floor((altoMax + 0.02) / b.h));
  const cap = nx * nz * pisos;
  const n = Math.min(b.n, cap);
  const pasoX = b.forma === 'tambor' ? Math.min(b.w, ancho / 2) : b.w;
  const pasoZ = b.forma === 'tambor' ? Math.min(b.d, largo / 2) : b.d;
  const items = [];
  for (let i = 0; i < n; i += 1) {
    const piso = Math.floor(i / (nx * nz)); const r = i % (nx * nz);
    const ix = r % nx; const iz = Math.floor(r / nx);
    items.push({ forma: b.forma, x: (ix - (nx - 1) / 2) * pasoX, y: piso * b.h, z: (iz - (nz - 1) / 2) * pasoZ, w: b.forma === 'tambor' ? b.w : b.w - 0.01, h: b.h - (b.forma === 'tambor' ? 0 : 0.01), d: b.forma === 'tambor' ? b.d : b.d - 0.01 });
  }
  return { items, extra: b.n - n };
}

/** Productos sin medidas (para completar en Stock → Clasificar). */
export const sinMedidas = (productos = [], configDe = () => ({})) => productos.filter((p) => { const b = bultosDe(p, configDe(p.sku)); return b.forma === 'caja' && b.sinMedidas; });
