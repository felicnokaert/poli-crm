// Expresos en Logística (6/12, Felipe: «la info de los expresos tiene que estar a mano en Depósito, no solo en
// Entregas → Ajustes»). Lógica pura de Depósito → Stock → pestaña «Expresos» (src/Expresos.jsx). Una sola fuente:
// las tablas de Entregas (entregas_expresos = la lista, expreso_fichas = la ficha, entregas_pedidos = lo que salió).
// No hay columna de zona: la provincia o zona sale del texto de las direcciones y nombres de las sucursales.
import { possibleWhatsAppLink } from './prospect-model.mjs';
import { nameKey } from './contact-memory.mjs';

const plain = (text = '') => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Zonas que se reconocen en el texto (el orden importa: CABA antes que «Buenos Aires»).
const ZONAS = [
  ['CABA', /\b(caba|capital federal|ciudad autonoma|ciudad de buenos aires|c\.a\.b\.a)\b/],
  ['GBA', /\b(gba|gran buenos aires|conurbano|avellaneda|quilmes|lanus|lomas de zamora|la matanza|moron|san martin|tigre|pilar|berazategui|florencio varela|villa dominico|wilde|bernal|san isidro|vicente lopez|tres de febrero|merlo|moreno|ezeiza|esteban echeverria|almirante brown|escobar|castelar|haedo|ramos mejia|burzaco|gerli|sarandi|banfield|temperley|adrogue|ituzaingo|hurlingham|san justo|caseros|olivos|martinez|san fernando|virreyes|san miguel|jose c paz|malvinas argentinas|longchamps|glew)\b/],
  ['Buenos Aires', /\b(buenos aires|pba|mar del plata|bahia blanca|la plata|tandil|necochea|olavarria|azul|junin|pergamino|tres arroyos|zarate|campana|lujan|chivilcoy)\b/],
  ['Córdoba', /\bcordoba\b|\brio cuarto\b|\bvilla maria\b/],
  ['Santa Fe', /\bsanta fe\b|\brosario\b|\brafaela\b|\bvenado tuerto\b/],
  ['Entre Ríos', /\bentre rios\b|\bparana\b|\bconcordia\b|\bgualeguaychu\b/],
  ['Mendoza', /\bmendoza\b|\bsan rafael\b/],
  ['San Juan', /\bsan juan\b/],
  ['San Luis', /\bsan luis\b|\bvilla mercedes\b/],
  ['La Rioja', /\bla rioja\b/],
  ['Catamarca', /\bcatamarca\b/],
  ['Tucumán', /\btucuman\b/],
  ['Salta', /\bsalta\b/],
  ['Jujuy', /\bjujuy\b/],
  ['Santiago del Estero', /\bsantiago del estero\b/],
  ['Chaco', /\bchaco\b|\bresistencia\b/],
  ['Corrientes', /\bcorrientes\b/],
  ['Misiones', /\bmisiones\b|\bposadas\b|\bobera\b/],
  ['Formosa', /\bformosa\b/],
  ['La Pampa', /\bla pampa\b|\bsanta rosa\b/],
  ['Neuquén', /\bneuquen\b/],
  ['Río Negro', /\brio negro\b|\bbariloche\b|\bviedma\b|\bgeneral roca\b|\bcipolletti\b/],
  ['Chubut', /\bchubut\b|\bcomodoro\b|\btrelew\b|\bpuerto madryn\b/],
  ['Santa Cruz', /\bsanta cruz\b|\brio gallegos\b/],
  ['Tierra del Fuego', /\btierra del fuego\b|\bushuaia\b|\brio grande\b/],
];

/** Zonas (provincias, CABA o GBA) que se leen en un texto. */
export function zonasDeTexto(text = '') {
  const t = plain(text).replace(/[.,;()]/g, ' ');
  if (!t.trim()) return [];
  return ZONAS.filter(([, re]) => re.test(t)).map(([name]) => name);
}

