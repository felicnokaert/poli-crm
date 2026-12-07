// Tablero de Etiquetas (27/11, idea de la reunión de Diego): «Cortes de hoy» con colores y «Productividad del equipo».
// Todo sale de los escaneos (etq_escaneos) y de los pendientes del CRM; hora de Argentina.
const TZ = 'America/Argentina/Buenos_Aires';

export function partesAR(d) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t).value;
  return { fecha: g('year') + '-' + g('month') + '-' + g('day'), hora: Number(g('hour')) % 24, min: Number(g('minute')), dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(g('weekday')) };
}
const unidades = (e) => (e.lineas || []).reduce((s, l) => s + (Number(l.qty) || 0), 0);
const valido = (e) => e.estado !== 'cancelado';

/** Cortes de hoy: una tarjeta por corte con lo escaneado en su ventana (corte anterior, este corte] y el estado.
 *  estado: 'cerrado' (ya pasó la hora), 'ahora' (es la ventana en curso), 'proximo'. pendientesAhora va en la tarjeta en curso. */
export function cortesDeHoy(escaneos, cortes, ahora = new Date(), pendientesAhora = null) {
  const a = partesAR(ahora);
  const horas = [...new Set((cortes || []).map(Number))].filter((h) => h >= 0 && h <= 23).sort((x, y) => x - y);
  const deHoy = escaneos.filter((e) => valido(e) && partesAR(new Date(e.creado)).fecha === a.fecha);
  const horaDe = (e) => { const p = partesAR(new Date(e.creado)); return p.hora + p.min / 60; };
  const ahoraH = a.hora + a.min / 60;
  const tarjetas = horas.map((h, i) => {
    const desde = i === 0 ? -1 : horas[i - 1];
    const en = deHoy.filter((e) => { const x = horaDe(e); return x > desde && x <= h; });
    const estado = ahoraH >= h ? 'cerrado' : (i === 0 || ahoraH >= horas[i - 1]) ? 'ahora' : 'proximo';
    return { hora: h, envios: en.length, unidades: en.reduce((s, e) => s + unidades(e), 0), estado, pendientes: estado === 'ahora' ? pendientesAhora : null };
  });
  const despues = horas.length ? deHoy.filter((e) => horaDe(e) > horas[horas.length - 1]) : deHoy;
  const totalEnvios = deHoy.length;
  return {
    tarjetas,
    despues: { envios: despues.length, unidades: despues.reduce((s, e) => s + unidades(e), 0) },
    total: { envios: totalEnvios, unidades: deHoy.reduce((s, e) => s + unidades(e), 0), pendientes: pendientesAhora, avance: pendientesAhora === null ? null : (totalEnvios + pendientesAhora ? Math.round((100 * totalEnvios) / (totalEnvios + pendientesAhora)) : 100) },
  };
}

/** Productividad: por preparador, envíos y unidades de hoy y de la semana (hoy + 4 días hábiles anteriores), con su participación. */
export function equipo(escaneos, ahora = new Date()) {
  const a = partesAR(ahora);
  const dias = [a.fecha]; let d = new Date(ahora);
  while (dias.length < 5) { d = new Date(d.getTime() - 86400000); const p = partesAR(d); if (p.dow !== 0 && p.dow !== 6) dias.push(p.fecha); }
  const semana = new Set(dias);
  const m = new Map();
  escaneos.filter(valido).forEach((e) => {
    const f = partesAR(new Date(e.creado)).fecha;
    if (!semana.has(f)) return;
    const k = e.por || '¿?';
    const x = m.get(k) || { nombre: k, enviosHoy: 0, unidadesHoy: 0, enviosSemana: 0, unidadesSemana: 0, ultimo: null };
    const u = unidades(e);
    x.enviosSemana++; x.unidadesSemana += u;
    if (f === a.fecha) { x.enviosHoy++; x.unidadesHoy += u; }
    if (!x.ultimo || e.creado > x.ultimo) x.ultimo = e.creado;
    m.set(k, x);
  });
  const filas = [...m.values()].sort((x, y) => y.enviosSemana - x.enviosSemana || y.enviosHoy - x.enviosHoy);
  const max = Math.max(1, ...filas.map((f) => f.enviosSemana));
  const tot = filas.reduce((s, f) => s + f.enviosSemana, 0) || 1;
  return filas.map((f) => ({ ...f, barra: Math.round((100 * f.enviosSemana) / max), participacion: Math.round((100 * f.enviosSemana) / tot) }));
}

