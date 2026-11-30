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
 *  'cerrado' (pasó la franja, o se escaneó todo). */
export function cortesPorLlegada(escaneos, cortes, ahora = new Date(), pendientes = null, llegadas = new Map(), despacho = null) {
  const a = partesAR(ahora);
  const horas = [...new Set((cortes || []).map(Number))].filter((h) => h >= 0 && h <= 23).sort((x, y) => x - y);
  const hoyIni = new Date(a.fecha + 'T00:00:00-03:00').getTime();
  const inst = (h) => hoyIni + h * 3600000;
  const ahoraMs = ahora.getTime();
  const lineasU = (lineas) => (lineas || []).reduce((s, l) => s + (Number(l.qty) || 0), 0);
  // a qué corte va una etiqueta que llegó en el instante t: el primero cuya hora es >= t; si llegó después del último, «después»
  // 30/11 (Diego): lo que llega después del último corte y hasta la colecta/Flex sale hoy («último tramo»); después, mañana.
  const desp = despachoDe(despacho);
  const finTramo = Math.max(desp.colecta, desp.flex);
  const hayTramo = horas.length > 0 && finTramo > horas[horas.length - 1];
  const porLlegada = (t) => { const i = horas.findIndex((h) => t <= inst(h)); return i !== -1 ? i : hayTramo && t <= inst(finTramo) ? 'ultimo' : 'despues'; };
  // sin hora de llegada: la franja de preparación en que se escaneó (el último corte cuya hora ya había pasado)
  const porEscaneo = (t) => { let i = 0; horas.forEach((h, k) => { if (t >= inst(h)) i = k; }); return i; };
  const tarj = horas.map((h, i) => ({ hora: h, envios: 0, unidades: 0, escaneadas: 0, pendientes: 0, fin: i + 1 < horas.length ? inst(horas[i + 1]) : hayTramo ? inst(finTramo) : inst(h) + 2 * 3600000 }));
  const despues = { envios: 0, unidades: 0, escaneadas: 0, pendientes: 0 };
  const ultimo = { envios: 0, unidades: 0, escaneadas: 0, pendientes: 0 };
  const sumar = (k, u, escaneada) => { const d = k === 'despues' ? despues : k === 'ultimo' ? ultimo : tarj[k]; if (!d) return; d.envios++; d.unidades += u; if (escaneada) d.escaneadas++; else d.pendientes++; };
  const deHoy = (escaneos || []).filter((e) => valido(e) && new Date(e.creado).getTime() >= hoyIni);
  deHoy.forEach((e) => {
    const lleg = llegadas.get(String(e.envio));
    const t = lleg ? Date.parse(lleg) : NaN;
    sumar(Number.isFinite(t) ? porLlegada(t) : porEscaneo(new Date(e.creado).getTime()), lineasU(e.lineas), true);
  });
  (pendientes || []).forEach((s) => {
    const t = Date.parse(s.date_created);
    sumar(Number.isFinite(t) ? porLlegada(t) : 0, lineasU(s.lines), false);
  });
  const tarjetas = tarj.map((d, i) => {
    const desde = inst(d.hora);
    const completo = d.envios > 0 && d.pendientes === 0;
    const estado = ahoraMs < desde ? 'pendiente' : ahoraMs >= d.fin || (completo && ahoraMs >= desde) ? 'cerrado' : 'preparacion';
    return { ...d, estado, completo, sabePendientes: pendientes !== null, fin: undefined };
  });
  // último tramo: se prepara desde el último corte hasta la colecta/Flex
  let tramo = null;
  if (hayTramo) {
    const desde = inst(horas[horas.length - 1]); const fin = inst(finTramo);
    const completo = ultimo.envios > 0 && ultimo.pendientes === 0;
    const estado = ahoraMs < desde ? 'pendiente' : ahoraMs >= fin || (completo && ahoraMs >= desde) ? 'cerrado' : 'preparacion';
    tramo = { ...ultimo, colecta: desp.colecta, flex: desp.flex, estado, completo, sabePendientes: pendientes !== null };
  }
  const todas = [...tarjetas, ...(tramo ? [tramo] : [])];
  const total = ['envios', 'unidades', 'escaneadas', 'pendientes'].reduce((o, k) => ({ ...o, [k]: todas.reduce((s, t) => s + t[k], 0) }), {});
  return { tarjetas, tramo, total: { ...total, sabePendientes: pendientes !== null }, despues };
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
const habil = (fecha) => { const w = partesAR(new Date(fecha + 'T12:00:00-03:00')).dow; return w !== 0 && w !== 6; };
const siguienteHabil = (fecha) => { let f = sumarDiasF(fecha, 1); while (!habil(f)) f = sumarDiasF(f, 1); return f; };

/** A qué día y tramo va una etiqueta según su hora de llegada: {fecha, tramo} con tramo = índice del corte o 'ultimo'.
 *  Lo que llega un sábado/domingo o después de la Flex va al primer corte del día hábil siguiente. */
export function tramoDeLlegada(t, cortes, despacho = DESPACHO_DEF) {
  const horas = [...new Set((cortes || []).map(Number))].filter((h) => h >= 0 && h <= 23).sort((x, y) => x - y);
  const { flex, colecta } = despachoDe(despacho);
  const fin = Math.max(flex, colecta);
  const p = partesAR(new Date(t));
  const x = p.hora + p.min / 60;
  if (!habil(p.fecha)) { let f = p.fecha; while (!habil(f)) f = sumarDiasF(f, 1); return { fecha: f, tramo: 0 }; }
  const i = horas.findIndex((h) => x <= h);
  if (i !== -1) return { fecha: p.fecha, tramo: i };
  if (horas.length && x <= fin) return { fecha: p.fecha, tramo: 'ultimo' };
  return { fecha: siguienteHabil(p.fecha), tramo: 0 };
}

/** Sin hora de llegada guardada (escaneos viejos): la franja en que se PREPARÓ, como en «Cortes de hoy»: el último corte cuya
 *  hora ya había pasado al escanear (antes del primer corte cuenta para el primero; después de la Flex, el último tramo). */
export function tramoDeEscaneo(t, cortes, despacho = DESPACHO_DEF) {
  const horas = [...new Set((cortes || []).map(Number))].filter((h) => h >= 0 && h <= 23).sort((x, y) => x - y);
  const p = partesAR(new Date(t)); const x = p.hora + p.min / 60;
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
export function historicoCortes(escaneos, cortes, despacho = DESPACHO_DEF, desde = '', hasta = '') {
  const horas = [...new Set((cortes || []).map(Number))].filter((h) => h >= 0 && h <= 23).sort((x, y) => x - y);
  const dias = new Map();
  const dia = (f) => { if (!dias.has(f)) dias.set(f, { fecha: f, dow: partesAR(new Date(f + 'T12:00:00-03:00')).dow, cortes: horas.map((h) => ({ hora: h, envios: 0, unidades: 0 })), ultimo: { envios: 0, unidades: 0 }, total: { envios: 0, unidades: 0 } }); return dias.get(f); };
  (escaneos || []).filter(valido).forEach((e) => {
    const t = Date.parse(e.llegada || e.creado);
    if (!Number.isFinite(t)) return;
    const { fecha, tramo } = e.llegada ? tramoDeLlegada(t, horas, despacho) : tramoDeEscaneo(t, horas, despacho);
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
