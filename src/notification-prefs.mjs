import { avisoMinimo } from './stock-minimo.mjs';
import { cleanSounds } from './notify-sound.mjs';
// Qué avisos recibe cada uno (30/11, Felipe: «que cada uno elija QUÉ quiere recibir; lo personal es de cada uno y lo
// compartido es de todos, pero a Brenda le interesan SUS pedidos de Entregas, no los de otro»). Se guarda en el espacio
// de cada persona (data.notificationPrefs = { off: [grupos], entregas: 'mios' | 'todos' }).
export const NOTIFY_GROUPS = [
  ['Tareas', 'Mis tareas vencidas o de hoy'],
  ['Entregas', 'Novedades de Entregas (estado, guía, remito firmado, comentarios)'],
  ['Reclamos', 'Reclamos y quejas de Mercado Libre (pedidos con problemas)'],
  ['Mercado Libre', 'Preguntas nuevas de Mercado Libre sin responder'],
  ['Mostrador', 'Pedidos de Mostrador para revisar en el depósito'],
  ['Stock mínimo', 'Tambores y máquinas/repuestos por debajo del stock mínimo'],
  ['Reponer Full', 'Publicaciones de Mercado Libre en Full que hay que reponer (bajo el mínimo o menos de 15 días)'],
  ['Alertas', 'Alertas de Mercado Libre, Shopify (también pedidos despachados, retirados o cancelados) y del sistema'],
  ['Avisos del equipo', 'Lo que el equipo avisa desde la app'],
  ['Clientes', 'Clientes de mi cartera sin mail'],
];

// 5/12: `sounds` = sonido y vibración por tipo de aviso (src/notify-sound.mjs). entregasDefault: expedición arranca
// con «todos los pedidos» (le interesa cada remito que se carga, no solo los suyos).
export function cleanPrefs(prefs = {}, { entregasDefault = 'mios' } = {}) {
  const groups = new Set(NOTIFY_GROUPS.map(([key]) => key));
  const entregas = prefs?.entregas === 'todos' || prefs?.entregas === 'mios' ? prefs.entregas : entregasDefault === 'todos' ? 'todos' : 'mios';
  return {
    off: [...new Set((Array.isArray(prefs?.off) ? prefs.off : []).filter((key) => groups.has(key)))],
    entregas,
    sounds: cleanSounds(prefs?.sounds),
  };
}

export function applyPrefs(items = [], prefs = {}) {
  const off = new Set(cleanPrefs(prefs).off);
  return items.filter((item) => !off.has(item.group));
}

const STATE_TEXT = { cargado: 'se cargó', impreso: 'se imprimió el remito', despachado: 'salió (despachado)', entregado: 'se entregó', bloqueado: 'quedó bloqueado', incidencia: 'tiene una incidencia', cancelado: 'se canceló' };
const FILE_TEXT = { guia: 'subieron la guía', remito_firmado: 'subieron el remito firmado', remito: 'subieron el remito', comprobante: 'subieron el comprobante' };

// Novedades de Entregas: de MIS pedidos o de todos, sin lo que hice yo mismo. 30/11 (Felipe): «mío» = el que cargué
// yo (created_by) o el que figura a mi nombre como vendedor.
// events = [{ id, tipo, a_estado, datos, created_at, user_email, operador, pedido: { codigo, cliente, vendedor_email } }]
export function entregasNews(events = [], { email = '', userId = '', scope = 'mios' } = {}) {
  const me = String(email || '').toLowerCase();
  const items = [];
  for (const event of events) {
    const pedido = event?.pedido;
    if (!pedido) continue;
    const mine = (userId && pedido.created_by === userId) || (me && String(pedido.vendedor_email || '').toLowerCase() === me);
    if (scope !== 'todos' && !mine) continue;
    if (me && String(event.user_email || '').toLowerCase() === me && !event.operador) continue;
    let what = '';
    if (event.tipo === 'estado') what = STATE_TEXT[event.a_estado] || (event.a_estado ? `pasó a ${event.a_estado}` : '');
    else if (event.tipo === 'archivo' && event.datos?.accion !== 'borro') what = FILE_TEXT[event.datos?.tipo] || 'subieron un archivo';
    else if (event.tipo === 'comentario') what = 'tiene un comentario nuevo';
    if (!what) continue;
    const who = event.operador || String(event.user_email || '').split('@')[0];
    items.push({
      id: `entrega:${event.id}`, kind: ['bloqueado', 'incidencia'].includes(event.a_estado) || event.tipo === 'comentario' ? 'action' : 'info',
      group: 'Entregas', view: 'entregas',
      title: `${pedido.codigo ? `#${pedido.codigo} ` : ''}${pedido.cliente || 'Pedido'}: ${what}`,
      detail: who ? `por ${who}` : '', at: String(event.created_at || '').slice(0, 10), weight: event.a_estado === 'incidencia' || event.a_estado === 'bloqueado' ? 2 : 0,
      // 5/12: un remito recién cargado puede sonar (expedición).
      ...(event.tipo === 'estado' && event.a_estado === 'cargado' ? { sound: 'remito' } : {}),
    });
  }
  return items;
}

