// 03/12 (Felipe): FICHERO «a tiempo real» en Equipo. Lógica pura (sin base): de las filas de la hoja «Fichajes»
// (Fecha, Hora, ID Usuario, Nombre, Tipo, Timestamp, Depósito más cercano, Distancia (m), Precisión GPS (m)) arma
// quién está adentro ahora, horas del día y de la semana por persona, llegadas tarde, salidas y distancia sospechosa.
// La hoja «Usuarios» (PIN y rostro) NUNCA pasa por acá.

import { esDiaLibreCumple, feriadosSet } from './rrhh-cumple.mjs';
export const TIPOS = ['Entrada', 'Salida almuerzo', 'Vuelta almuerzo', 'Salida'];
// 03/12 (Felipe): 500 m a la redonda del depósito = «en el depósito»; más lejos, aviso «a X m de Depósito …».
// Planilla del fichero (la misma que lee lib/fichero.mjs, FICHERO_SHEET_ID). Solo para el enlace de los pasos de Felipe.
export const FICHERO_PLANILLA_URL = 'https://docs.google.com/spreadsheets/d/1zZxRP_M42EivMfPWHJnQBXtvuwMymzA61CKKc5DOtC0/edit';
// 04/12 (Felipe): entrada 8, salida 16, 10 min de tolerancia, 30 min de almuerzo (sin hora fija: cada uno sale cuando le toca)
// y un mail con el resumen del día a Diego a las 16:30. Lo edita quien ve el Fichero (Felipe y Diego) y se guarda en la base.
export const REGLAS_FICHERO = { entrada: '08:00', tolerancia: 10, salida: '16:00', almuerzo: 30, distancia: 500, mailActivo: true, mailHora: '16:30', mailPara: 'diegoraul@grupopoliplast.com.ar', mailFrecuencia: 'semanal' };
// 9/12 (Diego: «que me lo mande a semana cerrada, todos los días es una locura»): de fábrica el mail es SEMANAL: sale el
// (antes: primer día hábil, semana anterior) — ver abajo. «diaria» vuelve al de cada día.
// 10/12 (Felipe): el semanal sale el VIERNES al terminar el día (16:30) con la semana que termina (lunes a viernes);
// si el viernes no es hábil, el último día hábil de esa semana.
export const HORA_MAIL_SEMANAL = '16:30';
export const FRECUENCIAS_MAIL = [['semanal', 'Una vez por semana (semana cerrada)'], ['diaria', 'Todos los días hábiles']];

const sinAcento = (s = '') => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const num = (v) => { if (v == null || v === '') return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const dos = (n) => String(n).padStart(2, '0');

/** «8:19:03» → «08:19:03» (null si no es una hora). */
export function horaNormal(hora = '') {
  const m = String(hora).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m || Number(m[1]) > 23) return null;
  return `${dos(m[1])}:${m[2]}:${m[3] || '00'}`;
}

/** Tipo de la hoja → uno de TIPOS (sin acentos ni mayúsculas); '' si no se reconoce. */
export function tipoNormal(tipo = '') {
  const t = sinAcento(tipo);
  return TIPOS.find((x) => sinAcento(x) === t) || '';
}

/** Una fila de la hoja (array A..I) → fila de equipo_fichajes, o null si está incompleta. */
export function filaFichaje(row = []) {
  const [fecha, hora, usuario, nombre, tipo, , deposito, distancia, precision] = row.map((v) => (v == null ? '' : String(v).trim()));
  const h = horaNormal(hora);
  const t = tipoNormal(tipo);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !h || !usuario || !t) return null;
  const sinUbicacion = !deposito || /sin datos/i.test(deposito);
  return {
    id: `${fecha}|${h}|${usuario}|${t}`,
    fecha, hora: h, at: new Date(`${fecha}T${h}-03:00`).toISOString(),
    usuario_id: usuario, nombre: nombre || usuario, tipo: t,
    deposito: sinUbicacion ? '' : deposito,
    distancia_m: sinUbicacion ? null : num(distancia),
    precision_m: sinUbicacion ? null : num(precision),
  };
}

export const filasFichajes = (values = []) => values.map(filaFichaje).filter(Boolean);

