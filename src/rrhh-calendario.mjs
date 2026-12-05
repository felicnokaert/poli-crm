// 5/12 (Felipe): calendario de RRHH claro, de un vistazo: una fila por persona, una columna por día del mes, con domingos y
// feriados marcados, vacaciones y licencias pintadas con el color que elija RRHH (por sector o por persona). Lo usa también
// el Fichero (quién fichó cada día y cómo). Funciones puras: se prueban con node:test.
import { AREAS, TONE_HEX, areaTone } from './rrhh-org.mjs';

export const PALETA = ['#0f766e', '#2563eb', '#7c3aed', '#c81e25', '#d97706', '#16a34a', '#db2777', '#0891b2', '#4b5563', '#a16207'];
const DIAS_CORTOS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const okHex = (c) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? String(c).toLowerCase() : '');

/** Color que toca: el elegido para la persona, si no el del sector, si no el de fábrica del sector. */
export function colorDe(persona = {}, colores = [], modo = 'sector') {
  const mapa = new Map((colores || []).map((c) => [c.clave, okHex(c.color)]));
  if (modo === 'persona') {
    const propio = mapa.get(`persona:${persona.id}`);
    if (propio) return propio;
  }
  return mapa.get(`sector:${persona.sector || ''}`) || TONE_HEX[areaTone(persona.sector)] || TONE_HEX.otro;
}

/** Días del mes con su marca: domingo, sábado, feriado (nombre) y hoy. */
export function diasDelMes(mes, { feriadosLista = [], hoy = '' } = {}) {
  const [y, m] = String(mes).split('-').map(Number);
  const total = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const fer = new Map((feriadosLista || []).filter((f) => f?.fecha).map((f) => [f.fecha, f]));
  return Array.from({ length: total }, (_, i) => {
    const iso = `${mes}-${String(i + 1).padStart(2, '0')}`;
    const dow = new Date(Date.UTC(y, m - 1, i + 1)).getUTCDay();
    const f = fer.get(iso);
    const feriado = f && !/empresa|puente/.test(f.tipo || '') ? (f.nombre || 'Feriado') : ''; // el puente cuenta como hábil: no se pinta
    return { iso, dia: i + 1, dow, letra: DIAS_CORTOS[dow], domingo: dow === 0, sabado: dow === 6, feriado, puente: Boolean(f && /puente/.test(f.tipo || '')), hoy: iso === hoy };
  });
}

/** Mes siguiente/anterior: «2026-12» + 1 = «2027-01». */
export function moverMes(mes, delta) {
  const [y, m] = String(mes).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

const vivo = (item) => item && (item.estado === 'aprobada' || item.estado === 'pedida') && item.desde;

/**
 * Filas del calendario de ausencias: cada persona activa con sus días de vacaciones o licencia en el mes.
 * celdas[i] = null | { tipo: 'vac' | 'lic', estado, item }. Ordenado por sector (como el organigrama) y nombre.
 * soloConAusencias: muestra solo quien tiene algo en el mes.
 */
export function filasAusencias({ mes, legajos = [], vacaciones = [], licencias = [], soloConAusencias = false } = {}) {
  const [y, m] = String(mes).split('-').map(Number);
  const total = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const desdeMes = `${mes}-01`;
  const hastaMes = `${mes}-${String(total).padStart(2, '0')}`;
  const activos = legajos.filter((l) => l && l.estado !== 'baja');
  const filas = activos.map((persona) => {
    const celdas = Array(total).fill(null);
    const pintar = (item, tipo, hasta) => {
      const ini = item.desde < desdeMes ? desdeMes : item.desde;
      const fin = hasta > hastaMes ? hastaMes : hasta;
      if (ini > fin) return;
      for (let d = Number(ini.slice(8, 10)); d <= Number(fin.slice(8, 10)); d += 1) {
        const actual = celdas[d - 1];
        // Lo aprobado manda sobre lo pedido; la licencia, sobre las vacaciones.
        if (!actual || (actual.estado === 'pedida' && item.estado === 'aprobada') || (tipo === 'lic' && actual.tipo === 'vac')) celdas[d - 1] = { tipo, estado: item.estado, item };
      }
    };
    for (const v of vacaciones) if (v.legajo_id === persona.id && vivo(v) && v.hasta) pintar(v, 'vac', v.hasta);
    for (const l of licencias) if (l.legajo_id === persona.id && vivo(l)) pintar(l, 'lic', l.hasta || hastaMes);
    return { persona, celdas, dias: celdas.filter(Boolean).length };
  });
  return filas
    .filter((f) => !soloConAusencias || f.dias > 0)
    .sort((a, b) => orden(a.persona.sector) - orden(b.persona.sector) || String(a.persona.nombre).localeCompare(String(b.persona.nombre), 'es'));
}
const orden = (sector) => { const i = AREAS.indexOf(sector); return i < 0 ? 99 : i; };

/** Cuántos están afuera cada día (para la fila de totales y detectar días muy cargados). */
export function afueraPorDia(filas = []) {
  if (!filas.length) return [];
  return filas[0].celdas.map((_, i) => filas.filter((f) => f.celdas[i]).length);
}

/** Sectores con gente activa (para elegir colores). */
export function sectoresDe(legajos = []) {
  return [...new Set(legajos.filter((l) => l && l.estado !== 'baja').map((l) => l.sector || 'Sin sector'))].sort((a, b) => orden(a) - orden(b));
}
