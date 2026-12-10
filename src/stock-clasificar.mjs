// 02/12 (Diego, con OK de Felipe): clasificar cada SKU de la hoja de Stock. Se guarda en stock_sku_config (base del CRM):
//   um (unidad de medida), presentacion (cuánto trae cada una), tambor_maquina, conteo y dosificado (tildes).
// Felipe: «no todos los tambores son lo mismo, ni todas las tiras»: la presentación es por SKU. Y «si tocaste tambor, que
// aparezcan las opciones de los kg»: al elegir la unidad se ofrecen presentaciones (las que Diego ya usó con esa unidad
// primero, después las habituales). Lógica pura (la pantalla es StockClasificar.jsx).

export const UNIDADES = ['Tambor', 'Bidón', 'Balde', 'Tira', 'Caja', 'Rollo', 'Bolsa', 'Pomo', 'Lata', 'Kit', 'Máquina', 'Unidad'];

// Presentaciones habituales por unidad (se suman a las que ya cargó Diego).
export const PRESENTACIONES = {
  Tambor: ['200 kg', '210 kg', '220 kg', '225 kg', '240 kg', '250 kg', '1000 kg (IBC)'],
  Bidón: ['5 L', '10 L', '20 L', '25 kg'],
  Balde: ['4 kg', '10 kg', '20 kg', '10 L', '20 L'],
  Tira: ['6 unidades', '10 unidades', '12 unidades', '20 unidades', '24 unidades'],
  Caja: ['6 unidades', '12 unidades', '24 unidades', '50 unidades', '100 unidades'],
  Rollo: ['4 m', '6 m', '10 m', '25 m', '50 m', '1 m x 10 m'],
  Bolsa: ['1 kg', '5 kg', '10 kg', '25 kg'],
  Pomo: ['300 ml', '500 ml', '750 ml', '1 kg'],
  Lata: ['1 L', '4 L', '18 L', '1 kg', '4 kg'],
  Kit: ['1 kit'],
  Máquina: ['1 máquina'],
  Unidad: ['1 unidad'],
};

// Unidades que van a «Tambores y máquinas» por defecto (Diego lo puede destildar).
export const VA_A_TAMBORES = new Set(['Tambor', 'Máquina']);

const sinTilde = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const normSku = (sku) => String(sku || '').trim().toUpperCase();

/** Unidad sugerida por el nombre del producto (o '' si no se puede adivinar). Solo sugiere: decide Diego. */
export function sugerirUnidad(nombre = '', sku = '') {
  const t = ` ${sinTilde(nombre)} ${sinTilde(sku)} `;
  if (/\btambor|\btbr\b|\bibc\b/.test(t)) return 'Tambor';
  if (/\bbidon/.test(t)) return 'Bidón';
  if (/\bbalde/.test(t)) return 'Balde';
  if (/\brollo|\bbobina/.test(t)) return 'Rollo';
  if (/\btira\b/.test(t)) return 'Tira';
  if (/\bcaja\b/.test(t)) return 'Caja';
  if (/\bbolsa\b|\bsaco\b/.test(t)) return 'Bolsa';
  if (/\bmaquina|\bproporcionadora|\bpm-?\d{3}/.test(t)) return 'Máquina';
  if (/\bkit\b/.test(t)) return 'Kit';
  // 10/12: los cartuchos 3M (filtros de máscara) no son pomos; los de sellador sí.
  if (/\bpomo|\baerosol|\bspray\b/.test(t) || (/\bcartucho/.test(t) && !/\b3m\b|filtro|mascar|respirad/.test(t))) return 'Pomo';
  if (/\blata\b/.test(t)) return 'Lata';
  return '';
}