const minutos = (hhmm = '') => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + (m || 0); };
const hDe = (at) => { const d = new Date(Date.parse(at) - 3 * 3600000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
export const textoHoras = (min = 0) => `${Math.floor(min / 60)} h ${dos(Math.round(min % 60))} min`;

/** Lunes (AAAA-MM-DD) de la semana de `fecha`. */
export function lunesDe(fecha) {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Minutos trabajados de una persona en un día: de Entrada/Vuelta almuerzo hasta Salida almuerzo/Salida.
 *  Si sigue adentro y es hoy, cuenta hasta `ahora`. Devuelve { minutos, abierto, faltaSalida }. */
export function minutosDelDia(eventos = [], { esHoy = false, ahora = Date.now() } = {}) {
  const ordenados = [...eventos].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  let desde = null; let total = 0;
  for (const e of ordenados) {
    if (e.tipo === 'Entrada' || e.tipo === 'Vuelta almuerzo') { if (desde == null) desde = Date.parse(e.at); }
    else if (desde != null) { total += Date.parse(e.at) - desde; desde = null; }
  }
  const abierto = desde != null;
  if (abierto && esHoy) total += Math.max(0, ahora - desde);
  return { minutos: Math.round(total / 60000), abierto, faltaSalida: abierto && !esHoy };
}

/** Estado de cada persona HOY según su último fichaje. */
export function estadoAhora(eventosHoy = []) {
  const ultimo = [...eventosHoy].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).pop();
  if (!ultimo) return 'sin-fichar';
  if (ultimo.tipo === 'Salida') return 'se-fue';
  if (ultimo.tipo === 'Salida almuerzo') return 'almuerzo';
  return 'adentro';
}

export const sospechosa = (e, reglas = REGLAS_FICHERO) => e.distancia_m != null && e.distancia_m - (e.precision_m || 0) > reglas.distancia;

/** «en el depósito · Magdalena 962», «a 1.450 m de Magdalena 962» o «sin ubicación». */
export function lugarTexto(e, reglas = REGLAS_FICHERO) {
  if (!e?.deposito) return 'sin ubicación';
  if (e.distancia_m == null || !sospechosa(e, reglas)) return `en el depósito · ${e.deposito}`;
  return `a ${Math.round(e.distancia_m).toLocaleString('es-AR')} m de ${e.deposito}`;
}

/** Todo el tablero del Fichero. filas: equipo_fichajes; hoy: AAAA-MM-DD argentino. */
export function tableroFichero(filas = [], { hoy, ahora = Date.now(), reglas = REGLAS_FICHERO } = {}) {
  const r = { ...REGLAS_FICHERO, ...reglas };
  const lunes = lunesDe(hoy);
  const personas = new Map();
  for (const f of filas) {
    const p = personas.get(f.usuario_id) || { id: f.usuario_id, nombre: f.nombre, dias: new Map() };
    if (f.nombre) p.nombre = f.nombre;
    if (!p.dias.has(f.fecha)) p.dias.set(f.fecha, []);
    p.dias.get(f.fecha).push(f);
    personas.set(f.usuario_id, p);
  }
  const tarde = []; const salidas = []; const lejos = []; const sinSalida = [];
  const gente = [...personas.values()].map((p) => {
    const eventosHoy = p.dias.get(hoy) || [];
    const dia = minutosDelDia(eventosHoy, { esHoy: true, ahora });
    let semana = 0;
    for (const [fecha, eventos] of p.dias) {
      if (fecha < lunes || fecha > hoy) continue;
      semana += minutosDelDia(eventos, { esHoy: fecha === hoy, ahora }).minutos;
      const entrada = eventos.filter((e) => e.tipo === 'Entrada').sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
      if (entrada && hDe(entrada.at) > minutos(r.entrada) + Number(r.tolerancia || 0)) tarde.push({ nombre: p.nombre, fecha, hora: entrada.hora.slice(0, 5), minutos: hDe(entrada.at) - minutos(r.entrada) });
      const salida = eventos.filter((e) => e.tipo === 'Salida').sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).pop();
      if (salida) salidas.push({ nombre: p.nombre, fecha, hora: salida.hora.slice(0, 5), antes: hDe(salida.at) < minutos(r.salida) });
      if (fecha !== hoy && minutosDelDia(eventos).faltaSalida) sinSalida.push({ nombre: p.nombre, fecha });
      for (const e of eventos) if (sospechosa(e, r)) lejos.push({ nombre: p.nombre, fecha, hora: e.hora.slice(0, 5), tipo: e.tipo, deposito: e.deposito, distancia: e.distancia_m, precision: e.precision_m });
    }
    const ultimo = [...eventosHoy].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).pop() || null;
    return { id: p.id, nombre: p.nombre, estado: estadoAhora(eventosHoy), ultimo, hoy: dia.minutos, semana, eventosHoy: eventosHoy.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)) };
  });
  const orden = { adentro: 0, almuerzo: 1, 'se-fue': 2, 'sin-fichar': 3 };
  gente.sort((a, b) => orden[a.estado] - orden[b.estado] || a.nombre.localeCompare(b.nombre, 'es'));
  const porFecha = (a, b) => b.fecha.localeCompare(a.fecha) || a.nombre.localeCompare(b.nombre, 'es');
  return {
    gente,
    adentro: gente.filter((g) => g.estado === 'adentro').length,
    almuerzo: gente.filter((g) => g.estado === 'almuerzo').length,
    tarde: tarde.sort(porFecha), salidas: salidas.sort(porFecha), lejos: lejos.sort(porFecha), sinSalida: sinSalida.sort(porFecha),
    lunes,
  };
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** Reglas limpias (lo que no sirve vuelve al valor de fábrica). */
export function reglasLimpias(raw = {}) {
  const r = { ...REGLAS_FICHERO };
  const x = raw && typeof raw === 'object' ? raw : {};
  if (HHMM.test(x.entrada || '')) r.entrada = x.entrada;
  if (HHMM.test(x.salida || '')) r.salida = x.salida;
  if (HHMM.test(x.mailHora || '')) r.mailHora = x.mailHora;
  const entero = (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : def; };
  r.tolerancia = entero(x.tolerancia, 0, 60, r.tolerancia);
  r.almuerzo = entero(x.almuerzo, 0, 180, r.almuerzo);
  r.distancia = entero(x.distancia, 50, 20000, r.distancia);
  if (typeof x.mailActivo === 'boolean') r.mailActivo = x.mailActivo;
  if (x.mailFrecuencia === 'diaria' || x.mailFrecuencia === 'semanal') r.mailFrecuencia = x.mailFrecuencia;
  if (x.mailPara != null) {
    const lista = String(x.mailPara).split(/[,;\s]+/).map((m) => m.trim().toLowerCase()).filter((m) => MAIL.test(m));
    r.mailPara = [...new Set(lista)].slice(0, 10).join(', ');
  }
  return r;
}

