// 03/12 (Felipe): FICHERO «a tiempo real» en Equipo. Lógica pura (sin base): de las filas de la hoja «Fichajes»
// (Fecha, Hora, ID Usuario, Nombre, Tipo, Timestamp, Depósito más cercano, Distancia (m), Precisión GPS (m)) arma
// quién está adentro ahora, horas del día y de la semana por persona, llegadas tarde, salidas y distancia sospechosa.
// La hoja «Usuarios» (PIN y rostro) NUNCA pasa por acá.

export const TIPOS = ['Entrada', 'Salida almuerzo', 'Vuelta almuerzo', 'Salida'];
// 03/12 (Felipe): 500 m a la redonda del depósito = «en el depósito»; más lejos, aviso «a X m de Depósito …».
// Planilla del fichero (la misma que lee lib/fichero.mjs, FICHERO_SHEET_ID). Solo para el enlace de los pasos de Felipe.
export const FICHERO_PLANILLA_URL = 'https://docs.google.com/spreadsheets/d/1zZxRP_M42EivMfPWHJnQBXtvuwMymzA61CKKc5DOtC0/edit';
export const REGLAS_FICHERO = { entrada: '08:00', tolerancia: 10, salida: '16:00', distancia: 500 };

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
