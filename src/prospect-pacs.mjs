// Método PACS en las Campañas de prospección (12/12, Felipe: «investigá lo que hace esa empresa y lo implementamos»).
// PACS = Prospección anichada (ya estaba: la campaña es un segmento), Autoridad, Comunicación y Seguimiento sistematizado.
// Acá viven A, C y S: el kit de autoridad por campaña (problema del rubro, caso real, ficha técnica, prueba con números
// propios, a quién hablarle) y la secuencia de 5 toques en 3 semanas, cada uno con algo nuevo.
// Regla: nada inventado. El caso lo escribe una persona; la «prueba» sale de Empresas (clientes de esos rubros con compras)
// o de un número que se carga a mano. Nada se envía solo. Puro y testeado (test/prospect-pacs.test.mjs).

const plain = (text = '') => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const dayOf = (iso = '') => String(iso || '').slice(0, 10);
export const daysBetween = (from, to) => Math.round((Date.parse(`${dayOf(to)}T12:00:00Z`) - Date.parse(`${dayOf(from)}T12:00:00Z`)) / 86400000);

// Los 5 toques: día (desde el primer contacto), qué lleva y por dónde.
export const TOUCHES = [
  { n: 1, day: 0, key: 'apertura', label: 'Pregunta por su problema', channel: 'WhatsApp o mail' },
  { n: 2, day: 3, key: 'caso', label: 'Caso real o prueba', channel: 'WhatsApp' },
  { n: 3, day: 7, key: 'ficha', label: 'Ficha técnica y a quién hablarle', channel: 'WhatsApp o mail' },
  { n: 4, day: 12, key: 'llamada', label: 'Llamada', channel: 'Teléfono' },
  { n: 5, day: 18, key: 'cierre', label: 'Cierre amable', channel: 'WhatsApp' },
];
export const CLOSE_AFTER_LAST_DAYS = 4; // después del 5.º toque, 4 días más y se cierra como «No respondió»
export const MIN_PROOF = 3; // con menos de 3 clientes la «prueba» no se usa (suena chica y puede identificar a alguien)

export const DECISORS = ['Dueño', 'Encargado de compras', 'Jefe de planta o producción', 'Jefe de taller', 'Responsable técnico'];

// Pregunta de partida por familia: habla del trabajo del cliente, no de nosotros. Son preguntas, no afirmaciones.
const PROBLEMS = {
  Penosil: { problema: '¿cómo rotan hoy las espumas y selladores que tienen, y les falta alguna marca que les pidan?', decisor: 'Dueño', linea: 'espumas, selladores o adhesivos' },
  Carrozados: { problema: '¿cómo les va con la resina y la fibra que usan hoy: les llega a tiempo y rinde lo que esperan?', decisor: 'Jefe de planta o producción', linea: 'resina, fibra o poliuretano para carrocerías' },
  'Carrozados Imperpur': { problema: '¿cómo mantienen hoy la mercadería fría en el reparto: tienen caja térmica o están pensando en una?', decisor: 'Dueño', linea: 'una caja térmica para el vehículo' },
  Planchas: { problema: '¿qué espesor y densidad de aislación usan hoy en sus paneles o cámaras, y cómo les llega el material?', decisor: 'Jefe de planta o producción', linea: 'planchas o sistemas de poliuretano' },
  Resinplast: { problema: '¿con qué resina y refuerzo trabajan hoy, y cómo les va con el curado y el acabado?', decisor: 'Jefe de taller', linea: 'resinas, gelcoat o fibra de vidrio' },
  PURMAC: { problema: '¿con qué máquina proyectan hoy y qué les gustaría mejorar: rendimiento, mantenimiento o repuestos?', decisor: 'Dueño', linea: 'máquinas, repuestos o sistemas de poliuretano' },
  Poliurea: { problema: '¿con qué sistema y equipo aplican hoy, y qué les piden más los clientes de sus obras?', decisor: 'Dueño', linea: 'poliurea o equipos de proyección' },
  Poliuretano: { problema: '¿compran hoy el poliol y el isocianato por separado o la espuma hecha, y cuánto les cuesta tener stock?', decisor: 'Jefe de planta o producción', linea: 'sistemas de poliuretano' },
  Adheplast: { problema: '¿qué pegamento usan hoy para el encolado y cómo les va con el tiempo de secado?', decisor: 'Jefe de taller', linea: 'adhesivo para madera' },
  Química: { problema: '¿cómo calientan o mueven hoy los tambores e IBC cuando el producto se pone espeso?', decisor: 'Jefe de planta o producción', linea: 'mantas calefactoras, válvulas o agitadores' },
};