const primero = (eventos, tipo) => eventos.filter((e) => e.tipo === tipo).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0] || null;
const ultimoDe = (eventos, tipo) => eventos.filter((e) => e.tipo === tipo).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).pop() || null;

/** Un día de una persona contra las reglas: tarde, almuerzo, salida antes, horas extra y lo que falta marcar.
 *  cerrado = el día ya terminó (o ya es la hora del reporte): recién ahí «sin salida» cuenta. */
export function diaPersona(eventos = [], reglas = REGLAS_FICHERO, { cerrado = true } = {}) {
  const r = reglasLimpias(reglas);
  const tol = r.tolerancia;
  const entrada = primero(eventos, 'Entrada');
  const salAlm = primero(eventos, 'Salida almuerzo');
  const vueltaAlm = salAlm ? eventos.filter((e) => e.tipo === 'Vuelta almuerzo' && Date.parse(e.at) >= Date.parse(salAlm.at)).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0] || null : null;
  const salida = ultimoDe(eventos, 'Salida');
  const d = { entrada: entrada?.hora?.slice(0, 5) || '', salidaAlmuerzo: salAlm?.hora?.slice(0, 5) || '', vueltaAlmuerzo: vueltaAlm?.hora?.slice(0, 5) || '', salida: salida?.hora?.slice(0, 5) || '', tarde: 0, almuerzoMin: null, almuerzoLargo: 0, sinVuelta: false, sinEntrada: !entrada, entradaOlvidada: false, sinSalida: false, antes: 0, extra: 0, trabajado: minutosDelDia(eventos).minutos };
  // Entrada marcada recién al salir a almorzar (10 min o menos antes): se olvidó de fichar a la mañana, no «llegó 5 h tarde».
  if (entrada && salAlm && Date.parse(salAlm.at) - Date.parse(entrada.at) <= 10 * 60000 && hDe(entrada.at) - minutos(r.entrada) > 60) d.entradaOlvidada = true;
  else if (entrada) { const m = hDe(entrada.at) - minutos(r.entrada); if (m > tol) d.tarde = m; }
  if (salAlm && vueltaAlm) { d.almuerzoMin = Math.round((Date.parse(vueltaAlm.at) - Date.parse(salAlm.at)) / 60000); if (d.almuerzoMin > r.almuerzo + tol) d.almuerzoLargo = d.almuerzoMin - r.almuerzo; }
  if (salAlm && !vueltaAlm && (salida || cerrado)) d.sinVuelta = true;
  if (salida) {
    const m = hDe(salida.at) - minutos(r.salida);
    if (m < -tol) d.antes = -m;
    if (m > tol) d.extra = m;
  } else if (cerrado && eventos.length) d.sinSalida = true;
  return d;
}

