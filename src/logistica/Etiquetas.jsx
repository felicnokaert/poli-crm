import React, { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { conteoDb } from './conteo-db.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import { usePaged, Pager } from '../Pager.jsx';
import { extraerEnvio, pareceEnvioML, textoBuscado } from './etiquetasCodigo.mjs';
import { getPersona, getDeposito, adminDeApp, setIdentidad, personaDeLaApp, elegirPersona } from './identidad.js';
import './dosificado.css';
import './etiquetas.css';
import { withTimeout } from '../friendly-error.mjs';
import { everyVisible } from '../visible-interval.mjs';
import Devoluciones from './Devoluciones.jsx';
import Reclamos from './Reclamos.jsx';
import { cortesDeHoy, cortesPorLlegada, equipo, despachoDe, historicoCortes, sumaHistorico, textoProximoCorte, DIAS_NOMBRE } from './tableroCortes.mjs';
import { loadHolidays } from '../hooks/useSharedCalendar.js';
import { ATAJOS_HIST, MAX_DIAS_HIST, rangoHist, rangoValido, totalesHist } from './historico-rango.mjs';
import { nombreOperario } from './operarios.mjs';
import { buscarPendientes, filtrarEnvios, preparadoresDe, conFamilias, conUbicacionSku, filtrarPreparar, opcionesFiltro, ordenar, queFaltaPreparar, ubicacionesDe, ubicDeposito, depDe, PREPARADORES } from './preparar.mjs';
import { supabase as crmDb } from '../online.js';
import { useZonasDeposito } from '../hooks/useZonasDeposito.js';
import { opcionesZonas, zonasEnUso, zonasDe, DEPOSITOS_ZONAS } from './zonas-deposito.mjs';

// Etiquetas NATIVA de Poliplast App (28/11, Felipe: «una sola app, como Contabilium»). Es la misma pantalla de la app de conteo
// (poliplast-app src/Etiquetas.jsx), con la misma base (etq_*) y la misma lógica: escáner con cámara, pendientes de Mercado
// Libre (función etiquetas-crm), Hecho, Devoluciones y Cortes. Cambia el marco: pestañas de la app arriba (sin barra abajo),
// quién sos y depósito de la app, administrador y «Productividad del equipo» según los permisos de Poliplast App.
const supabase = conteoDb();
let VER_PRODUCTIVIDAD = false; // «Qué ve cada persona» → Etiquetas → Productividad del equipo (lo fija la raíz)
function Splash({ texto }) { return <p className="dz-muted dz-cargando" role="status">{texto}…</p>; }

/* Etiquetas de Mercado Libre: el preparador escanea el código de la etiqueta (= número de envío) y queda registrado.
   La app NO habla con Mercado Libre: consulta al CRM a través de la función de servidor "etiquetas-crm" (la clave nunca llega acá). */

const PERSONAS_FALLBACK = ['Marcos', 'Jeremías', 'Neyen', 'Juan M.', 'Braian', 'Facundo'];
const LS_POR = 'etq_por';
const LS_COLA = 'etq_cola';
const TIPOS_ENVIO = { self_service: 'Flex', cross_docking: 'Colecta', drop_off: 'Punto de despacho', xd_drop_off: 'Punto de despacho', fulfillment: 'Full' };
export const tipoEnvio = (t) => TIPOS_ENVIO[t] || '';
const pad = (n) => String(n).padStart(2, '0');
const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
/* fecha límite de despacho que manda Mercado Libre (vía CRM): texto y urgencia */
export function limiteDespacho(iso, ahora = Date.now()) {
  if (!iso) return null;
  const t = new Date(iso).getTime(); if (!Number.isFinite(t)) return null;
  const d = new Date(t); const h = (t - ahora) / 3600000;
  const mismoDia = new Date(ahora).toDateString() === d.toDateString();
  const txt = (mismoDia ? 'hoy ' : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ') + pad(d.getHours()) + ':' + pad(d.getMinutes());
  return { txt, nivel: h < 0 ? 'vencido' : h < 2 ? 'urgente' : mismoDia ? 'hoy' : 'ok', t };
}
const hhmm = (iso) => { const d = new Date(iso); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
// 4/12 (Felipe): «escaneada el 03/12 a las 14:52», con fecha, para que se entienda si fue otro día
const diaHora = (iso) => { const d = new Date(iso); return 'el ' + pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' a las ' + hhmm(iso); };
const lsGet = (k, fb) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch (e) { return fb; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin storage */ } };

export { extraerEnvio } from './etiquetasCodigo.mjs';

// 30/11: hora de LLEGADA de cada envío (date_created de Mercado Libre), para repartirlos en los cortes. Se guarda al escanear
// y, para lo que falte, se le pide al CRM una sola vez; queda en este celular (las últimas 800).
const LS_LLEG = 'etq_llegadas';
const llegadas = new Map(Object.entries(lsGet(LS_LLEG, {}) || {}));
// Varias de una vez (las que vienen de la base): una sola escritura en el celular.
function guardarLlegadas(pares) {
  let cambio = false;
  for (const [id, iso] of pares) if (id && iso && llegadas.get(String(id)) !== iso) { llegadas.set(String(id), iso); cambio = true; }
  if (cambio) lsSet(LS_LLEG, Object.fromEntries([...llegadas].slice(-800)));
}
function guardarLlegada(id, iso) {
  if (!id || !iso || llegadas.get(String(id)) === iso) return;
  llegadas.set(String(id), iso);
  lsSet(LS_LLEG, Object.fromEntries([...llegadas].slice(-800)));
}

export async function crm(body) {
  const { data, error } = await supabase.functions.invoke('etiquetas-crm', { body });
  if (error) {
    // si la función respondió con un cuerpo de error, intentar leerlo; si no, error de red
    try { const j = await error.context.json(); return j; } catch (e) { return { ok: false, error: 'sin conexión' }; }
  }
  return data;
}

async function cargarPersonas() {
  try {
    const { data } = await supabase.from('kv_store').select('value').eq('key', 'config').maybeSingle();
    const ops = data && data.value && Array.isArray(data.value.contadores) ? data.value.contadores.filter(Boolean) : [];
    return ops.length ? ops : PERSONAS_FALLBACK;
  } catch (e) { return PERSONAS_FALLBACK; }
}

/* 4/12 (Felipe): «Hecho» muestra la SEMANA (desde el lunes); lo anterior lo busca Diego en el Drive. */
export function inicioSemana(ahora = new Date()) {
  const d = new Date(ahora); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
async function cargarEscaneos() {
  const desde = new Date(Math.min(Date.now() - 3 * 86400000, inicioSemana().getTime())).toISOString();
  const { data, error } = await supabase.from('etq_escaneos').select('envio,por,creado,estado,cuenta,lineas,aviso,origen,deposito').gte('creado', desde).order('creado', { ascending: false }).limit(3000);
  if (error) throw error;
  // 02/12: un solo nombre por preparador (lista de operarios), sin reescribir lo guardado
  return (data || []).map((e) => ({ ...e, por: nombreOperario(e.por) }));
}

/* sonido corto distinto por resultado (el depósito es ruidoso): OK agudo, duplicado doble, error grave */
let audioCtx = null;
function sonar(tipo) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    audioCtx = audioCtx || new AC(); if (audioCtx.state === 'suspended') audioCtx.resume();
    const notas = tipo === 'ok' ? [[880, 0, 0.12]] : tipo === 'dup' ? [[520, 0, 0.1], [520, 0.16, 0.1]] : [[200, 0, 0.35]];
    notas.forEach(([f, d, l]) => {
      const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
      o.type = tipo === 'ok' ? 'sine' : 'square'; o.frequency.value = f; g.gain.value = 0.15;
      o.connect(g); g.connect(audioCtx.destination); const t0 = audioCtx.currentTime + d; o.start(t0); o.stop(t0 + l);
    });
  } catch (e) { /* sin audio */ }
}
const opcionesSku = (l) => (Array.isArray(l.sku_options) ? l.sku_options.filter(Boolean) : []);
const lineasTxt = (ls) => (ls || []).map((l) => (l.sku || (opcionesSku(l).length > 1 ? 'VARIOS CÓDIGOS' : 'SIN CÓDIGO')) + ' × ' + l.qty).join(' · ');
/* link a la publicación en Mercado Libre a partir del número (MLA123 → articulo.mercadolibre.com.ar/MLA-123) */
const linkML = (item) => { const m = /^([A-Z]{3})(\d+)$/.exec(String(item || '')); return m ? 'https://articulo.mercadolibre.' + (m[1] === 'MLA' ? 'com.ar' : 'com') + '/' + m[1] + '-' + m[2] : null; };

/* seguimiento: por cada producto, SKU × cantidad, título y la publicación con su link */
function Publicaciones({ lineas, sinLink = false }) {
  if (!lineas || !lineas.length) return <div className="etq-lineas">Sin datos todavía</div>;
  return (
    <div className="etq-pubs">
      {lineas.map((l, i) => (
        <div key={i} className="etq-pub">
          <div className="etq-lineas"><b>{l.sku || (opcionesSku(l).length > 1 ? 'Varios códigos posibles' : 'SIN CÓDIGO')}</b> × {l.qty}</div>
          {!l.sku && opcionesSku(l).length > 1 && <div className="etq-meta">Puede ser: {opcionesSku(l).join(' · ')}</div>}
          {l.description && <div className="etq-tit">{l.description}</div>}
          {l.variacion && <div className="etq-variacion">Ojo, elegido: <b>{l.variacion}</b></div>}
          {/* 4/12 (QA): el operario no necesita ir a la publicación de Mercado Libre */}
          {l.item_id && !sinLink && (linkML(l.item_id)
            ? <a className="etq-link" href={linkML(l.item_id)} target="_blank" rel="noopener noreferrer">{l.item_id} ↗</a>
            : <span className="etq-meta">{l.item_id}</span>)}
        </div>
      ))}
    </div>
  );
}

const TABS_ETQ = [['escanear', 'Escanear'], ['pendientes', 'Pendientes'], ['historial', 'Hecho'], ['devoluciones', 'Devoluciones'], ['reclamos', 'Reclamos'], ['cortes', 'Cortes'], ['historico', 'Histórico']];

/** Props: persona y deposito (quién sos de la app), admin ({nombre, pin} de la sesión de la app o null), productividad (permiso), tabs (ids permitidos). */
export default function Etiquetas({ persona = '', deposito = '', admin: adminApp = null, productividad = false, tabs = null, verMails = false, operario = false }) {
  setIdentidad({ persona, deposito, admin: adminApp });
  VER_PRODUCTIVIDAD = !!productividad;
  const visibles = TABS_ETQ.filter(([id]) => !tabs || tabs.includes(id));
  const [, setElegido] = useState(0); // al elegir «¿Quién sos?» en la pantalla se vuelve a armar
  const [personas, setPersonas] = useState([]);
  const [cambiarQuien, setCambiarQuien] = useState(false);
  useEffect(() => { if (!personaDeLaApp()) cargarPersonas().then(setPersonas); }, []);
  const por = getPersona(); // quién escanea: el de Poliplast App, o el elegido acá si la app no lo sabe
  const [escaneos, setEscaneos] = useState([]);
  const [estado, setEstado] = useState('cargando');
  // link directo: #etiquetas/escanear | pendientes | hecho | devoluciones | cortes
  // 02/12: una notificación de Reclamos abre directo esa pestaña (si la persona la ve).
  const [tabLocal, setTab] = useState(() => {
    let pedida = '';
    try { pedida = sessionStorage.getItem('poliplast-etq-tab') || ''; sessionStorage.removeItem('poliplast-etq-tab'); } catch { /* sin almacenamiento */ }
    return visibles.some(([id]) => id === pedida) ? pedida : (visibles[0] || TABS_ETQ[0])[0];
  });
  const tab = visibles.some(([id]) => id === tabLocal) ? tabLocal : (visibles[0] || TABS_ETQ[0])[0];
  const [ultimo, setUltimo] = useState(null);
  const [cancelPend, setCancelPend] = useState(null);
  const [sinDatosPend, setSinDatosPend] = useState(null);
  const [devInicial, setDevInicial] = useState(null); // 4/12: «ES DEVOLUCIÓN» abre Devoluciones con el número ya buscado
  // El administrador lo da la sesión de Poliplast App (sin PIN ni botón propio).
  const admin = adminApp || adminDeApp();
  const [toast, setToast] = useState(null);
  const toastT = useRef(null);
  const ocupado = useRef(false);

  const avisar = useCallback((msg, err) => { clearTimeout(toastT.current); setToast({ msg, err }); toastT.current = setTimeout(() => setToast(null), 3200); }, []);

  const recargar = useCallback(async () => { try { setEscaneos(await cargarEscaneos()); } catch (e) { /* se reintenta */ } }, []);

  // 1/12: con señal débil, a los 7 s avisa y ofrece «Reintentar» (antes quedaba ~10 s en «Cargando…»).
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vivo = true;
    withTimeout(cargarEscaneos(), 7000).then((e) => { if (!vivo) return; setEscaneos(e); setEstado('ok'); }).catch(() => { if (vivo) setEstado('error'); });
    return () => { vivo = false; };
  }, [intento]);
  // 7/12 (revisión): con la pantalla apagada no consulta cada 15 s; al volver a la app refresca enseguida.
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) recargar(); }, 15000);
    const alVolver = () => { if (!document.hidden) recargar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', alVolver); };
  }, [recargar]);

  const porId = useMemo(() => new Map(escaneos.map((e) => [e.envio, e])), [escaneos]);


  /* guarda un envío ya validado; la base decide si era duplicado (dos celulares a la vez) */
  const guardar = useCallback(async (envio, datos, origen, estadoEnvio, at, quien = null) => {
    // el título y la publicación se guardan para el seguimiento (Pendientes, Hecho y reportes); al preparador no se le muestran al escanear
    const lineas = (datos && datos.lines ? datos.lines : []).map((l) => ({ sku: l.sku || null, qty: l.qty, item_id: l.item_id || null, description: l.description || null, sku_options: opcionesSku(l).length ? opcionesSku(l) : undefined }));
    const faltaSku = lineas.some((l) => !l.sku && opcionesSku(l).length < 2);
    const aviso = !datos ? 'sin_datos' : faltaSku ? 'sku_faltante' : null;
    const { data, error } = await supabase.rpc('etq_escanear', { p_envio: envio, p_por: (quien && quien.por) || por, p_estado: estadoEnvio, p_cuenta: datos ? datos.account || null : null, p_lineas: lineas, p_aviso: aviso, p_origen: origen, p_deposito: (quien && quien.deposito) || getDeposito() || null, p_at: at ? new Date(at).toISOString() : null });
    if (error || !data || !data.ok) return { tipo: 'error', reintentar: true, envio, msg: 'No se pudo guardar. Probá de nuevo.' };
    if (data.duplicado) return { tipo: 'dup', envio, por: data.por, hora: diaHora(data.creado), estadoPrev: data.estado };
    return { tipo: estadoEnvio === 'cancelado' ? 'cancelado' : 'ok', envio, lineas, aviso, cuenta: datos ? datos.account : null };
  }, [por]);

  /* flujo completo de un escaneo (cámara, manual o masivo) */
  const procesar = useCallback(async (texto, origen, confirmaCancelado, at, quien = null) => {
    const envio = extraerEnvio(texto);
    if (!envio) return { tipo: 'error', msg: /\d{6,}/.test(String(texto)) ? 'Este no es el código de envío. Probá con el otro código de la etiqueta.' : 'No reconozco ese código. Tiene que ser el número de envío.' };
    if (!por && !(quien && quien.por)) return { tipo: 'error', msg: 'Primero elegí quién sos (arriba).' };
    const previo = porId.get(envio);
    if (previo) return { tipo: 'dup', envio, por: previo.por, hora: diaHora(previo.creado), estadoPrev: previo.estado };
    const r = await crm({ ruta: 'lookup', ids: [envio], desc: true });
    if (!r || !r.ok) {
      if (r && r.error === 'limite') return { tipo: 'error', reintentar: true, msg: 'Muchas consultas juntas. Esperá un minuto y reintentá.' };
      // sin conexión o el CRM no responde: el escaneo no se pierde, queda en el celular y se manda solo (ver cola)
      return { tipo: 'red', envio, msg: 'No puedo consultar el sistema ahora (' + ((r && r.error) || 'sin conexión') + ').' };
    }
    const s = (r.shipments || [])[0];
    if (s && s.found) {
      guardarLlegada(envio, s.date_created);
      if (s.full) return { tipo: 'full', envio, lineas: s.lines };
      if (s.cancelled && !confirmaCancelado) return { tipo: 'pide-cancelado', envio, datos: s, origen };
      return guardar(envio, s, origen, s.cancelled ? 'cancelado' : 'preparado', at, quien);
    }
    // el sistema no lo conoce y no tiene forma de envío: la cámara leyó otro código de la etiqueta (no se guarda)
    if (!pareceEnvioML(envio)) return { tipo: 'error', msg: 'Ese código no es el número de envío. Escaneá el código de barras grande de la etiqueta (11 números).' };
    // 03/12 (Felipe): una devolución de Full no la reconoce el sistema y antes se guardaba callada como «etiqueta nueva».
    // Ahora, al escanear o escribir, se pregunta: ¿es una devolución de Full (no va en el despacho) o una venta nueva?
    // La cola sin conexión y el escaneo masivo siguen como antes (no hay a quién preguntarle).
    if (!confirmaCancelado && !at && (origen === 'camara' || origen === 'manual')) return { tipo: 'pide-sin-datos', envio, origen };
    // etiqueta nueva que el sistema todavía no tiene: se acepta igual y queda marcada
    return guardar(envio, null, origen, 'preparado', at, quien);
  }, [por, porId, guardar]);

  const escanear = useCallback(async (texto, origen) => {
    if (ocupado.current) return null;
    ocupado.current = true;
    try {
      let r = await procesar(texto, origen);
      if (r.tipo === 'red' && origen !== 'masivo') {
        const cola = lsGet(LS_COLA, []);
        if (!cola.some((c) => c.envio === r.envio)) { cola.push({ envio: r.envio, origen, por, deposito: getDeposito() || null, at: Date.now() }); lsSet(LS_COLA, cola); setEnCola(cola.length); }
        r = { tipo: 'cola', envio: r.envio, msg: 'Sin conexión: quedó guardada en este celular y se envía sola apenas vuelva.' };
      }
      if (r.tipo === 'pide-cancelado') setCancelPend(r); else if (r.tipo === 'pide-sin-datos') setSinDatosPend(r); else setUltimo({ ...r, t: Date.now() });
      sonar(r.tipo === 'pide-sin-datos' ? 'dup' : r.tipo === 'ok' || r.tipo === 'cancelado' ? 'ok' : r.tipo === 'dup' ? 'dup' : r.tipo === 'cola' ? 'dup' : 'err');
      if (r.tipo === 'ok' || r.tipo === 'cancelado') recargar();
      return r;
    } finally { ocupado.current = false; }
  }, [procesar, recargar, por]);

  /* cola sin conexión: reintenta de a uno cada 15 s; lo que ya se guardó o ya estaba se saca de la cola */
  const [enCola, setEnCola] = useState(() => lsGet(LS_COLA, []).length);
  const procesarRef = useRef(procesar); procesarRef.current = procesar;
  useEffect(() => {
    const t = setInterval(async () => {
      const cola = lsGet(LS_COLA, []);
      if (!cola.length || ocupado.current) return;
      ocupado.current = true;
      try {
        const it = cola[0];
        // 5/12 (QA): se guarda a nombre de quien escaneó (no de quien tenga el celular cuando vuelve la señal) y un error
        // pasajero (muchas consultas, no se pudo guardar) NO saca el escaneo de la cola: se reintenta.
        const r = await procesarRef.current(it.envio, it.origen, false, it.at, { por: it.por, deposito: it.deposito });
        if (r.tipo === 'red') return; // sigue sin conexión
        if (r.reintentar && (it.intentos || 0) < 40) {
          const cola2 = lsGet(LS_COLA, []).filter((c) => c.envio !== it.envio);
          cola2.push({ ...it, intentos: (it.intentos || 0) + 1 }); // al final, para no trabar a los demás
          lsSet(LS_COLA, cola2); setEnCola(cola2.length);
          return;
        }
        if (r.reintentar) avisar('No se pudo guardar el escaneo ' + it.envio + ' después de varios intentos: escanealo de nuevo.');
        const resto = lsGet(LS_COLA, []).filter((c) => c.envio !== it.envio);
        lsSet(LS_COLA, resto); setEnCola(resto.length);
        if (r.tipo === 'pide-cancelado') setCancelPend(r); else if (r.tipo === 'ok' || r.tipo === 'cancelado') { avisar('Se envió un escaneo guardado: ' + it.envio); recargar(); }
      } finally { ocupado.current = false; }
    }, 15000);
    return () => clearInterval(t);
  }, [avisar, recargar]);

  /* envíos escaneados que después se cancelaron en Mercado Libre: hay que frenarlos (se consulta cada 2 minutos) */
  const [canceladas, setCanceladas] = useState([]);
  const escRef = useRef(escaneos); escRef.current = escaneos;
  useEffect(() => {
    let vivo = true;
    const revisar = async () => {
      const desde = Date.now() - 36 * 3600000;
      const ids = escRef.current.filter((e) => e.estado === 'preparado' && e.aviso !== 'sin_datos' && new Date(e.creado).getTime() > desde).map((e) => e.envio).slice(0, 150);
      if (!ids.length) { if (vivo) setCanceladas([]); return; }
      const r = await crm({ ruta: 'lookup', ids });
      if (!vivo || !r || !r.shipments) return;
      setCanceladas(r.shipments.filter((s) => s.found && s.cancelled).map((s) => s.id));
    };
    const primero = setTimeout(revisar, 4000);
    // 11/12 (consumo de Vercel): con la pantalla apagada no consulta; al volver, si pasaron 2 minutos, consulta enseguida.
    const stop = everyVisible(revisar, 120000);
    return () => { vivo = false; clearTimeout(primero); stop(); };
  }, []);

  const sinDatos = async (esFull) => {
    const c = sinDatosPend; setSinDatosPend(null);
    if (esFull) { setUltimo({ tipo: 'devfull', envio: c.envio, t: Date.now() }); setDevInicial({ envio: c.envio, t: Date.now() }); setTab('devoluciones'); return; }
    const r = await guardar(c.envio, null, c.origen, 'preparado');
    setUltimo({ ...r, t: Date.now() }); if (r.tipo === 'ok') recargar();
  };

  const confirmarCancelado = async () => {
    const c = cancelPend; setCancelPend(null);
    const r = await guardar(c.envio, c.datos, c.origen, 'cancelado');
    setUltimo({ ...r, t: Date.now() }); recargar();
  };

  if (estado === 'cargando') return <section className="panel logi-dosif logi-etq"><Splash texto="Cargando etiquetas" /></section>;
  if (estado === 'error') return <section className="panel logi-dosif logi-etq"><div className="form-notice logi-error" role="alert">No se pudo cargar Etiquetas: la señal está débil o no hay conexión. <button type="button" className="secondary" onClick={() => { setEstado('cargando'); setIntento((n) => n + 1); }}>Reintentar</button></div></section>;

  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const deHoy = escaneos.filter((e) => new Date(e.creado) >= hoy);

  return (
    <section className="panel logi-dosif logi-etq etq-root">
      {/* 4/12 (QA): con pestañas, el título repetía el nombre de la pestaña («Escanear» dos veces) */}
      {visibles.length <= 1 && (
        <div className="panel-head">
          <div><h2>{(TABS_ETQ.find(([id]) => id === tab) || TABS_ETQ[0])[1]}</h2></div>
        </div>
      )}
      {visibles.length > 1 && (
        <div className="segmented logi-tabs" role="tablist" aria-label="Etiquetas">
          {visibles.map(([id, l]) => <button type="button" key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'selected' : ''} onClick={() => setTab(id)}>{l}</button>)}
        </div>
      )}
      <div className="dz-wrap">
        {!personaDeLaApp() && por && !cambiarQuien && (
          <div className="dz-panel dz-hdr-res etq-quien"><div className="dz-hdr-txt"><b>{por}</b>{getDeposito() ? <span>· {getDeposito()}</span> : null}</div><button type="button" className="dz-link" onClick={() => setCambiarQuien(true)}>Cambiar</button></div>
        )}
        {!personaDeLaApp() && (!por || cambiarQuien) && (
          <div className="dz-panel etq-quien">
            <div className="dz-label">¿Quién sos?</div>
            <div className="dz-chips">{(personas.length ? personas : PERSONAS_FALLBACK).map((n) => <button type="button" key={n} className={'dz-chip' + (por === n ? ' on' : '')} onClick={() => { elegirPersona(n); setCambiarQuien(false); setElegido((x) => x + 1); }}>{n}</button>)}</div>
          </div>
        )}
        {canceladas.length > 0 && (
          <div className="etq-banner canc" role="alert">
            <b>⚠ Se cancelaron después de escanearse: NO despachar</b>
            {canceladas.map((id) => { const e = porId.get(id); return <div key={id} className="etq-fila"><span className="etq-env">{id}</span><span>{e ? e.por + ' · ' + diaHora(e.creado) : ''}</span></div>; })}
          </div>
        )}
        {enCola > 0 && <div className="etq-banner cola" role="status">📶 {enCola} escaneo{enCola === 1 ? '' : 's'} guardado{enCola === 1 ? '' : 's'} sin conexión: se envían solos apenas vuelva internet.</div>}
        <div key={tab} className="dz-vista">
          {tab === 'escanear' && <Escanear por={por} escanear={escanear} ultimo={ultimo} hoyCant={deHoy.length} cerrarUltimo={() => setUltimo(null)} />}
          {tab === 'pendientes' && <Pendientes porId={porId} escaneos={escaneos} avisar={avisar} admin={admin} operario={operario} hoyCant={deHoy.length} />}
          {tab === 'devoluciones' && <Devoluciones avisar={avisar} inicial={devInicial} />}
          {tab === 'reclamos' && <Reclamos avisar={avisar} />}
          {tab === 'cortes' && <Cortes admin={admin} avisar={avisar} verMails={verMails} operario={operario} />}
          {tab === 'historico' && <Historico />}
          {tab === 'historial' &&<Historial por={por} canceladas={canceladas} escaneos={escaneos} admin={admin} recargar={recargar} avisar={avisar} escanear={escanear} operario={operario} />}
        </div>
      </div>

      {cancelPend && (
        <div className="dz-overlay">
          <div className="dz-modal etq-cancel">
            <h2 className="dz-h2">⚠ Envío cancelado</h2>
            <div className="dz-muted">El comprador canceló este envío. No hay que despacharlo.</div>
            <div className="etq-num">{cancelPend.envio}</div>
            <div className="etq-lineas">{lineasTxt(cancelPend.datos.lines)}</div>
            <button type="button" className="dz-btn dz-primary" onClick={confirmarCancelado}>Confirmo: cancelado</button>
            <button type="button" className="dz-btn dz-secondary" onClick={() => setCancelPend(null)}>Volver</button>
          </div>
        </div>
      )}

      {sinDatosPend && (
        <div className="dz-overlay">
          <div className="dz-modal etq-cancel" role="dialog" aria-label="Etiqueta que el sistema no conoce">
            <h2 className="dz-h2">⚠ El sistema no conoce esta etiqueta</h2>
            <div className="etq-num">{sinDatosPend.envio}</div>
            <div className="dz-muted">¿Es una <b>DEVOLUCIÓN</b> (de Full o de Flex: mercadería que vuelve a nosotros)? Esa <b>no va en el despacho</b>: se carga en <b>Devoluciones</b>. Si es un paquete a nombre de alguien de la empresa (compra personal), tocá «Volver» y no lo escanees.</div>
            <button type="button" className="dz-btn dz-primary" onClick={() => sinDatos(true)}>↩️ ES DEVOLUCIÓN: cargarla en Devoluciones</button>
            <button type="button" className="dz-btn dz-secondary" onClick={() => sinDatos(false)}>Es una venta nueva: guardarla igual</button>
            <button type="button" className="dz-link" onClick={() => setSinDatosPend(null)}>Volver</button>
          </div>
        </div>
      )}

      {toast && <div className={'dz-toast' + (toast.err ? ' err' : '')} role="status">{toast.msg}</div>}
    </section>
  );
}

