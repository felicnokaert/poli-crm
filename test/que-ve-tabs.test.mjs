// 03/12 (Felipe: «fijate que los módulos que sumás aparezcan en "Qué ve", porque a veces no los veo»).
// Esta prueba falla si se suma una pantalla o una barra de pestañas y no se registra en «Qué ve», o si una pestaña
// registrada ya no existe. Cómo arreglarla: sumar la pestaña en src/screen-tabs.mjs (y dibujarla desde ahí) o, si es un
// filtro (Período, Moneda, Cuenta…), anotarla en FILTROS de abajo con el motivo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { SUBMODULES, OPT_IN, OPT_IN_ROLES, PERMISSION_ONLY, ROLES } from '../src/poliplast-app-plan.mjs';
import { ADMIN_ONLY, PAUSED_MODULES } from '../src/module-access.mjs';
import { accessAllows, childKey, ficheroPermitido, moduleTree } from '../src/team-access.mjs';
import { GERENCIA_SUBMODULES } from '../src/gerencia-tabs.mjs';
import { ETQ_TABS } from '../src/logistica/etiquetas-tabs.mjs';
import * as TABS from '../src/screen-tabs.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const { NAV_GROUPS, SECTION_TABS } = await loadJsxModule('src/AppSidebar.jsx');

function jsxFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return jsxFiles(path);
    return /\.jsx$/.test(name) ? [path] : [];
  });
}

// Barras de pestañas (role="tablist") de cada archivo → de qué módulo son. Las que son permisos tienen que salir de
// src/screen-tabs.mjs (o de la lista de su módulo: Gerencia, Etiquetas) y el archivo tiene que importarla.
const MODULE_TABLISTS = {
  'src/Sales.jsx|Ventas': ['sales', 'SALES_TABS'],
  'src/Tasks.jsx|Tareas y rutina': ['tasks', 'TASKS_TABS'],
  'src/App.jsx|Clientes': ['clients', 'CLIENTS_TABS'],
  'src/App.jsx|Tipo de mapa': ['map', 'MAP_TABS'],
  'src/Prospeccion.jsx|Secciones de Prospección': ['prospecting', 'PROSPECT_GROUPS'],
  'src/Prospeccion.jsx|`Partes de ${currentGroup.label}`': ['prospecting', 'PROSPECT_GROUPS'],
  'src/MercadoLibreBoard.jsx|Sección': ['mercadolibre', 'ML_SECTIONS'],
  'src/MercadoLibreBoard.jsx|currentGroup[1]': ['mercadolibre', 'ML_SECTIONS'],
  'src/ShopifyBoard.jsx|Sección': ['shopify', 'SHOPIFY_TABS'],
  'src/ProductHub.jsx|Productos': ['productos', 'PRODUCT_TABS'],
  'src/Radar.jsx|Canal del RADAR': ['radar', 'RADAR_TABS'],
  'src/StockView.jsx|Vista del stock': ['stock', 'STOCK_TABS'],
  'src/RecibosNativo.jsx|Grupos de Cobros': ['recibos', 'COBROS_GROUPS'], // 05/12: Cobros · Cuentas
  'src/RecibosNativo.jsx|`Partes de ${grupo.label}`': ['recibos', 'RECIBOS_TABS'],
  'src/Gastos.jsx|Gastos': ['gastos', 'GASTOS_TABS'],
  'src/QuoteBuilder.jsx|Presupuestos': ['quoter', 'QUOTER_TABS'], // 9/12: Mis presupuestos · Catálogo para clientes
  'src/Compras.jsx|Compras': ['compras', 'COMPRAS_TABS'],
  'src/Academy.jsx|Academia': ['academy', 'ACADEMY_TABS'],
  'src/Rrhh.jsx|RRHH': ['rrhh', 'RRHH_TABS'],
  'src/Mastin.jsx|MAS TIN': ['mastin', 'MASTIN_TABS'], // 07/12: pedidos de sistemas, facturas 0003, remitos
  'src/Produccion.jsx|Producción': ['produccion', 'PRODUCCION_TABS'], // 07/12: carrozados y aplicación de espuma
  'src/logistica/Dosificado.jsx|Dosificado': ['dosificado', 'tabs'], // las pestañas llegan filtradas de LogisticaNativo (DOSIF_TABS)
  'src/logistica/Conteo.jsx|Conteo': ['conteo', 'Administración'],
  'src/logistica/Etiquetas.jsx|Etiquetas': ['etiquetas', 'visibles'], // etiquetasTabs (etiquetas-tabs.mjs)
  'src/Facturacion.jsx|Facturación': ['facturacion', 'tabSubs'],
  'src/EntregasNativa.jsx|Submódulos de Entregas': ['entregas', 'tabSubs'],
  'src/Gerencia.jsx|Gerencia': ['gerencia', 'tabs'], // gerenciaTabsFor (gerencia-tabs.mjs)
};