/** Personas conocidas (usuario_id → nombre) en las filas. */
function personasDe(filas = []) {
  const m = new Map();
  for (const f of filas) if (f.usuario_id) m.set(f.usuario_id, f.nombre || m.get(f.usuario_id) || f.usuario_id);
  return m;
}

// 05/12 (testeo, OK de Felipe): cruce con RRHH. El fichero identifica por usuario_id y nombre («Juan Ursua»); el legajo
// tiene «Juan Manuel» y «URSUA JUAN MANUEL». Se empareja por nombre: todas las palabras del nombre del fichero tienen que
// estar en el legajo (nombre + nombre completo). Si hay más de uno, gana el activo; si sigue habiendo más de uno, no se
// cruza (mejor no marcar nada que marcar a otro). Con una columna de vínculo (legajo.fichero_id) se usa esa primero.
const palabras = (s = '') => sinAcento(s).replace(/[^a-z0-9ñ ]+/g, ' ').split(/\s+/).filter((w) => w.length > 1);

/** Legajo de una persona del fichero, o null. */
export function legajoDeFichero({ id = '', nombre = '' } = {}, legajos = []) {
  const porId = legajos.find((l) => l?.fichero_id && String(l.fichero_id) === String(id));
  if (porId) return porId;
  const buscadas = palabras(nombre);
  if (!buscadas.length) return null;
  const candidatos = legajos.filter((l) => {
    const tiene = new Set([...palabras(l?.nombre), ...palabras(l?.nombre_completo)]);
    return buscadas.every((w) => tiene.has(w));
  });
  if (candidatos.length <= 1) return candidatos[0] || null;
  const activos = candidatos.filter((l) => l.estado !== 'baja');
  return activos.length === 1 ? activos[0] : null;
}

/** Contexto de RRHH para el Fichero: vacaciones y licencias APROBADAS por legajo, ingreso y baja, y (9/12) el día libre
 *  de cumpleaños (marca «C»; hace falta fecha_nacimiento y talles en los legajos, y los feriados para saber si cae hábil).
 *  Sin datos (quien ve el Fichero pero no es lector de RRHH) devuelve un contexto vacío: el Fichero anda como antes. */