// 27/11: «Productividad del equipo». Suelta (link de Netlify): solo con sesión de administrador (PIN).
// Embebida en Poliplast App (?marco=poliplast): la decide el permiso «Qué ve cada persona» de Poliplast App, que manda
// ?productividad=1 o 0 (Felipe la tilda solo a Diego). Si falta el parámetro, oculta.
export function verProductividad(search, admin) {
  let q; try { q = new URLSearchParams(search || ''); } catch (e) { q = new URLSearchParams(); }
  return q.get('marco') === 'poliplast' ? q.get('productividad') === '1' : !!admin;
}

/** 30/11 (Felipe): «el corte de las 8 son las etiquetas que llegaron desde el corte anterior hasta las 8:00, y se preparan de
 *  8:00 a 9:59; el de las 10 = lo que llegó de 8:00 a 10:00», y así. Cada etiqueta va al corte por su HORA DE LLEGADA
 *  (date_created del envío en Mercado Libre), no por la hora en que se escaneó.
 *  escaneos: etq_escaneos de hoy y días anteriores · pendientes: lo que el CRM dice que falta ({id, date_created, lines}) ·
 *  llegadas: Map envío → date_created de lo ya escaneado (si falta, se usa la hora de escaneo: la franja en que se preparó).
 *  Estado por corte: 'pendiente' (antes de su hora: todavía llegan), 'preparacion' (de su hora al corte siguiente) y
 *  'cerrado' (pasó la franja, o se escaneó todo).
 *  5/12 (Felipe, sábado): los cortes son de lunes a viernes (menos feriados y los días que Diego marca «sin corte» en el
 *  calendario). dias = { calendario, feriados }. Un día sin corte NO muestra tarjetas: devuelve `sinCorte` con todo lo que
 *  va al primer corte del próximo día hábil. El primer corte de un día hábil junta lo que llegó después de la colecta/Flex
 *  del último día hábil más el fin de semana o feriado. */