/* ---------------- pantalla: escanear ---------------- */
/* En la compu (mouse, no dedo) se escanea con la pistola lectora: el cursor tiene que estar siempre en el N° de envío. */
const conPistola = () => { try { return window.matchMedia('(pointer: fine)').matches && !window.matchMedia('(pointer: coarse)').matches; } catch { return false; } };

function Escanear({ por, escanear, ultimo, hoyCant, cerrarUltimo }) {
  const [camara, setCamara] = useState(false);
  const [manual, setManual] = useState('');
  const [ocup, setOcup] = useState(false);
  const inputRef = useRef(null);
  // 4/12 (QA): foco automático al abrir y de vuelta después de cada lectura (si no hay una ventana abierta).
  const enfocar = useCallback(() => {
    if (!conPistola() || !inputRef.current) return;
    if (document.querySelector('.dz-overlay')) return;
    inputRef.current.focus({ preventScroll: true });
  }, []);
  useEffect(() => { const t = setTimeout(enfocar, 60); return () => clearTimeout(t); }, [enfocar, por, ultimo, ocup]);

  const enviarManual = async (e) => {
    e.preventDefault();
    const t = manual.trim(); if (!t) return;
    setOcup(true); const r = await escanear(t, 'manual'); setOcup(false);
    if (r && (r.tipo === 'ok' || r.tipo === 'cancelado' || r.tipo === 'dup')) setManual('');
  };
  const alLeer = useCallback(async (texto) => { await escanear(texto, 'camara'); }, [escanear]);

  return (
    <div className="dz-wrap etq-pad0">
      <div className="dz-panel">
        <div className="etq-hoy"><b>{hoyCant}</b> escaneadas hoy</div>
        {camara
          ? <Camara onLeer={alLeer} onCerrar={() => setCamara(false)} />
          : <button type="button" className="dz-btn dz-primary etq-cam-btn" disabled={!por} onClick={() => setCamara(true)}>📷 Escanear con la cámara</button>}
        <form className="etq-manual" onSubmit={enviarManual}>
          <input ref={inputRef} className="dz-inp" inputMode="numeric" autoComplete="off" placeholder="o escribí el N° de envío" aria-label="Número de envío" value={manual} onChange={(e) => setManual(e.target.value)} />
          <button type="submit" className="dz-btn dz-secondary etq-ok" disabled={ocup || !por}>{ocup ? '…' : 'Cargar'}</button>
        </form>
        {!por && <div className="dz-muted">Elegí quién sos arriba para empezar.</div>}
      </div>
      {ultimo && <Resultado r={ultimo} cerrar={cerrarUltimo} />}
    </div>
  );
}