/** Presentación sugerida por el nombre (kg, litros, metros, unidades por pack), o ''. */
export function sugerirPresentacion(nombre = '', unidad = '') {
  const t = sinTilde(nombre);
  const kg = t.match(/(\d+(?:[.,]\d+)?)\s*(kg|kilos?)\b/);
  if (kg) return `${kg[1].replace('.', ',')} kg`;
  const l = t.match(/(\d+(?:[.,]\d+)?)\s*(l|lts?|litros?)\b/);
  if (l) return `${l[1].replace('.', ',')} L`;
  const m = t.match(/(\d+(?:[.,]\d+)?)\s*(m|mts?|metros?)\b/);
  if (m && ['Rollo', 'Tira', ''].includes(unidad)) return `${m[1].replace('.', ',')} m`;
  const pack = t.match(/\bx\s*(\d{1,3})\b/);
  if (pack && ['Tira', 'Caja', ''].includes(unidad)) return `${pack[1]} unidades`;
  return '';
}

/** Opciones de presentación para una unidad: primero las que ya se usaron con esa unidad (más usadas primero),
 *  después las habituales. config: Map sku → fila guardada. */
export function opcionesPresentacion(unidad = '', config = new Map()) {
  if (!unidad) return [];
  const usadas = new Map();
  for (const fila of config.values()) {
    if (fila?.um === unidad && fila.presentacion) usadas.set(fila.presentacion, (usadas.get(fila.presentacion) || 0) + 1);
  }
  const propias = [...usadas.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es', { numeric: true })).map(([p]) => p);
  return [...new Set([...propias, ...(PRESENTACIONES[unidad] || [])])].slice(0, 10);
}

/** ¿Está clasificado? Con unidad y presentación alcanza (los tildes pueden quedar sin decidir). */
// 10/12: en la vista «Depósito» (Diego) alcanza con la unidad.
export const clasificado = (fila, { soloUnidad = false } = {}) => Boolean(fila?.um && (soloUnidad || fila?.presentacion));

/** Cambio de una fila: al elegir Tambor o Máquina por primera vez se tilda «Tambores y máquinas»; si la presentación
 *  estaba vacía y el nombre la dice, se completa. Devuelve la fila nueva (no la guarda). */
export function aplicarCambio(anterior = {}, cambio = {}, nombre = '') {
  const fila = { ...anterior, ...cambio };
  if ('um' in cambio && cambio.um && cambio.um !== anterior.um) {
    if (VA_A_TAMBORES.has(cambio.um) && anterior.tambor_maquina == null) fila.tambor_maquina = true;
    if (!fila.presentacion) fila.presentacion = sugerirPresentacion(nombre, cambio.um) || '';
    // 02/12: con las columnas nuevas (la fila ya las trae), la unidad también tilda su grupo la primera vez
    if (cambio.um === 'Tambor' && 'es_tambor' in anterior && anterior.es_tambor == null) fila.es_tambor = true;
    if (cambio.um === 'Máquina' && 'es_maquina' in anterior && anterior.es_maquina == null) fila.es_maquina = true;
  }
  // tambor_maquina (lo que usaban las pantallas de antes) = tambor o máquina
  if ('es_tambor' in fila || 'es_maquina' in fila) {
    if ('es_tambor' in cambio || 'es_maquina' in cambio || 'um' in cambio) fila.tambor_maquina = fila.es_tambor === true || fila.es_maquina === true;
  }
  return fila;
}

// 02/12 (Felipe: «elegir la familia» y «Productos y kits también dentro de Hoja»): familia propia (pisa la del
// catálogo en la Hoja) y tipo: producto o combo/kit. Si el SKU es un kit de Dosificado, es combo aunque no se marque.
// 03/12 (Felipe): «No es producto» (envíos, fletes, mano de obra, servicios por m²…): no entra al ranking, la ganancia
// por producto ni Gerencia (src/non-product.mjs). Necesita la migración 20261203_gerencia_rapida.sql.
export const TIPOS = [['producto', 'Producto'], ['combo', 'Combo / kit'], ['no_producto', 'No es producto']];
const TIPO_IDS = new Set(TIPOS.map(([id]) => id));
export const tipoDe = (fila = {}, esKit = false) => (TIPO_IDS.has(fila?.tipo) ? fila.tipo : esKit ? 'combo' : 'producto');
/** Desglose de un kit de Dosificado: [{descripcion, cantidad, unidad}] (unidad kg, L o u). */
export function desglose(kit) {
  return (Array.isArray(kit?.componentes) ? kit.componentes : []).map((c) => ({ descripcion: String(c.descripcion || c.sku || '').trim(), sku: c.sku || '', cantidad: Number(String(c.kg ?? '').replace(',', '.')) || 0, unidad: c.unidad || 'kg' }));
}

/** Filas para la base (una por SKU), sin campos de más. */
export function filaParaGuardar(sku, fila = {}, quien = '') {
  const txt = (v, max) => { const s = String(v ?? '').trim().slice(0, max); return s || null; };
  const tri = (v) => (v === true ? true : v === false ? false : null);
  return {
    sku: normSku(sku),
    um: txt(fila.um, 30),
    presentacion: txt(fila.presentacion, 80),
    tambor_maquina: fila.tambor_maquina === true,
    conteo: tri(fila.conteo),
    dosificado: tri(fila.dosificado),
    // familia y tipo (vacío = la del catálogo / la automática)
    familia: txt(fila.familia, 60),
    tipo: TIPO_IDS.has(fila.tipo) ? fila.tipo : null,
    // 02/12 (Depósito 3D con stock real): medidas de la caja y unidades por caja. Solo si la fila las trae (sin la
    // migración 20261202_stock_sku_config_caja la base no tiene esas columnas).
    ...(CAMPOS_CAJA.some((k) => k in fila) ? medidasCaja(fila) : {}),
    // 02/12 (Felipe): medidas del PAQUETE de envío (lo que se le pasa a Zipnova), aparte de la caja de N
    ...(CAMPOS_PAQUETE.some((k) => k in fila) ? medidasPaquete(fila) : {}),
    // 02/12: Tambores / Máquinas separados, stock mínimo y demora (solo si la fila los trae: migración 20261202_stock_tambores_maquinas)
    ...(CAMPOS_TM.some((k) => k in fila) ? camposTM(fila) : {}),
    // 6/12 (Felipe): «Repuesto» junto a Tambor y Máquina. Solo si la fila lo trae (la base tiene la columna es_repuesto
    // únicamente con la migración 20261206_stock_repuesto_preparador; sin ella nunca se manda y nada se rompe).
    ...('es_repuesto' in fila ? { es_repuesto: fila.es_repuesto === true ? true : fila.es_repuesto === false ? false : null } : {}),
    // 6/12 (Felipe): subfamilia propia y «Ocultar» (productos que no usamos). Solo si la fila los trae: sin la migración
    // 20261206_stock_v2.sql la base no tiene esas columnas y nunca se mandan.
    ...('subfamilia' in fila ? { subfamilia: txt(fila.subfamilia, 60) } : {}),
    ...('oculto' in fila ? { oculto: fila.oculto === true } : {}),
    updated_at: new Date().toISOString(),
    updated_by: String(quien || '').slice(0, 120) || null,
  };
}

/** Filtro de la pestaña: 'sin' (sin clasificar), 'con' (clasificados), 'tambores', '' (todos). */
export function filtrarClasificar(rows = [], config = new Map(), estado = '', opciones = {}) {
  if (!estado) return rows;
  return rows.filter((row) => {
    const fila = config.get(normSku(row.sku));
    if (estado === 'sin') return !clasificado(fila, opciones);
    if (estado === 'con') return clasificado(fila, opciones);
    if (estado === 'tambores') return fila?.tambor_maquina === true;
    if (estado === 'combos') return row.tipo === 'combo';
    return true;
  });
}

/** 02/12 (Felipe): filtros de Clasificar además de las pestañas. f = { tipo: ''|'producto'|'combo', zona: ''|'-'|'A',
 *  pasillo, um: ''|'-'|unidad, tambor_maquina|conteo|dosificado: ''|'si'|'no'|'sin' }. ubicDe(sku) → { zona, pasillo }. */
export function filtrarMas(rows = [], config = new Map(), f = {}, ubicDe = () => ({ zona: '', pasillo: '' })) {
  const tilde = (v, quiero) => (!quiero ? true : quiero === 'si' ? v === true : quiero === 'no' ? v === false : v == null);
  return rows.filter((row) => {
    const fila = config.get(normSku(row.sku)) || {};
    if (f.tipo && (row.tipo || 'producto') !== f.tipo) return false;
    if (f.um === '-' ? fila.um : f.um && fila.um !== f.um) return false;
    for (const k of ['tambor_maquina', 'es_tambor', 'es_maquina', 'es_repuesto', 'conteo', 'dosificado']) if (!tilde(fila[k] ?? null, f[k])) return false;
    if (f.zona || f.pasillo) {
      const u = ubicDe(row.sku);
      if (f.zona === '-' ? u.zona : f.zona && u.zona !== f.zona) return false;
      if (f.pasillo && u.pasillo !== f.pasillo) return false;
    }
    // 6/12: preparador ('-' = sin preparador) y medidas del paquete ('faltan' | 'completas')
    if (f.prep) { const p = ubicDe(row.sku).prep || ''; if (f.prep === '-' ? p : p !== f.prep) return false; }
    if (f.medidas === 'faltan' && paqueteCompleto(fila)) return false;
    if (f.medidas === 'completas' && !paqueteCompleto(fila)) return false;
    return true;
  });
}

export const CAMPOS_CAJA = ['caja_alto_cm', 'caja_ancho_cm', 'caja_largo_cm', 'unidades_por_caja'];
/** Medidas de la caja saneadas: cm entre 1 y 300 (vacío = null), unidades por caja entero ≥ 1. */
export function medidasCaja(fila = {}) {
  const cm = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n >= 1 && n <= 300 ? Math.round(n * 10) / 10 : null; };
  const u = Math.round(Number(fila.unidades_por_caja));
  return { caja_alto_cm: cm(fila.caja_alto_cm), caja_ancho_cm: cm(fila.caja_ancho_cm), caja_largo_cm: cm(fila.caja_largo_cm), unidades_por_caja: Number.isFinite(u) && u >= 1 ? Math.min(u, 10000) : null };
}