// 02/12 (Felipe vía orquestador): cada caso nuevo de «Pedidos con problemas» (reclamo de ML, queja detectada en los mensajes
// o cargado a mano) avisa a quien ve Etiquetas → Reclamos (Brenda, Gerencia, administradores y Diego). Expedición nunca
// (eso lo decide App.jsx con el permiso). rows = ml_reclamos sin revisar de los últimos días.
const ORIGEN = { mensaje: 'Queja por mensaje', manual: 'Cargado a mano' };
// 6/12: quien ve Mercado Libre abre Mercado Libre → Reclamos; el Jefe de depósito, Etiquetas → Reclamos.
export function reclamosNews(rows = [], { enMercadoLibre = false } = {}) {
  return rows.filter((r) => r && r.claim_id && (r.estado || 'nuevo') === 'nuevo').map((r) => {
    const linea = Array.isArray(r.lineas) ? r.lineas[0] : null;
    const producto = linea ? `${linea.qty ? `${linea.qty} × ` : ''}${linea.sku || linea.titulo || ''}` : '';
    return {
      id: `reclamo:${r.claim_id}`,
      kind: r.categoria === 'preparacion' ? 'action' : 'info',
      group: 'Reclamos', ...(enMercadoLibre ? { view: 'mercadolibre', mlTab: 'reclamos' } : { view: 'etiquetas', etqTab: 'reclamos' }),
      title: `${ORIGEN[r.tipo] || 'Reclamo'} · ${r.cuenta || ''}: ${r.motivo_cliente || 'sin motivo'}`,
      detail: [producto, r.preparo ? `preparó ${r.preparo}` : 'sin escaneo'].filter(Boolean).join(' · '),
      at: String(r.fecha || '').slice(0, 10),
      weight: r.categoria === 'preparacion' ? 2 : 0,
    };
  });
}

// 02/12 (Felipe): stock mínimo de TODOS los productos activos (Gerencia, administradores y Diego): UN aviso agrupado
// con la lista, no uno por producto (stock-minimo.mjs). Abre Stock → Productos con el filtro «Bajo el mínimo».
export function stockMinimoNews(filas = [], hoy = new Date().toISOString().slice(0, 10)) {
  return avisoMinimo(filas, hoy);
}

// 02/12 (Felipe): cambios de pedidos de Shopify (despachado, retirado, entregado, cancelado) en la campanita, grupo
// Alertas. events = detail.events de crm_system_status «shopify-order-events» (lib/shopify-orders.mjs). Últimos 3 días.
const ORDER_TEXT = { despachado: 'se despachó', retirado: 'lo retiraron', entregado: 'se entregó', cancelado: 'se canceló' };
export function shopifyOrderNews(events = [], now = Date.now()) {
  const since = now - 3 * 86400000;
  return events.filter((event) => event && ORDER_TEXT[event.kind] && Date.parse(event.at) >= since).map((event) => ({
    id: `shopify-pedido:${event.id}`,
    kind: 'info', group: 'Alertas', view: 'shopify', shopifyTab: 'operacion',
    title: `Shopify ${event.name || 'pedido'}: ${ORDER_TEXT[event.kind]}`,
    detail: event.delivery === 'PICK_UP' ? 'retiro' : event.delivery === 'SHIPPING' ? 'envío' : '',
    at: String(event.at || '').slice(0, 10), weight: event.kind === 'cancelado' ? 1 : 0,
  }));
}

// 5/12 (Felipe: «Braian cuando recibe un pedido de Mostrador»): pedidos de Mostrador esperando respuesta del depósito.
// rows = mostrador_pedidos en estado pendiente (los que la persona puede leer: la base decide). Abre Entregas, donde
// el depósito responde «Todo ok» o «Faltantes».
export function mostradorNews(rows = []) {
  return (rows || []).filter((row) => row && row.id && (row.estado || 'pendiente') === 'pendiente').map((row) => {
    const lineas = Array.isArray(row.lineas) ? row.lineas : [];
    return {
      id: `mostrador:${row.id}`,
      kind: 'action', group: 'Mostrador', view: 'entregas', sound: 'mostrador',
      title: `Pedido de Mostrador${row.numero ? ` #${row.numero}` : ''}: ${row.cliente || 'cliente'}`,
      detail: [lineas.length ? `${lineas.length} producto${lineas.length === 1 ? '' : 's'}` : '', row.vendedor_nombre ? `lo pidió ${row.vendedor_nombre}` : '', row.deposito || ''].filter(Boolean).join(' · '),
      at: String(row.created_at || '').slice(0, 10), weight: 2,
    };
  });
}