export function contextoRrhh({ legajos = [], vacaciones = [], licencias = [], feriados = [] } = {}) {
  const fer = feriadosSet(feriados);
  const ausencias = new Map();
  const sumar = (legajoId, desde, hasta, marca, detalle) => {
    if (!legajoId || !desde) return;
    if (!ausencias.has(legajoId)) ausencias.set(legajoId, []);
    ausencias.get(legajoId).push({ desde: String(desde).slice(0, 10), hasta: hasta ? String(hasta).slice(0, 10) : '9999-12-31', marca, detalle });
  };
  for (const v of vacaciones || []) if (v?.estado === 'aprobada') sumar(v.legajo_id, v.desde, v.hasta || v.desde, 'V', 'vacaciones');
  for (const l of licencias || []) if (l?.estado === 'aprobada') sumar(l.legajo_id, l.desde, l.hasta, 'L', `licencia${l.tipo ? ` (${String(l.tipo).replace(/_/g, ' ')})` : ''}`);
  const cache = new Map();
  const legajoDe = (persona) => {
    const k = `${persona.id}|${persona.nombre}`;
    if (!cache.has(k)) cache.set(k, legajoDeFichero(persona, legajos || []));
    return cache.get(k);
  };
  return {
    vacio: !(legajos || []).length,
    legajoDe,
    /** { marca: 'V' | 'L' | '', detalle, fuera } de una persona del fichero en una fecha. fuera = antes del ingreso o después de la baja. */
    dia(persona, fecha) {
      const legajo = legajoDe(persona);
      if (!legajo) return { marca: '', detalle: '', fuera: false };
      const ingreso = String(legajo.ingreso_real || legajo.ingreso_recibo || '').slice(0, 10);
      const baja = String(legajo.baja_fecha || '').slice(0, 10);
      const fuera = Boolean((ingreso && fecha < ingreso) || (baja && fecha > baja) || (legajo.estado === 'baja' && !baja));
      const a = (ausencias.get(legajo.id) || []).find((x) => x.desde <= fecha && fecha <= x.hasta);
      const vacs = (ausencias.get(legajo.id) || []).filter((x) => x.marca === 'V');
      if (!a && esDiaLibreCumple(legajo, fecha, fer, { vacaciones: vacs })) return { marca: 'C', detalle: 'día de cumpleaños', fuera };
      return { marca: a?.marca || '', detalle: a?.detalle || '', fuera };
    },
  };
}

/** Reporte de un día (el del mail). Quién fichó, con sus marcas y avisos, y quién no fichó (los que ficharon en los 14 días anteriores).
 *  rrhh (contextoRrhh): quien está de vacaciones, licencia aprobada o en su día de cumpleaños, o ya no trabaja, no figura como «no fichó». */
