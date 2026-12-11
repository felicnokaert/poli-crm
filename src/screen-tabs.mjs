import { COBROS_SOLO_DUENO, COBROS_TABS } from './cobros-tab-list.mjs';
// Pestañas REALES de cada pantalla (03/12, Felipe: «fijate que los módulos que sumás aparezcan en "Qué ve", porque a
// veces no los veo»). Esta es la única lista: las pantallas dibujan sus pestañas desde acá y «Qué ve» (Equipo y cuentas
// y Perfiles) arma sus casillas desde acá (SUBMODULES en poliplast-app-plan.mjs). test/que-ve-tabs.test.mjs falla si
// una pantalla suma una barra de pestañas que no está registrada o si una pestaña no figura en «Qué ve».
//
// Cada pestaña: { id, label, que }. `label` es lo que se ve en la pantalla; `que` es el rótulo en «Qué ve» y de él sale
// la clave del permiso («módulo.<rótulo sin acentos>»). OJO: cambiar `que` cambia la clave y se pierde lo que Felipe
// tildó; `que: null` = la pestaña no es un permiso (siempre se ve si se ve el módulo).
// Sin imports a propósito (lo leen team-access y poliplast-app-plan sin ciclos).

// `key` (opcional): la clave del permiso cuando el rótulo de «Qué ve» cambió y la clave guardada no (06/12: «Qué ve» usa
// los mismos nombres que la pantalla; lo que Felipe ya tildó sigue valiendo porque la clave no cambia).
const t = (id, label, que = label, key = '') => (key ? { id, label, que, key } : { id, label, que });

// 3/12: «Deudores» (hoja de ruta: cada comercial ve SUS deudores; administradores, Gerencia y Jefe de ventas, todos con filtro).
// 4/12 (Felipe): primera pestaña «Resumen» (ventas contra objetivos por mes, dos colores); «Ajustes de ventas» pasa a
// llamarse «Objetivos» (con los objetivos, las unidades de negocio y el piso de comisión). La clave de permisos sigue
// siendo sales.ajustes-de-ventas (06/12: en «Qué ve» se llama «Objetivos», como en pantalla). «Mostrador» salió de
// Ventas: es su propia entrada del menú (Vender → Mostrador; en «Qué ve» por persona con la clave sales.mostrador). «Comisiones» salió de
// Ventas (Felipe: solo en el tablero de Gerencia).
// 5/12 (testeo de Felipe: «a los comerciales Ventas les sale vacío»): primera pestaña «Mis ventas» = ventas REALES de Contabilium
// (src/MySales.jsx). Las cargadas a mano siguen en «Cargadas a mano» (misma clave de permiso sales.ventas).
// 7/12: «Embudo» = presupuestos como oportunidades (src/SalesPipeline.jsx); permiso sales.embudo.
// 6/12 (Felipe): sale la pestaña «Cargadas a mano»: la carga manual (PDF o formulario) y su lista están dentro de «Mis ventas».
// 11/12 (Felipe): «Ventas 0003» = asignar el vendedor real a lo que factura POLIOCHO 0003 (src/Ventas0003.jsx); permiso
// sales.ventas-0003, de fábrica para Gerencia, Jefe de ventas y Administrativo (nunca para un comercial).
export const SALES_TABS = [t('mias', 'Mis ventas'), t('embudo', 'Embudo'), t('resumen', 'Resumen'), t('deudores', 'Deudores'), t('ajustes', 'Objetivos', 'Objetivos', 'ajustes-de-ventas'), t('ventas0003', 'Ventas 0003')];

// La segunda pestaña dice «Rutina» para Felipe y «Cierre del día» para el resto: mismo permiso.
export const TASKS_TABS = [t('tareas', 'Tareas'), t('rutina', 'Rutina', 'Rutina / Cierre del día'), t('calendario', 'Calendario'), t('automatizaciones', 'Automatizaciones')];
export const AUTOMATION_TABS = [t('mesa', 'Mesa de agentes', null), t('ideas', 'Ideas', null)];