export function cortesPorLlegada(escaneos, cortes, ahora = new Date(), pendientes = null, llegadas = new Map(), despacho = null, dias = {}) {
  const a = partesAR(ahora);
  const D = normDias(dias);
  const horas = [...new Set((cortes || []).map(Number))].filter((h) => h >= 0 && h <= 23).sort((x, y) => x - y);
  const hoyEsCorte = diaDeCorte(a.fecha, D);
  // día al que se arman las tarjetas: hoy si tiene corte; si no, el próximo día con corte
  const target = hoyEsCorte ? a.fecha : proximoDiaDeCorte(a.fecha, D);
  const proximo = { fecha: proximoDiaDeCorte(a.fecha, D), hora: horas.length ? horas[0] : null };
  proximo.dow = dowDeFecha(proximo.fecha);
  // lo escaneado desde el día siguiente al último día con corte (fin de semana o feriado incluidos) cuenta como preparado para target
  const anterior = diaDeCorteAnterior(target, D);
  const ventanaIni = Date.parse(sumarDiasF(anterior, 1) + 'T00:00:00-03:00');
  const hoyIni = Date.parse(target + 'T00:00:00-03:00');
  const inst = (h) => hoyIni + h * 3600000;
  const ahoraMs = ahora.getTime();
  const lineasU = (lineas) => (lineas || []).reduce((s, l) => s + (Number(l.qty) || 0), 0);
  // 30/11 (Diego): lo que llega después del último corte y hasta la colecta/Flex sale ese día («último tramo»); después, al próximo día hábil.
  const desp = despachoDe(despacho);
  const finTramo = Math.max(desp.colecta, desp.flex);
  const hayTramo = horas.length > 0 && finTramo > horas[horas.length - 1];
  // a qué tramo de `target` va: índice del corte, 'ultimo', 'despues' (próximo día hábil) o null (no es de este día)
  const clave = ({ fecha, tramo }) => (fecha > target ? 'despues' : fecha < target ? 0 : tramo === 'ultimo' && !hayTramo ? 'despues' : tramo);
  const tarj = horas.map((h, i) => ({ hora: h, envios: 0, unidades: 0, escaneadas: 0, pendientes: 0, fin: i + 1 < horas.length ? inst(horas[i + 1]) : hayTramo ? inst(finTramo) : inst(h) + 2 * 3600000 }));
  const despues = { envios: 0, unidades: 0, escaneadas: 0, pendientes: 0 };
  const ultimo = { envios: 0, unidades: 0, escaneadas: 0, pendientes: 0 };
  let atrasadas = 0;
  const sumar = (k, u, escaneada) => { const d = k === 'despues' ? despues : k === 'ultimo' ? ultimo : tarj[k] || (horas.length ? null : ultimo); if (!d) return; d.envios++; d.unidades += u; if (escaneada) d.escaneadas++; else { d.pendientes++; d.unidadesPend = (d.unidadesPend || 0) + u; } };
  (escaneos || []).filter(valido).forEach((e) => {
    const creado = new Date(e.creado).getTime();
    const lleg = llegadas.get(String(e.envio));
    const t = lleg ? Date.parse(lleg) : NaN;
    const asig = Number.isFinite(t) ? tramoDeLlegada(t, horas, desp, D) : tramoDeEscaneo(creado, horas, desp, D);
    // de un día anterior: solo si se preparó dentro de la ventana (se despacha con este día); si no, ya salió ese día
    if (asig.fecha !== target && creado < ventanaIni) return;
    if (asig.fecha < target) atrasadas++;
    sumar(clave(asig), lineasU(e.lineas), true);
  });
  (pendientes || []).forEach((s) => {
    const t = Date.parse(s.date_created);
    const asig = Number.isFinite(t) ? tramoDeLlegada(t, horas, desp, D) : { fecha: target, tramo: 0 };
    if (asig.fecha < target) atrasadas++;
    sumar(clave(asig), lineasU(s.lines), false);
  });
  const sabe = pendientes !== null;
  if (!hoyEsCorte) {
    // día sin corte: todo lo que no pasa más allá del próximo día hábil va a su primer corte
    const todas = [...tarj, ultimo];
    const s = ['envios', 'unidades', 'escaneadas', 'pendientes'].reduce((o, k) => ({ ...o, [k]: todas.reduce((x, t) => x + t[k], 0) }), {});
    const sinCorte = { fecha: a.fecha, dow: a.dow, motivo: motivoSinCorte(a.fecha, D), proximo, ...s, atrasadas, sabePendientes: sabe, texto: textoSinCorte(a.fecha, D, horas) };
    return { tarjetas: [], tramo: null, total: { ...s, sabePendientes: sabe }, despues: { envios: 0, unidades: 0, escaneadas: 0, pendientes: 0 }, sinCorte, proximo };
  }
  const tarjetas = tarj.map((d) => {
    const desde = inst(d.hora);
    const completo = d.envios > 0 && d.pendientes === 0;
    const estado = ahoraMs < desde ? 'pendiente' : ahoraMs >= d.fin || (completo && ahoraMs >= desde) ? 'cerrado' : 'preparacion';
    return { ...d, estado, completo, sabePendientes: sabe, fin: undefined };
  });
  // último tramo: se prepara desde el último corte hasta la colecta/Flex
  let tramo = null;
  if (hayTramo) {
    const desde = inst(horas[horas.length - 1]); const fin = inst(finTramo);
    const completo = ultimo.envios > 0 && ultimo.pendientes === 0;
    const estado = ahoraMs < desde ? 'pendiente' : ahoraMs >= fin || (completo && ahoraMs >= desde) ? 'cerrado' : 'preparacion';
    tramo = { ...ultimo, colecta: desp.colecta, flex: desp.flex, estado, completo, sabePendientes: sabe };
  }
  arrastrar([...tarjetas, ...(tramo ? [tramo] : [])], sabe);
  const todas = [...tarjetas, ...(tramo ? [tramo] : [])];
  const total = ['envios', 'unidades', 'escaneadas', 'pendientes'].reduce((o, k) => ({ ...o, [k]: todas.reduce((s, t) => s + t[k], 0) }), {});
  return { tarjetas, tramo, total: { ...total, sabePendientes: sabe }, despues, sinCorte: null, proximo };
}

/* 7/12 (Felipe: «si quedó pendiente, que aparezca en la siguiente tanda, que lo sume, así lo sacan de última»): lo que no
 * se escaneó en un corte que ya cerró pasa al primer corte (o último tramo) todavía abierto. El corte cerrado queda con lo
 * que sí se preparó y avisa cuántas pasaron (`pasaron`, `pasaronA`); el abierto las suma y dice de dónde vienen
 * (`arrastradas`, `arrastradasDe`). El total del día no cambia. Si ya no queda ningún corte abierto, se quedan donde están.
 * Solo con la lista de pendientes (sin ella no se sabe qué faltó). */
