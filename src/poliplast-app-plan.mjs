// Poliplast App (rama de prueba, 25/11): menú por grupos, roles como conjuntos de módulos y los módulos que todavía
// no existen (Logística y Administración) mostrados como «próximamente» con sus submódulos.
// Ver docs/PLAN_POLIPLAST_APP.md. Nada de esto toca datos: es cómo se vería.

// Submódulos de cada módulo (los que ya existen como pestañas y los nuevos).
// Permisos que arrancan APAGADOS para todos (Felipe 27/11): se le habilitan a mano a quien corresponda en
// «Qué ve cada persona». «Productividad del equipo» (dentro de Etiquetas → Cortes) es solo para Diego.
// 30/11: «Entregas parciales» (módulo Entregas: la ven Expedición y Ventas/Administración) arranca oculta: la ve Felipe y él la habilita a quien corresponda.
export const OPT_IN = new Set(['etiquetas.productividad-del-equipo', 'entregas.entregas-parciales', 'etiquetas.historico', 'quoter.precios-y-condiciones']);
// 30/11 (Felipe): el «Histórico» de cortes lo ven los administradores y el jefe de logística (rol Jefe de depósito) sin tildarlo a mano.
export const OPT_IN_ROLES = { 'etiquetas.historico': ['deposito'] };
// No son pestañas propias: solo permisos (se ven dentro de otra pestaña).
export const PERMISSION_ONLY = new Set(['etiquetas.productividad-del-equipo']);

export const SUBMODULES = {
  dashboard: ['Panel personal (tarjetas que cada uno ordena)'],
  sales: ['Ventas', 'Historial en gráficos', 'Piso de comisión'],
  quoter: ['Cotizar', 'Historial de cotizaciones', 'Plantillas', 'Precios y condiciones'],
  prospecting: ['Cola del día', 'Prospectos', 'Orden de llamada', 'Limpieza', 'Respuestas rápidas', 'Bandeja de salida', 'Reglas', 'No contactar'],
  clients: ['Empresas', 'Contactos'],
  map: ['Ventas', 'Prospectos', 'Aplicadores (RAPYP)'],
  mercadolibre: ['Resumen', 'Publicaciones', 'Mercado (competencia y tendencias)', 'Dinero (stock, ganancia y publicidad)'],
  shopify: ['Resumen', 'Qué mejorar', 'Faltan en Shopify', 'Operación', 'Ordenar catálogo'],
  productos: ['Por SKU: cotizador, ML y Shopify', 'Costos y kits', 'Mejoras'], // 30/11: el Centro de mejoras es la pestaña «Mejoras»
  mejoras: ['Qué atender hoy', 'Lista de mejoras'],
  stock: ['Stock hoy (conteo − dosificado)'], // 30/11: «Se termina» se ve si la persona tiene Compras
  entregas: ['Pedidos', 'Expedición hoy', 'Calendario', 'Tablero del depósito', 'Entregas parciales'],
  etiquetas: ['Escanear', 'Pendientes', 'Hecho', 'Devoluciones', 'Cortes', 'Histórico', 'Productividad del equipo'],
  conteo: ['Categorías', 'Administración'],
  dosificado: ['Cargar', 'Kits', 'Registros', 'Resumen'],
  recibos: ['Resumen', 'Cheques', 'Cajas', 'Pagos', 'Accesos a PoliRecibos'],
  facturacion: ['Comprobantes (Contabilium)', 'Saldos', 'Notas de crédito'],
  compras: ['Órdenes de compra'],
  tasks: ['Tareas', 'Rutina / Cierre del día', 'Calendario', 'Automatizaciones'],
  academy: ['Productos', 'Práctica', 'Competencia', 'Equipo', 'Fichas técnicas'], // 30/11: Base técnica pasó a ser «Fichas técnicas»
  techdocs: ['Documentos', 'Qué productos tienen ficha', 'Catálogo ↔ Mercado Libre'],
  profile: ['Mis datos', 'Contraseña'],
  settings: ['Conexiones', 'Datos'],
  team: ['Personas y roles', 'Módulos y submódulos de cada uno'],
  avisos: ['Nuevos', 'Resueltos'],
};