// 6/12 (Felipe): «Personas de contacto» se unificó con «Empresas»: cada empresa muestra sus personas adentro.
export const CLIENTS_TABS = [t('empresas', 'Empresas'), t('sinmail', 'Sin mail'), t('directorio', 'Diferencias con Contabilium')];
export const MAP_TABS = [t('aplicadores', 'Aplicadores (RAPYP)'), t('ventas', 'Ventas (sin aplicadores)', 'Ventas (sin aplicadores)', 'ventas'), t('prospectos', 'Prospectos')];

// Prospección: 2 grupos y sus partes (11/12; antes 4 desde el 1/12).
// 11/12 (Felipe: «Ajustes no lo entiendo, lo sacaría; Prospectos son 4 botones, simplificá; unificá Hoy y Prospectos y filtrar»):
// dos botones. «Para trabajar» junta Hoy y la Lista (con un filtro «Qué ver»); «Buscar empresas» = las campañas (y, plegado,
// pedirle la lista a otra IA); Limpieza pasó al botón «Limpiar y actualizar todo»;
// No contactar es una acción de cada prospecto + una lista plegada; Reglas quedó plegada solo para administradores.
export const PROSPECT_GROUPS = [
  { key: 'prospectos', label: 'Prospectos', tabs: [['trabajo', 'Para trabajar'], ['campanas', 'Buscar empresas']] },
  { key: 'mensajes', label: 'Mensajes', tabs: [['respuestas', 'Respuestas rápidas'], ['salida', 'Bandeja de salida']] },
];
export const PROSPECT_TABS = PROSPECT_GROUPS.flatMap((group) => group.tabs.map(([id, label]) => t(id, label)));

// Mercado Libre: 4 secciones; cada una es un permiso (las claves resumen/publicaciones/mercado/dinero ya están guardadas).
// «SKU» usa el permiso de Publicaciones. «Dinero» hoy es solo Publicidad (Stock y ganancia pasó a Gerencia → Canales).
export const ML_SECTIONS = [
  // 10/12 (Felipe: «simple, como Administrado»): «Hoy» = 4 cosas y nada más (src/MlToday.jsx). Mismo permiso que Resumen.
  { key: 'hoy', label: 'Hoy', leaves: ['hoy'], permission: 'resumen' },
  // 6/12 (Felipe: «tipo Nubimetrics»): «Análisis» = cómo se reparte lo vendido (categoría, envío, logística, exposición,
  // 80/20) y la tabla de publicaciones para exportar (src/MlAnalysis.jsx). Mismo permiso que Resumen.
  { key: 'resumen', label: 'Resumen', leaves: ['resumen', 'analisis'], permission: 'resumen' },
  // 04/12: «Preguntas» = las preguntas SIN responder de las 6 cuentas, para responderlas desde la app (src/MlQuestions.jsx).
  // Permiso mercadolibre.preguntas: de fábrica administradores y Comercial (Brenda). «Lo que preguntan» (leaf preguntas)
  // es otra cosa: las respondidas que conviene sumar a la descripción.
  { key: 'responder', label: 'Preguntas', leaves: ['responder'], permission: 'preguntas' },
  { key: 'publicaciones', label: 'Publicaciones', leaves: ['publicaciones', 'preguntas', 'full', 'mejorar'], permission: 'publicaciones' },
  { key: 'sku', label: 'SKU', leaves: ['sku'], permission: 'publicaciones' },
  // 6/12 (Felipe: «los reclamos en Mercado Libre, no en Etiquetas»): casos y «por publicación» juntos (src/logistica/Reclamos.jsx).
  // No es un permiso propio: lo decide el de siempre, etiquetas.reclamos (el que mira la base: puede_ver_reclamos).
  { key: 'reclamos', label: 'Reclamos', leaves: ['reclamos'], permission: 'reclamos', gate: 'etiquetas.reclamos' },
  { key: 'mercado', label: 'Mercado', leaves: ['competencia', 'tendencias'], permission: 'mercado' },
  // 6/12 (Felipe: «RADAR aparece dos veces»): la pestaña RADAR de Mercado Libre se sacó; queda el módulo RADAR del menú
  // (Productos y canales → RADAR, con su canal Mercado Libre).
  { key: 'dinero', label: 'Publicidad', leaves: ['publicidad'], permission: 'dinero' },
];
export const ML_TABS = [
  t('resumen', 'Resumen'),
  t('preguntas', 'Preguntas', 'Preguntas (responder)'),
  t('publicaciones', 'Publicaciones', 'Publicaciones (todas, lo que preguntan, Full y SKU)'),
  t('reclamos', 'Reclamos', null), // 6/12: se ve con el permiso Etiquetas → Reclamos (ver ML_SECTIONS)
  t('mercado', 'Mercado', 'Mercado (competencia y tendencias)'), // rótulo = clave guardada: no cambiar
  t('dinero', 'Publicidad'),
];