export function authorityDefaults(family = '') {
  const known = PROBLEMS[family];
  return {
    problema: known?.problema || '¿qué usan hoy y qué les gustaría mejorar?',
    decisor: known?.decisor || 'Dueño',
    linea: known?.linea || (family ? `productos de ${family}` : 'nuestros productos'),
    caso: '',
    ficha: '',
    fichaUrl: '',
    contenidoUrl: '',
    pruebaManual: '',
  };
}

export function authorityOf(campaign = {}) {
  return { ...authorityDefaults(campaign.family), ...(campaign.authority || {}) };
}

// «Prueba» automática: clientes de Empresas de esos rubros o esa familia que YA compraron (no los prospectos recién pasados).
const bought = (client = {}) => Boolean(client.lastPurchase || client.contabilium?.ultimaCompra || (Array.isArray(client.items) && client.items.length) || plain(client.stage) === 'posventa');
export function proofCount(campaign = {}, clients = []) {
  const rubros = (campaign.rubros || []).map(plain).filter(Boolean);
  const family = plain(campaign.family);
  let count = 0;
  for (const client of clients || []) {
    if (!client || client.deleted || client.virtual || !bought(client)) continue;
    const industry = plain(client.industry || client.rubro);
    const byRubro = industry && rubros.some((rubro) => industry.includes(rubro) || rubro.includes(industry));
    const byFamily = family && plain(client.family) === family && plain(client.sourceType) !== 'prospeccion';
    if (byRubro || byFamily) count += 1;
  }
  return count;
}

// El número que se usa en los mensajes: el cargado a mano manda; si no, el automático si llega al mínimo.
export function proofFor(campaign = {}, clients = []) {
  const manual = Number(String(authorityOf(campaign).pruebaManual || '').replace(/\D/g, '')) || 0;
  if (manual >= MIN_PROOF) return { count: manual, source: 'manual' };
  const auto = proofCount(campaign, clients);
  return auto >= MIN_PROOF ? { count: auto, source: 'auto' } : { count: 0, source: auto ? 'pocos' : 'ninguno', auto };
}

// Textos de fábrica de los toques 2 a 5. Huecos: {empresa} {rubro} {nombre} {problema} {caso} {ficha} {fichaUrl} {prueba} {linea} {decisor}.
export function defaultTouchTexts({ caso = '', ficha = '', proof = 0 } = {}) {
  const caseText = caso
    ? 'Hola, ¿cómo va? Te cuento un caso parecido al de ustedes: {caso}. ¿Les pasa algo así? Si te sirve, te cuento cómo lo resolvimos. {nombre}, Grupo Poliplast.'
    : proof
      ? 'Hola, ¿cómo va? Para que nos ubiques: hoy trabajamos con {prueba} empresas de {rubro} en el país. ¿Les sirve que te cuente qué usan y cómo les va? {nombre}, Grupo Poliplast.'
      : 'Hola, ¿pudiste ver mi mensaje? Te lo resumo en una pregunta: {problema} Con eso te digo en dos líneas si te podemos servir. {nombre}, Grupo Poliplast.';
  const fichaText = ficha
    ? 'Te dejo la ficha técnica de {ficha} por si les sirve para comparar con lo que usan: {fichaUrl} ¿Con quién del equipo conviene que lo vea? Así no te molesto a vos.'
    : '¿Con quién de su equipo conviene que hable de {linea}? Así le paso la información directo y no te molesto a vos.';
  return {
    caso: caseText,
    ficha: fichaText,
    llamada: 'Preguntar por: {decisor}.\n«Hola, soy {nombre} de Grupo Poliplast. Les escribí por WhatsApp estos días. Te hago una sola pregunta: {problema}»\nSi hay interés: proponer una reunión corta (15 minutos) o mandar presupuesto.',
    cierre: 'Hola, no te escribo más para no molestarte. Si en algún momento necesitan {linea}, me encontrás acá. ¡Éxitos con todo! {nombre}, Grupo Poliplast.',
  };
}

