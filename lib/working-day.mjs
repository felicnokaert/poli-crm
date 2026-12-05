// Días hábiles (5/12, Felipe: «sábados, domingos y feriados no sale ningún mail ni reporte a la gente»; ese sábado el
// reporte del Fichero le llegó a Diego a las 16:30). Un solo lugar para decidir si HOY se le puede escribir a alguien:
//  - sábado y domingo: no;
//  - feriado nacional inamovible o trasladable (lib/feriados.mjs, con el respaldo a mano si la fuente no responde): no;
//  - día cerrado de la EMPRESA (lib/company-days.mjs, crm_system_status 'company-days', tipo 'cerrado'): no;
//  - «puente» (día no laborable con fines turísticos, p. ej. lunes 7/12/2026) y medio día de la empresa: SÍ es hábil.
// Lo que sincroniza datos (Contabilium, ML, Shopify, alertas) sigue corriendo: esto frena solo lo que le llega a personas.
import { holidaysFor, isClosedType } from './feriados.mjs';
import { arToday } from '../src/ar-date.mjs';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** Día de la semana (0 = domingo) de una fecha AAAA-MM-DD. */
export const weekday = (fecha) => new Date(`${fecha}T12:00:00Z`).getUTCDay();
export const addDays = (fecha, days) => new Date(Date.parse(`${fecha}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
/** «lunes 7/12» para los textos. */
export const fechaCorta = (fecha) => `${DIAS[weekday(fecha)]} ${Number(fecha.slice(8, 10))}/${Number(fecha.slice(5, 7))}`;

/** Días de la empresa (items de company-days) con la forma de feriado: 'empresa' (cerrado) o 'empresa-medio-dia'. */
export const companyAsHolidays = (items = []) => (Array.isArray(items) ? items : [])
  .filter((item) => FECHA.test(String(item?.fecha || '')))
  .map((item) => ({ fecha: item.fecha, nombre: String(item.nombre || 'Día cerrado de la empresa'), tipo: item.tipo === 'medio-dia' ? 'empresa-medio-dia' : 'empresa' }));

/**
 * Núcleo puro: ¿por qué NO es hábil esa fecha? null = es hábil.
 * holidays: [{ fecha, nombre, tipo }] (feriados nacionales); company: items de company-days.
 */
export function motivoNoHabil(fecha, { holidays = [], company = [] } = {}) {
  if (!FECHA.test(String(fecha || ''))) return 'fecha inválida';
  const dia = weekday(fecha);
  if (dia === 6) return 'sábado';
  if (dia === 0) return 'domingo';
  const cerrado = [...companyAsHolidays(company), ...(holidays || [])].find((item) => item?.fecha === fecha && isClosedType(String(item.tipo || '')));
  if (!cerrado) return null;
  return cerrado.tipo === 'empresa' ? `día cerrado de la empresa: ${cerrado.nombre}` : `feriado: ${cerrado.nombre}`;
}

export const esDiaHabilCon = (fecha, data) => motivoNoHabil(fecha, data) === null;

/** Núcleo puro: el primer día hábil desde `fecha` (incluida si `incluir`), mirando hasta 30 días adelante. */
export function proximoDiaHabilCon(fecha, data, { incluir = false } = {}) {
  let dia = incluir ? fecha : addDays(fecha, 1);
  for (let i = 0; i < 30; i += 1, dia = addDays(dia, 1)) if (esDiaHabilCon(dia, data)) return dia;
  return dia;
}

async function readCompany(store) {
  if (!store?.select) return [];
  try {
    const rows = await store.select('crm_system_status?select=detail&key=eq.company-days');
    return Array.isArray(rows?.[0]?.detail?.items) ? rows[0].detail.items : [];
  } catch { return []; }
}

/**
 * Calendario de días hábiles para una corrida (lee los feriados y los días de la empresa una sola vez).
 * Uso: const cal = workingDays({ store, http }); await cal.motivo('2026-12-08') → 'feriado: Inmaculada…'.
 */
// Solo para pruebas: fija el calendario que devuelve workingDays() (las pruebas no dependen del día en que corren).
let testCalendar = null;
export function __setCalendarForTests(calendar) { testCalendar = calendar; }
/** Calendario fijo de pruebas: todos los días hábiles, o con los motivos que se pasen ({ 'AAAA-MM-DD': 'feriado: …' }). */
export function fixedCalendar(motivos = {}, hoyFijo = null) {
  const api = {
    async motivo(fecha) { return motivos[fecha] ?? null; },
    async esHabil(fecha) { return (await api.motivo(fecha)) === null; },
    async proximo(fecha, { incluir = false } = {}) {
      let dia = incluir ? fecha : addDays(fecha, 1);
      for (let i = 0; i < 30 && motivos[dia]; i += 1) dia = addDays(dia, 1);
      return dia;
    },
    async hoy(now = Date.now()) { const hoy = hoyFijo || arToday(now); const motivo = await api.motivo(hoy); return { habil: motivo === null, motivo, hoy }; },
  };
  return api;
}

export function workingDays({ store = null, http = fetch, holidays = null, company = null } = {}) {
  if (testCalendar) return testCalendar;
  const years = new Map();
  let companyItems = company;
  const dataFor = async (fecha) => {
    const year = Number(String(fecha).slice(0, 4));
    if (!years.has(year)) {
      years.set(year, holidays ? Promise.resolve(holidays) : holidaysFor(year, http).then((value) => value.holidays || []).catch(() => []));
    }
    if (companyItems === null) companyItems = await readCompany(store);
    return { holidays: await years.get(year), company: companyItems };
  };
  const api = {
    async motivo(fecha) { return motivoNoHabil(fecha, await dataFor(fecha)); },
    async esHabil(fecha) { return (await api.motivo(fecha)) === null; },
    async proximo(fecha, { incluir = false } = {}) {
      let dia = incluir ? fecha : addDays(fecha, 1);
      for (let i = 0; i < 30; i += 1, dia = addDays(dia, 1)) if (await api.esHabil(dia)) return dia;
      return dia;
    },
    /** ¿Hoy (hora argentina) es hábil? { habil, motivo, hoy } */
    async hoy(now = Date.now()) {
      const hoy = arToday(now);
      const motivo = await api.motivo(hoy);
      return { habil: motivo === null, motivo, hoy };
    },
  };
  return api;
}

/** Atajos para quien no necesita reutilizar el calendario. */
export async function esDiaHabil(fecha, options = {}) { return workingDays(options).esHabil(fecha); }
export async function proximoDiaHabil(fecha, options = {}, { incluir = false } = {}) { return workingDays(options).proximo(fecha, { incluir }); }

/** Hora argentina (0-23). */
export const horaAR = (now = Date.now()) => new Date(Number(now) - 3 * 3600000).getUTCHours();

export { REGLA_DIAS_HABILES } from '../src/mail-alerts.mjs';
