// 9/12 (Felipe): el cumpleaños es un beneficio: cada persona tiene el día libre. Reglas (Felipe, 9/12 mañana):
// - Cae de LUNES A VIERNES que se trabaja → ese día queda solo como «Día de cumpleaños» (libre).
// - Cae SÁBADO, DOMINGO o FERIADO → ese año no hay día libre (el sábado es hábil para vacaciones, pero no se trabaja).
// - Cae en DÍA PUENTE o en un día que la empresa no trabaja (opciones.cerrados) → igual que sábado o feriado: ese año
//   no hay día libre (Felipe 9/12 tarde: «si cae puente es lo mismo que sábado, domingo o feriado»).
// - Está de VACACIONES ese día → se le suma: pasa al primer día que se trabaja después de las vacaciones.
// - RRHH puede cambiar el día de ese año (trabajó el día y se lo toma otro): se guarda por legajo y año en
//   talles.cumpleLibre = { "2026": "2026-03-12" }. La fecha de nacimiento no se toca.
// - Año 1900 en la fecha de nacimiento = año desconocido: solo se usan día y mes.
// Funciones puras: se prueban con node:test.
import { habil, isoDate, obligatorios, weekday } from './rrhh-vacaciones.mjs';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const bisiesto = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Feriados como Set de fechas obligatorias (acepta la lista de useFeriados o un Set ya armado). */
export const feriadosSet = (feriados) => (feriados instanceof Set ? feriados : obligatorios(feriados || []));

/** Fecha del cumpleaños en un año (AAAA-MM-DD). El 29/2 en un año no bisiesto pasa al 28/2. */
export function cumpleDelAnio(fechaNacimiento, anio) {
  const nac = isoDate(fechaNacimiento);
  const y = Number(anio);
  if (!ISO.test(nac) || !Number.isInteger(y)) return '';
  let [, mm, dd] = nac.split('-');
  if (mm === '02' && dd === '29' && !bisiesto(y)) dd = '28';
  return `${y}-${mm}-${dd}`;
}

/** Día elegido a mano por RRHH para ese año ('' si no hay). */
export function diaManual(legajo = {}, anio) {
  const v = legajo?.talles?.cumpleLibre?.[String(anio)];
  return ISO.test(String(v || '')) ? String(v) : '';
}

/**
 * Día libre de cumpleaños de una persona en un año.
 * Devuelve { anio, cumple, habil, dia, manual, motivo }: dia = '' si ese año no le toca (cumpleaños en domingo o feriado)
 * o si no hay fecha de nacimiento. manual = RRHH lo cambió.
 */