export const CAMPOS_TM = ['es_tambor', 'es_maquina', 'stock_minimo', 'demora_dias'];
/** Tambor/máquina (sí/no/sin decidir), stock mínimo (≥ 0) y demora de entrega en días (0 a 365), saneados. */
export function camposTM(fila = {}) {
  const tri = (v) => (v === true ? true : v === false ? false : null);
  const num = (v) => { if (v === '' || v == null) return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; };
  const dias = num(fila.demora_dias);
  return { es_tambor: tri(fila.es_tambor), es_maquina: tri(fila.es_maquina), stock_minimo: num(fila.stock_minimo), demora_dias: dias == null ? null : Math.min(365, Math.round(dias)) };
}

// 02/12 (Felipe): el CSV de Zipnova son las medidas del PAQUETE de envío (el bulto que se despacha), no la caja de N.
// Se guardan aparte: alto, ancho, largo (cm) y peso (kg). Vacío = null.
export const CAMPOS_PAQUETE = ['paquete_alto_cm', 'paquete_ancho_cm', 'paquete_largo_cm', 'paquete_peso_kg'];
export function medidasPaquete(fila = {}) {
  const num = (v, min, max, dec) => { const n = Number(String(v ?? '').replace(',', '.')); if (!Number.isFinite(n) || n < min || n > max || String(v ?? '').trim() === '') return null; const f = 10 ** dec; return Math.round(n * f) / f; };
  return {
    paquete_alto_cm: num(fila.paquete_alto_cm, 1, 300, 1), paquete_ancho_cm: num(fila.paquete_ancho_cm, 1, 300, 1),
    paquete_largo_cm: num(fila.paquete_largo_cm, 1, 300, 1), paquete_peso_kg: num(fila.paquete_peso_kg, 0.001, 2000, 3),
  };
}