/** Zonas de un expreso, leídas de sus sucursales (nombre y dirección) y de las notas. */
export function zonasDeFicha(ficha = null) {
  if (!ficha) return [];
  // De la dirección se mira lo que va después de la primera coma (localidad, provincia): «Av. Corrientes 1000, CABA»
  // no es Corrientes ni «Bv. San Juan 50, Córdoba» es San Juan.
  const lugar = (direccion = '') => { const partes = String(direccion || '').split(','); return partes.length > 1 ? partes.slice(1).join(',') : partes[0]; };
  const textos = [...(Array.isArray(ficha.sucursales) ? ficha.sucursales : []).flatMap((s) => [s?.nombre, lugar(s?.direccion)]), ficha.notas];
  return [...new Set(textos.flatMap((t) => zonasDeTexto(t)))];
}

/** Link tel: con solo los dígitos (y el + si lo tenía). Vacío si no parece un teléfono. */
export function telLink(phone = '') {
  const raw = String(phone || '').trim();
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 6) return '';
  return `tel:${raw.startsWith('+') ? '+' : ''}${digits}`;
}

/** WhatsApp solo si es celular argentino: +54 9 …, o 10 dígitos marcados como celular / WhatsApp. */
export function whatsappDe(phone = '') {
  const raw = String(phone || '');
  const direct = possibleWhatsAppLink(raw);
  if (direct) return direct;
  let digits = raw.replace(/\D/g, '').replace(/^00/, '');
  if (digits.startsWith('54')) digits = digits.slice(2);
  if (digits.startsWith('9')) digits = digits.slice(1);
  if (digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10 && /\b(cel|celular|movil|whats?app|wsp|wa)\b/.test(plain(raw))) return possibleWhatsAppLink(`549${digits}`);
  return '';
}

/** Link al mapa (Google Maps, búsqueda) con la dirección de la sucursal. */
export function mapaLink(direccion = '', expreso = '') {
  const d = String(direccion || '').trim();
  if (!d) return '';
  const q = /argentina/i.test(d) ? d : `${d}, Argentina`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([expreso, q].filter(Boolean).join(' '))}`;
}

/** Web con https:// (la ficha puede guardarla sin). */
export function webLink(web = '') {
  const w = String(web || '').trim();
  if (!w) return '';
  return /^https?:\/\//i.test(w) ? w : `https://${w}`;
}

const SALIO = new Set(['despachado', 'entregado']);
const dayIso = (date) => new Date(date).toISOString().slice(0, 10);

/**
 * Por expreso: cuántos pedidos salieron (despachados o entregados) en los últimos `dias` días y el último despacho.
 * pedidos = [{ expreso_id, estado, fecha_despacho }]. Devuelve Map expreso_id → { ultimos30, ultimo }.
 */
export function resumenDespachos(pedidos = [], { hoy = new Date(), dias = 30 } = {}) {
  const desde = dayIso(new Date(new Date(hoy).getTime() - dias * 86400000));
  const out = new Map();
  for (const p of pedidos || []) {
    if (!p?.expreso_id || !p.fecha_despacho || !SALIO.has(String(p.estado || ''))) continue;
    const fecha = String(p.fecha_despacho).slice(0, 10);
    const row = out.get(p.expreso_id) || { ultimos30: 0, ultimo: '' };
    if (fecha >= desde) row.ultimos30 += 1;
    if (fecha > row.ultimo) row.ultimo = fecha;
    out.set(p.expreso_id, row);
  }
  return out;
}

