import { MASTIN_TABS, PRODUCCION_TABS, ACADEMY_TABS, CLIENTS_TABS, COMPRAS_TABS, CONTEO_TABS, DOSIF_TABS, GASTOS_TABS, MAP_TABS, ML_TABS, PERMISSION_TABS, PRODUCT_TABS, PROSPECT_TABS, QUOTER_TABS, RADAR_TABS, RECIBOS_TABS, RRHH_TABS, SALES_TABS, SHOPIFY_TABS, STOCK_TABS, TASKS_TABS, queLabels } from './screen-tabs.mjs';

// Poliplast App (rama de prueba, 25/11): menú por grupos, roles como conjuntos de módulos y los módulos que todavía
// no existen (Logística y Administración) mostrados como «próximamente» con sus submódulos.
// Ver docs/PLAN_POLIPLAST_APP.md. Nada de esto toca datos: es cómo se vería.

// Submódulos de cada módulo (los que ya existen como pestañas y los nuevos).
// Permisos que arrancan APAGADOS para todos (Felipe 27/11): se le habilitan a mano a quien corresponda en
// «Qué ve cada persona». «Productividad del equipo» (dentro de Etiquetas → Cortes) es solo para Diego.
// 30/11: «Entregas parciales» (módulo Entregas: la ven Expedición y Ventas/Administración) arranca oculta: la ve Felipe y él la habilita a quien corresponda.
// 02/12 (Felipe: «Gerencia va a tener su sección en el menú»): las pestañas de Gerencia arrancan apagadas para todos;
// las trae prendidas el perfil Gerencia (todas) y el Jefe de depósito (solo Reclamos). Se ajustan en Equipo y cuentas → Perfiles.
// 04/12 (Felipe): Ganancia se fusionó con Canales; Reclamos y Comisiones salieron de Gerencia (Comisiones → Ventas).
export const GERENCIA_KEYS = ['gerencia.resumen', 'gerencia.ventas', 'gerencia.administracion', 'gerencia.compras-y-stock', 'gerencia.canales', 'gerencia.explorar', 'gerencia.equipo', 'gerencia.condiciones'];
export const OPT_IN = new Set(['etiquetas.reclamos', 'sales.ventas-0003', 'etiquetas.productividad-del-equipo', 'entregas.entregas-parciales', 'etiquetas.historico', 'quoter.precios-y-condiciones', 'stock.full', 'stock.clasificar', ...GERENCIA_KEYS,
  // 03/12 (sin candados): antes «solo Felipe» (Mapa → Prospectos, ML → Publicidad) o «solo administradores»
  // (Automatizaciones, Productos y kits, Categorías de gastos). Ocultos de fábrica: se tildan a quien le sirva.
  'map.prospectos', 'mercadolibre.dinero', 'tasks.automatizaciones', 'stock.productos-y-kits', 'gastos.categorias',
  // 03/12: RRHH → Fichero (solo Felipe y a quien se lo tilden).
  'rrhh.fichero',
  // 4/12: Ventas → Mostrador dejó de ser pestaña (es su propia entrada del menú, src/mostrador-nav.mjs) y Comisiones
  // salió de Ventas. La base sigue mirando module_access 'sales.mostrador' (puede_usar_mostrador): no se borra.
  // 04/12: Mercado Libre → Preguntas (responder desde la app). De fábrica: administradores y Comercial (Brenda).
  'mercadolibre.preguntas',
  // 03/12: RADAR → Venta directa (lee la facturación de toda la empresa). De fábrica: Gerencia y Jefe de ventas.
  'radar.directa',
  // 04/12: Dosificado → Stock de kits (lee ventas de Contabilium): oculto hasta que Felipe lo habilite.
  'dosificado.stock-de-kits']);
