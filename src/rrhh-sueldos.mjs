// RRHH → «Sueldos» (07/12, Felipe: «los sueldos que se calculen solos y que la proyección de caja los reste el primer día
// hábil de cada mes»). Lógica pura (sin React ni base): la usan la pestaña de RRHH (src/RrhhSueldos.jsx, con la sesión de
// quien mira: solo lectores de RRHH) y el servidor (lib/rrhh-sueldos.mjs), que a la proyección de caja le pasa SOLO el
// total por empresa, nunca el de una persona.
//
// Por persona: categoría del convenio (CCT 797/22) → escala que carga RRHH (básico REMUNERATIVO y suma NO REMUNERATIVA,
// separados como en el recibo) × paritarias acumuladas (% por mes) + antigüedad (% por año sobre lo remunerativo, si la
// escala lo define) → ajuste por el último recibo (bruto o neto real contra lo estimado para ese mes) → cargas sociales
// del empleador (% editable, solo sobre lo remunerativo). Fuera de convenio: lo que cobra hoy, a mano.
// NO trae valores de la escala: los carga RRHH desde la escala publicada por el sindicato o la cámara del plástico.

export const SUELDOS_CONFIG_ID = 'principal';
export const CONVENIO = 'CCT 797/22';
/** Aportes del empleado por ley (jubilación 11 % + PAMI 3 % + obra social 3 %): solo para pasar un neto a bruto. */
export const APORTES_LEY = 17;
export const SIN_RAZON_SOCIAL = 'Sin razón social';
/** Una empresa con menos personas que esto no se muestra sola fuera de RRHH (su total diría el sueldo de alguien). */
export const MIN_PERSONAS_TOTAL = 3;
export const AJUSTE_MIN = 0.5;
export const AJUSTE_MAX = 2;
export const PARTES = [
  { id: 'ambos', label: 'Remunerativo y no remunerativo' },
  { id: 'remunerativo', label: 'Solo remunerativo' },
  { id: 'no_remunerativo', label: 'Solo no remunerativo' },
];

/** De dónde sacar la escala (se muestra en la pantalla; la app no inventa montos). */
export const AYUDA_ESCALA = 'Los montos salen de la escala salarial vigente del CCT 797/22 (plástico) que publican el sindicato (UOYEP) y la cámara (CAIP) con cada acuerdo paritario, o del estudio contable que liquida los sueldos.';

export const CONFIG_VACIA = Object.freeze({ escala: [], escalaDesde: '', paritarias: [], cargasPct: null, aportesPct: APORTES_LEY, antiguedadPct: null, sac: true });

/** Datos de EJEMPLO para ver cómo funciona sin la tabla (no son valores reales: se muestran con la marca «ejemplo»). */
export const EJEMPLO = Object.freeze({
  config: {
    escala: [
      { categoria: 'Ejemplo A', remunerativo: 1000000, noRemunerativo: 100000 },
      { categoria: 'Ejemplo B', remunerativo: 1200000, noRemunerativo: 120000 },
    ],
    escalaDesde: '2026-10', paritarias: [{ mes: '2026-11', pct: 2, aplica: 'ambos' }], cargasPct: 25, aportesPct: APORTES_LEY, antiguedadPct: 1, sac: true,
  },
});

const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86400000;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const clip = (text, max) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const mesNombre = (ym) => (YM.test(String(ym || '')) ? `${MESES[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}` : '');
export const ymOf = (iso) => String(iso || '').slice(0, 7);
const addDays = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);

export function mesMas(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}
export const mesAnterior = (ym) => mesMas(ym, -1);

/** Número de un campo argentino («1.250.000,50», «25», «2,5»). null si está vacío o no sirve. */
export function parseNumero(value, { max = 1e12, min = 0 } = {}) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) && value >= min && value <= max ? r2(value) : null;
  const text = String(value).trim().replace(/\$|%/g, '').trim();
  if (!text) return null;
  const n = Number(text.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= min && n <= max ? r2(n) : null;
}

