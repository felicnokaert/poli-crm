// 02/12 (Diego, vía orquestador): «Tambores y máquinas» = los SKU tildados en Stock → Clasificar. Para Gerencia y
// Expedición (y administradores): lo último contado en cada depósito con la presentación al lado, p. ej.
// «3 × 250 kg = 750 kg». Lógica pura (la pantalla es GerenciaStock.jsx (sinPlata)).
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

// ── 02/12 (Felipe y Diego): «Tambores» y «Máquinas y repuestos» SEPARADOS (antes un solo tilde tambor_maquina).
//  - Tambores: los que Diego tilda (es_tambor). Gerencia ve el stock por depósito con la presentación.
//  - Máquinas y repuestos: los que Diego tilda (es_maquina). Mientras no haya tildado ninguno, entra sola la familia PURMAC.
//  - Stock mínimo por SKU (stock_minimo): lo que queda por debajo va arriba y avisa en la campanita.
//  Compatibilidad: sin las columnas nuevas, tambor_maquina + unidad «Tambor» decide el grupo.
export const FAMILIA_MAQUINAS = /purmac/i;
export const esTamborCfg = (f = {}) => f.es_tambor === true || (f.es_tambor == null && f.tambor_maquina === true && f.um === 'Tambor');
export const esMaquinaCfg = (f = {}) => f.es_maquina === true || (f.es_maquina == null && f.tambor_maquina === true && f.um !== 'Tambor');

/** Qué SKU van en cada grupo. familias: Map sku → familia (catálogo o la de Clasificar). */
export function gruposTM(config = new Map(), familias = new Map()) {
  const tambores = new Set(); const maquinas = new Set();
  let diegoTildoMaquinas = false;
  for (const [sku, f] of config) { if (sku !== SKU_INTERRUPTOR && f?.es_maquina === true) diegoTildoMaquinas = true; }
  for (const [sku, f] of config) {
    if (sku === SKU_INTERRUPTOR) continue;
    if (esTamborCfg(f)) tambores.add(norm(sku));
    // 6/12 (Felipe): «Repuesto» también se tilda en Clasificar; los repuestos viven en el grupo de máquinas y repuestos
    if (esMaquinaCfg(f) || f?.es_repuesto === true) maquinas.add(norm(sku));
  }
  if (!diegoTildoMaquinas) {
    for (const [sku, fam] of familias) {
      const k = norm(sku); const f = config.get(k) || config.get(sku) || {};
      if (FAMILIA_MAQUINAS.test(f.familia || fam || '') && f.es_maquina !== false && !tambores.has(k)) maquinas.add(k);
    }
  }
  return { tambores, maquinas, porDefecto: !diegoTildoMaquinas };
}

/** Filas de un grupo con lo último contado, el total y si está bajo el mínimo (los bajos primero). */
export function filasGrupo(skus = new Set(), config = new Map(), counts = [], nombres = new Map()) {
  const porSku = new Map();
  for (const c of counts) { const k = norm(c.sku); if (!porSku.has(k)) porSku.set(k, []); porSku.get(k).push(c); }
  const out = [...skus].map((sku) => {
    const f = config.get(sku) || {};
    const contados = (porSku.get(sku) || []).sort((a, b) => String(a.depot).localeCompare(String(b.depot), 'es'));
    const total = contados.reduce((n, c) => n + (Number(c.count) || 0), 0);
    const minimo = f.stock_minimo == null || f.stock_minimo === '' ? null : Number(f.stock_minimo);
    return {
      // si el conteo no trae nombre (latestCounts pone el SKU), va el del catálogo; nombreCatalogo separa máquinas/repuestos
      sku, nombre: (contados[0]?.name && norm(contados[0].name) !== sku ? contados[0].name : '') || nombres.get(sku) || '', nombreCatalogo: nombres.get(sku) || '', um: f.um || '', presentacion: f.presentacion || '',
      depositos: contados.map((c) => ({ deposito: c.depot, texto: textoConteo(c, f.presentacion, f.um), at: c.at, por: c.by, cantidad: Number(c.count) || 0, unidad: c.unit || '' })),
      contado: contados.length > 0, total, minimo, demora: f.demora_dias ?? null,
      repuesto: f.es_repuesto === true ? true : f.es_repuesto === false ? false : null,
      bajo: minimo != null && total < minimo,
    };
  });
  return out.sort((a, b) => Number(b.bajo) - Number(a.bajo) || a.nombre.localeCompare(b.nombre, 'es') || a.sku.localeCompare(b.sku));
}