function Resultado({ r, cerrar }) {
  const tipos = {
    ok: { cls: 'ok', tit: '✓ Cargada', },
    cancelado: { cls: 'warn', tit: '⚠ Cancelado confirmado' },
    dup: { cls: 'dup', tit: 'Ya estaba escaneada' },
    full: { cls: 'warn', tit: '📦 Es de FULL: no va en este despacho' },
    devfull: { cls: 'warn', tit: '↩️ ES DEVOLUCIÓN: NO va en el despacho' },
    cola: { cls: 'warn', tit: '📶 Guardada sin conexión' },
    error: { cls: 'err', tit: 'No se pudo' },
  };
  const t = tipos[r.tipo] || tipos.error;
  return (
    <div className={'etq-res ' + t.cls} role="status" onClick={cerrar}>
      <button type="button" className="etq-res-x" aria-label="Cerrar" onClick={(e) => { e.stopPropagation(); cerrar(); }}>✕</button>
      <div className="etq-res-tit">{t.tit}</div>
      {r.envio && <div className="etq-num">{r.envio}</div>}
      {r.tipo === 'dup' && <div className="etq-lineas">La escaneó {r.por} {r.hora}. No se suma de nuevo.{r.estadoPrev === 'cancelado' ? ' (estaba cancelada)' : ''}</div>}
      {r.lineas && r.lineas.length > 0 && <div className="etq-lineas">{lineasTxt(r.lineas)}</div>}
      {r.aviso === 'sku_faltante' && <div className="etq-alerta">Falta el código (SKU) en Mercado Libre. Avisá a Diego.</div>}
      {r.aviso === 'sin_datos' && <div className="etq-alerta">Etiqueta nueva: el sistema todavía no la tiene. Quedó guardada igual.</div>}
      {(r.tipo === 'full' || r.tipo === 'devfull') && <div className="etq-alerta">No se guardó como despacho. {r.tipo === 'devfull' ? 'Cargala' : 'Si llegó de vuelta de Mercado Libre, cargala'} en <b>Etiquetas → Devoluciones</b>.</div>}
      {r.msg && <div className="etq-lineas">{r.msg}</div>}
    </div>
  );
}

/* ---------------- cámara: BarcodeDetector del celular; si no existe, ZXing cargado recién cuando hace falta ---------------- */
export function Camara({ onLeer, onCerrar }) {
  const videoRef = useRef(null);
  const [error, setError] = useState('');
  const ultimo = useRef({ t: '', at: 0 });
  const leer = useRef(onLeer); leer.current = onLeer;

  useEffect(() => {
    let parar = false; let stream = null; let ctrlZx = null; let raf = 0;
    const lectura = (txt) => {
      const ahora = Date.now();
      if (ultimo.current.t === txt && ahora - ultimo.current.at < 4000) return; // el mismo código a la vista no se repite
      ultimo.current = { t: txt, at: ahora };
      if (navigator.vibrate) navigator.vibrate(60);
      leer.current(txt);
    };
    (async () => {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { setError('Este navegador no permite usar la cámara. Cargá el número a mano.'); return; }
        if ('BarcodeDetector' in window) {
          const det = new window.BarcodeDetector({ formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'itf', 'codabar'] });
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
          if (parar) { stream.getTracks().forEach((t) => t.stop()); return; }
          const v = videoRef.current; v.srcObject = stream; await v.play();
          const ciclo = async () => {
            if (parar) return;
            try { const codes = await det.detect(v); if (codes.length) lectura(codes[0].rawValue); } catch (e) { /* frame sin código */ }
            raf = setTimeout(ciclo, 180);
          };
          ciclo();
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/browser');
          const lector = new BrowserMultiFormatReader();
          ctrlZx = await lector.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } }, audio: false }, videoRef.current, (res) => { if (res) lectura(res.getText()); });
          if (parar) ctrlZx.stop();
        }
      } catch (e) {
        setError(e && e.name === 'NotAllowedError' ? 'Permití el uso de la cámara en el navegador, o cargá el número a mano.' : 'No pude abrir la cámara. Cargá el número a mano.');
      }
    })();
    return () => { parar = true; clearTimeout(raf); if (stream) stream.getTracks().forEach((t) => t.stop()); if (ctrlZx) ctrlZx.stop(); };
  }, []);

  return (
    <div className="etq-camara">
      {error ? <div className="dz-card dz-alerta">{error}</div> : <video ref={videoRef} playsInline muted className="etq-video" />}
      {!error && <div className="etq-mira" aria-hidden="true" />}
      <button type="button" className="etq-cam-x" aria-label="Cerrar cámara" onClick={onCerrar}>✕</button>
      <button type="button" className="dz-btn dz-secondary" onClick={onCerrar}>Cerrar cámara</button>
    </div>
  );
}

/* ---------------- pantalla: pendientes (lo que el CRM dice que está listo y aún no se escaneó) ---------------- */
// Pendientes del CRM (cada 60 s) y los títulos de los que faltan: lo usan «Pendientes» y «Qué falta preparar».
// 02/12 (tarde, Felipe: «sigue lento, muy»): la última lista queda guardada en el celular y se muestra al instante
// (con «actualizando…») mientras llega la nueva. Vale 6 horas; después se espera la consulta como antes.
// Ubicaciones (preparador, zona, pasillo) para filtrar Pendientes por preparador. Se guardan en etq_config.ubicaciones.
function useUbicaciones() {
  const [valor, setValor] = useState(() => lsGet('etq_ubic_cache', null));
  useEffect(() => {
    supabase.from('etq_config').select('key,value').eq('key', 'ubicaciones').then(({ data }) => { const v = data?.[0]?.value || {}; setValor(v); lsSet('etq_ubic_cache', v); }, () => {});
  }, []);
  // 03/12: la ubicación del depósito de quien usa la app (Villa Domínico o Mar del Plata)
  const dep = depDe(getDeposito());
  return useMemo(() => ubicacionesDe(ubicDeposito(valor, dep)), [valor, dep]);
}

const LS_PEND = 'etq_pend_cache';
const PEND_VALIDO_MS = 15 * 60000; // 03/12: una lista vieja de horas mostraba envíos que «al segundo» desaparecían
function pendGuardados() {
  const c = lsGet(LS_PEND, null);
  return c && Array.isArray(c.shipments) && Date.now() - Number(c.at) < PEND_VALIDO_MS ? c : null;
}
function usePendientesCrm(porId) {
  const [datos, setDatos] = useState(() => pendGuardados()?.shipments || null);
  const [err, setErr] = useState('');
  const [act, setAct] = useState(() => { const c = pendGuardados(); return c ? new Date(Number(c.at)) : null; });
  const [actualizando, setActualizando] = useState(true);
  const cargar = useCallback(async () => {
    setActualizando(true);
    const r = await crm({ ruta: 'pending' });
    if (r && r.ok) {
      const at = Date.parse(r.at) || Date.now();
      setDatos(r.shipments || []); setErr(''); setAct(new Date(at));
      if (!r.partial) lsSet(LS_PEND, { at, shipments: r.shipments || [] });
    } else { setErr('No puedo consultar el sistema ahora.'); }
    setActualizando(false);
  }, []);
  useEffect(() => { cargar(); const t = setInterval(() => { if (!document.hidden) cargar(); }, 60000); return () => clearInterval(t); }, [cargar]);

  // títulos de los pendientes (una consulta con descripción, solo para los que todavía no se tienen)
  const [descs, setDescs] = useState({});
  const pedidos = useRef(new Set());
  useEffect(() => {
    if (!datos) return;
    // 02/12: el CRM ya manda el título en «pending»; solo se pide aparte lo que llegue sin título (versiones viejas del CRM).
    const ids = datos.filter((s) => !s.full && !s.cancelled && !porId.has(s.id) && !pedidos.current.has(s.id) && !(s.lines || []).every((l) => l.description)).map((s) => s.id).slice(0, 150);
    if (!ids.length) return;
    ids.forEach((i) => pedidos.current.add(i));
    crm({ ruta: 'lookup', ids, desc: true }).then((r) => {
      if (!r || !r.shipments) { ids.forEach((i) => pedidos.current.delete(i)); return; }
      setDescs((d) => { const n = { ...d }; r.shipments.forEach((s) => { if (s.lines) n[s.id] = s.lines; }); return n; });
    });
  }, [datos, porId]);
  return { datos, err, act, cargar, descs, actualizando };
}