export function arrastrar(cards, sabe = true) {
  if (!sabe) return cards;
  let carry = null;
  for (const card of cards) {
    if (card.estado === 'cerrado') {
      if (!card.pendientes) continue;
      const destino = cards.find((other) => cards.indexOf(other) > cards.indexOf(card) && other.estado !== 'cerrado');
      if (!destino) continue;
      const u = card.unidadesPend || 0;
      carry = carry || { envios: 0, unidades: 0, de: [] };
      carry.envios += card.pendientes; carry.unidades += u; carry.de.push(card.hora);
      card.pasaron = card.pendientes; card.pasaronA = destino.hora ?? null;
      card.envios -= card.pendientes; card.unidades -= u; card.pendientes = 0; card.unidadesPend = 0;
      card.completo = card.envios > 0;
      continue;
    }
    if (carry) {
      card.arrastradas = carry.envios; card.arrastradasDe = carry.de;
      card.envios += carry.envios; card.unidades += carry.unidades; card.pendientes += carry.envios; card.unidadesPend = (card.unidadesPend || 0) + carry.unidades;
      card.completo = false;
      carry = null;
    }
  }
  return cards;
}

/* ---------------- 30/11 (respuestas de Diego) ----------------
 * Colecta 13:00 y Flex 14:00 (editables, etq_config.despacho): lo que llega después del último corte y hasta la Flex se
 * prepara hasta que pasa la colecta/Flex y sale ESE MISMO día («último tramo»); lo que llega después de la Flex va al
 * primer corte del día hábil siguiente. Histórico: por día, cada corte + último tramo, totales y % de cada corte. */
export const DESPACHO_DEF = { colecta: 13, flex: 14 };
export function despachoDe(v) {
  const h = (x, def) => (Number.isInteger(Number(x)) && Number(x) >= 0 && Number(x) <= 23 ? Number(x) : def);
  const o = v && typeof v === 'object' ? v : {};
  return { colecta: h(o.colecta, DESPACHO_DEF.colecta), flex: h(o.flex, DESPACHO_DEF.flex) };
}
const sumarDiasF = (fecha, n) => partesAR(new Date(new Date(fecha + 'T12:00:00-03:00').getTime() + n * 86400000)).fecha;
const dowDeFecha = (fecha) => partesAR(new Date(fecha + 'T12:00:00-03:00')).dow;
const habil = (fecha) => { const w = dowDeFecha(fecha); return w !== 0 && w !== 6; };

/* ---------------- 5/12 (Felipe, sábado): días con corte ----------------
 * Los cortes son de lunes a viernes. No hay corte los feriados (los «puente» no cuentan: si el depósito no trabaja,
 * Diego lo marca «Sin corte») ni los días que Diego marca «Sin corte» o «Feriado» en el calendario de Etiquetas
 * (etq_config.calendario); «Con corte» obliga a que haya (por ejemplo, un sábado).
 * Misma regla que hayCorte() de la función etiquetas-corte de la app de conteo, más los feriados nacionales. */