// 03/12 (Felipe: «un solo RADAR de Mercado Libre, Shopify y venta directa»): módulo «radar» (src/Radar.jsx). Cada canal
// es un permiso (radar.ml, radar.shopify, radar.directa: las claves salen de los id, ver MODULES en module-access.mjs).
// «Todos» no es permiso: junta los canales que la persona ve. En «Qué ve» dicen «Canal …» para no confundirse con los
// módulos Mercado Libre y Shopify.
export const RADAR_TABS = [t('todos', 'Todos', null), t('ml', 'Mercado Libre', 'Canal Mercado Libre'), t('shopify', 'Shopify', 'Canal Shopify'), t('directa', 'Venta directa', 'Canal venta directa')];

export const SHOPIFY_TABS = [t('resumen', 'Resumen'), t('faltan', 'Faltan en Shopify'), t('operacion', 'Operación'), t('ordenar', 'Ordenar catálogo')];
// 11/12 (Felipe: «que Diego tenga una comparativa de los SKU de ML, Shopify y Contabilium»): pestaña Comparativa de SKU.
export const PRODUCT_TABS = [t('productos', 'Productos'), t('comparativa', 'Comparativa de SKU'), t('mejoras', 'Mejoras')];

// Stock: la Hoja siempre (es la pantalla); el resto son permisos. Depósito 3D, Contar, Dosificar y Tambores son
// módulos propios (se ven como pestañas de Stock).
export const STOCK_TABS = [t('hoja', 'Productos', null), t('clasificar', 'Clasificar'), t('revision', 'Conciliar / Revisar', 'Conciliar / Revisar', 'ajustar-revisar'), t('deposito3d', 'Depósito 3D', null), t('full', 'FULL'), t('productos', 'Productos y kits')];
// 6/12 (Felipe): «Costos a mano» salió de Stock.