function Pendientes({ porId, escaneos, avisar, admin = null, operario = false, hoyCant = 0 }) {
  const { datos, err, act, cargar, descs, actualizando } = usePendientesCrm(porId);
  const [filtroTipo, setFiltroTipo] = useState('');
  // 02/12 (Felipe): filtros por cuenta y por preparador, que valen para la lista y para «Qué falta preparar».
  const [filtroCuenta, setFiltroCuenta] = useState('');
  const [filtroPrep, setFiltroPrep] = useState('');
  const ubic = useUbicaciones();
  // 02/12 (Felipe): buscador en Pendientes (número de envío, SKU, producto o cuenta) para encontrar uno rápido.
  const [busca, setBusca] = useState('');
  // 02/12 (Felipe): la cámara SOLO busca: lo que lee se copia en el buscador (no registra escaneo).
  const [camBusca, setCamBusca] = useState(false);
  // 02/12 (Felipe): «Qué falta preparar» es un botón dentro de Pendientes (no una pestaña aparte).
  const [verPreparar, setVerPreparar] = useState(false);

  const reales = (datos || []).filter((s) => !s.full && !s.cancelled);
  // los más urgentes primero (fecha límite de despacho de Mercado Libre); sin fecha, al final
  const todasFaltan = reales.filter((s) => !porId.has(s.id)).sort((a, b) => (limiteDespacho(a.dispatch_by)?.t ?? Infinity) - (limiteDespacho(b.dispatch_by)?.t ?? Infinity));
  const tiposPresentes = [...new Set(todasFaltan.map((s) => s.logistic_type).filter((t) => tipoEnvio(t)))];
  const cuentasPresentes = [...new Set(todasFaltan.map((s) => s.account).filter(Boolean))].sort();
  const preps = preparadoresDe(todasFaltan.map((s) => ({ ...s, lines: descs[s.id] || s.lines })), ubic);
  const filtros = { tipo: filtroTipo, cuenta: filtroCuenta, prep: filtroPrep };
  const filtrado = filtroTipo || filtroCuenta || filtroPrep;
  const conLineas = (s) => ({ ...s, lines: descs[s.id] || s.lines });
  // busca también en el título de la publicación y sin tildes (buscarPendientes, preparar.mjs)
  const faltan = buscarPendientes(filtrarEnvios(todasFaltan.map(conLineas), filtros, ubic), busca, descs);
  const paraPreparar = filtrarEnvios(reales.map(conLineas), { tipo: filtroTipo, cuenta: filtroCuenta }, ubic);
  const vencidas = todasFaltan.filter((s) => limiteDespacho(s.dispatch_by)?.nivel === 'vencido').length;
  const sinSku = [...(datos || []).filter((s) => (s.lines || []).some((l) => !l.sku && opcionesSku(l).length < 2)), ...escaneos.filter((e) => e.aviso === 'sku_faltante').map((e) => ({ id: e.envio, lines: e.lineas, cuenta: e.cuenta }))];
  const vistos = new Set(); const alertasSku = sinSku.filter((s) => (vistos.has(s.id) ? false : (vistos.add(s.id), true)));

  return (
    <div className="dz-wrap etq-pad0">
      {err && <div className="dz-card dz-alerta">{err} <button type="button" className="dz-link" onClick={cargar}>Reintentar</button></div>}
      {/* 02/12 (Felipe): «Actualizar» arriba, una ruedita como en cualquier web (al pasar el mouse dice «Actualizar»). */}
      <div className="etq-act-fila">
        <span className="etq-meta" role="status">{actualizando ? (datos ? 'Actualizando… (mostrando la lista de las ' + act?.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) + ')' : 'Consultando pendientes…') : act ? 'Actualizado ' + act.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : ''}</span>
        <button type="button" className={'etq-refrescar' + (actualizando ? ' girando' : '')} title="Actualizar" aria-label="Actualizar" disabled={actualizando} onClick={cargar}>↻</button>
      </div>
      {!datos ? (err ? null : <div className="dz-centro-bloque"><Splash texto="Consultando pendientes" /></div>) : (<>
      <div className="etq-resumen">
        <div className="dz-metric etq-m"><div className="etq-m-n">{todasFaltan.length}</div><div className="dz-label">Pendientes</div></div>
        <div className="dz-metric etq-m"><div className="etq-m-n ok">{hoyCant}</div><div className="dz-label">Escaneadas hoy</div></div>
      </div>
      <button type="button" className={'dz-btn etq-btn-preparar' + (verPreparar ? '' : ' dz-secondary')} aria-expanded={verPreparar} onClick={() => setVerPreparar((v) => !v)}>{verPreparar ? '← Volver a la lista de pendientes' : '📋 Qué falta preparar'}</button>
      <div className="etq-filtros">
        {tiposPresentes.length > 1 && (
          <div className="dz-chips" role="group" aria-label="Tipo de envío">
            <button type="button" className={'dz-chip dz-chip-sm' + (!filtroTipo ? ' on' : '')} onClick={() => setFiltroTipo('')}>Todos · {todasFaltan.length}</button>
            {tiposPresentes.map((t) => <button type="button" key={t} className={'dz-chip dz-chip-sm' + (filtroTipo === t ? ' on' : '')} onClick={() => setFiltroTipo(t)}>{tipoEnvio(t)} · {todasFaltan.filter((s) => s.logistic_type === t).length}</button>)}
          </div>
        )}
        <div className="etq-filtros-sel">
          {cuentasPresentes.length > 1 && <select className="dz-inp" aria-label="Cuenta" value={filtroCuenta} onChange={(e) => setFiltroCuenta(e.target.value)}><option value="">Todas las cuentas</option>{cuentasPresentes.map((c) => <option key={c} value={c}>{c}</option>)}</select>}
          {!verPreparar && (preps.vals.length > 0) && <select className="dz-inp" aria-label="Preparador" value={filtroPrep} onChange={(e) => setFiltroPrep(e.target.value)}><option value="">Todos los preparadores</option>{preps.vals.map((p) => <option key={p} value={p}>{p}</option>)}{preps.sinAsignar ? <option value="-">Sin preparador</option> : null}</select>}
          {filtrado ? <button type="button" className="dz-btn dz-secondary dz-sm" onClick={() => { setFiltroTipo(''); setFiltroCuenta(''); setFiltroPrep(''); }}>Limpiar</button> : null}
        </div>
      </div>
      {verPreparar ? <QueFaltaPreparar envios={paraPreparar} hechos={porId} lineasPor={descs} admin={admin} avisar={avisar} vacio /> : (<>
      <div className="etq-admin-fila">
        <input className="dz-inp" type="search" placeholder="Buscar por envío, código, producto o cuenta" aria-label="Buscar en pendientes" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <button type="button" className="dz-btn dz-secondary" aria-label="Buscar con la cámara" title="Buscar con la cámara (solo busca, no escanea)" onClick={() => setCamBusca((v) => !v)}>📷</button>
      </div>
      {camBusca && (
        <div className="dz-card">
          <div className="dz-label">Apuntá al código: solo se copia en el buscador, no se marca nada.</div>
          <Camara onLeer={(txt) => { setBusca(textoBuscado(txt)); setCamBusca(false); }} onCerrar={() => setCamBusca(false)} />
        </div>
      )}
      {alertasSku.length > 0 && (
        <div className="dz-card etq-alerta-box">
          <div className="dz-label">⚠ Falta el código (SKU) en Mercado Libre</div>
          {alertasSku.map((s) => (
            <div key={s.id} className="etq-fila"><span className="etq-env">{s.id}</span><span>{(s.lines || []).filter((l) => !l.sku && opcionesSku(l).length < 2).map((l) => (l.item_id || 'publicación') + ' × ' + l.qty).join(' · ')}</span></div>
          ))}
        </div>
      )}
      {vencidas > 0 && <div className="dz-card etq-alerta-box" role="alert"><b>⏰ {vencidas} {vencidas === 1 ? 'envío pasó' : 'envíos pasaron'} la hora límite de despacho.</b> Escanealos primero.</div>}
      <div className="dz-label">Faltan escanear · los más urgentes primero{busca.trim() || filtrado ? ` · ${faltan.length} de ${todasFaltan.length}` : ''}</div>
      {!faltan.length ? <div className="dz-vacio">{busca.trim() || filtrado ? 'Ningún pendiente con eso.' : 'No hay nada pendiente. 🎉'}</div> : (
        <div className="dz-lista">
          {faltan.map((s) => (
            <div key={s.id} className="dz-card etq-item">
              {limiteDespacho(s.dispatch_by) && <div className={'etq-limite ' + limiteDespacho(s.dispatch_by).nivel}>{limiteDespacho(s.dispatch_by).nivel === 'vencido' ? '⏰ Venció: ' : 'Despachar antes de '}{limiteDespacho(s.dispatch_by).txt}</div>}
              <div className="etq-item-top"><span className="etq-env">{s.id}</span><span>{tipoEnvio(s.logistic_type) && <span className="etq-emp etq-log">{tipoEnvio(s.logistic_type)}</span>} {s.account && <span className="etq-emp">{s.account}</span>}</span></div>
              <Publicaciones lineas={descs[s.id] || s.lines} sinLink={operario} />
            </div>
          ))}
        </div>
      )}
      </>)}
      </>)}

    </div>
  );
}

/* ---------------- «Qué falta preparar (unidades)» con preparador, zona y pasillo (pedido de Diego, 01/12) ---------------- */