/** Configuración validada (escala, paritarias y porcentajes). Lo que no sirve se descarta. */
export function cleanConfig(raw = {}) {
  const escala = [];
  const vistos = new Set();
  for (const row of Array.isArray(raw?.escala) ? raw.escala : []) {
    const categoria = clip(row?.categoria, 60);
    if (!categoria || vistos.has(categoria.toLowerCase())) continue;
    vistos.add(categoria.toLowerCase());
    escala.push({ categoria, remunerativo: parseNumero(row?.remunerativo), noRemunerativo: parseNumero(row?.noRemunerativo) });
    if (escala.length >= 40) break;
  }
  const paritarias = (Array.isArray(raw?.paritarias) ? raw.paritarias : [])
    .map((row) => ({ mes: String(row?.mes || ''), pct: parseNumero(row?.pct, { max: 200 }), aplica: PARTES.some((p) => p.id === row?.aplica) ? row.aplica : 'ambos', nota: clip(row?.nota, 120) }))
    .filter((row) => YM.test(row.mes) && row.pct != null && row.pct > 0)
    .sort((a, b) => a.mes.localeCompare(b.mes))
    .slice(0, 60);
  return {
    escala, paritarias,
    escalaDesde: YM.test(String(raw?.escalaDesde || '')) ? raw.escalaDesde : '',
    cargasPct: parseNumero(raw?.cargasPct, { max: 60 }),
    aportesPct: parseNumero(raw?.aportesPct, { max: 40 }) ?? APORTES_LEY,
    antiguedadPct: parseNumero(raw?.antiguedadPct, { max: 10 }),
    sac: raw?.sac !== false,
  };
}

/** Datos de sueldo de una persona (fila de rrhh_sueldo_legajo), validados. */
export function cleanDatosLegajo(raw = {}) {
  return {
    legajo_id: String(raw?.legajo_id || ''),
    categoria: clip(raw?.categoria, 60),
    remunerativo_manual: parseNumero(raw?.remunerativo_manual),
    no_remunerativo_manual: parseNumero(raw?.no_remunerativo_manual),
    ultimo_bruto: parseNumero(raw?.ultimo_bruto),
    ultimo_neto: parseNumero(raw?.ultimo_neto),
    ultimo_periodo: YM.test(String(raw?.ultimo_periodo || '')) ? raw.ultimo_periodo : '',
    nota: clip(raw?.nota, 200),
  };
}

/** Aumento acumulado de las paritarias cargadas, para una parte, desde el mes de la escala hasta `mes` inclusive. */
export function factorParitaria(paritarias = [], desde = '', mes = '', parte = 'remunerativo') {
  let f = 1;
  for (const p of paritarias) {
    if (desde && p.mes <= desde) continue;
    if (p.mes > mes) continue;
    if (p.aplica !== 'ambos' && p.aplica !== parte) continue;
    f *= 1 + (Number(p.pct) || 0) / 100;
  }
  return f;
}

/** Años de antigüedad cumplidos al último día de `mes` (fecha de ingreso del recibo; si no, la real). */
export function aniosAntiguedad(legajo = {}, mes = '') {
  const ingreso = DATE.test(String(legajo.ingreso_recibo || '')) ? legajo.ingreso_recibo : DATE.test(String(legajo.ingreso_real || '')) ? legajo.ingreso_real : '';
  if (!ingreso || !YM.test(mes)) return 0;
  const [y, m] = mes.split('-').map(Number);
  const fin = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  let anios = Number(fin.slice(0, 4)) - Number(ingreso.slice(0, 4));
  if (fin.slice(5) < ingreso.slice(5)) anios -= 1;
  return Math.max(0, anios);
}

/** Lo que dice la escala (o el sueldo a mano) para un mes, SIN ajustar por el recibo. null si no hay con qué. */
export function baseDelMes(legajo = {}, datos = {}, config = CONFIG_VACIA, mes = '') {
  const manualRem = Number(datos.remunerativo_manual) || 0;
  const manualNo = Number(datos.no_remunerativo_manual) || 0;
  if (manualRem > 0 || manualNo > 0) return { rem: manualRem, noRem: manualNo, antig: 0, fuente: 'manual' };
  if (!datos.categoria) return null;
  const row = (config.escala || []).find((item) => item.categoria.toLowerCase() === String(datos.categoria).toLowerCase());
  if (!row || !(Number(row.remunerativo) > 0 || Number(row.noRemunerativo) > 0)) return null;
  const rem = (Number(row.remunerativo) || 0) * factorParitaria(config.paritarias, config.escalaDesde, mes, 'remunerativo');
  const noRem = (Number(row.noRemunerativo) || 0) * factorParitaria(config.paritarias, config.escalaDesde, mes, 'no_remunerativo');
  const antig = Number(config.antiguedadPct) > 0 ? rem * (Number(config.antiguedadPct) / 100) * aniosAntiguedad(legajo, mes) : 0;
  return { rem, noRem, antig, fuente: 'escala' };
}