export function reporteDia(filas = [], fecha, reglas = REGLAS_FICHERO, { cerrado = true, rrhh = null } = {}) {
  const r = reglasLimpias(reglas);
  const delDia = filas.filter((f) => f.fecha === fecha);
  const desde = new Date(Date.parse(`${fecha}T12:00:00Z`) - 14 * 86400000).toISOString().slice(0, 10);
  const conocidos = personasDe(filas.filter((f) => f.fecha >= desde && f.fecha <= fecha));
  const porPersona = new Map();
  for (const f of delDia) { if (!porPersona.has(f.usuario_id)) porPersona.set(f.usuario_id, []); porPersona.get(f.usuario_id).push(f); }
  const ficharon = [...porPersona.entries()].map(([id, eventos]) => ({ id, nombre: eventos.find((e) => e.nombre)?.nombre || id, deposito: eventos.find((e) => e.deposito)?.deposito || '', lejos: eventos.filter((e) => sospechosa(e, r)).length, ...diaPersona(eventos, r, { cerrado }) }))
    .sort((a, b) => (a.entrada || '99').localeCompare(b.entrada || '99') || a.nombre.localeCompare(b.nombre, 'es'));
  const sinFichar = [...conocidos.entries()].filter(([id]) => !porPersona.has(id)).map(([id, nombre]) => ({ id, nombre, ...(rrhh ? rrhh.dia({ id, nombre }, fecha) : {}) }));
  const noFicharon = sinFichar.filter((p) => !p.marca && !p.fuera).map(({ id, nombre }) => ({ id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const ausentes = sinFichar.filter((p) => p.marca && !p.fuera).map(({ id, nombre, marca, detalle }) => ({ id, nombre, marca, detalle })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return { fecha, reglas: r, ficharon, noFicharon, ausentes, avisos: ficharon.filter((p) => p.tarde || p.almuerzoLargo || p.sinVuelta || p.sinSalida || p.antes || p.sinEntrada || p.entradaOlvidada || p.lejos).length };
}

/** Avisos de una persona en un día, en palabras. */
export function avisosTexto(p, reglas = REGLAS_FICHERO) {
  const r = reglasLimpias(reglas);
  const a = [];
  if (p.sinEntrada) a.push('no marcó la entrada');
  if (p.entradaOlvidada) a.push(`marcó la entrada recién a las ${p.entrada} (¿se olvidó a la mañana?)`);
  if (p.tarde) a.push(`llegó ${p.tarde} min tarde`);
  if (p.almuerzoLargo) a.push(`almuerzo de ${p.almuerzoMin} min (${p.almuerzoLargo} más de los ${r.almuerzo})`);
  if (p.sinVuelta) a.push('no marcó la vuelta del almuerzo');
  if (p.antes) a.push(`se fue ${p.antes} min antes`);
  if (p.sinSalida) a.push('no marcó la salida');
  if (p.extra) a.push(`hizo ${p.extra} min de hora extra`);
  if (p.lejos) a.push('fichó lejos del depósito');
  return a;
}

const fechaLarga = (fecha) => { const [y, m, d] = fecha.split('-'); const dia = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][new Date(`${fecha}T12:00:00Z`).getUTCDay()]; return `${dia} ${Number(d)}/${Number(m)}/${y}`; };

/** Mail del día para Diego (texto plano). */
export function mailDia(reporte) {
  const r = reporte.reglas;
  const lineas = [];
  lineas.push(`Fichero del ${fechaLarga(reporte.fecha)}`);
  lineas.push(`Horario: ${r.entrada} a ${r.salida}, ${r.almuerzo} min de almuerzo, ${r.tolerancia} min de tolerancia.`);
  lineas.push('');
  if (!reporte.ficharon.length) lineas.push('Hoy nadie fichó.');
  else {
    lineas.push(`Ficharon ${reporte.ficharon.length}:`);
    for (const p of reporte.ficharon) {
      const marcas = [p.entrada && `entrada ${p.entrada}`, p.salidaAlmuerzo && `almuerzo ${p.salidaAlmuerzo}${p.vueltaAlmuerzo ? `–${p.vueltaAlmuerzo}` : ''}`, p.salida && `salida ${p.salida}`].filter(Boolean).join(' · ');
      const av = avisosTexto(p, r);
      lineas.push(`- ${p.nombre}: ${marcas || 'sin marcas completas'}${av.length ? `. OJO: ${av.join(', ')}.` : '. Todo en orden.'}`);
    }
  }
  if (reporte.noFicharon.length) { lineas.push(''); lineas.push(`No ficharon hoy (ficharon en las últimas 2 semanas): ${reporte.noFicharon.map((p) => p.nombre).join(', ')}.`); }
  if (reporte.ausentes?.length) { lineas.push(''); lineas.push(`De vacaciones, licencia o día libre: ${reporte.ausentes.map((p) => `${p.nombre} (${p.detalle})`).join(', ')}.`); }
  lineas.push('');
  lineas.push('Detalle y resumen del mes: Poliplast App → RRHH → Fichero.');
  const sub = reporte.avisos ? ` · ${reporte.avisos} con avisos` : ' · todo en orden';
  return { subject: `Fichero ${fechaCorta(reporte.fecha)}: ${reporte.ficharon.length} ficharon${sub}`, body: lineas.join('\n') };
}
function fechaCorta(fecha) { const [, m, d] = String(fecha).split('-'); return `${d}/${m}`; }

/** Resumen de un mes (AAAA-MM) por persona: días, llegadas tarde, almuerzos largos, sin salida, salidas antes, horas extra y trabajadas.
 *  hoy: los días posteriores no cuentan y el de hoy no cuenta «sin salida» hasta cerrado. */
export function resumenMes(filas = [], mes, reglas = REGLAS_FICHERO, { hoy = '9999-12-31', cerradoHoy = false } = {}) {
  return resumenRango(filas, `${mes}-01`, `${mes}-31`, reglas, { hoy, cerradoHoy });
}

/** Lo mismo que resumenMes para cualquier rango de fechas (AAAA-MM-DD, inclusive). */
export function resumenRango(filas = [], desde, hasta, reglas = REGLAS_FICHERO, { hoy = '9999-12-31', cerradoHoy = false } = {}) {
  const r = reglasLimpias(reglas);
  const personas = new Map();
  for (const f of filas) {
    const fecha = String(f.fecha || '');
    if (fecha < desde || fecha > hasta || fecha > hoy) continue;
    const p = personas.get(f.usuario_id) || { id: f.usuario_id, nombre: f.nombre || f.usuario_id, dias: new Map() };
    if (f.nombre) p.nombre = f.nombre;
    if (!p.dias.has(f.fecha)) p.dias.set(f.fecha, []);
    p.dias.get(f.fecha).push(f);
    personas.set(f.usuario_id, p);
  }
  return [...personas.values()].map((p) => {
    const t = { id: p.id, nombre: p.nombre, dias: p.dias.size, tarde: 0, tardeMin: 0, olvidos: 0, almuerzoLargo: 0, sinSalida: 0, antes: 0, extraMin: 0, trabajado: 0, detalle: [] };
    for (const [fecha, eventos] of [...p.dias.entries()].sort()) {
      const d = diaPersona(eventos, r, { cerrado: fecha < hoy || cerradoHoy });
      if (d.tarde) { t.tarde += 1; t.tardeMin += d.tarde; }
      if (d.entradaOlvidada) t.olvidos += 1;
      if (d.almuerzoLargo) t.almuerzoLargo += 1;
      if (d.sinSalida) t.sinSalida += 1;
      if (d.antes) t.antes += 1;
      t.extraMin += d.extra;
      t.trabajado += d.trabajado;
      t.detalle.push({ fecha, ...d });
    }
    return t;
  }).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

const sumarDias = (fecha, n) => new Date(Date.parse(`${fecha}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** 10/12: la semana de `hoy`, lunes a viernes (el semanal del viernes). */
export function semanaActual(hoy) {
  const lunes = lunesDe(hoy);
  return { desde: lunes, hasta: sumarDias(lunes, 4) };
}
/** 10/12: ¿`hoy` es el último día hábil de su semana (hasta el viernes)? motivo(dia) = '' si es hábil. */
export async function ultimoHabilDeLaSemana(hoy, motivo) {
  const viernes = sumarDias(lunesDe(hoy), 4);
  if (hoy > viernes) return false;
  for (let d = sumarDias(hoy, 1); d <= viernes; d = sumarDias(d, 1)) if (!(await motivo(d))) return false;
  return true;
}

/** 9/12: la semana anterior a `hoy` (lunes a domingo). */
export function semanaAnterior(hoy) {
  const lunes = sumarDias(lunesDe(hoy), -7);
  return { desde: lunes, hasta: sumarDias(lunes, 6) };
}

/** 9/12 (Diego): reporte de una semana cerrada. habiles = días hábiles del rango (sin sábados, domingos, feriados ni días
 *  cerrados). Por persona: días fichados, faltas (día hábil sin fichar y sin vacaciones/licencia/cumpleaños), llegadas
 *  tarde, almuerzos largos, sin salida, salidas antes, horas extra y trabajadas. */
export function reporteSemana(filas = [], desde, hasta, reglas = REGLAS_FICHERO, { habiles = [], rrhh = null } = {}) {
  const r = reglasLimpias(reglas);
  const resumen = resumenRango(filas, desde, hasta, r);
  // Conocidos: quien fichó en la semana o en las 2 semanas anteriores.
  const conocidos = personasDe(filas.filter((f) => f.fecha >= sumarDias(desde, -14) && f.fecha <= hasta));
  const porId = new Map(resumen.map((p) => [p.id, p]));
  const personas = [...conocidos.entries()].map(([id, nombre]) => {
    const t = porId.get(id) || { id, nombre, dias: 0, tarde: 0, tardeMin: 0, olvidos: 0, almuerzoLargo: 0, sinSalida: 0, antes: 0, extraMin: 0, trabajado: 0, detalle: [] };
    const fichados = new Set(t.detalle.map((d) => d.fecha));
    const faltas = [];
    const ausencias = [];
    for (const dia of habiles) {
      if (fichados.has(dia)) continue;
      const a = rrhh ? rrhh.dia({ id, nombre: t.nombre || nombre }, dia) : { marca: '', fuera: false };
      if (a.fuera) continue;
      if (a.marca) ausencias.push({ fecha: dia, detalle: a.detalle }); else faltas.push(dia);
    }
    return { ...t, nombre: t.nombre || nombre, faltas, ausencias };
  }).filter((p) => p.dias || p.faltas.length || p.ausencias.length)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const conAvisos = personas.filter((p) => p.faltas.length || p.tarde || p.olvidos || p.almuerzoLargo || p.sinSalida || p.antes).length;
  return { desde, hasta, reglas: r, habiles, personas, avisos: conAvisos };
}

/** Mail de la semana para Diego (texto plano). */
export function mailSemana(reporte) {
  const r = reporte.reglas;
  const lineas = [];
  lineas.push(`Fichero de la semana del ${fechaCorta(reporte.desde)} al ${fechaCorta(reporte.hasta)}`);
  lineas.push(`Días hábiles: ${reporte.habiles.length}. Horario: ${r.entrada} a ${r.salida}, ${r.almuerzo} min de almuerzo, ${r.tolerancia} min de tolerancia.`);
  lineas.push('');
  if (!reporte.personas.length) lineas.push('Nadie fichó esta semana.');
  for (const p of reporte.personas) {
    const av = [];
    if (p.faltas.length) av.push(`no fichó ${p.faltas.length} día${p.faltas.length === 1 ? '' : 's'} (${p.faltas.map(fechaCorta).join(', ')})`);
    if (p.tarde) av.push(`llegó tarde ${p.tarde} ${p.tarde === 1 ? 'vez' : 'veces'} (${p.tardeMin} min en total)`);
    if (p.olvidos) av.push(`se olvidó de marcar la entrada ${p.olvidos} ${p.olvidos === 1 ? 'vez' : 'veces'}`);
    if (p.almuerzoLargo) av.push(`almuerzo largo ${p.almuerzoLargo} ${p.almuerzoLargo === 1 ? 'vez' : 'veces'}`);
    if (p.antes) av.push(`se fue antes ${p.antes} ${p.antes === 1 ? 'vez' : 'veces'}`);
    if (p.sinSalida) av.push(`no marcó la salida ${p.sinSalida} ${p.sinSalida === 1 ? 'vez' : 'veces'}`);
    if (p.extraMin) av.push(`hora extra: ${textoHoras(p.extraMin)}`);
    const aus = p.ausencias.length ? ` · ${p.ausencias.length} día${p.ausencias.length === 1 ? '' : 's'} de vacaciones/licencia/día libre` : '';
    lineas.push(`- ${p.nombre}: ${p.dias} día${p.dias === 1 ? '' : 's'} fichados, ${textoHoras(p.trabajado)} trabajadas${aus}.${av.length ? ` OJO: ${av.join('; ')}.` : ' Todo en orden.'}`);
  }
  lineas.push('');
  lineas.push('Detalle día por día: Poliplast App → RRHH → Fichero → Calendario del mes.');
  const sub = reporte.avisos ? ` · ${reporte.avisos} con avisos` : ' · todo en orden';
  return { subject: `Fichero semana ${fechaCorta(reporte.desde)} al ${fechaCorta(reporte.hasta)}${sub}`, body: lineas.join('\n') };
}

/** 7/12 (Felipe: «todo lo que sea riesgo, hacelo»): la misma persona registrada dos veces en el fichero (dos usuarios con
 *  el mismo nombre). Pasa si alguien se vuelve a registrar en otro equipo (por ejemplo adentro de la app, que guarda el
 *  registro aparte): las fichadas quedan partidas y parece que faltó. Devuelve [{ nombre, ids, ultima }] (lo ve RRHH). */
export function duplicadosFichero(filas = []) {
  const porNombre = new Map();
  for (const f of filas || []) {
    const clave = palabras(f?.nombre).sort().join(' ');
    if (!clave || !f?.usuario_id) continue;
    const g = porNombre.get(clave) || { nombre: f.nombre, ids: new Set(), ultima: '' };
    g.ids.add(String(f.usuario_id));
    const cuando = String(f.at || f.fecha || '');
    if (cuando > g.ultima) g.ultima = cuando;
    porNombre.set(clave, g);
  }
  return [...porNombre.values()].filter((g) => g.ids.size > 1).map((g) => ({ nombre: g.nombre, ids: [...g.ids].sort(), ultima: g.ultima }));
}

/** 7/12: al revés que duplicadosFichero: UN usuario del fichero con nombres de personas distintas (pasó en agosto con
 *  U005: varias personas fichando con el mismo usuario). Las horas de esas personas se mezclan. [{ id, nombres }]. */
export function usuariosCompartidos(filas = []) {
  const porId = new Map();
  for (const f of filas || []) {
    const id = String(f?.usuario_id || '');
    const clave = palabras(f?.nombre).sort().join(' ');
    if (!id || !clave) continue;
    const g = porId.get(id) || new Map();
    if (!g.has(clave)) g.set(clave, String(f.nombre).trim());
    porId.set(id, g);
  }
  return [...porId.entries()].filter(([, nombres]) => nombres.size > 1).map(([id, nombres]) => ({ id, nombres: [...nombres.values()] }));
}
