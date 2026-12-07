// 7/12 (Felipe: «el fichero adentro de la app, con su estilo»): Depósito → Fichar propio (antes era la página externa
// poliplast2026.github.io/fichero-berazategui en un recuadro). Reemplaza esa página; las fichadas caen en la MISMA tabla
// que lee RRHH → Fichero (equipo_fichajes, origen 'app'), así Diego ve todo junto durante la semana en paralelo.
//
// Cada persona se registra de nuevo (nombre y apellido, PIN de 4 números, la cara con consentimiento). No se copia
// nada del fichero viejo. Si el nombre coincide con alguien que ya fichaba en la planilla, se usa SU mismo usuario_id
// (U003…), así el resumen del mes no la parte en dos.
//
// Seguridad: la cara se guarda como 128 números (nunca fotos) en fichero_personas, que el navegador NO puede leer
// (RLS sin políticas: solo el servidor). El PIN se guarda con scrypt + sal. 5 intentos fallidos = 15 minutos de espera.
// La comparación de la cara la hace el servidor; el navegador nunca recibe los números de nadie.
import { randomBytes, scryptSync, timingSafeEqual, randomUUID } from 'node:crypto';
import { db } from './mercadolibre.mjs';
import { serviceHeaders } from './corporate-auth.mjs';
import { scopeFor, scopeHasModule } from './assistant-scope.mjs';

export const TIPOS = ['Entrada', 'Salida almuerzo', 'Vuelta almuerzo', 'Salida'];
export const CONFIG_KEY = 'fichar-config';
export const CALIBRACION_KEY = 'fichar-calibracion';
// Depósitos con su ubicación. Mar del Plata: coordenadas aproximadas de Av. Jorge Newbery 4555 (a confirmar en el lugar;
// mientras el radio esté en «solo anotar» no frena a nadie). Se pueden corregir en crm_system_status 'fichar-config'.
export const DEPOSITOS = [
  { nombre: 'Villa Domínico', lat: -34.7018584, lon: -58.3372409 },
  { nombre: 'Mar del Plata', lat: -37.9566, lon: -57.5838, aproximado: true },
];
export const DEFAULTS = {
  umbralRostro: 0.55, // distancia máxima entre la cara registrada y la de ahora (más bajo = más estricto)
  umbralDuplicado: 0.42,
  margenIdentificar: 0.06, // al reconocer por la cara: la mejor tiene que ganarle por esto a la segunda // al registrarse: si se parece tanto a otra persona, no deja registrar de nuevo
  precisionMaxima: 75, // metros de margen del GPS
  radio: 150, // metros al depósito
  frenarLejos: false, // false = anota la distancia pero no frena (como el fichero viejo, en prueba)
  minutosEntreMarcas: 2,
  intentos: 5,
  bloqueoMinutos: 15,
};

const DIMENSION = 128;
const PIN = /^\d{4}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- utilidades puras (pruebas en test/fichar.test.mjs) ----------
const sinAcento = (s = '') => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const palabras = (s = '') => sinAcento(s).replace(/[^a-z0-9ñ ]+/g, ' ').split(/\s+/).filter((w) => w.length > 1);
export const claveNombre = (s = '') => [...new Set(palabras(s))].sort().join(' ');

export function limpiarNombre(nombre = '') {
  const limpio = String(nombre).replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const partes = palabras(limpio);
  if (partes.length < 2) return { error: 'Poné nombre y apellido.' };
  return { nombre: limpio.replace(/\b\p{L}/gu, (c) => c.toUpperCase()) };
}