// 30/11 (Felipe): el «Histórico» de cortes lo ven los administradores y el jefe de logística (rol Jefe de depósito) sin tildarlo a mano.
// 02/12 (Felipe): «Reclamos» (pedidos con problemas y el reporte por publicación) lo ve Gerencia además de los admins.
export const OPT_IN_ROLES = {
  'etiquetas.historico': ['deposito', 'gerencia'], 'etiquetas.reclamos': ['gerencia', 'deposito'],
  // 03/12: Stock → Clasificar (antes «administradores y Jefe de depósito» en el código): ahora es un permiso.
  'stock.clasificar': ['deposito'],
  'mercadolibre.preguntas': ['comercial'],
  // 03/12 (RADAR unificado): la venta directa la traen Gerencia y Jefe de ventas; a un comercial se le tilda.
  'radar.directa': ['gerencia', 'jefe_ventas'],
  // 11/12: asignar el vendedor real de lo facturado por POLIOCHO 0003 (la base: puede_asignar_venta).
  'sales.ventas-0003': ['gerencia', 'jefe_ventas', 'administrativo'],
  ...Object.fromEntries(GERENCIA_KEYS.map((key) => [key, ['gerencia']])),
};
// No son pestañas propias: solo permisos (se ven dentro de otra pestaña).
export const PERMISSION_ONLY = new Set(['etiquetas.productividad-del-equipo', 'quoter.precios-y-condiciones', 'stock.se-termina-columna-y-filtro', 'compras.leer-documento-del-proveedor-ia', 'compras.comparar-proveedores', 'compras.buscar-proveedores-nuevos', 'compras.importacion']);

// 03/12 (Felipe: «que los módulos que sumás aparezcan en Qué ve»): las pestañas salen de src/screen-tabs.mjs (la misma
// lista que dibuja cada pantalla); test/que-ve-tabs.test.mjs controla que no quede nada afuera.
export const SUBMODULES = {
  // 02/12: mismas pestañas que src/gerencia-tabs.mjs (una prueba lo controla).
  gerencia: ['Resumen', 'Ventas', 'Administración', 'Compras y stock', 'Canales', 'Explorar', 'Equipo', 'Condiciones'],
  sales: queLabels(SALES_TABS),
  quoter: [...queLabels(QUOTER_TABS), ...PERMISSION_TABS.quoter], // 9/12: + Catálogo para clientes
  prospecting: queLabels(PROSPECT_TABS),
  clients: queLabels(CLIENTS_TABS),
  map: queLabels(MAP_TABS),
  mercadolibre: queLabels(ML_TABS),
  shopify: queLabels(SHOPIFY_TABS), // 30/11: «Qué mejorar» pasó a Productos → Mejoras
  productos: queLabels(PRODUCT_TABS),
  radar: queLabels(RADAR_TABS),
  stock: [...queLabels(STOCK_TABS), ...PERMISSION_TABS.stock],
  // 02/12 (Felipe): «Tablero del depósito» sale de Entregas: está en el Inicio (tarjeta «Tablero del depósito»).
  entregas: ['Pedidos', 'Expedición hoy', 'Calendario', 'Entregas parciales'],
  // Mismas pestañas que src/logistica/etiquetas-tabs.mjs (ETQ_TABS) + el permiso de productividad (una prueba lo controla).
  etiquetas: ['Escanear', 'Pendientes', 'Hecho', 'Devoluciones', 'Reclamos', 'Cortes', 'Histórico', 'Productividad del equipo'],
  conteo: queLabels(CONTEO_TABS),
  dosificado: queLabels(DOSIF_TABS),
  recibos: queLabels(RECIBOS_TABS), // 03/12: todo PoliRecibos dentro de la app (sin links)
  // 04/12: + Reporte de saldos (Excel de Contabilium, clientes y proveedores) y Preguntas para administración.
  // 04/12: + Control de tipo de cambio (comprobantes en dólares y LP contra el dólar BNA del día o su factura).
  // 05/12: pasa a «Controles» (tipo de cambio + importes que no cierran + punto de venta inesperado).
  facturacion: ['Comprobantes (Contabilium)', 'Saldos', 'Reporte de saldos', 'Controles', 'Preguntas', 'Respuestas de comerciales'],
  compras: [...queLabels(COMPRAS_TABS), ...PERMISSION_TABS.compras],
  // 02/12: Gastos con su ticket o factura (administradores, Gerencia y Administrativo; la base lo protege: is_poliplast_gastos).
  gastos: queLabels(GASTOS_TABS),
  tasks: queLabels(TASKS_TABS),
  academy: queLabels(ACADEMY_TABS), // 30/11: Base técnica pasó a ser «Fichas técnicas»
  rrhh: queLabels(RRHH_TABS),
  produccion: queLabels(PRODUCCION_TABS), // 07/12: carrozados (Imperpur) y aplicación de espuma
  mastin: queLabels(MASTIN_TABS), // 07/12: MAS TIN (pedidos de sistemas, facturas 0003, remitos y link de Abigail)
};