/** El último recibo de la persona que sirve para comparar: el más nuevo entre los recibos cargados (mensual) y lo que RRHH
 *  anotó a mano como «último bruto / neto cobrado». */
export function ultimoCobrado(datos = {}, recibos = []) {
  const candidatos = [];
  for (const r of recibos) {
    if ((r.tipo || 'mensual') !== 'mensual' || !YM.test(String(r.periodo || ''))) continue;
    if (Number(r.bruto) > 0 || Number(r.neto) > 0) candidatos.push({ periodo: r.periodo, bruto: Number(r.bruto) || 0, neto: Number(r.neto) || 0, origen: 'recibo' });
  }
  if (YM.test(String(datos.ultimo_periodo || '')) && (Number(datos.ultimo_bruto) > 0 || Number(datos.ultimo_neto) > 0)) {
    candidatos.push({ periodo: datos.ultimo_periodo, bruto: Number(datos.ultimo_bruto) || 0, neto: Number(datos.ultimo_neto) || 0, origen: 'a mano' });
  }
  candidatos.sort((a, b) => b.periodo.localeCompare(a.periodo));
  return candidatos[0] || null;
}

/**
 * Cuánto ajustar lo estimado por lo que de verdad cobró: bruto real ÷ bruto estimado para ese mes (o, si solo hay neto,
 * neto real ÷ neto estimado = remunerativo × (1 − aportes) + no remunerativo). Tope entre 0,5 y 2: si da fuera, se avisa.
 */
export function ajustePorRecibo(legajo, datos, config, recibos = []) {
  const ref = ultimoCobrado(datos, recibos);
  if (!ref) return { factor: 1, ref: null, raro: false };
  const base = baseDelMes(legajo, datos, config, ref.periodo);
  if (!base) return { factor: 1, ref, raro: false };
  const bruto = base.rem + base.noRem + base.antig;
  let factor = 1;
  if (ref.bruto > 0 && bruto > 0) factor = ref.bruto / bruto;
  else if (ref.neto > 0) {
    const neto = (base.rem + base.antig) * (1 - (Number(config.aportesPct) || APORTES_LEY) / 100) + base.noRem;
    if (neto > 0) factor = ref.neto / neto;
  }
  const raro = factor < AJUSTE_MIN || factor > AJUSTE_MAX;
  return { factor: Math.min(AJUSTE_MAX, Math.max(AJUSTE_MIN, factor)), ref, raro };
}

/** ¿Cobra el sueldo de `mes`? Activo (o «a revisar») y ya ingresado ese mes. */
export function cobraEnMes(legajo = {}, mes = '') {
  // 6/12 (Felipe): en Sueldos van solo las personas ACTIVAS; un legajo dado de baja no aparece, tenga o no fecha.
  if (legajo.estado === 'baja') return false;
  const ingreso = legajo.ingreso_recibo || legajo.ingreso_real || '';
  return !ingreso || ymOf(ingreso) <= mes;
}

export const empresaDe = (legajo = {}) => clip(legajo.razon_social, 80) || SIN_RAZON_SOCIAL;

/** Estimado de una persona para un mes devengado: remunerativo, no remunerativo, antigüedad, cargas y costo total. */
export function estimarLegajo(legajo = {}, datos = {}, config = CONFIG_VACIA, mes = '', recibos = []) {
  const base = baseDelMes(legajo, datos, config, mes);
  const fila = { legajo_id: legajo.id, nombre: legajo.nombre || legajo.nombre_completo || '', empresa: empresaDe(legajo), categoria: datos.categoria || '' };
  if (!base) {
    const falta = !datos.categoria ? 'sin categoría ni sueldo a mano' : 'su categoría no tiene montos en la escala';
    return { ...fila, falta, rem: 0, noRem: 0, antig: 0, cargas: 0, total: 0, factor: 1, ref: null, raro: false, fuente: '' };
  }
  const { factor, ref, raro } = ajustePorRecibo(legajo, datos, config, recibos);
  const rem = base.rem * factor; const noRem = base.noRem * factor; const antig = base.antig * factor;
  const cargas = (rem + antig) * (Number(config.cargasPct) || 0) / 100;
  return { ...fila, falta: '', fuente: base.fuente, rem: r2(rem), noRem: r2(noRem), antig: r2(antig), cargas: r2(cargas), total: r2(rem + noRem + antig + cargas), factor: r2(factor), ref, raro };
}