export const RECIBOS_TABS = COBROS_TABS.map(([id, label]) => t(id, label)); // 03/12: todo PoliRecibos (src/cobros-logic.mjs)
// 05/12 (testeo, Felipe): de 19 pestañas sueltas a 2 grupos. «Cobros» = lo del día; «Cuentas» = clientes, números,
// controles y configuración. Los rótulos de permiso NO cambian (siguen saliendo de COBROS_TABS): solo se ordenan.
// 9/12 (Felipe: «8 o 10 pestañas, ¿cómo vas a tener ganas de trabajar?»): tres grupos chicos. «Del día» = lo que se usa
// todos los días (5); «Cajas» = la plata en cada caja; «Control y ajustes» = lo que casi nadie toca.
// 11/12 (Felipe: «hay que navegar mucho»): Recibos junta Recibos emitidos + Historial + Cruce con el diario; sin Enlaces;
// Entrenamiento y Diagnóstico solo para Felipe (COBROS_SOLO_DUENO, no son permisos). De 20 pestañas a 15 (17 para Felipe).
export const COBROS_GROUPS = [
  { key: 'cobros', label: 'Del día', ids: ['hoy', 'bandeja', 'cobranzas', 'recibos', 'cheques'] },
  { key: 'cajas', label: 'Cajas', ids: ['cajas', 'salidas', 'cierre', 'planilla', 'terceros', 'cambio'] },
  { key: 'cuentas', label: 'Control y ajustes', ids: ['pagos', 'resumen', 'conciliacion', 'cuentas', 'entrenamiento', 'diagnostico'] },
];
/** Pestañas de Cobros que ve solo Felipe (administradores fijos): no aparecen en «Qué ve». */
export const COBROS_DUENO_TABS = COBROS_SOLO_DUENO.map(([id, label]) => t(id, label, null));
// 4/12 (Felipe: «Compras súper inteligente»): Órdenes siempre (es la pantalla); Proveedores, Comparar y Buscar nuevos
// son permisos (compras.proveedores, compras.comparar-proveedores, compras.buscar-proveedores-nuevos).
// 7/12: «Qué comprar» (MRP: pronóstico, Producción, stock, lo pedido y el plazo real de cada proveedor; src/PurchaseNeeds.jsx).
// 7/12: «Importación» (la planilla de solicitudes de importación de Juan, que se completa sola; src/PurchaseImport.jsx).
// 11/12 (Felipe y Diego: «son muchos módulos»): 4 pestañas. Comparar y Buscar nuevos van dentro de Proveedores e
// Importación dentro de Qué comprar: siguen siendo permisos con la MISMA clave (PERMISSION_TABS / PERMISSION_TAB_KEYS),
// así lo que Felipe tildó sigue valiendo. «Compras (comprobantes)» = las facturas que emite el proveedor.
export const COMPRAS_TABS = [t('ordenes', 'Órdenes de compra', null), t('comprobantes', 'Compras (comprobantes)'), t('proveedores', 'Proveedores'), t('necesidades', 'Qué comprar')];
// 9/12 (Felipe: «Catálogo era la lista para imprimir y pasar a los clientes, no lo veo más»): Presupuestos suma la
// pestaña «Catálogo para clientes» (src/ClientCatalog.jsx). «Mis presupuestos» no es permiso (siempre se ve).
export const QUOTER_TABS = [t('presupuestos', 'Mis presupuestos', null), t('catalogo', 'Catálogo para clientes')];
// 11/12 (Felipe): el módulo se llama «Pagos» (la clave sigue siendo gastos): gastos y pagos a proveedores / órdenes de pago.
export const GASTOS_TABS = [t('lista', 'Gastos'), t('proveedores', 'Pagos a proveedores'), t('tablero', 'Tablero'), t('categorias', 'Categorías')];
export const ACADEMY_TABS = [t('products', 'Productos'), t('sell', 'Cómo vender'), t('competition', 'Competencia'), t('team', 'Equipo'), t('practice', 'Práctica'), t('mercadolibre', 'Mercado Libre'), t('metricas', 'Métricas del negocio'), t('experto', 'Manual del experto'), t('technical', 'Fichas técnicas')];
export const RRHH_TABS = [t('personas', 'Personas'), t('organigrama', 'Organigrama'), t('vacaciones', 'Vacaciones'), t('licencias', 'Licencias'), t('indumentaria', 'Indumentaria'), t('sueldos', 'Sueldos y horas'), t('fichero', 'Fichero')];
// 03/12 (Felipe: «el Fichero que lo tengan Felipe y Diego nomás; que esté en RRHH»): «Fichero» es pestaña de RRHH
// (permiso rrhh.fichero, oculto de fábrica: ni los lectores de RRHH lo ven solos).
// 04/12: «Stock de kits» (idea de Felipe) arranca oculto (OPT_IN): lo ve Felipe y él lo habilita (Diego, Gerencia).
// 07/12: Producción (carrozados de Imperpur y aplicación de espuma; src/Produccion.jsx).
export const PRODUCCION_TABS = [t('tablero', 'Tablero'), t('calendario', 'Calendario'), t('plan', 'Plan'), t('politicas', 'Políticas y ajustes', 'Políticas y ajustes', 'politicas'), t('numeros', 'Números')];
// 7/12 (Felipe): módulo MAS TIN (sistemas de Poliocho que despacha MAS TIN): pedidos del comercial, facturas 0003 con
// su vendedor y los remitos con el link de Abigail (antes Entregas → MAS TIN).
export const MASTIN_TABS = [t('pedidos', 'Pedidos'), t('facturas', 'Facturas 0003'), t('remitos', 'Remitos y MAS TIN'), t('lp', 'Liquidación (LP)'), t('calendario', 'Calendario')];
// 10/12 (Diego): «Qué se dosifica»: cantidades en que se dosifica cada producto (solo consulta).
export const DOSIF_TABS = [t('cargar', 'Cargar'), t('kits', 'Kits'), t('registros', 'Registros'), t('resumen', 'Resumen'), t('cantidades', 'Qué se dosifica'), t('stock', 'Stock de kits')];
export const CONTEO_TABS = [t('contar', 'Contar', null), t('admin', 'Administración')];