export function QueFaltaPreparar({ envios, hechos, lineasPor, admin, avisar, vacio = false }) {
  const [ubicValor, setUbicValor] = useState(null);
  const [orden, setOrden] = useState('preparador');
  const [filtro, setFiltro] = useState({ prep: '', zona: '', q: '' });
  const [editando, setEditando] = useState(null);
  const [familias, setFamilias] = useState(null);
  // 02/12 (Felipe): sin «Ver en el Drive» (los operarios no tienen acceso al Drive); se imprime desde acá.
  useEffect(() => {
    supabase.from('etq_config').select('key,value').in('key', ['ubicaciones']).then(({ data }) => {
      const c = Object.fromEntries((data || []).map((r) => [r.key, r.value]));
      setUbicValor(c.ubicaciones || {});
    }, () => setUbicValor({}));
  }, []);
  // 03/12 (Felipe: «que cada depósito tenga sus zonas»): se ve y se edita la ubicación del depósito de quien usa la app
  const [dep, setDep] = useState(() => depDe(getDeposito()));
  const ubic = useMemo(() => ubicacionesDe(ubicDeposito(ubicValor, dep)), [ubicValor, dep]);
  const todas = useMemo(() => queFaltaPreparar(envios, { hechos: new Set(hechos.keys()), hoy: hoyAR(), ubic, lineasPor }), [envios, hechos, ubic, lineasPor]);
  const zonasDep = useZonasDeposito(crmDb);
  const ordenZonas = useMemo(() => zonasDe(zonasDep.config || {}, dep).map((z) => z.codigo), [zonasDep.config, dep]);
  const filas = useMemo(() => ordenar(filtrarPreparar(todas, filtro), orden, ordenZonas), [todas, filtro, orden, ordenZonas]);
  const preps = useMemo(() => opcionesFiltro(todas, 'prep'), [todas]);
  const zonas = useMemo(() => opcionesFiltro(todas, 'zona'), [todas]);
  // 03/12 (Diego): zona y pasillo se eligen de «Zonas del depósito» (Stock → Clasificar), no texto libre
  const zonasOp = useMemo(() => opcionesZonas(zonasDep.config || {}, zonasEnUso(ubicValor || {}, dep).zonas, dep), [zonasDep.config, ubicValor, dep]);
  const pasillosDe = (zona, actual = '') => [...new Set([...(zonasOp.find((z) => z.codigo === zona)?.pasillos || []), ...(actual ? [actual] : [])])];
  const opcionesZona = (actual) => zonasOp.filter((z) => z.activa || z.codigo === actual).map((z) => <option key={z.codigo} value={z.codigo}>{z.codigo}{z.nombre && z.nombre !== 'Zona ' + z.codigo ? ' · ' + z.nombre : ''}</option>);
  const guardar = async (nuevo) => {
    const anterior = ubicValor;
    setUbicValor(nuevo);
    const { data } = await supabase.rpc('etq_guardar_config', { p_nombre: admin.nombre, p_pin: admin.pin, p_key: 'ubicaciones', p_value: nuevo });
    if (data !== true) { setUbicValor(anterior); avisar('No se pudo guardar.', true); return false; }
    avisar('Guardado.'); return true;
  };
  // Se imprime una copia de la planilla sola, colgada del body (sin menú ni botones): A4, filas chicas.
  const hojaRef = useRef(null);
  const imprimir = () => {
    if (!hojaRef.current) return;
    const copia = document.createElement('div');
    copia.className = 'prep-print-portal';
    copia.innerHTML = hojaRef.current.outerHTML;
    copia.querySelectorAll('.prep-no-imprimir').forEach((n) => n.remove());
    document.body.appendChild(copia);
    document.body.classList.add('prep-imprimiendo');
    let hecho = false;
    const fin = () => { if (hecho) return; hecho = true; document.body.classList.remove('prep-imprimiendo'); copia.remove(); window.removeEventListener('afterprint', fin); };
    window.addEventListener('afterprint', fin);
    window.print();
    setTimeout(fin, 60000);
  };
  if (!todas.length) return vacio ? <div className="dz-card dz-muted">✅ No falta preparar nada: todo lo pendiente ya está escaneado.</div> : null;
  const sumar = (k) => filas.reduce((n, f) => n + f[k], 0);
  const filtrado = filtro.prep || filtro.zona || filtro.q;
  const ahora = new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const titFiltro = [dep === 'mdq' ? 'Mar del Plata' : '', filtro.prep && ('Preparador: ' + (filtro.prep === '-' ? 'sin asignar' : filtro.prep)), filtro.zona && ('Zona: ' + (filtro.zona === '-' ? 'sin zona' : filtro.zona)), filtro.q && ('Busca: ' + filtro.q)].filter(Boolean).join(' · ');
  const abrirEdicion = (f) => setEditando(editando?.sku === f.sku ? null : { sku: f.sku, prep: ubic.skus[f.sku]?.prep || '', zona: ubic.skus[f.sku]?.zona || '', pasillo: ubic.skus[f.sku]?.pasillo || '' });
  const cols = admin ? 9 : 8;
  return (
    <div className="dz-card prep">
      <datalist id="etq-preparadores">{PREPARADORES.map((p) => <option key={p} value={p} />)}</datalist>
      <div className="prep-ctrl prep-no-imprimir">
        <input className="dz-inp prep-buscar" type="search" aria-label="Buscar SKU o producto" placeholder="Buscar SKU o producto" value={filtro.q} onChange={(e) => setFiltro({ ...filtro, q: e.target.value })} />
        <select className="dz-inp" aria-label="Ubicaciones de qué depósito" value={dep} onChange={(e) => { setDep(e.target.value); setFamilias(null); setEditando(null); setFiltro({ ...filtro, zona: '' }); }}>
          {DEPOSITOS_ZONAS.map(([id, nombre]) => <option key={id} value={id}>Ubicación: {nombre}</option>)}
        </select>
        <select className="dz-inp" aria-label="Preparador" value={filtro.prep} onChange={(e) => setFiltro({ ...filtro, prep: e.target.value })}>
          <option value="">Todos los preparadores</option>
          {preps.vals.map((p) => <option key={p} value={p}>{p}</option>)}
          {preps.sinAsignar ? <option value="-">Sin preparador</option> : null}
        </select>
        <select className="dz-inp" aria-label="Zona" value={filtro.zona} onChange={(e) => setFiltro({ ...filtro, zona: e.target.value })}>
          <option value="">Todas las zonas</option>
          {zonas.vals.map((z) => <option key={z} value={z}>Zona {z}</option>)}
          {zonas.sinAsignar ? <option value="-">Sin zona</option> : null}
        </select>
        <select className="dz-inp" aria-label="Ordenar" value={orden} onChange={(e) => setOrden(e.target.value)}>
          <option value="preparador">Orden: preparador → zona → pasillo</option>
          <option value="ubicacion">Orden: zona → pasillo</option>
          <option value="atrasadas">Orden: atrasadas primero</option>
          <option value="total">Orden: más unidades</option>
          <option value="sku">Orden: SKU</option>
        </select>
        {filtrado ? <button type="button" className="dz-btn dz-secondary dz-sm" onClick={() => setFiltro({ prep: '', zona: '', q: '' })}>Limpiar filtros</button> : null}
        <button type="button" className="dz-btn dz-sm prep-imprimir" onClick={imprimir} disabled={!filas.length}>🖨 Imprimir</button>
      </div>
      <div className="prep-hoja" ref={hojaRef}>
        <div className="prep-hoja-tit">
          <b>Qué falta preparar</b>
          <span>{ahora} · {filas.length} SKU · {sumar('total')} unidades{titFiltro ? ' · ' + titFiltro : ''}</span>
        </div>
        {!filas.length ? <div className="dz-muted prep-vacio">Nada con esos filtros.</div> : (
          <div className="prep-scroll">
            <table className="prep-tabla">
              <thead>
                <tr>
                  <th scope="col">SKU</th>
                  <th scope="col" className="prep-col-prod">Producto</th>
                  <th scope="col" className="num prep-col-hoy">Hoy</th>
                  <th scope="col" className="num">Atras.</th>
                  <th scope="col" className="num">Total</th>
                  <th scope="col" className="prep-col-ubic">Preparador</th>
                  <th scope="col" className="prep-col-ubic">Zona</th>
                  <th scope="col" className="prep-col-ubic">Pasillo</th>
                  <th scope="col" className="prep-col-donde">Dónde</th>
                  {admin ? <th scope="col" className="prep-no-imprimir" aria-label="Editar" /> : null}
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => (
                  <Fragment key={f.sku}>
                    <tr>
                      <td className="prep-sku">{f.sku}{f.producto ? <span className="prep-sku-prod">{f.producto}</span> : null}</td>
                      <td className="prep-producto prep-col-prod">{f.producto || '—'}</td>
                      <td className="num prep-col-hoy">{f.hoy || ''}</td>
                      <td className={'num' + (f.atrasadas ? ' prep-atr' : '')}>{f.atrasadas || ''}</td>
                      <td className="num"><b>{f.total}</b></td>
                      <td className="prep-col-ubic">{f.prep || <span className="dz-muted">—</span>}</td>
                      <td className="prep-col-ubic">{f.zona || <span className="dz-muted">—</span>}</td>
                      <td className="prep-col-ubic">{f.pasillo || <span className="dz-muted">—</span>}</td>
                      {/* 02/12 (testeo a 390 px): en el celular, preparador y ubicación en una sola columna para que entre «Total» */}
                      <td className="prep-col-donde">{[f.prep, [f.zona, f.pasillo].filter(Boolean).join('-')].filter(Boolean).join(' · ') || <span className="dz-muted">—</span>}</td>
                      {admin ? <td className="prep-no-imprimir"><button type="button" className="dz-link" onClick={() => abrirEdicion(f)}>{editando?.sku === f.sku ? 'Cerrar' : 'Editar'}</button></td> : null}
                    </tr>
                    {editando?.sku === f.sku ? (
                      <tr className="prep-no-imprimir"><td colSpan={cols}>
                        <div className="prep-edit">
                          <input className="dz-inp" list="etq-preparadores" aria-label="Preparador" placeholder="Preparador" value={editando.prep} onChange={(e) => setEditando({ ...editando, prep: e.target.value })} />
                          <select className="dz-inp" aria-label="Zona" value={editando.zona} onChange={(e) => setEditando({ ...editando, zona: e.target.value, pasillo: pasillosDe(e.target.value).includes(editando.pasillo) ? editando.pasillo : '' })}><option value="">Zona</option>{opcionesZona(editando.zona)}</select>
                          <select className="dz-inp" aria-label="Pasillo" value={editando.pasillo} onChange={(e) => setEditando({ ...editando, pasillo: e.target.value })} disabled={!editando.zona}><option value="">Pasillo</option>{pasillosDe(editando.zona, editando.pasillo).map((p) => <option key={p} value={p}>{p}</option>)}</select>
                          <button type="button" className="dz-btn" onClick={async () => { if (await guardar(conUbicacionSku(ubicValor, f.sku, editando, dep))) setEditando(null); }}>Guardar</button>
                        </div>
                      </td></tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
              <tfoot>
                <tr><th scope="row">Total</th><td className="prep-col-prod" /><td className="num prep-col-hoy">{sumar('hoy')}</td><td className="num">{sumar('atrasadas')}</td><td className="num"><b>{sumar('total')}</b></td><td className="prep-col-ubic" colSpan={3} /><td className="prep-col-donde" />{admin ? <td /> : null}</tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
      {admin ? (
        <details className="prep-fam" onToggle={(e) => { if (e.currentTarget.open && !familias) setFamilias(ubic.familias.length ? ubic.familias : [{ prefijo: '', prep: '', zona: '', pasillo: '' }]); }}>
          <summary className="dz-link">Ubicación por familia (prefijo del SKU)</summary>
          {(familias || []).map((f, i) => (
            <div key={i} className="prep-edit">
              <input className="dz-inp" aria-label="Prefijo" placeholder="Ej. PG-" value={f.prefijo} onChange={(e) => setFamilias(familias.map((x, j) => (j === i ? { ...x, prefijo: e.target.value } : x)))} />
              <input className="dz-inp" list="etq-preparadores" aria-label="Preparador" placeholder="Preparador" value={f.prep} onChange={(e) => setFamilias(familias.map((x, j) => (j === i ? { ...x, prep: e.target.value } : x)))} />
              <select className="dz-inp" aria-label="Zona" value={f.zona} onChange={(e) => setFamilias(familias.map((x, j) => (j === i ? { ...x, zona: e.target.value, pasillo: pasillosDe(e.target.value).includes(x.pasillo) ? x.pasillo : '' } : x)))}><option value="">Zona</option>{opcionesZona(f.zona)}</select>
              <select className="dz-inp" aria-label="Pasillo" value={f.pasillo} onChange={(e) => setFamilias(familias.map((x, j) => (j === i ? { ...x, pasillo: e.target.value } : x)))} disabled={!f.zona}><option value="">Pasillo</option>{pasillosDe(f.zona, f.pasillo).map((p) => <option key={p} value={p}>{p}</option>)}</select>
              <button type="button" className="dz-link" onClick={() => setFamilias(familias.filter((_, j) => j !== i))}>Quitar</button>
            </div>
          ))}
          <div className="prep-ctrl">
            <button type="button" className="dz-btn dz-secondary" onClick={() => setFamilias([...(familias || []), { prefijo: '', prep: '', zona: '', pasillo: '' }])}>Agregar familia</button>
            <button type="button" className="dz-btn" onClick={() => guardar(conFamilias(ubicValor, familias || [], dep))}>Guardar familias</button>
          </div>
        </details>
      ) : null}
    </div>
  );
}

/* ---------------- pantalla: hecho (historial) + carga masiva de respaldo + borrado de administrador ---------------- */
// 4/12: buscador de Hecho sobre TODO el historial. Etiqueta (número, parcial) y preparador por ilike; SKU exacto (sin
// distinguir mayúsculas) dentro de lineas. Exportadas para test/etq-hecho-buscar.test.mjs.
export const BUSCAR_MAX = 200;
export function coincideEscaneo(e, texto) {
  const t = String(texto || '').trim().toLowerCase();
  if (!t) return true;
  return String(e.envio || '').includes(t) || String(e.por || '').toLowerCase().includes(t)
    || (Array.isArray(e.lineas) ? e.lineas : []).some((l) => String(l?.sku || '').toLowerCase().includes(t));
}
export async function buscarEscaneos(db, texto) {
  const t = String(texto || '').trim().replace(/[%,()*]/g, '');
  if (t.length < 3) return [];
  const cols = 'envio,por,creado,estado,cuenta,lineas,aviso,origen,deposito';
  const consultas = [db.from('etq_escaneos').select(cols).or('envio.ilike.%' + t + '%,por.ilike.%' + t + '%').order('creado', { ascending: false }).limit(BUSCAR_MAX)];
  if (/^[A-Za-z0-9._-]+$/.test(t)) consultas.push(db.from('etq_escaneos').select(cols).contains('lineas', [{ sku: t.toUpperCase() }]).order('creado', { ascending: false }).limit(BUSCAR_MAX));
  const res = await Promise.all(consultas);
  const err = res.find((r) => r.error);
  if (err && res.every((r) => r.error)) throw err.error;
  const visto = new Map();
  for (const r of res) for (const e of r.data || []) visto.set(e.envio, e);
  return [...visto.values()].sort((a, b) => String(b.creado).localeCompare(String(a.creado))).slice(0, BUSCAR_MAX);
}

function Historial({ por, canceladas, escaneos, admin, recargar, avisar, escanear, operario = false }) {
  const confirm = useConfirm();
  const [masivo, setMasivo] = useState('');
  const [prog, setProg] = useState(null);
  const [filtro, setFiltro] = useState('');

  const cargarMasivo = async () => {
    const todos = masivo.match(/\d+/g) || [];
    const ids = [...new Set(todos.filter((x) => x.length >= 9 && x.length <= 14))];
    if (!ids.length) { avisar('No encontré números de envío.', true); return; }
    if (ids.length < todos.length) avisar((todos.length - ids.length) + ' número(s) ignorado(s): no tienen largo de envío.', true);
    let ok = 0; let dup = 0; let mal = 0; setProg({ n: 0, de: ids.length });
    for (let i = 0; i < ids.length; i++) {
      // eslint-disable-next-line no-await-in-loop
      const r = await escanear(ids[i], 'masivo');
      if (r && (r.tipo === 'ok' || r.tipo === 'cancelado')) ok++; else if (r && r.tipo === 'dup') dup++; else mal++;
      setProg({ n: i + 1, de: ids.length });
    }
    setProg(null); setMasivo(''); recargar();
    avisar(ok + ' cargadas' + (dup ? ' · ' + dup + ' ya estaban' : '') + (mal ? ' · ' + mal + ' con problemas' : ''), mal > 0);
  };

  const borrar = async (envio) => {
    if (!await confirm('¿Borrar el escaneo ' + envio + '?')) return;
    const { data } = await supabase.rpc('etq_borrar', { p_nombre: admin.nombre, p_pin: admin.pin, p_envio: envio });
    if (data === true) { avisar('Borrado.'); recargar(); } else avisar('No se pudo borrar.', true);
  };

  const deshacer = async (envio) => {
    if (!await confirm('¿Deshacer el escaneo ' + envio + '?')) return;
    const { data } = await supabase.rpc('etq_deshacer', { p_envio: envio, p_por: por });
    if (data === true) { avisar('Deshecho.'); recargar(); } else avisar('Ya pasaron más de 10 minutos: pedile a un administrador.', true);
  };

  // 4/12 (Felipe): Hecho arranca en HOY («Hoy · N» igual que «Escaneadas hoy» de Pendientes) y se puede ver la semana.
  // Con 3+ letras en el buscador busca en TODO el historial de la base por número de etiqueta, preparador o SKU.
  const [periodo, setPeriodo] = useState('hoy');
  const hoy0 = new Date(); hoy0.setHours(0, 0, 0, 0);
  const lunes = inicioSemana();
  const semana = escaneos.filter((e) => new Date(e.creado) >= lunes);
  const deHoy = semana.filter((e) => new Date(e.creado) >= hoy0);
  const base = periodo === 'hoy' ? deHoy : semana;
  const texto = filtro.trim();
  const [busq, setBusq] = useState({ q: '', filas: null, cargando: false, error: '' });
  useEffect(() => {
    if (texto.length < 3) { setBusq({ q: '', filas: null, cargando: false, error: '' }); return undefined; }
    let vivo = true;
    setBusq((b) => ({ ...b, cargando: true, error: '' }));
    const t = setTimeout(async () => {
      try {
        const filas = await buscarEscaneos(supabase, texto);
        if (vivo) setBusq({ q: texto, filas, cargando: false, error: '' });
      } catch (e) {
        if (vivo) setBusq({ q: texto, filas: null, cargando: false, error: String(e?.message || e) });
      }
    }, 350);
    return () => { vivo = false; clearTimeout(t); };
  }, [texto]);
  const enTodo = texto.length >= 3 && Array.isArray(busq.filas);
  const lista = enTodo ? busq.filas : base.filter((e) => coincideEscaneo(e, texto));
  const listaPag = usePaged(lista, 25, filtro + periodo + (enTodo ? 'todo' : ''));
  const cuando = (iso) => { const d = new Date(iso); return (d >= hoy0 ? '' : DIAS_CORTOS[d.getDay()] + ' ' + pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' · ') + hhmm(iso); };
  return (
    <div className="dz-wrap etq-pad0">
      <div className="etq-admin-fila">
        <input className="dz-inp" type="search" placeholder="Buscar en todo: etiqueta, preparador o SKU" aria-label="Buscar en todo el historial por etiqueta, preparador o SKU" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
      </div>
      {texto.length >= 3 ? (
        <div className="dz-muted etq-hecho-nota" role="status">{busq.cargando ? 'Buscando en todo el historial…' : busq.error ? 'No se pudo buscar en el historial (' + busq.error + '); muestro lo de esta semana.' : enTodo ? lista.length + (lista.length === 1 ? ' escaneo' : ' escaneos') + ' en todo el historial' + (lista.length >= BUSCAR_MAX ? ' (los ' + BUSCAR_MAX + ' más nuevos)' : '') + '.' : ''}</div>
      ) : (
        <>
          <div className="dz-chips" role="group" aria-label="Período">
            <button type="button" className={'dz-chip dz-chip-sm' + (periodo === 'hoy' ? ' on' : '')} onClick={() => setPeriodo('hoy')}>Hoy · {deHoy.length}</button>
            <button type="button" className={'dz-chip dz-chip-sm' + (periodo === 'semana' ? ' on' : '')} onClick={() => setPeriodo('semana')}>Esta semana · {semana.length}</button>
          </div>
          <div className="dz-muted etq-hecho-nota">Para algo más viejo, escribí la etiqueta, el preparador o el SKU: busca en todo el historial.</div>
        </>
      )}
      {!lista.length ? <div className="dz-vacio">{busq.cargando && texto.length >= 3 ? 'Buscando…' : filtro ? 'No hay escaneos con esa etiqueta, preparador o SKU.' : periodo === 'hoy' ? 'Todavía no hay escaneos hoy.' : 'Todavía no hay escaneos esta semana.'}</div> : (
        <div className="dz-lista">
          {listaPag.rows.map((e) => (
            <div key={e.envio} className={'dz-card etq-item' + (e.estado === 'cancelado' || canceladas.includes(e.envio) ? ' canc' : '')}>
              <div className="etq-item-top"><span className="etq-env">{e.envio}</span><span className="etq-meta">{e.por} · {cuando(e.creado)}{e.estado === 'cancelado' ? ' · CANCELADO' : ''}</span></div>
              <div>{e.cuenta && <span className="etq-emp">{e.cuenta}</span>} {e.deposito && <span className="etq-emp">{e.deposito}</span>}</div>
              <Publicaciones lineas={e.lineas} sinLink={operario} />
              {e.aviso === 'sku_faltante' && <div className="etq-alerta">Falta el código (SKU) en Mercado Libre</div>}
              {canceladas.includes(e.envio) && <div className="etq-alerta">⚠ Cancelada después de escanearse: no despachar</div>}
              {!admin && e.por === por && Date.now() - new Date(e.creado).getTime() < 10 * 60000 && <button type="button" className="dz-link dz-link-chico" onClick={() => deshacer(e.envio)}>Deshacer (me equivoqué)</button>}
              {admin && <button type="button" className="dz-link dz-link-chico" onClick={() => borrar(e.envio)}>Borrar</button>}
            </div>
          ))}
        </div>
      )}
      <Pager paged={listaPag} label="escaneos" />
      {/* 4/12 (QA): la carga masiva es un respaldo de Diego: al final, plegada y nunca para el operario. */}
      {!operario && (
        <details className="dz-panel etq-masivo" open={!!prog}>
          <summary className="dz-label">Carga masiva (respaldo)</summary>
          <div className="dz-muted">Pegá varios números de envío (uno por línea, o separados por coma). Se procesan de a uno, con las mismas reglas.</div>
          <textarea className="dz-inp etq-area" rows={4} placeholder={'48485907441\n48577159608'} value={masivo} onChange={(e) => setMasivo(e.target.value)} />
          <button type="button" className="dz-btn dz-primary" disabled={!!prog || !masivo.trim()} onClick={cargarMasivo}>{prog ? 'Cargando ' + prog.n + ' de ' + prog.de + '…' : 'Cargar lista'}</button>
        </details>
      )}
    </div>
  );
}

/* ---------------- pantalla: cortes y calendario (los edita un administrador) ---------------- */
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const ESTADOS = { '': 'Normal', con: 'Con corte', sin: 'Sin corte', feriado: 'Feriado' };
const SIGUIENTE = { '': 'con', con: 'sin', sin: 'feriado', feriado: '' };

/* 5/12 (Felipe, sábado): los cortes son de lunes a viernes, menos feriados (lista del servidor, /api/feriados) y los días
   que Diego marca en el calendario. Se cargan este año y el que viene (para fin de diciembre). */
function useFeriados() {
  const [feriados, setFeriados] = useState([]);
  useEffect(() => {
    let vivo = true;
    const y = Number(hoyAR().slice(0, 4));
    Promise.all([loadHolidays(y), loadHolidays(y + 1)]).then((ls) => { if (vivo) setFeriados(ls.flat()); }, () => {});
    return () => { vivo = false; };
  }, []);
  return feriados;
}

/* Día sin corte (sábado, domingo, feriado o marcado por Diego): en vez de los cortes de lunes a viernes, una tarjeta clara
   con lo que va al primer corte del próximo día hábil. */
function SinCorte({ s }) {
  const p = s.proximo;
  const ddmm = p.fecha.slice(8, 10) + '/' + p.fecha.slice(5, 7);
  return (
    <div className="etq-sincorte" role="status">
      <div className="etq-sincorte-tit">{s.texto.titulo}</div>
      <div className="etq-sincorte-det">{s.texto.detalle}</div>
      <div className="etq-tcortes">
        <TarjetaCorte t={{ ...s, estado: 'pendiente' }} titulo={(p.hora === null ? 'Primer corte' : pad(p.hora) + ':00') + ' · ' + DIAS_NOMBRE[p.dow] + ' ' + ddmm} />
      </div>
      {s.atrasadas > 0 && <div className="dz-muted">Incluye <b>{s.atrasadas}</b> {s.atrasadas === 1 ? 'etiqueta atrasada' : 'etiquetas atrasadas'} de antes que todavía no salieron.</div>}
    </div>
  );
}

/* Una tarjeta de «Cortes de hoy». 30/11 (Felipe: «sale primero verde y después amarilla»): sin la lista de pendientes no se
   sabe si faltó algo, así que un corte pasado no se pinta «✓ Cerrado» en verde hasta saberlo. */
const ETQ_TC = { cerrado: ['etq-tc-ok', 'Cerrado'], preparacion: ['etq-tc-ahora', 'En preparación'], pendiente: ['etq-tc-prox', 'Pendiente'], total: ['etq-tc-total', ''] };
function TarjetaCorte({ t, titulo, sub = '', total = false }) {
  const sinSaber = t.estado === 'cerrado' && !t.sabePendientes;
  const [cls, txt] = sinSaber ? ['etq-tc-prox', 'Cerrado'] : ETQ_TC[t.estado];
  const fin = t.estado === 'cerrado' && (t.pendientes || t.pasaron) ? 'etq-tc-mal' : '';
  const chip = total ? (t.sabePendientes ? (t.pendientes ? 'Faltan ' + t.pendientes : '✓ Todo escaneado') : 'Hoy') : t.estado === 'cerrado' && !sinSaber ? (t.pendientes ? 'Cerrado con faltantes' : t.pasaron ? 'Cerrado · pasaron ' + t.pasaron : '✓ Cerrado') : txt;
  const horaTxt = (h) => (h === null || h === undefined ? 'el último tramo' : 'las ' + pad(h) + ':00');
  return (
    <div className={'etq-tc ' + cls + (fin ? ' ' + fin : '')}>
      <div className="etq-tc-top"><b>{titulo}</b><span>{chip}</span></div>
      {sub ? <div className="etq-tc-sub">{sub}</div> : null}
      <div className="etq-tc-num"><div><b>{t.envios}</b><span>{t.envios === 1 ? 'etiqueta' : 'etiquetas'}</span></div><div><b>{t.unidades}</b><span>{t.unidades === 1 ? 'unidad' : 'unidades'}</span></div></div>
      {t.envios > 0 && <div className="etq-barra chica"><i style={{ width: Math.round((100 * t.escaneadas) / t.envios) + '%' }} className={t.pendientes || !t.sabePendientes ? '' : 'ok'} /></div>}
      <div className={'etq-tc-pend' + (t.pendientes ? ' mal' : '')}>{!t.envios ? (t.pasaron ? 'Nada escaneado' : 'Sin etiquetas') : !t.sabePendientes ? t.escaneadas + ' escaneadas' : t.pendientes ? 'Faltan ' + t.pendientes + ' · ' + t.escaneadas + ' escaneadas' : '✓ Todo escaneado'}</div>
      {!total && t.pasaron > 0 && <div className="etq-tc-arrastre">{t.pasaron} sin escanear {t.pasaron === 1 ? 'pasó' : 'pasaron'} al corte de {horaTxt(t.pasaronA)}</div>}
      {!total && t.arrastradas > 0 && <div className="etq-tc-arrastre mal">Incluye {t.arrastradas} que {t.arrastradas === 1 ? 'quedó pendiente' : 'quedaron pendientes'} de {(t.arrastradasDe || []).map(horaTxt).join(' y ')}: preparalas primero</div>}
    </div>
  );
}

/* 27/11 (idea de la reunión de Diego): «Cortes de hoy» con colores y «Productividad del equipo». Lo ven todos; se actualiza solo cada minuto. */
function Tablero({ cortes, admin, despacho = null, dias = null }) {
  const [esc, setEsc] = useState(null);
  const [pend, setPend] = useState(null);
  const [pendLista, setPendLista] = useState(null);
  const [, setLleg] = useState(0);
  const [ahora, setAhora] = useState(() => new Date());
  // 30/11 (Felipe: «los números se actualizan 3 veces»): antes se mostraba lo escaneado, después llegaba la lista de
  // pendientes y después las horas de llegada (3 dibujos distintos). Ahora se junta todo y se muestra una sola vez.
  // 01/12 (Felipe: «tarda mucho en cargar»): lo escaneado y los pendientes se piden a la vez; la hora de llegada sale de la
  // base (la completa etiquetas-corte cada hora) y solo se consulta al CRM lo que falta, todo junto y con tiempo máximo.
  const cargar = useCallback(async () => {
    const desde = new Date(Date.now() - 8 * 86400000).toISOString();
    const conTope = (promesa, ms) => Promise.race([promesa, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);
    const [{ data }, r] = await Promise.all([
      supabase.from('etq_escaneos').select('envio,por,creado,estado,lineas,aviso,llegada').gte('creado', desde).order('creado', { ascending: false }).limit(5000),
      conTope(crm({ ruta: 'pending' }), 12000),
    ]);
    const lista = (data || []).map((e) => ({ ...e, por: nombreOperario(e.por) }));
    guardarLlegadas(lista.filter((e) => e.llegada).map((e) => [String(e.envio), e.llegada]));
    let faltan = null;
    if (r && r.ok) {
      const hechos = new Set(lista.map((e) => e.envio));
      faltan = (r.shipments || []).filter((x) => !x.full && !x.cancelled && !hechos.has(x.id));
    }
    // hora de llegada de lo escaneado hoy que todavía no está en la base (de a 50, hasta 150, en paralelo y con tope)
    const hoy0 = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }) + 'T00:00:00-03:00').getTime();
    const sinDato = lista.filter((e) => e.estado !== 'cancelado' && e.aviso !== 'sin_datos' && new Date(e.creado).getTime() >= hoy0 && !llegadas.has(String(e.envio))).map((e) => e.envio).slice(0, 150);
    const tandas = [];
    for (let i = 0; i < sinDato.length; i += 50) tandas.push(sinDato.slice(i, i + 50));
    // 02/12: tope 2,5 s (antes 6 s): lo que no llegue se completa en la próxima vuelta (cada minuto)
    const respuestas = await conTope(Promise.all(tandas.map((ids) => crm({ ruta: 'lookup', ids }))), 2500) || [];
    const nuevas = [];
    respuestas.forEach((q) => { if (q && q.ok) (q.shipments || []).forEach((x) => { if (x.found && x.date_created) nuevas.push({ envio: String(x.id), llegada: x.date_created }); }); });
    guardarLlegadas(nuevas.map((x) => [x.envio, x.llegada]));
    // 30/11: se guarda también en la base (para el Histórico y el archivo de seguimiento); si la función no existe, sigue igual
    if (nuevas.length) supabase.rpc('etq_guardar_llegadas', { p_items: nuevas }).then(() => {}, () => {});
    // todo junto: un solo cambio en pantalla (si la lista de pendientes falló, queda la anterior)
    setEsc(lista); setAhora(new Date()); setLleg((n) => n + 1);
    if (faltan) { setPend(faltan.length); setPendLista(faltan); }
  }, []);
  useEffect(() => { cargar(); const t = setInterval(() => { if (!document.hidden) cargar(); }, 60000); return () => clearInterval(t); }, [cargar]);
  if (!esc) return <div className="dz-panel"><div className="dz-muted">Cargando el tablero…</div></div>;
  const c = cortesDeHoy(esc, cortes, ahora, pend);
  const cl = cortesPorLlegada(esc, cortes, ahora, pendLista, llegadas, despacho, dias || {});
  const eq = equipo(esc, ahora);
  // 5/12: los días sin corte, lo pendiente va al próximo corte: hoy no «falta» nada.
  const faltaHoy = cl.sinCorte ? 0 : pend;
  return (
    <>
      <div className="dz-panel">
        <div className="dz-label">Hoy</div>
        <div className="etq-kpis">
          <div><b>{c.total.envios}</b><span>Etiquetas escaneadas</span></div>
          <div><b>{c.total.unidades}</b><span>Unidades</span></div>
          <div className={faltaHoy ? 'mal' : ''}><b>{faltaHoy === null ? '…' : faltaHoy}</b><span>Falta escanear</span></div>
        </div>
        {cl.sinCorte ? <div className="dz-muted">{cl.sinCorte.texto}{pend ? ` · ${pend} etiquetas pendientes van a ese corte.` : ''}</div> : <>
        {c.total.avance !== null && <div className="etq-barra"><i style={{ width: c.total.avance + '%' }} className={c.total.avance === 100 ? 'ok' : ''} /></div>}
        {c.total.avance !== null && <div className="dz-muted">{c.total.envios} de {c.total.envios + (pend || 0)} etiquetas de hoy ({c.total.avance}%)</div>}
        </>}
      </div>
      <div className="dz-panel">
        <div className="dz-label">Cortes de hoy</div>
        {cl.sinCorte ? <SinCorte s={cl.sinCorte} /> : <>
        <div className="dz-muted etq-tc-ayuda">Cada corte junta las etiquetas que llegaron hasta su hora y se preparan hasta el corte siguiente.</div>
        <div className="etq-tcortes">
          {cl.tarjetas.map((t) => <TarjetaCorte key={t.hora} t={t} titulo={pad(t.hora) + ':00'} />)}
          {cl.tramo && <TarjetaCorte t={cl.tramo} titulo={'Hasta ' + pad(Math.max(cl.tramo.colecta, cl.tramo.flex)) + ':00'} sub={'Colecta ' + pad(cl.tramo.colecta) + ':00 · Flex ' + pad(cl.tramo.flex) + ':00'} />}
          <TarjetaCorte t={{ ...cl.total, estado: 'total' }} titulo="Total del día" total />
        </div>
        {cl.despues.envios > 0 && <div className="dz-muted">Llegaron después {cl.tramo ? 'de la Flex' : 'del último corte'}: <b>{cl.despues.envios}</b> etiquetas ({cl.despues.unidades} unidades) · van {textoProximoCorte(cl.proximo).replace(/^el /, 'al ')}.</div>}
        </>}
      </div>
      {/* 27/11 (Felipe): productividad por persona, nunca para operarios (ver verProductividad en tableroCortes.mjs) */}
      {VER_PRODUCTIVIDAD && <div className="dz-panel">
        <div className="dz-label">Productividad del equipo</div>
        <div className="dz-muted">Etiquetas escaneadas por cada uno. Semana = hoy y los 4 días hábiles anteriores.</div>
        {!eq.length ? <div className="dz-muted">Todavía no hay escaneos esta semana.</div> : (
          <table className="etq-equipo">
            <thead><tr><th>Preparador</th><th>Hoy</th><th>Semana</th><th className="etq-eq-bar">Participación</th></tr></thead>
            <tbody>{eq.map((f) => (
              <tr key={f.nombre}>
                <td><b>{f.nombre}</b></td>
                <td>{f.enviosHoy} <small>({f.unidadesHoy} u.)</small></td>
                <td>{f.enviosSemana} <small>({f.unidadesSemana} u.)</small></td>
                <td className="etq-eq-bar"><div className="etq-barra chica"><i style={{ width: f.barra + '%' }} /></div><small>{f.participacion}%</small></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>}
    </>
  );
}
/* ---------------- 30/11 (Diego): «Histórico» de cortes, como su planilla: por día, cada corte (etiquetas y unidades), el
   último tramo (hasta la colecta/Flex), totales del día y % de cada corte; abajo la suma del período. Por hora de LLEGADA
   (etq_escaneos.llegada); si un escaneo viejo no la tiene, cuenta por hora de escaneo. ---------------- */
const DIAS_SEM = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const hoyAR = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
const masDias = (f, n) => { const d = new Date(f + 'T12:00:00-03:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }); };
// 01/12 (Felipe): nada de «Descargar Excel»: las planillas viven en el Drive (archivo en vivo, lo ven todos; si alguien
// quiere Excel, lo baja de ahí). Cada botón abre la pestaña que corresponde.
const GID_CORTES = 729355299; // «Cortes por día»
const enPestana = (url, gid) => String(url).replace(/#.*$/, '') + '#gid=' + gid;
function useVivoUrl() {
  const [url, setUrl] = useState('');
  useEffect(() => {
    supabase.from('etq_config').select('value').eq('key', 'vivo_url').then(({ data }) => {
      const v = data?.[0]?.value;
      if (typeof v === 'string' && /^https:\/\//.test(v)) setUrl(v);
    }, () => {});
  }, []);
  return url;
}

// Barras por día que se tocan para ver el valor (en el celular no hay «pasar el mouse»).
function BarrasDias({ dias }) {
  const [medida, setMedida] = useState('envios');
  const [elegido, setElegido] = useState(-1);
  const caja = useRef(null);
  useEffect(() => { if (caja.current) caja.current.scrollLeft = caja.current.scrollWidth; }, [dias.length]);
  if (!dias.length) return null;
  const orden = [...dias].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const vals = orden.map((d) => d.total[medida] || 0);
  const max = Math.max(0, ...vals);
  const at = elegido >= 0 && elegido < orden.length ? elegido : orden.length - 1;
  const d = orden[at];
  const marca = (x) => x.slice(8) + '/' + x.slice(5, 7);
  return (
    <div className="etq-barras-wrap">
      <div className="dz-chips">{[['envios', 'Etiquetas'], ['unidades', 'Unidades']].map(([id, l]) => <button type="button" key={id} className={'dz-chip' + (medida === id ? ' on' : '')} onClick={() => setMedida(id)}>{l}</button>)}</div>
      <div className="dz-muted etq-barras-dato" role="status"><b>{DIAS_SEM[d.dow]} {marca(d.fecha)}</b>: {d.total.envios} etiquetas · {d.total.unidades} unidades{elegido < 0 ? ' · tocá una barra para ver otro día' : ''}</div>
      <div className="etq-barras" ref={caja} aria-label="Etiquetas por día">
        {orden.map((x, i) => (
          <button type="button" key={x.fecha} className={'etq-barra-dia' + (i === at ? ' on' : '')} aria-pressed={i === at} aria-label={`${DIAS_SEM[x.dow]} ${marca(x.fecha)}: ${x.total.envios} etiquetas, ${x.total.unidades} unidades`} onClick={() => setElegido(i)}>
            <i style={{ height: (max > 0 && vals[i] > 0 ? Math.max(4, (vals[i] / max) * 100) : 0) + '%' }} />
            <span>{orden.length <= 7 || i === at || (orden.length - 1 - i) % Math.ceil(orden.length / 6) === 0 ? marca(x.fecha) : ''}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Historico() {
  const feriados = useFeriados();
  const [per, setPer] = useState('semana');
  const [rango, setRango] = useState(() => rangoHist('semana', hoyAR()));
  const [datos, setDatos] = useState(null);
  const vivoUrl = useVivoUrl();
  const elegirAtajo = (id) => { setPer(id); setRango(rangoHist(id, hoyAR())); };
  const elegirFecha = (cual, valor) => { const r = rangoValido(cual === 'desde' ? valor : rango[0], cual === 'hasta' ? valor : rango[1], hoyAR()); setPer(''); setRango([r.desde, r.hasta]); };
  useEffect(() => {
    let vivo = true; setDatos(null);
    (async () => {
      const [desde, hasta] = rango;
      const { data: cfg } = await supabase.from('etq_config').select('key,value').in('key', ['cortes', 'despacho', 'calendario']);
      const c = {}; (cfg || []).forEach((r) => { c[r.key] = r.value; });
      const cortes = Array.isArray(c.cortes) ? c.cortes : [8, 10, 12];
      const ini = new Date(masDias(desde, -4) + 'T00:00:00-03:00').toISOString(); const fin = new Date(masDias(hasta, 2) + 'T00:00:00-03:00').toISOString();
      let filas = [];
      for (let from = 0; from < 20000; from += 1000) {
        let r = await supabase.from('etq_escaneos').select('envio,creado,estado,lineas,llegada').gte('creado', ini).lt('creado', fin).order('creado').range(from, from + 999);
        if (r.error) r = await supabase.from('etq_escaneos').select('envio,creado,estado,lineas').gte('creado', ini).lt('creado', fin).order('creado').range(from, from + 999); // antes de la columna llegada
        filas = filas.concat(r.data || []);
        if (!r.data || r.data.length < 1000) break;
      }
      const dias = historicoCortes(filas, cortes, despachoDe(c.despacho), desde, hasta, { calendario: c.calendario, feriados });
      if (vivo) setDatos({ cortes, despacho: despachoDe(c.despacho), dias, suma: sumaHistorico(dias, cortes), sinLlegada: filas.filter((e) => !e.llegada).length, n: filas.length });
    })().catch(() => { if (vivo) setDatos({ error: true }); });
    return () => { vivo = false; };
  }, [rango, feriados]);
  return (
    <div className="dz-wrap etq-pad0">
      <div className="dz-panel">
        <div className="dz-label">Histórico de cortes</div>
        <div className="dz-muted">Etiquetas escaneadas por corte según la hora en que llegaron. «Último tramo» = lo que llegó después del último corte y salió con la colecta o la Flex.</div>
        <div className="dz-chips etq-hist-per">{ATAJOS_HIST.map(([id, l]) => <button type="button" key={id} className={'dz-chip' + (per === id ? ' on' : '')} onClick={() => elegirAtajo(id)}>{l}</button>)}</div>
        <div className="etq-hist-fechas">
          <label>Desde <input type="date" className="dz-inp" value={rango[0]} max={rango[1]} onChange={(e) => e.target.value && elegirFecha('desde', e.target.value)} /></label>
          <label>Hasta <input type="date" className="dz-inp" value={rango[1]} min={rango[0]} max={hoyAR()} onChange={(e) => e.target.value && elegirFecha('hasta', e.target.value)} /></label>
          <span className="dz-muted">Hasta {MAX_DIAS_HIST} días.</span>
        </div>
      </div>
      <div className="dz-panel">
        {!datos ? <div className="dz-muted">Cargando…</div> : datos.error ? <div className="dz-muted">No se pudo leer el histórico.</div> : !datos.dias.length ? <div className="dz-muted">No hay escaneos en este período.</div> : (
          <>
            {(() => { const t = totalesHist(datos.dias); return (
              <div className="etq-resumen etq-hist-tot">
                <div className="dz-metric etq-m"><div className="etq-m-n">{t.etiquetas}</div><div className="dz-label">Etiquetas</div></div>
                <div className="dz-metric etq-m"><div className="etq-m-n">{t.unidades}</div><div className="dz-label">Unidades</div></div>
                <div className="dz-metric etq-m"><div className="etq-m-n">{t.dias}</div><div className="dz-label">Días con envíos</div></div>
                <div className="dz-metric etq-m"><div className="etq-m-n">{String(t.promedio).replace('.', ',')}</div><div className="dz-label">Etiquetas por día</div></div>
              </div>
            ); })()}
            <BarrasDias dias={datos.dias} />
            <div className="etq-hist-scroll">
              <table className="etq-hist">
                <thead>
                  <tr><th rowSpan={2}>Día</th>{datos.cortes.map((h) => <th key={h} colSpan={2} className="etq-h-c">{pad(h)}:00</th>)}<th colSpan={2} className="etq-h-c">Último tramo</th><th colSpan={2} className="etq-h-t">Totales</th><th colSpan={datos.cortes.length + 1} className="etq-h-c">Porcentajes</th></tr>
                  <tr>{[...datos.cortes, 'u'].map((h) => <Fragment key={h}><th>Etiq.</th><th>Unid.</th></Fragment>)}<th>Etiq.</th><th>Unid.</th>{datos.cortes.map((h) => <th key={h}>{pad(h)}</th>)}<th>Últ.</th></tr>
                </thead>
                <tbody>
                  {datos.dias.map((d) => (
                    <tr key={d.fecha}><td><b>{DIAS_SEM[d.dow]}</b> {d.fecha.slice(8)}/{d.fecha.slice(5, 7)}</td>{d.cortes.map((x) => <Fragment key={x.hora}><td>{x.envios}</td><td>{x.unidades}</td></Fragment>)}<td>{d.ultimo.envios}</td><td>{d.ultimo.unidades}</td><td className="etq-h-t"><b>{d.total.envios}</b></td><td className="etq-h-t"><b>{d.total.unidades}</b></td>{d.pct.map((x, i) => <td key={i}>{x}%</td>)}<td>{d.pctUltimo}%</td></tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr><td><b>Total</b></td>{datos.suma.cortes.map((x) => <Fragment key={x.hora}><td>{x.envios}</td><td>{x.unidades}</td></Fragment>)}<td>{datos.suma.ultimo.envios}</td><td>{datos.suma.ultimo.unidades}</td><td className="etq-h-t"><b>{datos.suma.total.envios}</b></td><td className="etq-h-t"><b>{datos.suma.total.unidades}</b></td>{datos.suma.pct.map((x, i) => <td key={i}>{x}%</td>)}<td>{datos.suma.pctUltimo}%</td></tr>
                </tfoot>
              </table>
            </div>
            {datos.sinLlegada > 0 && <div className="dz-muted">{datos.sinLlegada} de {datos.n} escaneos todavía no tienen la hora de llegada guardada: cuentan por la hora en que se escanearon.</div>}
            {vivoUrl ? <a className="dz-btn dz-secondary" href={enPestana(vivoUrl, GID_CORTES)} target="_blank" rel="noopener noreferrer">Ver en el Drive ↗</a> : null}
          </>
        )}
      </div>
    </div>
  );
}

const iso = (y, m, d) => y + '-' + pad(m + 1) + '-' + pad(d);

function Cortes({ admin, avisar, verMails = false, operario = false }) {
  const feriados = useFeriados();
  const [cortes, setCortes] = useState(null);
  const [cal, setCal] = useState({});
  const [mes, setMes] = useState(() => { const h = new Date(); return { y: h.getFullYear(), m: h.getMonth() }; });
  const [nuevo, setNuevo] = useState('');
  const [despacho, setDespacho] = useState(() => despachoDe(null));

  useEffect(() => {
    supabase.from('etq_config').select('key,value').then(({ data }) => {
      const c = {}; (data || []).forEach((r) => { c[r.key] = r.value; });
      setCortes(Array.isArray(c.cortes) ? c.cortes : [8, 10, 12]);
      setCal(c.calendario && typeof c.calendario === 'object' ? c.calendario : {});
      setDespacho(despachoDe(c.despacho));
    });
  }, []);

  const guardar = async (key, value, anterior, setear) => {
    setear(value);
    const { data } = await supabase.rpc('etq_guardar_config', { p_nombre: admin.nombre, p_pin: admin.pin, p_key: key, p_value: value });
    if (data !== true) { setear(anterior); avisar('No se pudo guardar.', true); } else avisar('Guardado.');
  };
  const agregarCorte = () => {
    const h = Number(nuevo);
    if (!Number.isInteger(h) || h < 0 || h > 23) { avisar('Poné una hora entre 0 y 23.', true); return; }
    if (cortes.includes(h)) { setNuevo(''); return; }
    guardar('cortes', [...cortes, h].sort((a, b) => a - b), cortes, setCortes); setNuevo('');
  };
  const quitarCorte = (h) => guardar('cortes', cortes.filter((x) => x !== h), cortes, setCortes);
  const tocarDia = (f) => {
    const sig = SIGUIENTE[cal[f] || ''];
    const nuevoCal = { ...cal }; if (sig) nuevoCal[f] = sig; else delete nuevoCal[f];
    guardar('calendario', nuevoCal, cal, setCal);
  };

  const [envios, setEnvios] = useState([]);
  const [trabajando, setTrabajando] = useState(false);
  const cargarEnvios = useCallback(async () => {
    const { data } = await supabase.from('etq_cortes').select('slot,tipo,creado,ok,error,asunto').order('creado', { ascending: false }).limit(10);
    setEnvios(data || []);
  }, []);
  useEffect(() => { if (verMails) cargarEnvios(); }, [cargarEnvios, verMails]);
  const llamarCorte = async (body, okMsg) => {
    setTrabajando(true);
    const { data, error } = await supabase.functions.invoke('etiquetas-corte', { body: { ...body, nombre: admin.nombre, pin: admin.pin } });
    setTrabajando(false);
    if (error || !data || !data.ok) avisar('No se pudo enviar' + (data && data.error ? ': ' + data.error : '.'), true); else avisar(okMsg);
    cargarEnvios();
  };

  if (!cortes) return <div className="dz-centro-bloque"><Splash texto="Cargando cortes" /></div>;
  const tablero = <Tablero cortes={cortes} admin={admin} despacho={despacho} dias={{ calendario: cal, feriados }} />;
  const cambiarDespacho = (k, v) => { const h = Number(v); if (!Number.isInteger(h) || h < 0 || h > 23) return; guardar('despacho', { ...despacho, [k]: h }, despacho, setDespacho); };
  const primero = new Date(mes.y, mes.m, 1);
  const offset = (primero.getDay() + 6) % 7; // semana desde el lunes
  const dias = new Date(mes.y, mes.m + 1, 0).getDate();
  const celdas = [...Array(offset).fill(null), ...Array.from({ length: dias }, (_, i) => i + 1)];
  // 5/12: los feriados nacionales tampoco tienen corte (salvo que Diego los marque «Con corte»): se ven como el fin de semana
  const feriadoNac = new Set(feriados.filter((x) => x && x.tipo !== 'puente' && x.tipo !== 'empresa-medio-dia').map((x) => x.fecha));
  const claseDia = (f, dow) => { const s = cal[f]; if (s) return s; return dow === 0 || dow === 6 || feriadoNac.has(f) ? 'finde' : ''; };

  return (
    <div className="dz-wrap etq-pad0">
      {tablero}
      <div className="dz-panel">
        <div className="dz-label">Horarios de corte</div>
        <div className="dz-muted">A cada hora de corte, Diego recibe un mail con lo que falta escanear (solo los días con corte).</div>
        {/* 4/12 (QA): sin permiso de editar, las horas van como texto (los chips parecían botones) */}
        {admin
          ? <div className="dz-chips">{cortes.map((h) => <span key={h} className="dz-chip on etq-corte">{pad(h)}:00<button type="button" aria-label={'Quitar corte de las ' + h} onClick={() => quitarCorte(h)}>✕</button></span>)}{!cortes.length && <span className="dz-muted">Sin cortes.</span>}</div>
          : <div className="etq-cortes-txt">{cortes.length ? cortes.map((h) => pad(h) + ':00').join(' · ') : 'Sin cortes.'}</div>}
        {admin && (
          <div className="etq-manual">
            <input className="dz-inp" inputMode="numeric" placeholder="Agregar hora (0 a 23)" aria-label="Nueva hora de corte" value={nuevo} onChange={(e) => setNuevo(e.target.value)} />
            <button type="button" className="dz-btn dz-secondary etq-ok" onClick={agregarCorte}>Agregar</button>
          </div>
        )}
      </div>
      {/* 30/11 (Diego): colecta 13:00 y Flex 14:00, editables. Lo que llega después del último corte se prepara hasta esa hora y sale hoy.
          4/12 (QA): horario de despacho y calendario son de Diego: solo con sesión de administrador. */}
      {admin && <div className="dz-panel">
        <div className="dz-label">Horario de despacho</div>
        <div className="dz-muted">Lo que llega después del último corte se prepara hasta que pasa la colecta o la Flex y sale ese mismo día; lo que llega después, al primer corte del día siguiente.</div>
        <div className="etq-despacho">
          {[['colecta', 'Colecta'], ['flex', 'Flex']].map(([k, l]) => (
            <label key={k} className="etq-desp-item"><span>{l}</span>
              {admin ? (
                <select className="dz-inp" value={despacho[k]} aria-label={'Hora de ' + l} onChange={(e) => cambiarDespacho(k, e.target.value)}>
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{pad(h)}:00</option>)}
                </select>
              ) : <b>{pad(despacho[k])}:00</b>}
            </label>
          ))}
        </div>
      </div>}
      {admin && <div className="dz-panel">
        <div className="etq-cal-top">
          <button type="button" className="dz-chip" aria-label="Mes anterior" onClick={() => setMes((x) => (x.m === 0 ? { y: x.y - 1, m: 11 } : { y: x.y, m: x.m - 1 }))}>‹</button>
          <div className="dz-h2">{MESES[mes.m]} {mes.y}</div>
          <button type="button" className="dz-chip" aria-label="Mes siguiente" onClick={() => setMes((x) => (x.m === 11 ? { y: x.y + 1, m: 0 } : { y: x.y, m: x.m + 1 }))}>›</button>
        </div>
        <div className="etq-cal">
          {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((l, i) => <div key={i} className="etq-cal-h">{l}</div>)}
          {celdas.map((d, i) => {
            if (!d) return <div key={'v' + i} />;
            const f = iso(mes.y, mes.m, d); const dow = new Date(mes.y, mes.m, d).getDay();
            const cls = claseDia(f, dow);
            return <button type="button" key={f} disabled={!admin} className={'etq-dia ' + cls} aria-label={d + ' de ' + MESES[mes.m] + ': ' + (ESTADOS[cal[f] || ''])} onClick={() => tocarDia(f)}>{d}</button>;
          })}
        </div>
        <div className="etq-leyenda">
          <span><i className="etq-dia" /> Normal (lun a vie con corte; sábados, domingos y feriados sin corte)</span>
          <span><i className="etq-dia con" /> Con corte</span>
          <span><i className="etq-dia sin" /> Sin corte</span>
          <span><i className="etq-dia feriado" /> Feriado</span>
        </div>
        <div className="dz-muted">Tocá un día para cambiarlo: Normal → Con corte → Sin corte → Feriado.</div>
      </div>}
      {/* 28/11 (Felipe): solo en la sesión de Diego y solo los últimos 10. */}
      {verMails && <div className="dz-panel">
        <div className="dz-label">Últimos 10 mails que te llegaron</div>
        {!envios.length ? <div className="dz-muted">Todavía no se envió ningún corte.</div> : (
          <div className="dz-lista">
            {envios.map((e) => (
              <div key={e.slot} className={'etq-envio' + (e.ok === false ? ' mal' : '')}>
                <div><div className="etq-envio-t">{e.asunto}</div><div className="etq-meta">{new Date(e.creado).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })} · {e.ok ? 'enviado ✓' : e.ok === false ? 'FALLÓ: ' + (e.error || 'error') : 'pendiente'}</div></div>
                {admin && e.ok !== true && <button type="button" className="dz-btn dz-secondary etq-ok" disabled={trabajando} onClick={() => llamarCorte({ accion: 'reenviar', slot: e.slot }, 'Reenviado.')}>Reenviar</button>}
              </div>
            ))}
          </div>
        )}
        {admin && <button type="button" className="dz-btn dz-secondary" disabled={trabajando} onClick={() => llamarCorte({ accion: 'prueba' }, 'Corte de prueba enviado a Diego.')}>{trabajando ? 'Enviando…' : 'Enviar corte de prueba ahora'}</button>}
      </div>}
    </div>
  );
}

