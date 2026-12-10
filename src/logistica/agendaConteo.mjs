// Agenda de conteo (27/11, Diego): qué día cuenta quién y qué familias (categorías completas). Se guarda en la configuración
// de Conteo (kv_store «config», campo «agenda»), la edita un administrador desde el panel y se muestra como «Hoy te toca contar…».
// Días: 1 = lunes … 5 = viernes (como Date.getDay; 28/11, Felipe: se trabaja de lunes a viernes, sin sábado). Precargado: jueves → Neyen; viernes → Marcos y Braian; familias vacías (las elige Diego).
export const DIAS = { 1: 'Lunes', 2: 'Martes', 3: 'Miércoles', 4: 'Jueves', 5: 'Viernes' };
export const DIAS_CORTO = { 1: 'Lun', 2: 'Mar', 3: 'Mié', 4: 'Jue', 5: 'Vie' };
export const AGENDA_DEFAULT = { 4: { personas: ['Neyen'], familias: [] }, 5: { personas: ['Marcos', 'Braian'], familias: [] } };

/** Día de la semana en Argentina (0 = domingo). */
export function diaAR(fecha = new Date()) {
  const w = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'short' }).format(fecha);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(w);
}

export function agendaDe(config) {
  const a = config && config.agenda && typeof config.agenda === 'object' ? config.agenda : AGENDA_DEFAULT;
  const out = {};
  Object.keys(DIAS).forEach((d) => {
    const x = a[d] || {};
    // 10/12 (Diego): familias por contador ese día (porPersona), para que Marcos y Braian no elijan las mismas.
    const pp = {};
    if (x.porPersona && typeof x.porPersona === 'object') Object.entries(x.porPersona).forEach(([p, l]) => { if (p && Array.isArray(l) && l.filter(Boolean).length) pp[p] = l.filter(Boolean); });
    out[d] = { personas: Array.isArray(x.personas) ? x.personas.filter(Boolean) : [], familias: Array.isArray(x.familias) ? x.familias.filter(Boolean) : [], porPersona: pp };
  });
  return out;
}

const sinAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const mismo = (a, b) => sinAcento(a) === sinAcento(b) || sinAcento(a).split(' ')[0] === sinAcento(b).split(' ')[0];

/** Familias de una persona ese día: las suyas si Diego le asignó, si no las del día (compartidas). */
export function familiasDe(x, persona) {
  const propia = persona ? Object.keys(x.porPersona || {}).find((p) => mismo(p, persona)) : null;
  return propia ? x.porPersona[propia] : x.familias;
}

/** Quién cuenta cada familia ese día ({ id: persona }), solo las asignadas por persona. */
export function quienCuenta(x) {
  const out = {};
  Object.entries(x.porPersona || {}).forEach(([p, l]) => l.forEach((id) => { out[id] = p; }));
  return out;
}

/** Lo de hoy: { dia, personas, familias (ids, las de esa persona), meToca, asignadas } o null si hoy no hay conteo agendado. */
export function agendaHoy(config, persona, fecha = new Date()) {
  const d = diaAR(fecha);
  const x = agendaDe(config)[d];
  if (!x || (!x.personas.length && !x.familias.length && !Object.keys(x.porPersona).length)) return null;
  const meToca = !!persona && x.personas.some((p) => mismo(p, persona));
  const todas = [...new Set([...x.familias, ...Object.values(x.porPersona).flat()])];
  return { dia: DIAS[d], personas: x.personas, familias: meToca ? familiasDe(x, persona) : todas, meToca, asignadas: quienCuenta(x) };
}

/** Asigna o saca una familia a una persona ese día. Una familia asignada a alguien sale de los otros (no cuentan lo mismo). */
export function alternarDePersona(agenda, dia, persona, valor) {
  const a = agendaDe({ agenda });
  const x = a[dia];
  const pp = { ...x.porPersona };
  const tenia = (pp[persona] || []).includes(valor);
  Object.keys(pp).forEach((p) => { pp[p] = pp[p].filter((v) => v !== valor); });
  if (!tenia) pp[persona] = [...(pp[persona] || []), valor];
  Object.keys(pp).forEach((p) => { if (!pp[p].length) delete pp[p]; });
  a[dia] = { ...x, porPersona: pp };
  return a;
}

/** Cambia una persona o familia de un día (agrega si no estaba, saca si estaba). Devuelve una agenda nueva. */
export function alternar(agenda, dia, campo, valor) {
  const a = agendaDe({ agenda });
  const lista = a[dia][campo];
  a[dia] = { ...a[dia], [campo]: lista.includes(valor) ? lista.filter((v) => v !== valor) : [...lista, valor] };
  // Si alguien deja de contar ese día, sus familias asignadas se liberan.
  if (campo === 'personas' && lista.includes(valor)) { const pp = { ...a[dia].porPersona }; delete pp[valor]; a[dia].porPersona = pp; }
  return a;
}