// Módulos que todavía no existen dentro de la app: se muestran como «próximamente».
// Recibos: desde el 03/12 todo está en pantallas propias (src/RecibosNativo.jsx); ya no hay links a PoliRecibos.

export const FUTURE_MODULES = {
  // 28/11: Etiquetas, Conteo y Dosificado ya no son «próximamente»: son pantallas nativas de la app (src/logistica/).
  // 28/11: Facturación y Compras ya son pantallas reales (src/Facturacion.jsx, src/Compras.jsx).
};

// Roles = conjuntos de módulos (después se ajusta por persona en Equipo y cuentas). Perfil siempre.
// 1/12 (Felipe, matriz «quién ve qué»): se suman Gerencia (dueño y gerente general: lectura de todo lo de negocio,
// sin configuración técnica ni Equipo y cuentas) y Jefe de ventas (lo comercial y lo del equipo, sin costos ni compras).
// Comercial ve su trabajo (sin Stock ni Prospección, que hoy es solo de Felipe). Los costos y márgenes se ven solo con
// el permiso de administrador (Stock → columnas Costo/Margen y «Productos y kits»), nunca por rol.
// Ojo: esto ordena lo que muestra la app; lo que protege los datos de verdad son las reglas de la base (RLS).
// 03/12: «tambores» (Stock → Tambores y máquinas) es permiso: Expedición y depósito (6/12: Gerencia y administradores ya lo ven en Gerencia → Stock, no se repite en Stock).
// 06/12: «expresos» (Stock → Expresos, ficha de cada expreso de Entregas): los mismos más Administrativo.
// «pdf» (04/12): Editor de PDF, de fábrica para la oficina (todos menos Expedición).
// «rrhh» (3/12, Felipe): OCULTO de fábrica para todos los perfiles; un administrador lo suma a mano en «Qué ve» (Karen, Diego) y la base decide quién es lector de RRHH.
const ALL = null;
export const ROLES = [
  { id: 'admin', label: 'Administrador', modules: ALL },
  {
    id: 'gerencia', label: 'Gerencia',
    modules: ['dashboard', 'gerencia', 'sales', 'quoter', 'clients', 'map', 'radar', 'productos', 'mercadolibre', 'shopify', 'stock', 'expresos', 'entregas', 'etiquetas', 'recibos', 'facturacion', 'compras', 'gastos', 'tasks', 'academy', 'pdf', 'produccion', 'mastin'],
  },
  {
    id: 'jefe_ventas', label: 'Jefe de ventas',
    modules: ['dashboard', 'sales', 'quoter', 'clients', 'map', 'radar', 'productos', 'mercadolibre', 'shopify', 'entregas', 'tasks', 'academy', 'settings', 'pdf'],
  },
  {
    id: 'comercial', label: 'Comercial',
    modules: ['dashboard', 'sales', 'quoter', 'clients', 'map', 'radar', 'productos', 'mercadolibre', 'shopify', 'entregas', 'tasks', 'academy', 'settings', 'pdf'],
  },
  {
    id: 'administrativo', label: 'Administrativo',
    modules: ['dashboard', 'clients', 'recibos', 'facturacion', 'compras', 'gastos', 'stock', 'expresos', 'entregas', 'tasks', 'settings', 'pdf', 'mastin'],
  },
  {
    id: 'deposito', label: 'Jefe de depósito',
    // 02/12 (testeo por perfil): + Depósito 3D (lo arma y mueve el depósito; el stock no se edita).
    // 06/12 (QA por perfil): sin «gerencia»: desde que Reclamos salió de Gerencia (4/12) no le quedaba ninguna pestaña y
    // el menú mostraba «Tablero de gerencia» vacío. Si Felipe quiere darle una pestaña, la tilda en «Qué ve».
    modules: ['dashboard', 'stock', 'deposito3d', 'tambores', 'expresos', 'entregas', 'etiquetas', 'conteo', 'dosificado', 'tasks', 'academy', 'settings', 'pdf'],
  },
  {
    id: 'expedicion', label: 'Expedición',
    // 02/12 (Felipe): Expedición NO ve Stock (precios, Contabilium); Conteo y Dosificado van como entradas propias del menú.
    modules: ['dashboard', 'entregas', 'etiquetas', 'conteo', 'dosificado', 'tambores', 'expresos'],
  },
];