// Barras que NO son permisos (filtros o partes internas de algo que ya tiene su permiso), con el motivo.
const FILTROS = {
  'src/AppSpeed.jsx|Período': 'período (hoy, 7 o 30 días) de la Velocidad de la app en Equipo y cuentas; es un filtro',
  'src/Tasks.jsx|Cómo ver las tareas': 'vista (Tablero / Lista) de Tareas → Tareas; es del espacio de cada persona',
  'src/TaskBoard.jsx|Tableros': 'tableros propios de cada persona (Trabajo, Personal, los que arme) dentro de Tareas → Tareas',
  'src/Academy.jsx|Cómo vender': 'parte de Academia → Cómo vender',
  'src/AcademyExpert.jsx|Áreas del manual': 'áreas del texto de Academia → Manual del experto (es lectura, no un permiso)',
  'src/AgentDesk.jsx|Vista de la mesa': 'parte de Tareas → Automatizaciones → Mesa de agentes (solo administradores): propuestas o mesa chica',
  'src/ClientEmails.jsx|Vendedor': 'filtro',
  'src/Compras.jsx|label': 'partes de Compras → Proveedores (Lista / Comparar precios / Buscar nuevos) y Qué comprar (Qué pedir / Importación); Comparar, Buscar nuevos e Importación son permisos (PERMISSION_TABS.compras)',
  'src/PurchaseOrders.jsx|Órdenes o recepción': 'vista (Órdenes / Recepción provisoria) dentro de Compras → Órdenes de compra',
  'src/ProspectCampaigns.jsx|Vista de la campaña': 'parte de Prospección → Campañas (Para hoy / Prospectos / Mensajes / Resultados de una campaña)',
  'src/MastinRemitos.jsx|Qué remitos ver': 'filtro (Por salir / Salieron / Archivados) dentro de MAS TIN → Remitos y MAS TIN',
  'src/GerenciaMastin.jsx|Ver por': 'filtro (Por año / Por mes) dentro de Gerencia → Ventas → Histórico MAS TIN',
  'src/GerenciaMastin.jsx|Qué kilos': 'filtro (Todo / Facturado / Cuenta promo) de la comparación mes a mes en Gerencia → Ventas → Histórico MAS TIN',
  'src/GerenciaMastin.jsx|Qué ver': 'secciones (Resumen / Promo / Mes a mes / Por familia / Productos) del mismo Histórico MAS TIN; todo lo ve quien ve esa subpestaña',
  'src/MastinPedidos.jsx|Qué pedidos ver': 'filtro (Para facturar / Facturados / Cancelados) dentro de MAS TIN → Pedidos',
  'src/MlQuestions.jsx|Preguntas': 'parte de Mercado Libre → Preguntas (Sin responder / Historial, mismo permiso mercadolibre.preguntas)',
  'src/Comisiones.jsx|Comisiones': 'Comisiones (4/12: salió de Ventas; hoy no la dibuja ninguna pantalla)',
  'src/DailyQueues.jsx|`Hoy: ${title.toLocaleLowerCase(\'es-AR\')}`': 'parte de Prospección → Para trabajar → Lo de hoy',
  'src/Dashboard.jsx|Tipo de alerta': 'filtro',
  'src/DataSettings.jsx|Secciones de Datos': 'Datos: para quien no es administrador solo hay Respaldo y WhatsApp',
  'src/DemoModules.jsx|Submódulos': 'maqueta de prueba (usa tabSubs)',
  'src/Expresos.jsx|Expresos': 'parte de Depósito → Stock → Expresos (de la empresa / de clientes; mismo permiso expresos)',
  'src/Controles.jsx|Controles': 'filtro (qué control mirar: tipo de cambio, importes o punto de venta) dentro de Facturación → Controles',
  'src/SaldosReporte.jsx|Reporte': 'filtro (qué reporte de Contabilium mirar) dentro de Facturación → Reporte de saldos',
  'src/SaldosReporte.jsx|Causa': 'filtro (por qué no coincide) dentro de Facturación → Reporte de saldos',
  'src/TesoreriaInformes.jsx|Informe': 'parte de Gerencia → Administración → Tesorería (qué informe de los lunes mirar: tenencias, saldos P8 o MAS TIN)',
  'src/CajaProyeccion.jsx|Moneda': 'filtro: pesos o dólares en la proyección de caja de Tesorería',
  'src/GerenciaAdmin.jsx|Secciones de tesorería': 'secciones (Cajas y bancos / Proyección / Qué hacer con la plata / Informes / MAS TIN y SERCOB) de la misma Tesorería; las ve quien ve Tesorería',
  'src/Gerencia.jsx|Secciones de ventas por vendedor': 'secciones (Por vendedor / Por razón social y canal / Objetivos) del mismo Gerencia → Ventas → Por vendedor; Objetivos solo si puede cargarlos',
  'src/Facturacion.jsx|Moneda': 'filtro', 'src/Facturacion.jsx|Período': 'filtro', 'src/Facturacion.jsx|Qué ver': 'filtro',
  'src/Fichero.jsx|Fichero': 'parte del Fichero (solo Felipe y RRHH)',
  'src/logistica/ZonasDeposito.jsx|Depósito de las zonas': 'filtro (Villa Domínico / Mar del Plata) dentro de Stock → Clasificar → Zonas del depósito',
  'src/CobrosTerceros.jsx|Tercero': 'filtro (MASTIN / SERCOB) dentro de Cobros → MASTIN y SERCOB',
  'src/Gerencia.jsx|Período': 'filtro', 'src/Gerencia.jsx|tab.label': 'partes de cada pestaña de Gerencia (gerenciaTabsFor)',
  'src/GerenciaStock.jsx|Grupo': 'filtro',
  'src/PdfEditor.jsx|Pestañas de herramientas': 'cinta de herramientas del Editor de PDF (como Nitro): no esconde datos, es la misma pantalla',
  'src/ImprovementCenter.jsx|Canal': 'filtro',
  'src/MaquetaFrame.jsx|label': 'maqueta de prueba (usa tabSubs)',
  'src/MercadoLibreBoard.jsx|Cuenta': 'filtro', 'src/MercadoLibreBoard.jsx|Período': 'filtro', 'src/MercadoLibreBoard.jsx|Qué graficar': 'filtro',
  'src/Mostrador.jsx|Mostrador': 'partes de Vender → Mostrador (módulo propio, solo administradores y Ezequiel)',
  'src/Mostrador.jsx|Qué vendés': 'entradas de Mostrador → Vender (Resinplast / Imperpur): mismo módulo propio',
  'src/TurnosCalendar.jsx|Vista del calendario': 'filtro (mes / semana / lista) del calendario de turnos',
  'src/MlAds.jsx|Cuenta de publicidad': 'filtro', 'src/MlFixPanel.jsx|Qué arreglar': 'filtro',
  'src/ModulePreview.jsx|`Submódulos de ${module.label}`': 'Cómo queda la app (solo administradores)',
  'src/OutboxPanel.jsx|Estado de los mails': 'filtro', 'src/PhotoBulkUpload.jsx|Cómo subir las fotos': 'filtro',
  'src/PriceAdmin.jsx|Precios y condiciones': 'parte de Gerencia → Condiciones (pide Precios y condiciones)',
  'src/ProductCosts.jsx|Costos': 'solo administradores (costos)',
  'src/ProductGuides.jsx|Familia': 'filtro',
  'src/ProductRanking.jsx|Canal': 'filtro', 'src/ProductRanking.jsx|Medida del gráfico': 'filtro', 'src/ProductRanking.jsx|Medida': 'filtro', 'src/ProductRanking.jsx|Período': 'filtro', 'src/ProductRanking.jsx|Qué se ordena': 'filtro',
  'src/ProspectParts.jsx|Canal del borrador': 'filtro',
  'src/PurchaseOrders.jsx|Órdenes': 'filtro de órdenes (abiertas, atrasadas…)',
  'src/QuoteBuilder.jsx|Lista de precios': 'filtro',
  'src/ObraQuote.jsx|Lista de precios': 'filtro (lista para los materiales del presupuesto de obra)',
  'src/ObraQuote.jsx|Tipo de presupuesto de espuma': 'filtro (servicio para el cliente o cálculo de material, 9/12)',
  'src/ObraQuote.jsx|Tipo de presupuesto de carrozado': 'filtro (lista de precios o cálculo de material, 9/12)',
  'src/ReportProblem.jsx|Filtro': 'filtro', 'src/Rrhh.jsx|Vacaciones': 'filtro', 'src/Rrhh.jsx|Ropa de trabajo': 'parte de RRHH → Indumentaria (entregas, pedido y prendas)',
  'src/MySales.jsx|Ver las ventas por': 'vista (clientes, razón social, familia o productos) dentro de Ventas → Mis ventas: mismos datos, no esconde nada',
  'src/ShopifyBoard.jsx|Estado': 'filtro', 'src/ShopifyBoard.jsx|Filtro': 'filtro', 'src/ShopifyBoard.jsx|Ordenar catálogo': 'filtro', 'src/ShopifyBoard.jsx|Período': 'filtro', 'src/ShopifyBoard.jsx|Qué mostrar': 'filtro',
  'src/Tasks.jsx|Automatizaciones': 'parte de Tareas → Automatizaciones (Mesa de agentes e Ideas)',
  'src/TechnicalDocuments.jsx|Base técnica': 'parte de Academia → Fichas técnicas',
  'src/WhatsAppInbox.jsx|Empresa': 'filtro por empresa de Por revisar (en pausa, solo administradores); plataforma y tipo son botones de filtro',
  'src/logistica/Deposito3D.jsx|Depósito': 'filtro (Villa Domínico / Mar del Plata)',
  'src/logistica/Devoluciones.jsx|': 'filtro', 'src/logistica/StockKits.jsx|Filtrar stock de kits': 'filtro por estado', 'src/NotificationBell.jsx|': 'filtro de la campanita',
};