// Módulos que todavía no existen dentro de la app: se muestran como «próximamente».
// Recibos (28/11): mientras se pasa a pantallas propias, cada submódulo abre su sección de PoliRecibos en una pestaña
// nueva (sin iframe: Felipe no quiere una app dentro de otra y la sesión de Recibos es de otra base).
export const RECIBOS_URL = 'https://poli-recibos.vercel.app';
export const RECIBOS_LINKS = [
  ['Bandeja de pagos', '/pagos', 'Comprobantes que llegaron: leer, asignar cliente y confirmar.'],
  ['Cobranzas', '/cobranzas', 'Armar la cobranza y cargarla en Contabilium.'],
  ['Recibos', '/recibos', 'Recibos emitidos y su envío (con revisión).'],
  ['Cheques', '/cheques', 'Cheques y e-cheqs: fechas, estado y depósito.'],
  ['Cajas', '/cajas', 'Movimientos de cada caja.'],
  ['Salidas de caja', '/cajas/salidas', 'Pagos y retiros de efectivo.'],
  ['Cierre de caja', '/cajas/cierre', 'Cierre del día con lo contado.'],
  ['Resumen', '/resumen', 'Totales por empresa, medio y período.'],
  ['Conciliación', '/conciliacion', 'Cruce con el extracto bancario (Excel).'],
  ['Cruce con el diario', '/diario', 'Cruce con el diario contable (solo lectura).'],
  ['Cuentas', '/cuentas', 'Cuentas bancarias y a qué empresa pertenecen.'],
  ['Clientes', '/clientes', 'Clientes, CUIT y saldos.'],
  ['Guía', '/guia/', 'Cómo se usa Recibos, paso a paso.'],
];

export const FUTURE_MODULES = {
  // 28/11: Etiquetas, Conteo y Dosificado ya no son «próximamente»: son pantallas nativas de la app (src/logistica/).
  // 28/11: Facturación y Compras ya son pantallas reales (src/Facturacion.jsx, src/Compras.jsx).
};

// Roles = conjuntos de módulos (después se ajusta por persona en Equipo y cuentas). Perfil y Datos siempre.
const ALL = null;
export const ROLES = [
  { id: 'admin', label: 'Administrador', modules: ALL },
  {
    id: 'comercial', label: 'Comercial',
    modules: ['dashboard', 'sales', 'quoter', 'prospecting', 'clients', 'map', 'mercadolibre', 'shopify', 'productos', 'mejoras', 'stock', 'entregas', 'tasks', 'academy', 'techdocs', 'settings'],
  },
  {
    id: 'deposito', label: 'Jefe de depósito',
    modules: ['dashboard', 'stock', 'entregas', 'etiquetas', 'conteo', 'dosificado', 'tasks', 'academy', 'techdocs', 'settings'],
  },
  {
    id: 'expedicion', label: 'Expedición',
    modules: ['dashboard', 'stock', 'entregas', 'etiquetas', 'conteo', 'dosificado'],
  },
  {
    id: 'administrativo', label: 'Administrativo',
    modules: ['dashboard', 'clients', 'recibos', 'facturacion', 'compras', 'stock', 'entregas', 'tasks', 'settings'],
  },
];

// Perfil siempre; Datos/Configuración no lo ve expedición (cuenta compartida).
export const ALWAYS = ['profile'];

export function roleAllows(roleId, moduleId) {
  const role = ROLES.find((item) => item.id === roleId);
  if (!role || role.modules === ALL) return true;
  return ALWAYS.includes(moduleId) || role.modules.includes(moduleId);
}

// Filtra los grupos del menú ([nombre, items]) según el rol que se está mirando; saca los grupos vacíos.
export function navForRole(groups, roleId) {
  return groups
    .map(([name, items]) => [name, items.filter(([id]) => roleAllows(roleId, id))])
    .filter(([, items]) => items.length > 0);
}

export const PREVIEW_ROLE_KEY = 'poliplast-app-preview-role';