export function hashPin(pin, salt = randomBytes(16).toString('hex')) {
  return { salt, hash: scryptSync(String(pin), salt, 32).toString('hex') };
}
export function pinValido(pin, salt, hash) {
  if (!PIN.test(String(pin || '')) || !salt || !hash) return false;
  const a = scryptSync(String(pin), salt, 32);
  const b = Buffer.from(String(hash), 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function rostroValido(v) {
  return Array.isArray(v) && v.length === DIMENSION && v.every((x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < 5);
}
export function distancia(a = [], b = []) {
  if (!rostroValido(a) || !rostroValido(b)) return Infinity;
  let s = 0;
  for (let i = 0; i < DIMENSION; i += 1) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}

export function metros(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export function depositoCercano(lat, lon, depositos = DEPOSITOS) {
  if (typeof lat !== 'number' || typeof lon !== 'number') return null;
  return depositos.map((d) => ({ ...d, distancia: metros(lat, lon, d.lat, d.lon) })).sort((a, b) => a.distancia - b.distancia)[0] || null;
}

/** Fecha y hora argentinas (UTC−3, sin horario de verano). */
export function ahoraAR(now = Date.now()) {
  const d = new Date(Number(now) - 3 * 3600000).toISOString();
  return { fecha: d.slice(0, 10), hora: d.slice(11, 19) };
}

/** Qué puede marcar ahora según lo que ya marcó hoy. Devuelve { siguiente, permitidos }. */
export function estadoDelDia(marcados = []) {
  const hay = new Set(marcados);
  const terminado = hay.has('Salida');
  const permitidos = terminado ? [] : TIPOS.filter((t) => {
    if (hay.has(t)) return false;
    if (t === 'Entrada') return true;
    if (!hay.has('Entrada')) return false;
    if (t === 'Salida almuerzo') return true;
    if (t === 'Vuelta almuerzo') return hay.has('Salida almuerzo');
    if (t === 'Salida') return !hay.has('Salida almuerzo') || hay.has('Vuelta almuerzo');
    return false;
  });
  const siguiente = !hay.has('Entrada') ? 'Entrada'
    : hay.has('Salida almuerzo') && !hay.has('Vuelta almuerzo') ? 'Vuelta almuerzo'
      : !terminado ? (hay.has('Vuelta almuerzo') ? 'Salida' : 'Salida almuerzo') : null;
  return { siguiente, permitidos, terminado };
}

/** Valida una marca. Devuelve un texto de error o null. */
export function revisarMarca({ tipo, marcadosHoy = [], ultimaMarcaAt = null, now = Date.now(), lat, lon, precision }, config = DEFAULTS) {
  if (!TIPOS.includes(tipo)) return 'Movimiento inválido.';
  const { permitidos, terminado } = estadoDelDia(marcadosHoy);
  if (marcadosHoy.includes(tipo)) return `Ya marcaste «${tipo}» hoy.`;
  if (terminado) return 'Ya marcaste la salida de hoy.';
  if (!permitidos.includes(tipo) && !marcadosHoy.includes('Entrada')) return 'Primero marcá la entrada.';
  if (!permitidos.includes(tipo)) return tipo === 'Vuelta almuerzo' ? 'Primero marcá la salida a almorzar.' : tipo === 'Salida' ? 'Antes de la salida marcá la vuelta de almorzar.' : 'Primero marcá la entrada.';
  if (ultimaMarcaAt && Number(now) - Date.parse(ultimaMarcaAt) < config.minutosEntreMarcas * 60000) return 'Acabás de marcar: esperá un par de minutos.';
  if (typeof lat !== 'number' || typeof lon !== 'number') return 'No se pudo leer tu ubicación. Activá la ubicación del celular o la compu y aceptá el permiso.';
  if (typeof precision !== 'number' || precision > config.precisionMaxima) return `Tu ubicación no es precisa${typeof precision === 'number' ? ` (±${Math.round(precision)} m)` : ''}. Activá la ubicación precisa y probá de nuevo.`;
  return null;
}

/** Al registrarse: si el nombre coincide con alguien que ya fichaba en la planilla, se usa su usuario_id. */
export function usuarioDePlanilla(nombre, filas = []) {
  const clave = claveNombre(nombre);
  if (!clave) return null;
  const ids = new Map();
  for (const f of filas) {
    if (!f?.usuario_id || String(f.usuario_id).startsWith('A-')) continue;
    if (claveNombre(f.nombre) === clave) ids.set(String(f.usuario_id), (ids.get(String(f.usuario_id)) || 0) + 1);
  }
  return [...ids.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

/** 7/12: quienes fichaban en la planilla vieja y todavía no se registraron (para elegir su nombre al registrarse). */
export function planillaPendiente(filas = [], registradas = []) {
  const usados = new Set(registradas.map((r) => String(r.usuario_id)));
  const porId = new Map();
  for (const f of filas) {
    const id = String(f?.usuario_id || '');
    const nombre = String(f?.nombre || '').trim();
    if (!id || id.startsWith('A-') || !nombre || usados.has(id)) continue;
    const nombres = porId.get(id) || new Map();
    nombres.set(nombre, (nombres.get(nombre) || 0) + 1);
    porId.set(id, nombres);
  }
  return [...porId.entries()]
    .map(([usuarioId, nombres]) => ({ usuarioId, nombre: [...nombres.entries()].sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/** La persona que es claramente esa cara: dentro del umbral y al menos `margenIdentificar` más cerca que la segunda. */
export function identificarCara(personas = [], rostro = [], config = DEFAULTS) {
  const orden = personas.map((p) => ({ p, distancia: distancia(p.rostro, rostro) })).filter((x) => Number.isFinite(x.distancia)).sort((a, b) => a.distancia - b.distancia);
  const [mejor, segunda] = orden;
  if (!mejor || mejor.distancia > config.umbralRostro) return null;
  if (segunda && segunda.distancia - mejor.distancia < (config.margenIdentificar ?? 0.06)) return null;
  return mejor;
}

// ---------- servidor ----------
async function leerConfig(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${CONFIG_KEY}`).catch(() => []);
  const detail = rows?.[0]?.detail || {};
  return { ...DEFAULTS, ...detail, depositos: Array.isArray(detail.depositos) && detail.depositos.length ? detail.depositos : DEPOSITOS };
}

async function anotarCalibracion(store, entrada) {
  try {
    const rows = await store.select(`crm_system_status?select=detail&key=eq.${CALIBRACION_KEY}`).catch(() => []);
    const lista = [...(rows?.[0]?.detail?.medidas || []), entrada].slice(-300);
    await store.upsert('crm_system_status', [{ key: CALIBRACION_KEY, ok: true, last_run_at: new Date().toISOString(), detail: { medidas: lista } }]);
  } catch { /* la medición no frena una fichada */ }
}

const publica = (p) => ({ id: p.id, nombre: p.nombre, deposito: p.deposito || '' });

export async function ficharAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin } = {}, now = Date.now) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const admin = isAdmin(caller.email);
  if (!admin) {
    const scope = await scopeFor(caller.email, environment, http).catch(() => null);
    if (!scopeHasModule(scope, 'fichar')) return { status: 403, body: { error: 'Esta cuenta no tiene Fichar.' } };
  }
  const store = db(environment, http);
  const body = request.body || {};
  const op = String(body.op || 'personas');
  const config = await leerConfig(store);
  const { fecha } = ahoraAR(now());

  if (op === 'personas') {
    const rows = await store.select('fichero_personas?select=id,nombre,deposito,usuario_id&activo=eq.true&order=nombre.asc&limit=500');
    const desde = new Date(now() - 120 * 86400000).toISOString().slice(0, 10);
    const historicas = await store.select(`equipo_fichajes?select=usuario_id,nombre&fecha=gte.${desde}&limit=5000`).catch(() => []);
    return { status: 200, body: { ok: true, personas: rows.map(publica), planilla: planillaPendiente(historicas, rows), depositos: config.depositos.map((d) => d.nombre) } };
  }

  if (op === 'hoy') {
    const id = String(body.personaId || '');
    if (!UUID.test(id)) return { status: 400, body: { error: 'Persona inválida.' } };
    const [p] = await store.select(`fichero_personas?select=id,nombre,usuario_id&id=eq.${id}&activo=eq.true`);
    if (!p) return { status: 404, body: { error: 'No encontré ese registro.' } };
    const hoy = await store.select(`equipo_fichajes?select=tipo,hora,at&usuario_id=eq.${encodeURIComponent(p.usuario_id)}&fecha=eq.${fecha}&order=at.asc`);
    return { status: 200, body: { ok: true, marcas: hoy.map((f) => ({ tipo: f.tipo, hora: String(f.hora || '').slice(0, 5) })), ...estadoDelDia(hoy.map((f) => f.tipo)) } };
  }

  if (op === 'registrar') {
    // Si eligió su nombre de la planilla vieja, se usa ese nombre y su usuario_id (así RRHH ve todo junto).
    const elegido = String(body.usuarioId || '');
    let dePlanilla = null;
    if (elegido) {
      const desde = new Date(now() - 120 * 86400000).toISOString().slice(0, 10);
      const historicas = await store.select(`equipo_fichajes?select=usuario_id,nombre&fecha=gte.${desde}&usuario_id=eq.${encodeURIComponent(elegido)}&limit=500`).catch(() => []);
      dePlanilla = planillaPendiente(historicas, [])[0] || null;
      if (!dePlanilla || elegido.startsWith('A-')) return { status: 400, body: { error: 'No encontré ese nombre en la planilla. Elegí otro o escribilo.' } };
    }
    const { nombre, error } = limpiarNombre(dePlanilla ? dePlanilla.nombre : body.nombre);
    if (error) return { status: 400, body: { error } };
    if (!PIN.test(String(body.pin || ''))) return { status: 400, body: { error: 'El PIN tiene que ser de 4 números.' } };
    if (body.consentimiento !== true) return { status: 400, body: { error: 'Falta aceptar el uso del rostro.' } };
    if (!rostroValido(body.rostro)) return { status: 400, body: { error: 'No se pudo leer tu cara. Probá de nuevo con buena luz.' } };
    const deposito = config.depositos.some((d) => d.nombre === body.deposito) ? body.deposito : config.depositos[0].nombre;
    const todas = await store.select('fichero_personas?select=id,nombre,rostro&activo=eq.true&limit=500');
    const clave = claveNombre(nombre);
    const mismoNombre = todas.find((p) => claveNombre(p.nombre) === clave);
    if (mismoNombre) return { status: 409, body: { error: `${mismoNombre.nombre} ya está registrado. Elegí tu nombre de la lista. Si perdiste el PIN, pedile a un administrador que lo reinicie.` } };
    const parecida = todas.map((p) => ({ p, d: distancia(p.rostro, body.rostro) })).filter((x) => x.d <= config.umbralDuplicado).sort((a, b) => a.d - b.d)[0];
    if (parecida) return { status: 409, body: { error: `Esta cara ya está registrada como ${parecida.p.nombre}. Si sos vos, elegí tu nombre de la lista.` } };
    const desde = new Date(now() - 120 * 86400000).toISOString().slice(0, 10);
    const historicas = await store.select(`equipo_fichajes?select=usuario_id,nombre&fecha=gte.${desde}&limit=5000`).catch(() => []);
    const usuarioId = dePlanilla?.usuarioId || usuarioDePlanilla(nombre, historicas) || `A-${randomUUID().slice(0, 8)}`;
    const usados = await store.select(`fichero_personas?select=id&usuario_id=eq.${encodeURIComponent(usuarioId)}&activo=eq.true`).catch(() => []);
    if (usados.length) return { status: 409, body: { error: 'Esa persona ya está registrada. Elegí tu nombre de la lista.' } };
    const { salt, hash } = hashPin(body.pin);
    const res = await http(`${environment.SUPABASE_URL}/rest/v1/fichero_personas`, {
      method: 'POST',
      headers: serviceHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'return=representation' }),
      body: JSON.stringify({ nombre, nombre_clave: clave, usuario_id: usuarioId, pin_hash: hash, pin_salt: salt, rostro: body.rostro.map((x) => Math.round(x * 1e6) / 1e6), consentimiento_at: new Date(now()).toISOString(), deposito, registrado_por: caller.email }),
    });
    if (!res.ok) return { status: 502, body: { error: 'No se pudo guardar el registro. Probá de nuevo.' } };
    const [creada] = await res.json();
    return { status: 200, body: { ok: true, persona: publica(creada), vinculado: !usuarioId.startsWith('A-') } };
  }

  // 7/12 (Felipe: «equipo compartido: que detecte quién es por la cara»): compara con TODAS las caras registradas y
  // devuelve la persona solo si es claramente una (dentro del umbral y con margen sobre la segunda). Nunca devuelve
  // distancias ni caras: solo nombre e id. Para marcar sigue pidiendo el PIN.
  if (op === 'identificar') {
    if (!rostroValido(body.rostro)) return { status: 400, body: { error: 'No se pudo leer tu cara. Mirá a la cámara con buena luz.' } };
    const todas = await store.select('fichero_personas?select=id,nombre,deposito,rostro&activo=eq.true&limit=500');
    const persona = identificarCara(todas, body.rostro, config);
    await anotarCalibracion(store, { at: new Date(now()).toISOString(), modo: 'identificar', distancia: persona ? Math.round(persona.distancia * 1000) / 1000 : null, ok: Boolean(persona) });
    return { status: 200, body: { ok: true, persona: persona ? publica(persona.p) : null } };
  }

  if (op === 'marcar') {
    const id = String(body.personaId || '');
    if (!UUID.test(id)) return { status: 400, body: { error: 'Persona inválida.' } };
    const [p] = await store.select(`fichero_personas?select=id,nombre,usuario_id,pin_hash,pin_salt,rostro,intentos,bloqueado_hasta&id=eq.${id}&activo=eq.true`);
    if (!p) return { status: 404, body: { error: 'No encontré ese registro.' } };
    if (p.bloqueado_hasta && Date.parse(p.bloqueado_hasta) > now()) {
      const min = Math.ceil((Date.parse(p.bloqueado_hasta) - now()) / 60000);
      return { status: 429, body: { error: `Demasiados intentos. Esperá ${min} minuto${min === 1 ? '' : 's'} o pedí a un administrador que reinicie tu PIN.` } };
    }
    const fallo = async (texto, extra = {}) => {
      const intentos = Number(p.intentos || 0) + 1;
      const cambios = intentos >= config.intentos ? { intentos: 0, bloqueado_hasta: new Date(now() + config.bloqueoMinutos * 60000).toISOString() } : { intentos };
      await store.update('fichero_personas', `id=eq.${id}`, cambios).catch(() => null);
      return { status: 403, body: { error: texto, ...extra } };
    };
    if (!pinValido(body.pin, p.pin_salt, p.pin_hash)) return fallo('PIN incorrecto.');
    if (!rostroValido(body.rostro)) return { status: 400, body: { error: 'No se pudo leer tu cara. Mirá a la cámara con buena luz.' } };
    const d = distancia(p.rostro, body.rostro);
    await anotarCalibracion(store, { at: new Date(now()).toISOString(), usuario: p.usuario_id, distancia: Math.round(d * 1000) / 1000, ok: d <= config.umbralRostro });
    if (d > config.umbralRostro) return fallo('La cara no coincide con la registrada. Mirá de frente a la cámara, con buena luz, y probá de nuevo.');
    const hoy = await store.select(`equipo_fichajes?select=tipo,at&usuario_id=eq.${encodeURIComponent(p.usuario_id)}&fecha=eq.${fecha}&order=at.asc`);
    const lat = typeof body.lat === 'number' ? body.lat : null;
    const lon = typeof body.lon === 'number' ? body.lon : null;
    const precision = typeof body.precision === 'number' ? body.precision : null;
    const problema = revisarMarca({ tipo: body.tipo, marcadosHoy: hoy.map((f) => f.tipo), ultimaMarcaAt: hoy.at(-1)?.at || null, now: now(), lat, lon, precision }, config);
    if (problema) return { status: 400, body: { error: problema } };
    const cerca = depositoCercano(lat, lon, config.depositos);
    if (config.frenarLejos && cerca && cerca.distancia > config.radio) return { status: 400, body: { error: `Estás a ${Math.round(cerca.distancia)} m de ${cerca.nombre}. Fichá desde el depósito.` } };
    const { hora } = ahoraAR(now());
    const fila = {
      // Sin la hora en el id: si se toca dos veces, la segunda pisa a la primera (nunca queda repetida).
      id: `app|${fecha}|${p.usuario_id}|${body.tipo}`,
      fecha, hora, at: new Date(now()).toISOString(), usuario_id: p.usuario_id, nombre: p.nombre, tipo: body.tipo,
      deposito: cerca?.nombre || '', distancia_m: cerca ? Math.round(cerca.distancia) : null, precision_m: Math.round(precision), origen: 'app',
    };
    await store.upsert('equipo_fichajes', [fila]);
    await store.update('fichero_personas', `id=eq.${id}`, { intentos: 0, bloqueado_hasta: null, ultima_marca_at: fila.at }).catch(() => null);
    const marcas = [...hoy.map((f) => f.tipo), body.tipo];
    return { status: 200, body: { ok: true, hora: hora.slice(0, 5), tipo: body.tipo, nombre: p.nombre, lejos: cerca ? cerca.distancia > config.radio : false, ...estadoDelDia(marcas) } };
  }

  // Administradores: reiniciar PIN (la persona vuelve a registrarse) o ver la calibración de la cara.
  if (op === 'reiniciar' || op === 'calibracion') {
    if (!admin) return { status: 403, body: { error: 'Solo un administrador.' } };
    if (op === 'calibracion') {
      const rows = await store.select(`crm_system_status?select=detail&key=eq.${CALIBRACION_KEY}`).catch(() => []);
      return { status: 200, body: { ok: true, medidas: rows?.[0]?.detail?.medidas || [], umbral: config.umbralRostro } };
    }
    const id = String(body.personaId || '');
    if (!UUID.test(id)) return { status: 400, body: { error: 'Persona inválida.' } };
    await store.update('fichero_personas', `id=eq.${id}`, { activo: false, baja_at: new Date(now()).toISOString(), baja_por: caller.email });
    return { status: 200, body: { ok: true } };
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