/** «12/11/2026» desde «2026-11-12». */
export function fechaCorta(iso = '') {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

const NO_ES_EXPRESO = new Set(['otro', 'retira el cliente']);

/** Une la lista de Entregas con su ficha y lo que salió. «Otro» y «Retira el cliente» no son expresos: se dejan afuera. */
export function armarExpresos(expresos = [], fichas = new Map(), despachos = new Map()) {
  return (expresos || [])
    .filter((e) => e?.id && !NO_ES_EXPRESO.has(plain(e.nombre).trim()))
    .map((e) => {
      const ficha = fichas.get(e.id) || null;
      const d = despachos.get(e.id) || { ultimos30: 0, ultimo: '' };
      return { ...e, ficha, zonas: zonasDeFicha(ficha), ultimos30: d.ultimos30, ultimo: d.ultimo, conDatos: tieneDatos(ficha) };
    });
}

export function tieneDatos(ficha = null) {
  if (!ficha) return false;
  return Boolean(ficha.telefono || ficha.contacto || ficha.mail || ficha.web || ficha.horario || ficha.notas || (ficha.sucursales || []).length);
}

/**
 * Zona de destino de un pedido (10/12, Felipe: «saber qué expreso se suele manejar a esa zona»). Manda la provincia
 * cuando es otra provincia o CABA; si no, la localidad («San Martín, Mendoza» es Mendoza, no GBA). Vacío si no se sabe.
 */
export function zonaDestino(localidad = '', provincia = '') {
  const zp = zonasDeTexto(provincia);
  const fuera = zp.find((z) => z !== 'Buenos Aires');
  if (fuera) return fuera;
  return zonasDeTexto(localidad)[0] || zp[0] || '';
}

const lindo = (t = '') => String(t || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/(^|[\s(.-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

/**
 * Por expreso, lo que salió: a qué zonas va (de más a menos) y a qué clientes, con su localidad.
 * pedidos = [{ expreso_id, estado, fecha_despacho, cliente, localidad, provincia }].
 * Devuelve Map expreso_id → { destinos: [{ zona, n }], clientes: [{ nombre, localidad, n, ultimo }] }.
 */
export function destinosPorExpreso(pedidos = []) {
  const out = new Map();
  for (const p of pedidos || []) {
    if (!p?.expreso_id || !SALIO.has(String(p.estado || ''))) continue;
    const row = out.get(p.expreso_id) || { zonas: new Map(), clientes: new Map() };
    const zona = zonaDestino(p.localidad, p.provincia);
    if (zona) row.zonas.set(zona, (row.zonas.get(zona) || 0) + 1);
    const nombre = String(p.cliente || '').trim();
    const key = nameKey(nombre);
    if (key) {
      const c = row.clientes.get(key) || { nombre, localidad: '', n: 0, ultimo: '' };
      c.n += 1;
      const fecha = String(p.fecha_despacho || '').slice(0, 10);
      if (fecha >= c.ultimo && p.localidad) c.localidad = lindo(p.localidad);
      if (fecha > c.ultimo) c.ultimo = fecha;
      row.clientes.set(key, c);
    }
    out.set(p.expreso_id, row);
  }
  const res = new Map();
  for (const [id, row] of out) {
    res.set(id, {
      destinos: [...row.zonas].map(([zona, n]) => ({ zona, n })).sort((a, b) => b.n - a.n || a.zona.localeCompare(b.zona)),
      clientes: [...row.clientes.values()].sort((a, b) => b.n - a.n || b.ultimo.localeCompare(a.ultimo) || a.nombre.localeCompare(b.nombre)),
    });
  }
  return res;
}

/** Localidad de cada cliente según lo último que se le mandó (con cualquier expreso): Map nameKey → localidad. */
export function localidadPorCliente(pedidos = []) {
  const out = new Map();
  const fechas = new Map();
  for (const p of pedidos || []) {
    const key = nameKey(p?.cliente || '');
    if (!key || !p.localidad) continue;
    const fecha = String(p.fecha_despacho || '').slice(0, 10);
    if (out.has(key) && fecha < fechas.get(key)) continue;
    out.set(key, lindo(p.localidad));
    fechas.set(key, fecha);
  }
  return out;
}

/** Suma a cada expreso sus destinos; a los de clientes, la localidad de cada cliente; a los de la empresa, a quién salió. */
export function conDestinos(lista = [], pedidos = []) {
  const porExpreso = destinosPorExpreso(pedidos);
  const locs = localidadPorCliente(pedidos);
  return lista.map((e) => {
    const id = e.expreso?.id || e.id;
    const d = id ? porExpreso.get(id) : null;
    const base = { ...e, destinos: d?.destinos || [] };
    if (e.grupo === 'clientes') base.clientes = (e.clientes || []).map((c) => ({ ...c, localidad: c.localidad || locs.get(nameKey(c.nombre)) || '' }));
    else base.clientesDespacho = d?.clientes || [];
    return base;
  });
}

const zonasDe = (e) => [...new Set([...(e.zonas || []), ...(e.destinos || []).map((d) => d.zona)])];

/** Zonas que aparecen en la lista (para el filtro), en el orden de ZONAS. Cuenta también a dónde salieron los pedidos. */
export function zonasDisponibles(lista = []) {
  const set = new Set(lista.flatMap(zonasDe));
  return ZONAS.map(([name]) => name).filter((name) => set.has(name));
}

/**
 * Filtra y ordena: texto (nombre, contacto, teléfono, sucursales, notas), zona, solo activos.
 * Orden: activos primero, después los que más salieron en 30 días, después por el orden de Entregas.
 */
export function filtrarExpresos(lista = [], { texto = '', zona = '', soloActivos = true } = {}) {
  const words = plain(texto).split(/\s+/).filter(Boolean);
  return lista
    .filter((e) => !soloActivos || e.activo !== false)
    .filter((e) => !zona || zonasDe(e).includes(zona))
    .filter((e) => {
      if (!words.length) return true;
      const f = e.ficha || {};
      const hay = plain([e.nombre, f.contacto, f.telefono, f.mail, f.web, f.horario, f.notas, ...(f.sucursales || []).flatMap((s) => [s.nombre, s.direccion, s.horario, s.telefono]), ...zonasDe(e), ...(e.clientesDespacho || []).flatMap((c) => [c.nombre, c.localidad])].join(' '));
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => (a.activo === false) - (b.activo === false) || b.ultimos30 - a.ultimos30 || (a.orden ?? 0) - (b.orden ?? 0) || String(a.nombre).localeCompare(String(b.nombre)));
}

/** ¿Puede editar la ficha? La base deja escribir a la oficina (todo el equipo menos expedicion@). */
export function puedeEditarExpresos({ role = '', email = '' } = {}) {
  if (String(email || '').trim().toLowerCase().startsWith('expedicion@')) return false;
  return role !== 'expedicion';
}


// ───────── Dos grupos (06/12, Felipe): expresos DE LA EMPRESA y expresos DE CLIENTES ─────────
// Empresa = entregas_expresos con es_empresa (sin la columna, todos). Clientes = los que figuran en la memoria de los
// clientes (contact_memory tipo expreso) más los dados de alta como «de clientes». Un expreso es UNO solo aunque lo
// usen veinte clientes: se une por nombre normalizado (sin acentos, mayúsculas, «Expreso», «Transporte», S.A./SRL).

const GENERICAS = new Set(['expreso', 'expresos', 'transporte', 'transportes', 'tte', 'trans']);

/** Clave de un expreso: «Expreso Brecia S.A.» = «BRECIA» = «Transportes Brecia». Vacía si no hay nombre. */
export function expresoNombreKey(nombre = '') {
  const base = String(nombre || '');
  const sinGenericas = base.split(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+/).filter((w) => w && !GENERICAS.has(plain(w))).join(' ');
  return nameKey(sinGenericas) || nameKey(base);
}

/** Nombre para mostrar de un grupo de variantes: la primera sin palabras genéricas («Brecia»), si no la más corta. */
export function nombreLindo(variantes = []) {
  const limpios = [...new Set((variantes || []).map((v) => String(v || '').trim()).filter(Boolean))];
  if (!limpios.length) return '';
  return limpios.find((v) => !v.split(/\s+/).some((w) => GENERICAS.has(plain(w)))) || [...limpios].sort((a, b) => a.length - b.length)[0];
}

/** ¿Es de la empresa? Sin la columna (migración sin aplicar) todos los de entregas_expresos lo son. */
export function esDeEmpresa(expreso = {}) {
  return expreso.es_empresa === undefined || expreso.es_empresa === null ? true : expreso.es_empresa === true;
}

// 6/12 (Felipe): «Retira el cliente» SÍ se ve en «Expresos de clientes» (es lo que más eligen); «Otro» no.
const esGenerico = (nombre) => plain(nombre).trim() === 'otro';

/** Expreso de entregas_expresos que corresponde a lo guardado en la memoria (por id; si no, por nombre normalizado). */
export function resolverExpreso(value = {}, expresos = []) {
  const lista = expresos || [];
  if (value?.expreso_id) { const porId = lista.find((e) => e.id === value.expreso_id); if (porId) return porId; }
  const key = expresoNombreKey(value?.nombre);
  if (!key) return null;
  const candidatos = lista.filter((e) => expresoNombreKey(e.nombre) === key);
  return candidatos.find((e) => e.activo !== false) || candidatos[0] || null;
}

/** Lo propio de ese cliente con ese expreso (lo único que se guarda del lado del cliente). */
export function particularDe(value = {}) {
  return { sucursal: String(value.sucursal || '').trim(), horario: String(value.horario || '').trim(), telefono: String(value.telefono || '').trim(), nota: String(value.nota || '').trim() };
}

export function tieneParticular(p = {}) {
  return Boolean(p.sucursal || p.horario || p.telefono || p.nota);
}

/**
 * Expreso + ficha + lo particular de un cliente, listo para mostrar: { nombre, ficha, particular, lineas }.
 * `lineas` = [{ etiqueta, valor, de: 'cliente'|'expreso' }]: primero lo del cliente, después lo general del expreso
 * (el horario o teléfono propio del cliente reemplaza al general).
 */
export function unirFichaYParticular(expreso = null, ficha = null, value = {}) {
  const particular = particularDe(value);
  const f = ficha || {};
  const lineas = [];
  if (particular.sucursal) lineas.push({ etiqueta: 'Sucursal', valor: particular.sucursal, de: 'cliente' });
  if (particular.horario) lineas.push({ etiqueta: 'Horario', valor: particular.horario, de: 'cliente' });
  if (particular.telefono) lineas.push({ etiqueta: 'Teléfono', valor: particular.telefono, de: 'cliente' });
  if (particular.nota) lineas.push({ etiqueta: 'Nota', valor: particular.nota, de: 'cliente' });
  if (f.contacto) lineas.push({ etiqueta: 'Contacto', valor: f.contacto, de: 'expreso' });
  if (f.telefono && !particular.telefono) lineas.push({ etiqueta: 'Teléfono', valor: f.telefono, de: 'expreso' });
  if (f.horario && !particular.horario) lineas.push({ etiqueta: 'Horario', valor: f.horario, de: 'expreso' });
  if (f.mail) lineas.push({ etiqueta: 'Mail', valor: f.mail, de: 'expreso' });
  if (f.web) lineas.push({ etiqueta: 'Web', valor: f.web, de: 'expreso' });
  const sucursales = Array.isArray(f.sucursales) ? f.sucursales : [];
  if (sucursales.length) lineas.push({ etiqueta: 'Sucursales del expreso', valor: sucursales.map((s) => [s.nombre, s.direccion].filter(Boolean).join(' · ')).filter(Boolean).join(' | '), de: 'expreso' });
  if (f.notas) lineas.push({ etiqueta: 'Notas del expreso', valor: f.notas, de: 'expreso' });
  return { nombre: expreso?.nombre || value?.nombre || '', ficha: ficha || null, particular, lineas };
}

/** Lista «de la empresa»: los de entregas_expresos con es_empresa (todos si falta la columna). */
export function armarExpresosEmpresa(expresos = [], fichas = new Map(), despachos = new Map()) {
  return armarExpresos((expresos || []).filter(esDeEmpresa), fichas, despachos).map((e) => ({ ...e, grupo: 'empresa' }));
}

/**
 * Lista «de clientes»: UN registro por expreso. Junta las filas de la memoria (contact_memory, tipo expreso, clientes)
 * por expreso_id o por nombre normalizado, con su ficha (si está en entregas_expresos) y la lista de clientes con lo
 * particular de cada uno. Suma los dados de alta como «de clientes» aunque todavía nadie los use.
 * memoria = [{ entity_key, entity_name, value, uses, last_used }].
 */
export function armarExpresosClientes({ expresos = [], fichas = new Map(), memoria = [] } = {}) {
  const grupos = new Map();
  const grupo = (key, nombre, row) => {
    if (!grupos.has(key)) grupos.set(key, { key, variantes: [], expreso: row || null, clientes: new Map() });
    const g = grupos.get(key);
    if (nombre) g.variantes.push(nombre);
    if (row && !g.expreso) g.expreso = row;
    return g;
  };
  for (const row of memoria || []) {
    const v = row?.value || {};
    if (esGenerico(v.nombre)) continue;
    const match = resolverExpreso(v, expresos);
    if (match && esGenerico(match.nombre)) continue;
    const key = expresoNombreKey(match?.nombre || v.nombre);
    if (!key) continue;
    const g = grupo(key, v.nombre || match?.nombre, match);
    const cliente = g.clientes.get(row.entity_key) || { entity_key: row.entity_key, nombre: row.entity_name || row.entity_key, usos: 0, ultimo: '', particular: particularDe({}) };
    cliente.usos += Number(row.uses) || 0;
    if (String(row.last_used || '') > cliente.ultimo) cliente.ultimo = String(row.last_used || '');
    const p = particularDe(v);
    if (tieneParticular(p)) cliente.particular = { sucursal: cliente.particular.sucursal || p.sucursal, horario: cliente.particular.horario || p.horario, telefono: cliente.particular.telefono || p.telefono, nota: cliente.particular.nota || p.nota };
    g.clientes.set(row.entity_key, cliente);
  }
  for (const e of expresos || []) {
    if (esGenerico(e.nombre) || e.es_empresa !== false) continue;
    const key = expresoNombreKey(e.nombre);
    if (key) grupo(key, e.nombre, e);
  }
  return [...grupos.values()].map((g) => {
    const ficha = g.expreso ? fichas.get(g.expreso.id) || null : null;
    const clientes = [...g.clientes.values()].sort((a, b) => b.usos - a.usos || b.ultimo.localeCompare(a.ultimo) || String(a.nombre).localeCompare(String(b.nombre)));
    return {
      id: g.expreso?.id || `mem:${g.key}`,
      key: g.key,
      nombre: g.expreso?.nombre || nombreLindo(g.variantes),
      variantes: [...new Set(g.variantes)],
      expreso: g.expreso,
      virtual: !g.expreso,
      activo: g.expreso ? g.expreso.activo !== false : true,
      tracking_url: g.expreso?.tracking_url || '',
      ficha,
      zonas: zonasDeFicha(ficha),
      conDatos: tieneDatos(ficha),
      tambienEmpresa: Boolean(g.expreso && esDeEmpresa(g.expreso)),
      grupo: 'clientes',
      clientes,
    };
  }).sort((a, b) => b.clientes.length - a.clientes.length || String(a.nombre).localeCompare(String(b.nombre)));
}

/** Búsqueda y zona sobre la lista de clientes (el texto mira también a los clientes y su info particular). */
export function filtrarExpresosClientes(lista = [], { texto = '', zona = '' } = {}) {
  const words = plain(texto).split(/\s+/).filter(Boolean);
  return lista.filter((e) => !zona || zonasDe(e).includes(zona)).filter((e) => {
    if (!words.length) return true;
    const f = e.ficha || {};
    const hay = plain([e.nombre, ...(e.variantes || []), f.contacto, f.telefono, f.horario, f.notas, ...(f.sucursales || []).flatMap((s) => [s.nombre, s.direccion]), ...zonasDe(e), ...e.clientes.flatMap((c) => [c.nombre, c.localidad, c.particular.sucursal, c.particular.nota])].join(' '));
    return words.every((w) => hay.includes(w));
  });
}