// Permisos que no son pestañas (botones o columnas dentro de una pantalla).
export const PERMISSION_TABS = {
  quoter: ['Precios y condiciones'],
  stock: ['Se termina (columna y filtro)'],
  // 06/12: «Leer documento del proveedor» y «Comparar con la factura» salieron (#589); el permiso que quedó habilita
  // «Subir comprobante de compra» (lee con IA). Misma clave de antes (compras.leer-documento-del-proveedor-ia).
  compras: ['Subir comprobante de compra (IA)', 'Comparar', 'Buscar nuevos', 'Importación'],
};
// Clave guardada de los permisos que no son pestaña y cambiaron de rótulo.
export const PERMISSION_TAB_KEYS = { compras: { 'Subir comprobante de compra (IA)': 'leer-documento-del-proveedor-ia', Comparar: 'comparar-proveedores', 'Buscar nuevos': 'buscar-proveedores-nuevos' } };

// Rótulos de «Qué ve» de una lista de pestañas (sin las que no son permiso).
export const queLabels = (tabs = []) => tabs.filter((tab) => tab.que).map((tab) => tab.que);
// ¿Se puede ver la pestaña `id`? allowsTab recibe el rótulo de «Qué ve»; sin allowsTab, todo.
export function tabVisible(tabs, id, allowsTab) {
  const tab = tabs.find((item) => item.id === id);
  if (!tab) return false;
  return !tab.que || typeof allowsTab !== 'function' || allowsTab(tab.que) !== false;
}
export const visibleTabs = (tabs, allowsTab) => tabs.filter((tab) => tabVisible(tabs, tab.id, allowsTab));

// Notas que muestra «Qué ve» al lado de un módulo o submódulo (texto de ayuda). 03/12 (Felipe: «sacá los candados, no
// los quiero»): ya no hay casillas bloqueadas; lo que era «solo Felipe» o «solo administradores» arranca oculto y se
// tilda a quien le sirva (ver OWNER_KEYS en team-access.mjs y OPT_IN en poliplast-app-plan.mjs).
const OCULTO_FELIPE = 'oculto de fábrica; Felipe lo ve siempre';
const OCULTO_ADMIN = 'oculto de fábrica; los administradores lo ven siempre';
export const QUE_VE_INFO = {
  prospecting: { note: OCULTO_FELIPE },
  'map.aplicadores-rapyp': { note: 'además: solo Felipe, Juan y David' },
  'map.prospectos': { note: OCULTO_FELIPE },
  'tasks.rutina-cierre-del-dia': { note: 'la Rutina es de Felipe; el resto ve Cierre del día' },
  'tasks.automatizaciones': { note: `${OCULTO_ADMIN}; la Mesa de agentes además la controla la base` },
  'mercadolibre.dinero': { note: OCULTO_FELIPE },
  'mercadolibre.preguntas': { note: 'responder las preguntas de Mercado Libre desde la app; de fábrica administradores y Comercial' },
  radar: { note: 'oportunidades de Mercado Libre, Shopify y venta directa; de fábrica Gerencia, Jefe de ventas y Comercial' },
  'radar.directa': { note: 'usa la facturación de toda la empresa: de fábrica Gerencia y Jefe de ventas; a un comercial se le tilda' },
  'stock.clasificar': { note: 'además lo controla la base' },
  'stock.full': { note: 'arranca apagado: se habilita a mano' },
  'stock.productos-y-kits': { note: `${OCULTO_ADMIN}; da de alta productos de Conteo y kits (administración de Logística)` },
  'stock.se-termina-columna-y-filtro': { note: 'además pide Compras' },
  'quoter.precios-y-condiciones': { note: 'arranca apagado: se habilita a mano; además lo controla la base' },
  'gerencia.condiciones': { note: 'además pide Precios y condiciones' },
  'gerencia.canales': { note: 'ventas y ganancia (costos: además lo controla la base)' },
  gastos: { note: 'además lo controla la base' },
  'gastos.categorias': { note: `${OCULTO_ADMIN}; además lo controla la base` },
  facturacion: { note: 'además lo controla la base' },
  recibos: { note: 'además lo controla la base' },
  rrhh: { note: 'además lo controla la base: solo lectores de RRHH (Karen y Diego)' },
  produccion: { note: 'carrozados y aplicación de espuma; de fábrica administradores y Gerencia; además lo controla la base' },
  'rrhh.fichero': { note: 'oculto de fábrica; Felipe lo ve siempre y a quien se lo tilden (ej. Diego). Los lectores de RRHH no lo ven solos; quien no es lector de RRHH ve solo esta pestaña' },
  tambores: { note: 'pestaña de Stock' },
  expresos: { note: 'pestaña de Stock; la ficha la edita la oficina (Expedición solo mira)' },
  deposito3d: { note: 'pestaña de Stock' },
  conteo: { note: 'pestaña «Contar» de Stock; Expedición y Jefe de depósito' },
  dosificado: { note: 'pestaña «Dosificar» de Stock; Expedición y Jefe de depósito' },
  map: { note: 'pestaña de Clientes' },
  mostrador: { note: 'oculto de fábrica (de fábrica solo Ezequiel); los administradores lo ven siempre. Se habilita por persona: la base mira este tilde (sales.mostrador). Solo depósito Mar del Plata' },
  settings: { note: 'Respaldo y WhatsApp; lo demás es de administradores' },
  'compras.leer-documento-del-proveedor-ia': { note: 'botón «Subir comprobante de compra» (lee con IA, usa crédito)' },
  'compras.buscar-proveedores-nuevos': { note: 'usa la búsqueda del mapa de Prospección (Google Maps con tope diario, o OpenStreetMap)' },
};
export function queVeInfo(module, childKeyValue = '') {
  if (childKeyValue) return QUE_VE_INFO[childKeyValue] || QUE_VE_INFO[`${module}.*`] || null;
  return QUE_VE_INFO[module] || null;
}