const porId = (lista = [], key = 'legajo_id') => {
  const map = new Map();
  for (const row of lista) if (row?.[key] != null) { const list = map.get(row[key]) || []; list.push(row); map.set(row[key], list); }
  return map;
};

/**
 * Nómina de un mes devengado: una fila por persona que cobra ese mes y los totales por empresa (razón social).
 * datosLista = filas de rrhh_sueldo_legajo; recibos = rrhh_recibos.
 */
export function nominaDelMes({ legajos = [], datosLista = [], recibos = [], config = CONFIG_VACIA, mes = '' } = {}) {
  const datosPor = new Map(datosLista.map((row) => [row.legajo_id, row]));
  const recibosPor = porId(recibos);
  const filas = [];
  for (const legajo of legajos) {
    if (!legajo?.id || !cobraEnMes(legajo, mes)) continue;
    filas.push(estimarLegajo(legajo, datosPor.get(legajo.id) || {}, config, mes, recibosPor.get(legajo.id) || []));
  }
  const empresas = new Map();
  const total = { rem: 0, noRem: 0, antig: 0, cargas: 0, total: 0, personas: 0 };
  for (const fila of filas) {
    if (fila.falta) continue;
    const e = empresas.get(fila.empresa) || { empresa: fila.empresa, rem: 0, noRem: 0, antig: 0, cargas: 0, total: 0, personas: 0 };
    for (const k of ['rem', 'noRem', 'antig', 'cargas', 'total']) { e[k] = r2(e[k] + fila[k]); total[k] = r2(total[k] + fila[k]); }
    e.personas += 1; total.personas += 1;
    empresas.set(fila.empresa, e);
  }
  const faltan = filas.filter((fila) => fila.falta);
  return { mes, filas, empresas: [...empresas.values()].sort((a, b) => b.total - a.total), total, faltan, sinCargas: !(Number(config.cargasPct) > 0) };
}

/** Sin mostrar a nadie: las empresas con menos de `min` personas se juntan en «Otras empresas»; si aun así quedan pocas,
 *  van con la más grande. Así, fuera de RRHH, ningún total dice el sueldo de una persona. */
export function agruparChicas(empresas = [], min = MIN_PERSONAS_TOTAL) {
  const grandes = []; const chicas = [];
  for (const e of empresas) (e.personas >= min ? grandes : chicas).push({ ...e });
  if (!chicas.length) return grandes;
  const otras = chicas.reduce((acc, e) => {
    for (const k of ['rem', 'noRem', 'antig', 'cargas', 'total']) acc[k] = r2((acc[k] || 0) + (e[k] || 0));
    acc.personas += e.personas;
    return acc;
  }, { empresa: 'Otras empresas', personas: 0 });
  if (otras.personas >= min || !grandes.length) {
    if (otras.personas < min) return [{ ...otras, empresa: 'Todas las empresas' }];
    return [...grandes, otras];
  }
  grandes.sort((a, b) => b.personas - a.personas);
  const mayor = grandes[0];
  for (const k of ['rem', 'noRem', 'antig', 'cargas', 'total']) mayor[k] = r2((mayor[k] || 0) + (otras[k] || 0));
  mayor.personas += otras.personas;
  mayor.empresa = `${mayor.empresa} y otras`;
  return grandes;
}

const esHabil = (iso, cerrados) => {
  const dow = new Date(Date.parse(`${iso}T12:00:00Z`)).getUTCDay();
  return dow !== 0 && dow !== 6 && !cerrados.has(iso);
};

/** Primer día hábil del mes (lunes a viernes, sin feriados obligatorios). cerrados = Set de fechas YYYY-MM-DD. */
export function primerDiaHabil(ym, cerrados = new Set()) {
  let iso = `${ym}-01`;
  for (let i = 0; i < 15 && !esHabil(iso, cerrados); i += 1) iso = addDays(iso, 1);
  return iso;
}

/** El último día hábil en o antes de una fecha (para el aguinaldo: 30/6 y 18/12). */
export function habilHasta(iso, cerrados = new Set()) {
  let day = iso;
  for (let i = 0; i < 10 && !esHabil(day, cerrados); i += 1) day = addDays(day, -1);
  return day;
}

/** Feriados de lib/feriados.mjs → Set de días cerrados (no cuentan los «puente» ni el medio día). */
export function cerradosDe(feriados = []) {
  return new Set((feriados || []).filter((f) => f && f.tipo !== 'puente' && f.tipo !== 'empresa-medio-dia').map((f) => f.fecha).filter((d) => DATE.test(String(d || ''))));
}