export const DIAS_NOMBRE = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
/** dias = { calendario: {AAAA-MM-DD: 'con'|'sin'|'feriado'}, feriados: Set|array de fechas o de {fecha, tipo} } */
export function normDias(dias = {}) {
  if (dias && dias._norm) return dias;
  const cal = dias && dias.calendario && typeof dias.calendario === 'object' ? dias.calendario : {};
  const f = dias && dias.feriados;
  const lista = f instanceof Set ? [...f] : Array.isArray(f) ? f : [];
  const feriados = new Set(lista.map((x) => (typeof x === 'string' ? x : x && x.tipo !== 'puente' && x.tipo !== 'empresa-medio-dia' ? x.fecha : null)).filter(Boolean));
  return { _norm: true, calendario: cal, feriados };
}
export function diaDeCorte(fecha, dias = {}) {
  const D = normDias(dias);
  const m = D.calendario[fecha];
  if (m === 'con') return true;
  if (m === 'sin' || m === 'feriado') return false;
  if (D.feriados.has(fecha)) return false;
  return habil(fecha);
}
/** El primer día con corte DESPUÉS de `fecha` (o desde `fecha` si incluir). */
export function proximoDiaDeCorte(fecha, dias = {}, incluir = false) {
  const D = normDias(dias);
  let f = incluir ? fecha : sumarDiasF(fecha, 1);
  for (let k = 0; k < 60 && !diaDeCorte(f, D); k++) f = sumarDiasF(f, 1);
  return f;
}
/** El último día con corte ANTES de `fecha`. */
export function diaDeCorteAnterior(fecha, dias = {}) {
  const D = normDias(dias);
  let f = sumarDiasF(fecha, -1);
  for (let k = 0; k < 60 && !diaDeCorte(f, D); k++) f = sumarDiasF(f, -1);
  return f;
}
export function motivoSinCorte(fecha, dias = {}) {
  const D = normDias(dias);
  const m = D.calendario[fecha];
  if (m === 'feriado' || (!m && D.feriados.has(fecha))) return 'feriado';
  if (m === 'sin') return 'día sin corte';
  const w = dowDeFecha(fecha);
  return w === 6 ? 'sábado' : w === 0 ? 'domingo' : 'día sin corte';
}
const ddmm = (fecha) => fecha.slice(8, 10) + '/' + fecha.slice(5, 7);
const hh = (h) => String(h).padStart(2, '0') + ':00';
/** «Hoy no hay cortes (sábado). Lo que llega hoy y mañana va al corte de las 08:00 del lunes 07/12.» */
export function textoSinCorte(fecha, dias = {}, cortes = [8]) {
  const D = normDias(dias);
  const horas = [...new Set((cortes || []).map(Number))].filter((h) => h >= 0 && h <= 23).sort((x, y) => x - y);
  const prox = proximoDiaDeCorte(fecha, D);
  const libres = []; for (let f = fecha; f < prox && libres.length < 60; f = sumarDiasF(f, 1)) libres.push(f);
  const cuando = libres.length <= 1 ? 'hoy' : libres.length === 2 ? 'hoy y mañana' : 'desde hoy hasta el ' + DIAS_NOMBRE[dowDeFecha(libres[libres.length - 1])] + ' ' + ddmm(libres[libres.length - 1]);
  const destino = (horas.length ? 'al corte de las ' + hh(horas[0]) : 'al primer corte') + ' del ' + DIAS_NOMBRE[dowDeFecha(prox)] + ' ' + ddmm(prox);
  return { titulo: 'Hoy no hay cortes (' + motivoSinCorte(fecha, D) + ')', detalle: 'Lo que llega ' + cuando + ' va ' + destino + '.', destino };
}
/** «el primer corte del lunes 07/12 (08:00)» para «Llegaron después de la Flex…». */
export function textoProximoCorte(proximo) {
  if (!proximo || !proximo.fecha) return 'el primer corte del próximo día hábil';
  return 'el corte de las ' + (proximo.hora === null || proximo.hora === undefined ? '—' : hh(proximo.hora)) + ' del ' + DIAS_NOMBRE[dowDeFecha(proximo.fecha)] + ' ' + ddmm(proximo.fecha);
}

/** A qué día y tramo va una etiqueta según su hora de llegada: {fecha, tramo} con tramo = índice del corte o 'ultimo'.
 *  Lo que llega un sábado/domingo o después de la Flex va al primer corte del día hábil siguiente. */
export function tramoDeLlegada(t, cortes, despacho = DESPACHO_DEF, dias = {}) {
  const D = normDias(dias);
  const horas = [...new Set((cortes || []).map(Number))].filter((h) => h >= 0 && h <= 23).sort((x, y) => x - y);
  const { flex, colecta } = despachoDe(despacho);
  const fin = Math.max(flex, colecta);
  const p = partesAR(new Date(t));
  const x = p.hora + p.min / 60;
  // 5/12: sábado, domingo, feriado o día marcado sin corte → primer corte del próximo día con corte
  if (!diaDeCorte(p.fecha, D)) return { fecha: proximoDiaDeCorte(p.fecha, D), tramo: 0 };
  const i = horas.findIndex((h) => x <= h);
  if (i !== -1) return { fecha: p.fecha, tramo: i };
  if (horas.length && x <= fin) return { fecha: p.fecha, tramo: 'ultimo' };
  return { fecha: proximoDiaDeCorte(p.fecha, D), tramo: 0 };
}

/** Sin hora de llegada guardada (escaneos viejos): la franja en que se PREPARÓ, como en «Cortes de hoy»: el último corte cuya
 *  hora ya había pasado al escanear (antes del primer corte cuenta para el primero; después de la Flex, el último tramo). */