/** 6/12: ¿el paquete de envío tiene alto, ancho, largo y peso? (lo que el botón «Medidas del paquete» busca) */
export const paqueteCompleto = (fila = {}) => CAMPOS_PAQUETE.every((k) => fila?.[k] != null && fila[k] !== '' && Number(fila[k]) > 0);

// Lo que acepta la base (CHECK de 20261202_stock_sku_config_paquete): cm entre 1 y 300; peso > 0 y hasta 2000 kg.
export const paqueteValido = (k, v) => { const n = Number(v); return Number.isFinite(n) && (k === 'paquete_peso_kg' ? n > 0 && n <= 2000 : n >= 1 && n <= 300); };

/** Lo que el botón de Zipnova completa en una fila: SOLO los campos del paquete vacíos (no pisa lo cargado) y SOLO
 *  valores que la base acepta. { cambio, salteados } (salteados = medidas del CSV fuera de rango que no se cargan). */
export function revisarPaquete(fila = {}, zip = null) {
  if (!zip) return { cambio: {}, salteados: 0 };
  const de = { paquete_alto_cm: zip.alto_cm, paquete_ancho_cm: zip.ancho_cm, paquete_largo_cm: zip.largo_cm, paquete_peso_kg: zip.peso_kg };
  const cambio = {}; let salteados = 0;
  for (const k of CAMPOS_PAQUETE) {
    if (!(fila[k] == null || fila[k] === '') || de[k] == null) continue;
    if (paqueteValido(k, de[k])) cambio[k] = de[k]; else salteados += 1;
  }
  return { cambio, salteados };
}
export const completarPaquete = (fila = {}, zip = null) => revisarPaquete(fila, zip).cambio;