// Pantallas que no están en NAV_GROUPS (son pestañas de otra o se suman al menú aparte) pero sí van en «Qué ve».
// [grupo del menú, id, rótulo, va después de] — en el mismo lugar donde la persona las ve (06/12: «Qué ve» = el menú).
// Mostrador se suma al menú con withMostrador (Vender, después de Ventas) y su permiso es la clave «sales.mostrador»
// (la base: puede_usar_mostrador); RRHH al final de Administración (withRrhh). Tambores, Expresos y Depósito 3D son
// pestañas de Stock (SECTION_TABS y STOCK_TABS).
export const QUE_VE_EXTRA = [
  ['Vender', 'mostrador', 'Mostrador', 'sales'],
  ['Depósito', 'tambores', 'Tambores y máquinas', 'dosificado'],
  ['Depósito', 'expresos', 'Expresos', 'tambores'],
  ['Depósito', 'deposito3d', 'Depósito 3D', 'expresos'],
  ['Administración', 'rrhh', 'RRHH', ''],
];
// Pantallas cuyo permiso es la clave de otro módulo (así la mira la base): solo se dan por persona.
export const STANDALONE_KEYS = { mostrador: 'sales.mostrador' };

// Pestañas de cada módulo (las que dibuja cada pantalla). Sirve para saber la clave guardada de cada rótulo (`key`).
export const MODULE_TABS = {
  sales: SALES_TABS, tasks: TASKS_TABS, clients: CLIENTS_TABS, map: MAP_TABS, prospecting: PROSPECT_TABS, mercadolibre: ML_TABS,
  radar: RADAR_TABS, shopify: SHOPIFY_TABS, productos: PRODUCT_TABS, stock: STOCK_TABS, recibos: RECIBOS_TABS, compras: COMPRAS_TABS,
  gastos: GASTOS_TABS, academy: ACADEMY_TABS, rrhh: RRHH_TABS, produccion: PRODUCCION_TABS, mastin: MASTIN_TABS, dosificado: DOSIF_TABS, conteo: CONTEO_TABS,
};
// Clave (sin el módulo) de un rótulo de «Qué ve», si no sale del rótulo: `key` de la pestaña o PERMISSION_TAB_KEYS.
export function savedTabKey(module, label) {
  const tab = (MODULE_TABS[module] || []).find((item) => item.que === label && item.key);
  return tab ? tab.key : PERMISSION_TAB_KEYS[module]?.[label] || '';
}