// Perfiles que la base todavía no acepta (app_user_roles tiene un CHECK con la lista vieja): se pueden ver con
// «Ver como», pero para guardarlos hace falta aplicar el cambio de la base (lo aprueba Felipe).
export const ROLES_PENDING_DB = new Set(); // 02/12: la base ya acepta gerencia y jefe_ventas (migración aplicada).

// Perfil siempre; Datos/Configuración no lo ve expedición (cuenta compartida).
export const ALWAYS = ['profile'];

// Lo que ve cada perfil «de fábrica» (lo de arriba, fijo en el código).
export function factoryRoleAllows(roleId, moduleId) {
  const role = ROLES.find((item) => item.id === roleId);
  if (!role || role.modules === ALL) return true;
  return ALWAYS.includes(moduleId) || role.modules.includes(moduleId);
}
// Submódulo de fábrica: todos salvo los OPT_IN (que algunos perfiles traen prendidos).
export function factoryChildAllows(roleId, key) {
  return !OPT_IN.has(key) || (OPT_IN_ROLES[key] || []).includes(roleId);
}

// 02/12 (Felipe: «poder asignar a cada perfil qué puede ver y qué no»): el administrador cambia lo de fábrica de cada
// perfil en Equipo y cuentas → Perfiles. Se guarda solo lo que difiere ({ perfil: { módulo o módulo.sub: true|false } })
// en crm_system_status key «role-access» (escribe solo el servidor, lo lee el equipo). El administrador ve todo siempre.
export const ROLE_ACCESS_KEY = 'role-access';
const EDITABLE_ROLES = new Set(ROLES.filter((role) => role.modules !== ALL).map((role) => role.id));
let ROLE_CHANGES = {};

export function cleanRoleChanges(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [role, changes] of Object.entries(raw)) {
    if (!EDITABLE_ROLES.has(role) || !changes || typeof changes !== 'object' || Array.isArray(changes)) continue;
    const clean = {};
    for (const [key, value] of Object.entries(changes)) {
      if (typeof value !== 'boolean' || !/^[a-z0-9]+(\.[a-z0-9-]+)?$/i.test(key) || ALWAYS.includes(key)) continue;
      const [module, child] = key.split('.');
      const factory = child ? factoryChildAllows(role, key) : factoryRoleAllows(role, module);
      if (value !== factory) clean[key] = value;
    }
    if (Object.keys(clean).length) out[role] = clean;
  }
  return out;
}
export function setRoleChanges(raw) { ROLE_CHANGES = cleanRoleChanges(raw); return ROLE_CHANGES; }
export const getRoleChanges = () => ROLE_CHANGES;

export function roleAllows(roleId, moduleId, changes = ROLE_CHANGES) {
  const role = ROLES.find((item) => item.id === roleId);
  if (!role || role.modules === ALL) return true;
  if (ALWAYS.includes(moduleId)) return true;
  const own = changes?.[roleId];
  if (own && moduleId in own) return Boolean(own[moduleId]);
  return role.modules.includes(moduleId);
}
// ¿El perfil trae prendido este submódulo (clave «módulo.sub»)?
export function roleChildAllows(roleId, key, changes = ROLE_CHANGES) {
  const own = changes?.[roleId];
  if (own && key in own) return Boolean(own[key]);
  return factoryChildAllows(roleId, key);
}
// ¿El perfil tiene un cambio del administrador para este módulo (para EXPEDITION_ONLY)?
export function roleHasChange(roleId, key, changes = ROLE_CHANGES) {
  return Boolean(changes?.[roleId] && key in changes[roleId]);
}

// Filtra los grupos del menú ([nombre, items]) según el rol que se está mirando; saca los grupos vacíos.
export function navForRole(groups, roleId) {
  return groups
    .map(([name, items]) => [name, items.filter(([id]) => roleAllows(roleId, id))])
    .filter(([, items]) => items.length > 0);
}

export const PREVIEW_ROLE_KEY = 'poliplast-app-preview-role';