function tablists() {
  const out = [];
  for (const path of jsxFiles(join(ROOT, 'src'))) {
    const file = relative(ROOT, path);
    const source = readFileSync(path, 'utf8');
    for (const match of source.matchAll(/<[a-zA-Z]+\b[^<>]*role="tablist"[^<>]*>/g)) {
      const label = /aria-label=(?:"([^"]*)"|\{((?:[^{}]|\{[^{}]*\})*)\})/.exec(match[0]);
      out.push(`${file}|${label ? (label[1] ?? label[2]) : ''}`);
    }
  }
  return out;
}

test('Qué ve: toda barra de pestañas está registrada (permiso o filtro con motivo)', () => {
  const found = tablists();
  const missing = found.filter((key) => !(key in MODULE_TABLISTS) && !(key in FILTROS));
  assert.deepEqual(missing, [], `Barra de pestañas nueva sin registrar en «Qué ve»: sumala en src/screen-tabs.mjs y en MODULE_TABLISTS, o en FILTROS si es un filtro.\n${missing.join('\n')}`);
  const gone = [...Object.keys(MODULE_TABLISTS), ...Object.keys(FILTROS)].filter((key) => !found.includes(key));
  assert.deepEqual(gone, [], `Registradas que ya no existen (sacalas de la prueba y de screen-tabs.mjs):\n${gone.join('\n')}`);
});