export function tramoDeEscaneo(t, cortes, despacho = DESPACHO_DEF, dias = {}) {
  const D = normDias(dias);
  const horas = [...new Set((cortes || []).map(Number))].filter((h) => h >= 0 && h <= 23).sort((x, y) => x - y);
  const p = partesAR(new Date(t)); const x = p.hora + p.min / 60;
  // 5/12: preparado un día sin corte → sale con el primer corte del próximo día con corte
  if (!diaDeCorte(p.fecha, D)) return { fecha: proximoDiaDeCorte(p.fecha, D), tramo: 0 };
  if (!horas.length) return { fecha: p.fecha, tramo: 'ultimo' };
  let i = 0; horas.forEach((h, k) => { if (x >= h) i = k; });
  const { flex, colecta } = despachoDe(despacho);
  const fin = Math.max(flex, colecta);
  // escaneado después del último corte + 2 h y la colecta/Flex ya pasó: lo más probable es que haya llegado en el último tramo
  if (x >= fin && fin > horas[horas.length - 1]) return { fecha: p.fecha, tramo: 'ultimo' };
  return { fecha: p.fecha, tramo: i };
}

/** Histórico por día (lo escaneado, sin canceladas): [{fecha, dow, cortes:[{hora, envios, unidades}], ultimo:{envios, unidades},
 *  total:{envios, unidades}, pct:[% de etiquetas de cada corte], pctUltimo}] del más nuevo al más viejo.
 *  llegada de cada escaneo: e.llegada (hora de llegada guardada) o, si no está, la hora de escaneo. */
export function historicoCortes(escaneos, cortes, despacho = DESPACHO_DEF, desde = '', hasta = '', diasCorte = {}) {
  const D = normDias(diasCorte);
  const horas = [...new Set((cortes || []).map(Number))].filter((h) => h >= 0 && h <= 23).sort((x, y) => x - y);
  const dias = new Map();
  const dia = (f) => { if (!dias.has(f)) dias.set(f, { fecha: f, dow: partesAR(new Date(f + 'T12:00:00-03:00')).dow, cortes: horas.map((h) => ({ hora: h, envios: 0, unidades: 0 })), ultimo: { envios: 0, unidades: 0 }, total: { envios: 0, unidades: 0 } }); return dias.get(f); };
  (escaneos || []).filter(valido).forEach((e) => {
    const t = Date.parse(e.llegada || e.creado);
    if (!Number.isFinite(t)) return;
    const { fecha, tramo } = e.llegada ? tramoDeLlegada(t, horas, despacho, D) : tramoDeEscaneo(t, horas, despacho, D);
    if ((desde && fecha < desde) || (hasta && fecha > hasta)) return;
    const d = dia(fecha); const u = unidades(e);
    const b = tramo === 'ultimo' ? d.ultimo : d.cortes[tramo];
    if (!b) return;
    b.envios++; b.unidades += u; d.total.envios++; d.total.unidades += u;
  });
  const pct = (n, t) => (t ? Math.round((100 * n) / t) : 0);
  return [...dias.values()].sort((a, b) => b.fecha.localeCompare(a.fecha))
    .map((d) => ({ ...d, pct: d.cortes.map((c) => pct(c.envios, d.total.envios)), pctUltimo: pct(d.ultimo.envios, d.total.envios) }));
}

/** Suma de varios días (fila «Total» del histórico). */
export function sumaHistorico(filas, cortes) {
  const horas = [...new Set((cortes || []).map(Number))].sort((x, y) => x - y);
  const t = { cortes: horas.map((h) => ({ hora: h, envios: 0, unidades: 0 })), ultimo: { envios: 0, unidades: 0 }, total: { envios: 0, unidades: 0 } };
  filas.forEach((f) => {
    f.cortes.forEach((c, i) => { if (t.cortes[i]) { t.cortes[i].envios += c.envios; t.cortes[i].unidades += c.unidades; } });
    t.ultimo.envios += f.ultimo.envios; t.ultimo.unidades += f.ultimo.unidades;
    t.total.envios += f.total.envios; t.total.unidades += f.total.unidades;
  });
  const pct = (n) => (t.total.envios ? Math.round((100 * n) / t.total.envios) : 0);
  return { ...t, pct: t.cortes.map((c) => pct(c.envios)), pctUltimo: pct(t.ultimo.envios) };
}