/**
 * Salidas de caja por sueldos entre `today` y `hasta`, POR EMPRESA (sin personas):
 *  - el primer día hábil de cada mes se paga el sueldo del mes anterior (remunerativo + no remunerativo + antigüedad +
 *    cargas del empleador; los aportes del empleado van dentro del bruto);
 *  - aguinaldo (SAC, si está prendido): media remuneración (solo lo remunerativo) + sus cargas, el último día hábil hasta el
 *    30/6 y el 18/12.
 * Devuelve { eventos, proximo: {fecha, mes, empresas, total}, nominas } (nominas = por mes, SOLO para RRHH).
 */
export function eventosSueldos({ legajos = [], datosLista = [], recibos = [], config = CONFIG_VACIA, today = '', hasta = '', feriados = [], min = MIN_PERSONAS_TOTAL } = {}) {
  const cerrados = cerradosDe(feriados);
  const eventos = [];
  const nominas = [];
  let proximo = null;
  if (!DATE.test(today) || !DATE.test(hasta)) return { eventos, proximo, nominas };
  for (let mes = ymOf(today); mes <= ymOf(hasta); mes = mesMas(mes, 1)) {
    const fecha = primerDiaHabil(mes, cerrados);
    if (fecha >= today && fecha <= hasta) {
      const devengado = mesAnterior(mes);
      const nomina = nominaDelMes({ legajos, datosLista, recibos, config, mes: devengado });
      nominas.push({ ...nomina, fecha });
      const grupos = agruparChicas(nomina.empresas, min);
      for (const e of grupos) {
        if (!(e.total > 0)) continue;
        eventos.push({ origen: 'sueldos', fecha, monto: r2(e.total), moneda: 'ARS', texto: `Sueldos de ${mesNombre(devengado)} · ${e.empresa} (${e.personas} ${e.personas === 1 ? 'persona' : 'personas'})`, empresa: e.empresa });
      }
      if (!proximo && nomina.total.total > 0) proximo = { fecha, mes: devengado, empresas: grupos, total: nomina.total.total, personas: nomina.total.personas };
    }
    if (config.sac !== false && (mes.endsWith('-06') || mes.endsWith('-12'))) {
      const limite = `${mes}-${mes.endsWith('-06') ? '30' : '18'}`;
      const fecha = habilHasta(limite, cerrados);
      if (fecha >= today && fecha <= hasta) {
        const nomina = nominaDelMes({ legajos, datosLista, recibos, config, mes });
        const cargas = (Number(config.cargasPct) || 0) / 100;
        const empresas = nomina.empresas.map((e) => {
          const medio = (e.rem + e.antig) / 2;
          return { ...e, total: r2(medio * (1 + cargas)) };
        });
        for (const e of agruparChicas(empresas, min)) {
          if (!(e.total > 0)) continue;
          eventos.push({ origen: 'sueldos', fecha, monto: r2(e.total), moneda: 'ARS', texto: `Aguinaldo (SAC) ${mes.endsWith('-06') ? '1.º' : '2.º'} semestre · ${e.empresa}`, empresa: e.empresa, sac: true });
        }
      }
    }
  }
  return { eventos, proximo, nominas };
}

/** Resumen sin personas para Gerencia (proyección de caja). */
export function resumenParaCaja(result = {}, { configurada = false, missing = false, legajos = 0 } = {}) {
  const ultima = result.nominas?.[0];
  return {
    missing, configurada,
    personas: legajos,
    conEstimado: ultima ? ultima.total.personas : 0,
    faltan: ultima ? ultima.faltan.length : 0,
    sinCargas: Boolean(ultima?.sinCargas),
    proximo: result.proximo ? { fecha: result.proximo.fecha, mes: result.proximo.mes, total: result.proximo.total, empresas: result.proximo.empresas.map((e) => ({ empresa: e.empresa, total: e.total, personas: e.personas })) } : null,
  };
}

/** ¿Hay algo con qué calcular? (escala con montos o algún sueldo a mano). */
export function hayConQueCalcular(config = CONFIG_VACIA, datosLista = []) {
  return (config.escala || []).some((row) => Number(row.remunerativo) > 0 || Number(row.noRemunerativo) > 0)
    || datosLista.some((row) => Number(row.remunerativo_manual) > 0 || Number(row.no_remunerativo_manual) > 0);
}