export function touchTemplates(campaign = {}, clients = []) {
  const auth = authorityOf(campaign);
  const proof = proofFor(campaign, clients).count;
  const base = defaultTouchTexts({ caso: auth.caso.trim(), ficha: auth.ficha.trim(), proof });
  const custom = campaign.touches || {};
  const out = {};
  for (const key of Object.keys(base)) out[key] = String(custom[key] || '').trim() ? custom[key] : base[key];
  return out;
}

// Completa los huecos de autoridad; los de empresa/rubro/nombre los completa fillTemplate de prospect-campaigns.
export function fillAuthority(text = '', campaign = {}, clients = []) {
  const auth = authorityOf(campaign);
  const proof = proofFor(campaign, clients).count;
  const problema = String(auth.problema || '').trim();
  return String(text || '')
    .replace(/\{problema\}/gi, problema ? problema.charAt(0).toLocaleUpperCase('es-AR') + problema.slice(1) : '')
    .replace(/\{caso\}/gi, String(auth.caso || '').trim().replace(/[.\s]+$/, ''))
    .replace(/\{ficha\}/gi, String(auth.ficha || '').trim())
    .replace(/\{fichaUrl\}/gi, String(auth.fichaUrl || '').trim())
    .replace(/\{prueba\}/gi, proof ? String(proof) : 'varias')
    .replace(/\{linea\}/gi, String(auth.linea || '').trim())
    .replace(/\{decisor\}/gi, String(auth.decisor || '').trim().toLocaleLowerCase('es-AR'))
    .replace(/[ \t]{2,}/g, ' ');
}

const contactsOf = (prospect = {}) => (prospect.history || []).filter((entry) => entry.state === 'Contactado');

// Qué toque le toca hoy a un prospecto (o null). Devuelve { touch, kind: 'touch' | 'close' } .
export function nextTouch(prospect = {}, today) {
  const done = contactsOf(prospect);
  const count = done.length;
  if (!count) return prospect.state === 'No contactado' ? { touch: TOUCHES[0], kind: 'touch' } : null;
  if (prospect.state !== 'Contactado') return null; // ya respondió o se cerró
  const first = done[0].at;
  const last = done.at(-1).at;
  if (count >= TOUCHES.length) return daysBetween(last, today) >= CLOSE_AFTER_LAST_DAYS ? { touch: null, kind: 'close' } : null;
  const touch = TOUCHES[count];
  // Mínimo 2 días entre un toque y el otro, aunque se haya atrasado el anterior.
  if (daysBetween(first, today) >= touch.day && daysBetween(last, today) >= 2) return { touch, kind: 'touch' };
  return null;
}

// En qué toque respondió (para saber qué toque funciona). 0 = no respondió.
export function answeredAtTouch(prospect = {}, answered = false) {
  if (!answered) return 0;
  return Math.max(1, Math.min(TOUCHES.length, contactsOf(prospect).length));
}

// Antes de escribir: mirar su web o redes (Regrow lo llama «calentar» el contacto). Links que ya tenemos o una búsqueda.
export function warmUpLinks(prospect = {}) {
  const links = [];
  const add = (label, url) => { const value = String(url || '').trim(); if (value) links.push({ label, url: /^https?:\/\//i.test(value) ? value : `https://${value.replace(/^@/, 'instagram.com/')}` }); };
  add('Web', prospect.website);
  add('Instagram', prospect.instagram);
  add('Facebook', prospect.facebook);
  if (!links.length) {
    const q = encodeURIComponent([prospect.company, prospect.city].filter(Boolean).join(' '));
    if (q) links.push({ label: 'Buscar en Google', url: `https://www.google.com/search?q=${q}` });
  }
  return links;
}
