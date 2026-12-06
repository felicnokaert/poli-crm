// "Contame todo de <cliente>" (22/10, Felipe: "le puse contame todo de lavopa y no me dio nada"): junta en
// una sola respuesta la ficha de la cartera (contacto, teléfono, CUIT, etapa, producto, última compra,
// próxima acción, notas). Las compras de Contabilium, tareas, ventas, historial y prospectos se suman con
// los otros bloques del asistente. Sin IA ni costo.
import { plain } from './knowledge-search.mjs';

const ASK = /\b(contame|conta|decime|hablame|todo (de|sobre|lo de)|info\w*|datos|ficha|resumen|quien es|que sabemos|que sabes|que hay de|novedades|el cliente|la empresa)\b/;
const FILLER = new Set(['contame', 'conta', 'decime', 'todo', 'toda', 'sobre', 'info', 'informacion', 'datos', 'dato', 'ficha', 'resumen', 'quien', 'que', 'sabemos', 'sabes', 'hablame', 'hay', 'del', 'los', 'las', 'cliente', 'empresa', 'novedades', 'con', 'para', 'por', 'una', 'uno', 'sus', 'mas', 'tenemos', 'tiene', 'lo', 'pasame', 'dame', 'armame', 'cual', 'cuanto', 'cuando', 'ofrezco', 'ofrecer', 'ofrecerle', 'ofrecele', 'mensaje', 'llamar', 'telefono', 'celular', 'mail', 'correo', 'cuit', 'contacto', 'direccion', 'reactivar', 'recordame', 'manana', 'hoy', 'puedo', 'vendo', 'debe', 'nos']);

// "quien es la competencia en espuma" no es una ficha de cliente.
export const asksClient = (query) => ASK.test(plain(query)) && !/\b(competencia|competidor\w*|rivales?)\b/.test(plain(query));

export function clientWords(query) {
  return [...new Set(plain(query).split(/[^a-z0-9]+/).filter((word) => word.length > 2 && !FILLER.has(word)))].slice(0, 4);
}

// 06/12 (pulido de Poli): pedidos sobre UN cliente que no dicen «contame» («qué le ofrezco a Lavopa», «pasame el teléfono de
// Lavopa», «armame un mensaje para Lavopa»): con estas palabras alcanza con que las palabras que SÍ están en el nombre de
// un cliente lo identifiquen (las demás son el pedido).
const ACTION = /\b(ofrezco|ofrecer\w*|ofrecele|vendo|mensaje|llam\w*|telefono|celular|whatsapp|mail|correo|cuit|contacto|direccion|domicilio|reactiv\w*|visit\w*|recordame|seguimiento|debe|adeuda)\b/;
export const asksClientAction = (query) => ACTION.test(plain(query));