test('Qué ve: cada barra de un módulo dibuja su lista (la misma que usa «Qué ve»)', () => {
  for (const [key, [module, constant]] of Object.entries(MODULE_TABLISTS)) {
    const file = key.split('|')[0];
    const source = readFileSync(join(ROOT, file), 'utf8');
    assert.ok(source.includes(constant), `${file} tiene que dibujar sus pestañas desde ${constant}`);
    assert.ok((SUBMODULES[module] || []).length > 0, `${module} no tiene pestañas en «Qué ve»`);
  }
});

test('Qué ve: SUBMODULES = pestañas reales de cada pantalla (+ permisos que no son pestaña)', () => {
  const labels = TABS.queLabels;
  const extra = (module) => TABS.PERMISSION_TABS[module] || [];
  const expected = {
    sales: labels(TABS.SALES_TABS), tasks: labels(TABS.TASKS_TABS), clients: labels(TABS.CLIENTS_TABS), map: labels(TABS.MAP_TABS),
    prospecting: labels(TABS.PROSPECT_TABS), mercadolibre: labels(TABS.ML_TABS), shopify: labels(TABS.SHOPIFY_TABS),
    productos: labels(TABS.PRODUCT_TABS), radar: labels(TABS.RADAR_TABS), stock: [...labels(TABS.STOCK_TABS), ...extra('stock')], recibos: [...labels(TABS.RECIBOS_TABS), ...extra('recibos')],
    gastos: labels(TABS.GASTOS_TABS), academy: labels(TABS.ACADEMY_TABS), rrhh: labels(TABS.RRHH_TABS), produccion: labels(TABS.PRODUCCION_TABS), mastin: labels(TABS.MASTIN_TABS), dosificado: labels(TABS.DOSIF_TABS),
    conteo: labels(TABS.CONTEO_TABS), quoter: [...labels(TABS.QUOTER_TABS), ...extra('quoter')], compras: [...labels(TABS.COMPRAS_TABS), ...extra('compras')],
    gerencia: GERENCIA_SUBMODULES, etiquetas: [...Object.values(ETQ_TABS), 'Productividad del equipo'],
    entregas: ['Pedidos', 'Expedición hoy', 'Calendario', 'Entregas parciales'], facturacion: ['Comprobantes (Contabilium)', 'Saldos', 'Reporte de saldos', 'Controles', 'Preguntas', 'Respuestas de comerciales'],
  };
  for (const [module, list] of Object.entries(expected)) assert.deepEqual(SUBMODULES[module], list, module);
  assert.deepEqual(Object.keys(SUBMODULES).sort(), Object.keys(expected).sort(), 'SUBMODULES tiene módulos sin pantalla registrada (o al revés)');
  // Las secciones de Mercado Libre usan permisos que existen.
  const mlKeys = TABS.ML_TABS.map((tab) => tab.id);
  for (const section of TABS.ML_SECTIONS) assert.ok(mlKeys.includes(section.permission), section.key);
});