// 6/12 (Felipe: «ocultar productos que no usamos»): oculto = no aparece en ninguna lista de Stock (se ve solo en el
// filtro «Ocultos»). Distinto de «Eliminar» (productos_eliminados: desaparece de toda la app). Sin la columna oculto en la
// base, se guarda como eliminado con motivo «Oculto» (ver productos-eliminados.mjs), que tampoco sale de Stock.
export const sinColumnaNueva = (error, columna) => new RegExp(columna, 'i').test(String(error?.message || error || '')) && /column|schema cache|could not find/i.test(String(error?.message || error || ''));

/** SKU ocultos: los de la clasificación (oculto = true) más los guardados como «Oculto» en eliminados. */
export function skusOcultos(config = new Map(), ocultosEliminados = new Set()) {
  const out = new Set(ocultosEliminados);
  for (const [sku, fila] of config || new Map()) if (fila?.oculto === true) out.add(normSku(sku));
  return out;
}

/** Saca de una lista lo oculto. */
export const sinOcultos = (rows = [], ocultos = new Set(), campo = 'sku') => (ocultos.size ? rows.filter((row) => !ocultos.has(normSku(row?.[campo]))) : rows);

/** Subfamilia elegida para el SKU (pisa la del catálogo); la familia propia sin subfamilia la deja vacía. */
export function conFamiliaPropia(row, fila = null) {
  if (!fila) return row;
  const familia = fila.familia || '';
  const sub = fila.subfamilia || '';
  if (!familia && !sub) return row;
  const family = familia || row.family;
  const subfamily = sub || (familia && familia !== row.family ? '' : row.subfamily);
  return { ...row, familyCatalogo: row.familyCatalogo ?? row.family, subfamilyCatalogo: row.subfamilyCatalogo ?? row.subfamily, family, subfamily };
}