// Clientes cuyo nombre (o contacto) tiene todas las palabras buscadas.
export function findClients(clients = [], query, { max = 3 } = {}) {
  const words = clientWords(query);
  if (!words.length) return [];
  const alive = clients.filter((client) => client && !client.deleted && !client.deletedAt);
  const nameOf = (client) => plain(`${client.company || ''} ${client.contact || ''}`);
  const all = alive.filter((client) => words.every((word) => nameOf(client).includes(word)));
  if (all.length || !asksClientAction(query)) return all.slice(0, max);
  // Palabras del pedido que aparecen como palabra entera (4+ letras) en el nombre de algún cliente.
  const wordsOf = (client) => nameOf(client).split(/[^a-z0-9]+/);
  const named = words.filter((word) => word.length >= 4 && alive.some((client) => wordsOf(client).includes(word)));
  if (!named.length) return [];
  return alive.filter((client) => named.every((word) => wordsOf(client).includes(word))).slice(0, max);
}
// Si la pregunta nombra un cliente de la cartera (con "contame", "datos"… o solo el nombre), su ficha.
export function clientCards(clients = [], query) {
  const found = findClients(clients, query);
  if (!found.length) return [];
  // Solo el nombre ("lavopa") también vale, siempre que no sea una pregunta de producto.
  if (!asksClient(query) && !asksClientAction(query) && clientWords(query).length > 2) return [];
  return found.map((client) => ({
    id: client.id || client.company,
    name: client.company,
    cuit: String(client.cuit || '').replace(/\D/g, '') || null,
    lines: [
      [client.contact && `Contacto: ${client.contact}`, client.phone && `Tel: ${client.phone}`, client.email && `Mail: ${client.email}`].filter(Boolean).join(' · '),
      [client.cuit && `CUIT: ${client.cuit}`, [client.city, client.province].filter(Boolean).join(', '), client.type, client.rubro].filter(Boolean).join(' · '),
      [client.stage && `Etapa: ${client.stage}`, client.mainProduct && `Producto principal: ${client.mainProduct}`, client.family && `Familia: ${client.family}`, client.lastPurchase && `Última compra anotada en la ficha (dato cargado a mano, puede estar viejo; la fecha real sale de los comprobantes de Contabilium): ${client.lastPurchase}`, client.lastQuotedAt && `Última cotización: ${String(client.lastQuotedAt).slice(0, 10).split('-').reverse().join('/')}`].filter(Boolean).join(' · '),
      client.nextAction && `Próxima acción: ${client.nextAction}${client.nextDate ? ` (${client.nextDate})` : ''}`,
      client.notes && `Notas: ${String(client.notes).slice(0, 400)}`,
    ].filter(Boolean),
  }));
}

// Palabras para buscar sus comprobantes en Contabilium: el nombre del cliente encontrado.
export function clientPurchaseWords(cards = []) {
  if (!cards.length) return [];
  return clientWords(cards[0].name).slice(0, 3);
}

export function clientContext(cards = []) {
  return cards.map((card) => [`Ficha del cliente ${card.name} (cartera de la app):`, ...card.lines.map((line) => `- ${line}`)].join('\n')).join('\n');
}

// ---- «Qué le ofrezco a X» (06/12) ----
const OFFER = /\b(que (le|les) (ofrezco|ofrecemos|puedo ofrecer|vendo|vendemos|podemos vender|conviene ofrecer)|ofrecer(le|les)? a|que mas le (vendo|ofrezco)|venta cruzada|que (le|les) falta (comprar)?)\b/;
export const asksOffer = (query) => OFFER.test(plain(query));

/** Lo que compra el cliente (renglones de Contabilium, 12 meses) y lo que se suele comprar junto con eso, para ofrecerle. */
export function offerContext(name = '', history = null, together = []) {
  if (!history) return '';
  const money = (value) => `US$ ${Math.round(Number(value) || 0).toLocaleString('es-AR')}`;
  const lines = [`QUÉ COMPRA ${name || 'el cliente'} (renglones de Contabilium; para armar qué ofrecerle):`];
  if (!history.found || !history.products?.length) lines.push('- No hay renglones de productos de este cliente en lo copiado de Contabilium: decilo y proponé preguntarle qué usa hoy.');
  else {
    lines.push(`- ${history.purchases12} compra${history.purchases12 === 1 ? '' : 's'} en 12 meses por ${money(history.usd12)} sin IVA${history.lastPurchase ? `; la última el ${String(history.lastPurchase).slice(0, 10).split('-').reverse().join('/')}` : ''}.`);
    lines.push(...history.products.slice(0, 6).map((product) => `- Compra: ${product.name || product.code} (${product.code}) · ${product.times} vez/veces, última ${String(product.last || '').slice(0, 10).split('-').reverse().join('/')}`));
  }
  if (together?.length) lines.push('Lo que otros clientes compran junto con eso y este NO compra (candidatos para ofrecer):', ...together.slice(0, 5).map((item) => `- ${item.name || item.code} (${item.code})${item.times ? ` · ${item.times} veces` : ''}`));
  lines.push('Para ofrecer: primero lo que le falta de lo que se compra junto, después reponer lo que compra seguido si ya le toca. Sin precios inventados (el precio sale del Presupuestos).');
  return lines.join('\n');
}