test('Qué ve: toda pantalla del menú y toda pestaña de sección figura (salvo las de administradores y Perfil)', () => {
  const tree = moduleTree(NAV_GROUPS);
  const inTree = new Set(tree.flatMap(([, items]) => items.map((item) => item.id)));
  const screens = new Set([...NAV_GROUPS.flatMap(([, items]) => items.map(([id]) => id)), ...Object.values(SECTION_TABS).flatMap((tabs) => tabs.map(([id]) => id)), 'rrhh']);
  const outside = [...screens].filter((id) => !inTree.has(id) && id !== 'profile' && !ADMIN_ONLY.includes(id) && !PAUSED_MODULES.includes(id));
  assert.deepEqual(outside, [], `Pantallas que no aparecen en «Qué ve»: ${outside.join(', ')} (sumalas a QUE_VE_EXTRA en src/screen-tabs.mjs)`);
  for (const id of ['tambores', 'deposito3d', 'rrhh', 'conteo', 'dosificado', 'gerencia', 'gastos', 'compras']) assert.ok(inTree.has(id), id);
  // Los submódulos se ven aunque haya uno solo (Presupuestos → Precios y condiciones, Conteo → Administración).
  const byId = Object.fromEntries(tree.flatMap(([, items]) => items).map((item) => [item.id, item]));
  assert.deepEqual(byId.quoter.children, ['Catálogo para clientes', 'Precios y condiciones']);
  assert.deepEqual(byId.conteo.children, ['Administración']);
  // 03/12 (Felipe: «sacá los candados»): ninguna casilla bloqueada; las notas quedan como ayuda.
  for (const item of tree.flatMap(([, items]) => items)) assert.ok(!('locked' in item), `${item.id} sin candado`);
  assert.ok(!byId.fichero, 'Fichero es pestaña de RRHH (rrhh.fichero)');
  assert.match(byId.rrhh.childInfo.Fichero.note, /oculto de fábrica; Felipe lo ve siempre/);
  assert.match(byId.prospecting.note, /oculto de fábrica/);
  assert.match(byId.rrhh.note, /base/);
});

