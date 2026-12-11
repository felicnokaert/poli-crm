// Dónde está cada dato en la app (6/12, Felipe: «pulí el asistente»). Poli no tiene en vivo los cheques, la caja, el stock
// del depósito, las etiquetas, las ventas de cada vendedor ni los saldos de toda la cartera: cuando le preguntan eso, en vez
// de inventar o decir «no sé», tiene que decirlo en una línea y mandar a la pantalla exacta (nombre del menú tal cual).
// Cada tema lleva el módulo que lo ve: el servidor (lib/assistant-scope.mjs) saca los que la persona no tiene, así a un
// comercial no se le ofrece Cobros ni a Expedición los saldos. test/assistant-where.test.mjs controla que cada camino
// exista en el menú (AppSidebar) y en src/screen-help.mjs.
import { plain } from './knowledge-search.mjs';

const ML = /\b(mercado ?libre|ml|publicaci\w*)\b/;

// path: «Menú → Grupo → Pantalla → pestaña X» (la pestaña tiene que existir en SCREEN_HELP). module: string, lista (alcanza
// con uno) o «módulo.pestaña». Sin module: lo puede ver cualquiera.
export const WHERE_TOPICS = [
  { id: 'mis-ventas', label: 'Lo que vendiste', match: /\b(cuanto (vendi|vendimos|vendio|llevo vendido|facture|facturamos)|mis ventas|lo que (vendi|facture))\b/, not: ML, path: 'Menú → Vender → Ventas → pestaña Mis ventas', module: 'sales', what: 'las ventas reales de Contabilium (dólares sin IVA) por razón social, unidad y cliente, con el % del objetivo' },
  { id: 'comision', label: 'Comisión', match: /\bcomision\w*\b/, not: ML, path: 'Menú → Vender → Ventas → pestaña Mis ventas', module: 'sales', what: '«Mi comisión», abajo de Mis ventas (si gerencia la habilitó)' },
  { id: 'vendedores', label: 'Ventas por vendedor', match: /\b(quien(es)? vend\w* mas|que vendedor\w*|ranking de vendedores|por vendedor|cada vendedor|mejor vendedor|vendedores?)\b/, path: 'Menú → Gerencia → Tablero de gerencia → pestaña Ventas', module: 'gerencia.ventas', what: 'ventas por vendedor y razón social con el % del objetivo y el ranking de productos' },
  { id: 'objetivo', label: 'Objetivo', match: /\b(objetivos?|cumplimiento|meta del mes|metas?)\b/, not: /\bpublico objetivo\b/, path: 'Menú → Vender → Ventas → pestaña Objetivos', module: 'sales', what: 'los objetivos cargados; el % cumplido se ve en Mis ventas' },
  { id: 'embudo', label: 'Presupuestos abiertos', match: /\bpresupuestos?\b.*\b(abiertos?|pendientes?|sin cerrar|en curso)\b|\b(embudo|oportunidades|pronostico del mes)\b/, path: 'Menú → Vender → Ventas → pestaña Embudo', module: 'sales', what: 'cada presupuesto como oportunidad, por etapa, con el pronóstico del mes' },
  { id: 'deudores', label: 'Quién nos debe', match: /\b(nos deben|deben|deudor\w*|deudas?|morosos?|adeud\w*|quien(es)? (nos )?debe\w*|cuentas? corrientes?|vencid[oa]s? de (los )?clientes)\b/, path: 'Menú → Vender → Ventas → pestaña Deudores', module: 'sales', what: 'tus clientes que deben, por antigüedad, con el reclamo sugerido' },
  { id: 'saldos', label: 'Saldos de toda la cartera', match: /\b(nos deben|deudor\w*|deudas?|morosos?|saldos?|cuentas? corrientes?)\b/, path: 'Menú → Administración → Facturación → pestaña Saldos', module: 'facturacion', what: 'lo que debe cada cliente por empresa, igual que Contabilium (con el corte al 01/01/2026)' },
  { id: 'cheques', label: 'Cheques', match: /\b(cheques?|e-?cheqs?|echeq\w*)\b/, path: 'Menú → Administración → Cobros → pestaña Cheques', module: 'recibos', what: 'la cartera de cheques y e-cheqs con sus vencimientos' },
  { id: 'cobros-revisar', label: 'Cobros por revisar', match: /\b((cobros|pagos|comprobantes?) (por|para|a) revisar|comprobantes? de pago|subir (un |el )?comprobante|transferencias? de (un )?client\w*|cargar? (un )?cobro|cargo (un )?cobro|recibos? (por|para) (hacer|revisar))\b/, path: 'Menú → Administración → Cobros → pestaña Por revisar', module: 'recibos', what: '«Subir comprobante»: la app lo lee, se asigna el cliente y se confirma' },
  { id: 'cajas', label: 'Plata disponible', match: /\b(plata|disponible|tesoreria|saldo de (la )?caja|cuanto hay en (la )?caja|bancos?|proyeccion de caja|caja a 13)\b/, path: 'Menú → Administración → Cobros → pestaña Cajas', module: 'recibos', what: 'el saldo de cada caja y banco con sus movimientos' },
  { id: 'tesoreria', label: 'Tesorería', match: /\b(plata|disponible|tesoreria|bancos?|proyeccion de caja|caja a 13|que hacer con la plata)\b/, path: 'Menú → Gerencia → Tablero de gerencia → pestaña Administración', module: 'gerencia.administracion', what: 'Tesorería: disponible por moneda, informes de los lunes y la proyección de caja a 13 semanas' },
  { id: 'pagar', label: 'Lo que hay que pagar', match: /\b((que|cuanto) (tenemos|hay|tengo) que pagar|pagos? a proveedor\w*|pagar(le)? a (un |los )?proveedor\w*|ordenes? (de compra )?sin pagar|vencimientos? de proveedor\w*)\b/, path: 'Menú → Administración → Cobros → pestaña Salidas de caja', module: 'recibos', what: '«Pagos a proveedores» (también las órdenes de compra en Compras → Órdenes)' },
  { id: 'cierre-caja', label: 'Cierre de caja', match: /\b(cierr\w* (de )?(la )?caja|cerrar (la )?caja|arqueo|contar (los )?billetes)\b/, path: 'Menú → Administración → Cobros → pestaña Cierre de caja', module: 'recibos', what: 'el arqueo: «Contar billetes» y la diferencia con el sistema' },
  { id: 'stock', label: 'Stock del depósito', match: /\b(stock|cuanto (hay|queda|quedan|tenemos) de|existencias?|hay en el deposito)\b/, not: ML, path: 'Menú → Depósito → Stock', module: 'stock', what: 'el stock de Contabilium por depósito y el último conteo de cada producto' },
  { id: 'stock-contado', label: 'Lo contado en el depósito', match: /\b(stock|cuanto (hay|queda|quedan|tenemos) de|existencias?)\b/, not: ML, path: 'Menú → Depósito → Stock → pestaña Contar', module: 'conteo', what: 'lo último contado de cada producto' },
  { id: 'pasillo', label: 'Dónde está guardado', match: /\b(pasillos?|racks?|estanterias?|en que (zona|rack|estanteria|pasillo)|donde (esta|estan) (guardad\w*|el |la |los |las )|ubicacion (del|de la) (producto|balde|tambor))\b/, path: 'Menú → Depósito → Stock → pestaña Depósito 3D', module: 'stock', what: 'la maqueta con lo contado en cada pasillo; la zona y el pasillo de cada SKU se cargan en Stock → Clasificar' },
  { id: 'despachar', label: 'Qué sale hoy', match: /\b(despach\w*|expedicion|que sale hoy|que salen hoy|pedidos (de hoy|para hoy|pendientes de salir|por salir)|para preparar hoy)\b/, not: /\bshopify|tienda\b/, path: 'Menú → Depósito → Entregas → pestaña Expedición hoy', module: 'entregas', what: 'lo que hay que preparar y despachar hoy (se marca impreso y despachado con guía y bultos)' },
  { id: 'shopify-pedidos', label: 'Pedidos de la tienda', match: /\b(shopify|tienda (web|online))\b.*\b(pedidos?|despach\w*|entregar)\b|\b(pedidos?|despach\w*)\b.*\b(shopify|tienda (web|online))\b/, path: 'Menú → Productos y canales → Shopify → pestaña Operación', module: 'shopify', what: 'envíos pagos sin despachar y retiros pendientes (también salen en Entregas como «Pedidos de Shopify»)' },
  { id: 'etiquetas', label: 'Etiquetas de Mercado Libre', match: /\b(etiquetas?|colecta|flex|cortes? de (hoy|las \d+))\b/, path: 'Menú → Depósito → Etiquetas → pestaña Pendientes', module: 'etiquetas', what: 'lo que falta preparar para cada corte (8, 10 y 12), por ubicación' },
  { id: 'remito', label: 'Cargar un remito', match: /\b((cargar?|cargo|subir|subo|nuevo|sumar) (un |el )?remito|remito nuevo|donde (va|cargo|subo) (el |un )?remito)\b/, path: 'Menú → Depósito → Entregas', module: 'entregas', what: '«Cargar remito»: subís el PDF de Contabilium y elegís expreso y depósito de salida' },
  { id: 'firma', label: 'Remito firmado', match: /\b(firm\w* (el |un )?remito|remito firmado|firma digital|firmar en el celular)\b/, path: 'Menú → Depósito → Entregas → pestaña Pedidos', module: 'entregas', what: 'tocá el pedido → Archivos → «Firmar el remito en el celular» (o subí la foto del remito firmado en papel)' },
  { id: 'contar', label: 'Contar', match: /\b(contar|conteo|recontar|reconteo|recuento)\b/, path: 'Menú → Depósito → Stock → pestaña Contar', module: 'conteo', what: 'elegís la categoría y cargás lo contado' },
  { id: 'preguntas-ml', label: 'Preguntas de Mercado Libre', match: /\bpreguntas? (sin responder|pendientes?|para responder|por responder|de (los )?clientes de (mercado ?libre|ml)|de mercado ?libre)\b/, path: 'Menú → Productos y canales → Mercado Libre → pestaña Preguntas', module: 'mercadolibre.preguntas', what: 'las preguntas sin responder de todas las cuentas, con «Sugerir respuesta» y «Responder»' },
  { id: 'ventas-ml', label: 'Ventas de Mercado Libre', match: /\b(vend\w*|ventas|unidades|facturamos|visitas|conversion|reputacion)\b.*\b(mercado ?libre|ml)\b|\b(mercado ?libre|ml)\b.*\b(vend\w*|ventas|unidades|visitas|conversion|reputacion)\b/, path: 'Menú → Productos y canales → Mercado Libre → pestaña Resumen', module: 'mercadolibre', what: 'ventas, visitas, conversión, preguntas, TACoS y reputación de cada cuenta' },
  { id: 'salud', label: 'Clientes que se caen', match: /\b(se (estan )?cayendo|se caen|en riesgo|que (bajan|bajaron|compran menos)|dejaron de comprar|perdidos|salud del cliente)\b/, path: 'Menú → Vender → Clientes → pestaña Empresas', module: 'clients', what: 'el filtro «Salud del cliente» (rojo primero) con el porqué y qué hacer; en Prospección → Para trabajar → Lo de hoy, «Clientes en riesgo»' },
  { id: 'vacaciones', label: 'Vacaciones y licencias', match: /\b(vacaciones|licencias?|dias de vacaciones)\b/, path: 'Menú → Administración → RRHH → pestaña Vacaciones', module: null, what: 'pedidos, aprobación y calendario (RRHH lo ven Felipe y los lectores de RRHH, como Karen y Diego: si no lo ves en el menú, pedíselo a ellos)' },
];

export function whereFor(query = '', { max = 4 } = {}) {
  const text = plain(query);
  if (!text.trim()) return [];
  return WHERE_TOPICS.filter((topic) => topic.match.test(text) && !(topic.not && topic.not.test(text))).slice(0, max);
}

/** Una parte de contexto por tema, con su módulo (el servidor saca las que la persona no ve). */
export function whereParts(topics = []) {
  return topics.map((topic) => ({
    module: topic.module || null,
    text: `DÓNDE ESTÁ EN LA APP · ${topic.label}: ${topic.path} — ${topic.what}. Si el contexto no trae ese número, decí en una línea que no lo tenés en vivo y mandá a esa pantalla con el nombre exacto (no lo inventes).`,
  }));
}