export function diaLibreCumple(legajo = {}, anio, feriados = new Set(), opciones = {}) {
  const fer = feriadosSet(feriados);
  const puentes = new Set(Array.isArray(feriados) ? feriados.filter((f) => /puente|empresa/i.test(String(f?.tipo || ''))).map((f) => isoDate(f.fecha)) : []);
  const cerrados = opciones.cerrados instanceof Set ? opciones.cerrados : new Set(opciones.cerrados || []);
  const vacaciones = (opciones.vacaciones || []).filter((v) => ISO.test(String(v?.desde || '')) && ISO.test(String(v?.hasta || '')));
  const cumple = cumpleDelAnio(legajo?.fecha_nacimiento, anio);
  const manual = diaManual(legajo, anio);
  if (!cumple) return { anio: Number(anio), cumple: '', habil: false, dia: manual, manual: Boolean(manual), motivo: manual ? 'Día elegido por RRHH' : 'Falta la fecha de nacimiento' };
  const wd = weekday(cumple);
  const esHabil = wd >= 1 && wd <= 5 && habil(cumple, fer);
  if (manual) return { anio: Number(anio), cumple, habil: esHabil, dia: manual, manual: true, motivo: manual === cumple ? 'El día del cumpleaños' : 'Día cambiado por RRHH' };
  const noSeTrabaja = puentes.has(cumple) || cerrados.has(cumple);
  if (!esHabil || noSeTrabaja) {
    const motivoNo = wd === 0 ? 'cae domingo' : wd === 6 ? 'cae sábado' : !esHabil ? 'cae feriado' : puentes.has(cumple) ? 'cae día puente' : 'cae un día que la empresa no trabaja';
    return { anio: Number(anio), cumple, habil: false, dia: '', manual: false, motivo: `Sin día libre: el cumpleaños ${motivoNo}` };
  }
  // Se mueve solo si está de vacaciones (al primer día que se trabaja después).
  const deVacaciones = (d) => vacaciones.some((v) => v.desde <= d && d <= v.hasta);
  const seTrabaja = (d) => { const w = weekday(d); return w >= 1 && w <= 5 && habil(d, fer) && !cerrados.has(d); };
  let dia = cumple;
  let porque = '';
  for (let i = 0; i < 90 && (!seTrabaja(dia) || deVacaciones(dia)); i += 1) {
    if (!porque) porque = 'está de vacaciones';
    dia = sumarDia(dia);
  }
  if (dia !== cumple) return { anio: Number(anio), cumple, habil: true, dia, manual: false, movido: true, motivo: `Pasa al día siguiente que se trabaja: el día del cumpleaños ${porque}` };
  return { anio: Number(anio), cumple, habil: true, dia: cumple, manual: false, motivo: 'El día del cumpleaños' };
}

const sumarDia = (iso) => new Date(Date.parse(`${iso}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);

/** Si una fecha es el día libre de cumpleaños de la persona (para el Fichero y el calendario). */
export function esDiaLibreCumple(legajo = {}, fecha = '', feriados = new Set(), opciones = {}) {
  const iso = isoDate(fecha);
  if (!ISO.test(iso) || !legajo || legajo.estado === 'baja') return false;
  return diaLibreCumple(legajo, Number(iso.slice(0, 4)), feriados, opciones).dia === iso;
}

/** talles con el día elegido para ese año ('' = volver al automático). No toca el resto de talles. */
export function conDiaManual(talles = {}, anio, dia = '') {
  const mapa = { ...(talles?.cumpleLibre || {}) };
  if (ISO.test(String(dia || ''))) mapa[String(anio)] = String(dia);
  else delete mapa[String(anio)];
  const next = { ...(talles || {}) };
  if (Object.keys(mapa).length) next.cumpleLibre = mapa; else delete next.cumpleLibre;
  return next;
}

/** Días libres de cumpleaños de las personas activas en un mes «AAAA-MM»: Map legajoId → { dia, info }. */
export function cumplesDelMes(legajos = [], mes = '', feriados = new Set(), opciones = {}) {
  const fer = feriadosSet(feriados);
  const out = new Map();
  const anio = Number(String(mes).slice(0, 4));
  if (!/^\d{4}-\d{2}$/.test(String(mes))) return out;
  for (const l of legajos || []) {
    if (!l || l.estado === 'baja') continue;
    const vac = typeof opciones.vacacionesDe === 'function' ? opciones.vacacionesDe(l.id) : [];
    const info = diaLibreCumple(l, anio, fer, { cerrados: opciones.cerrados, vacaciones: vac });
    if (info.dia && info.dia.slice(0, 7) === mes) out.set(l.id, { dia: info.dia, info });
  }
  return out;
}

/** Texto corto para el legajo: «Martes 10/03» o «No le toca: el cumpleaños cae domingo». */
export function textoDiaLibre(info) {
  if (!info) return '';
  if (!info.dia) return info.motivo || '';
  const [, m, d] = info.dia.split('-');
  return `${DIAS[weekday(info.dia)].replace(/^./, (c) => c.toUpperCase())} ${d}/${m}${info.manual && info.dia !== info.cumple ? ' (cambiado por RRHH)' : info.movido ? ` (${info.motivo.replace(/^Pasa al día siguiente que se trabaja: /, '')})` : ''}`;
}