test('Qué ve: los permisos que lee el código existen en SUBMODULES (si no, la casilla no hace nada)', () => {
  const wrong = [];
  for (const path of jsxFiles(join(ROOT, 'src')).concat([join(ROOT, 'src/gerencia-tabs.mjs')])) {
    const source = readFileSync(path, 'utf8');
    for (const match of source.matchAll(/accessAllows\([^,()]+,\s*["']([a-z0-9]+)["'],\s*["']([^"']+)["']\)/g)) {
      const [, module, label] = match;
      if (!(SUBMODULES[module] || []).includes(label)) wrong.push(`${relative(ROOT, path)}: ${module} → «${label}»`);
    }
  }
  assert.deepEqual(wrong, []);
  for (const key of [...OPT_IN, ...PERMISSION_ONLY, ...Object.keys(OPT_IN_ROLES)]) {
    const [module, child] = key.split('.');
    assert.ok((SUBMODULES[module] || []).some((label) => childKey(module, label) === `${module}.${child}`), `clave sin casilla en «Qué ve»: ${key}`);
  }
});

test('Perfiles de fábrica: RRHH y Comisiones no para comercial ni Expedición; Tambores para depósito y Expedición (Gerencia lo ve en su tablero)', () => {
  const sees = (role, module, child = '') => accessAllows({ role, overrides: {} }, module, child);
  for (const role of ['comercial', 'jefe_ventas', 'expedicion']) assert.equal(sees(role, 'rrhh'), false, role);
  for (const role of ['gerencia', 'administrativo', 'deposito']) assert.equal(sees(role, 'rrhh'), false, `RRHH oculto de fábrica (Felipe 3/12): ${role}`);
  // 4/12: Comisiones salió de Ventas (y de Gerencia): ya no es una casilla.
  assert.ok(!SUBMODULES.sales.includes('Comisiones'));
  for (const role of ['expedicion', 'deposito', 'admin']) assert.equal(sees(role, 'tambores'), true, role);
  for (const role of ['comercial', 'jefe_ventas', 'administrativo', 'gerencia']) assert.equal(sees(role, 'tambores'), false, role);
  assert.equal(accessAllows({ overrides: {} }, 'tambores'), false, 'sin perfil no ve Tambores (antes la veía por error)');
  assert.equal(sees('deposito', 'stock', 'Clasificar'), true);
  assert.equal(sees('gerencia', 'stock', 'Clasificar'), false);
  assert.equal(sees('deposito', 'stock', 'Full'), false, 'Full arranca apagado');
  // 03/12: RRHH → Fichero: ni los lectores de RRHH ni los otros administradores lo ven sin el tilde.
  for (const role of ROLES) assert.equal(accessAllows({ role: role.id, overrides: { rrhh: true } }, 'rrhh', 'Fichero'), false, `Fichero oculto de fábrica: ${role.id}`);
  assert.equal(accessAllows({ role: 'deposito', overrides: { rrhh: true, 'rrhh.fichero': true } }, 'rrhh', 'Fichero'), true, 'Diego (Jefe de depósito) con el tilde');
  assert.equal(accessAllows({ role: 'admin', owner: true }, 'rrhh', 'Fichero'), true, 'Felipe');
  assert.equal(ficheroPermitido({ owner: true }), true);
  assert.equal(ficheroPermitido({ role: 'deposito', overrides: { 'rrhh.fichero': true } }), true, 'con el tilde, aunque no sea lector de RRHH');
  assert.equal(ficheroPermitido({ role: 'deposito', overrides: { fichero: true } }), true, 'tilde viejo hasta la migración');
  assert.equal(ficheroPermitido({ role: 'deposito', overrides: { fichero: false, 'rrhh.fichero': false } }), false);
  assert.equal(ficheroPermitido({ role: 'admin', overrides: {} }), false, 'otro administrador sin tilde');
});

test('Pestañas: lo que se quita en «Qué ve» se oculta en la pantalla', () => {
  const tasks = TABS.visibleTabs(TABS.TASKS_TABS, (label) => label !== 'Tareas').map((tab) => tab.id);
  assert.deepEqual(tasks, ['rutina', 'calendario', 'automatizaciones']);
  const stock = TABS.visibleTabs(TABS.STOCK_TABS, () => false).map((tab) => tab.id);
  assert.deepEqual(stock, ['hoja', 'deposito3d'], 'la Hoja y Depósito 3D (su propio módulo) no dependen de estas casillas');
  // David (Gerencia) tenía «Tareas» quitado a mano: ahora se respeta.
  const david = { role: 'gerencia', overrides: { 'tasks.tareas': false, 'mercadolibre.publicaciones': false } };
  assert.equal(accessAllows(david, 'tasks', 'Tareas'), false);
  assert.equal(accessAllows(david, 'mercadolibre', 'Publicaciones (todas, lo que preguntan, Full y SKU)'), false);
  assert.equal(accessAllows(david, 'mercadolibre', 'Resumen'), true);
});