// 02/12 (testeo del orquestador): con UN solo tilde, los operarios verían un solo producto. Por eso «solo lo tildado» es un
// interruptor que prende Diego cuando termina de tildar (apagado por defecto). Se guarda como una fila especial de
// stock_sku_config (no es un producto): conteo/dosificado = true → ese interruptor prendido.
export const SKU_INTERRUPTOR = '__SOLO_TILDADOS__';

/** Filtro de Conteo/Dosificado según los tildes: lo destildado nunca; con el interruptor prendido, solo lo tildado. */
export function filtroTildes(config = new Map(), campo = 'conteo') {
  const solo = config.get(SKU_INTERRUPTOR)?.[campo] === true;
  const si = new Set(); const no = new Set();
  for (const [sku, fila] of config) {
    if (sku === SKU_INTERRUPTOR) continue;
    if (fila?.[campo] === true) si.add(norm(sku)); else if (fila?.[campo] === false) no.add(norm(sku));
  }
  if (solo && si.size) return (sku) => si.has(norm(sku));
  if (!no.size) return null;
  return (sku) => !no.has(norm(sku));
}

// 03/12 (Felipe: «tambores, máquinas y repuestos» dentro de Depósito): «Repuestos» no es una clasificación de Stock.
// Dentro del grupo de máquinas se separa por el NOMBRE: es máquina (o equipo completo) si empieza con «Máquina»,
// «Airless sprayer», «Pulverizador», «PMA…», «Graco Reactor», «Bomba de trasvase», «Compresor», «Pistola», «Spray gun»…
// y no es un kit de reparación; lo demás (o-rings, kits, válvulas, boquillas) es repuesto.
const NOMBRE_MAQUINA = /^(purmac\s+)?(m[aá]quina|airless\s+sprayer|pulverizador|pma(\b|\d)|graco\s+reactor|bomba\s+de\s+trasvase|compresor|desbastadora|gr[uú]a|soldadora|pistola|spray\s+gun|hidrolavadora|generador)/i;
const NOMBRE_REPUESTO = /\b(kit|kits|repair|repuesto|reparaci[oó]n)\b/i;
export const esMaquinaPorNombre = (nombre = '') => NOMBRE_MAQUINA.test(String(nombre).trim()) && !NOMBRE_REPUESTO.test(String(nombre));

/** Filas del grupo de máquinas → { maquinas, repuestos } (sin nombre: queda como máquina, para no esconderla). */
export function separarMaquinas(filas = []) {
  const maquinas = []; const repuestos = [];
  for (const f of filas) {
    const n = f?.nombreCatalogo || f?.nombre || '';
    // 6/12: lo que Diego tildó (Repuesto sí / no) manda; sin tilde, el nombre decide como antes
    const esRepuesto = f?.repuesto === true ? true : f?.repuesto === false ? false : !(!n || esMaquinaPorNombre(n));
    (esRepuesto ? repuestos : maquinas).push(f);
  }
  return { maquinas, repuestos };
}

// 03/12 (Felipe: Expedición ve SU depósito, con lupa y filtros). Comparación sin acentos ni mayúsculas
// («Villa Dominico» = «Villa Domínico»).
const sinAcento = (s = '') => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
export const mismoDeposito = (a, b) => sinAcento(a) === sinAcento(b);

/** Depósitos que aparecen en lo contado, sin repetir (ordenados). */
export function depositosDe(filas = []) {
  const vistos = new Map();
  for (const f of filas) for (const d of f?.depositos || []) if (d?.deposito && !vistos.has(sinAcento(d.deposito))) vistos.set(sinAcento(d.deposito), d.deposito);
  return [...vistos.values()].sort((a, b) => a.localeCompare(b, 'es'));
}

/** Filtra filas de filasGrupo: texto (nombre o SKU), depósito (deja solo lo contado ahí), solo lo que hay, bajo el mínimo. */
export function filtrarTM(filas = [], { texto = '', deposito = '', soloHay = false, soloBajos = false } = {}) {
  const q = sinAcento(texto);
  return filas
    .map((f) => (deposito ? { ...f, depositos: (f.depositos || []).filter((d) => mismoDeposito(d.deposito, deposito)) } : f))
    .filter((f) => !q || sinAcento(`${f.nombre} ${f.sku} ${f.nombreCatalogo || ''}`).includes(q))
    .filter((f) => !soloHay || (f.depositos || []).some((d) => Number(d.cantidad) > 0))
    .filter((f) => !soloBajos || f.bajo);
}
