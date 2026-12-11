// 02/12 (Felipe: «la bienvenida le dice a todos lo mismo, como si fueran todos vendedores»): guía rápida por perfil,
// al estilo de los recorridos de primera vez de las apps: globos paso a paso que señalan dónde está cada cosa.
// Cada paso señala un elemento real (data-tour="…"): una entrada del menú, el botón «?», el asistente, «Quién sos».
// Si el elemento no está a la vista (grupo del menú cerrado, celular), se prueba el siguiente de la lista y, si no
// hay ninguno, el globo va centrado con el ícono de la pantalla. Solo se muestran los pasos de módulos que la persona ve.
//
// Al sumar o cambiar pasos, subir TOUR_VERSION: la guía vuelve a aparecer sola una vez para todos.
export const TOUR_VERSION = 1;

// Perfiles con guía propia (app_user_roles). «jefe_ventas» y las cuentas sin perfil usan la del comercial.
export const TOUR_ROLES = ['admin', 'gerencia', 'comercial', 'administrativo', 'deposito', 'expedicion'];
export const TOUR_ROLE_LABELS = {
  admin: 'Administrador', gerencia: 'Gerencia', comercial: 'Comercial', jefe_ventas: 'Jefe de ventas',
  administrativo: 'Administrativo', deposito: 'Jefe de depósito', expedicion: 'Expedición',
};
export function tourRoleOf(role = '') {
  if (role === 'jefe_ventas' || !role) return 'comercial';
  return TOUR_ROLES.includes(role) ? role : 'comercial';
}

// Partes que se repiten entre perfiles.
const nav = (id, ...more) => [`nav:${id}`, ...more];
const HELP = { id: 'ayuda', module: '', target: ['help', 'profile'], icon: 'help', title: '¿Dudas?', text: 'Arriba, en «?» o en tus iniciales: volvés a ver esta guía y la guía completa.', guide: '' };
const ENTREGAS_DEPOSITO = { id: 'entregas', module: 'entregas', target: nav('entregas'), icon: 'entregas', title: 'Entregas', text: 'Marcá Impreso y Despachado, y subí la guía y el remito firmado.', guide: 'app:entregas', go: 'entregas', action: 'Ir a Entregas' };
const ETIQUETAS = { id: 'etiquetas', module: 'etiquetas', target: nav('etiquetas'), icon: 'etiquetas', title: 'Etiquetas', text: 'Escaneá con la cámara o la pistola; en Pendientes y Cortes ves lo que falta.', guide: 'app:etiquetas', go: 'etiquetas', action: 'Ir a Etiquetas' };
const DOSIFICADO = { id: 'dosificado', module: 'dosificado', target: nav('dosificado', 'nav:stock'), icon: 'dosificado', title: 'Dosificado', text: 'Elegí el kit y la cantidad: queda registrado con tu nombre.', guide: 'app:conteo', go: 'dosificado', action: 'Ir a Dosificado' };
const CONTEO = { id: 'conteo', module: 'conteo', target: nav('conteo', 'nav:stock'), icon: 'conteo', title: 'Conteo', text: 'Cuando te toca contar, cargalo acá por categoría.', guide: 'app:conteo', go: 'conteo', action: 'Ir a Conteo' };

export const TOURS = {
  expedicion: [
    { id: 'hola', module: '', target: nav('dashboard'), icon: 'hola', title: 'Esta es tu app del depósito', text: 'En 6 pasos te mostramos dónde está cada cosa.', guide: 'app:inicio' },
    { id: 'quien', module: '', target: ['who'], needsTarget: true, icon: 'quien', title: 'Quién sos y depósito', text: 'Arriba, con «Cambiar»: lo que cargues queda con tu nombre.', guide: 'app:expedicion' },
    ENTREGAS_DEPOSITO,
    ETIQUETAS,
    DOSIFICADO,
    CONTEO,
    HELP,
  ],
  deposito: [
    { id: 'hola', module: '', target: nav('dashboard'), icon: 'hola', title: 'Tu app del depósito', text: 'En Inicio tenés el tablero del depósito y lo pendiente del día.', guide: 'app:inicio' },
    ENTREGAS_DEPOSITO,
    { ...ETIQUETAS, text: 'Escaneá, mirá Pendientes y armá los Cortes del día.' },
    { id: 'stock', module: 'stock', target: nav('stock'), icon: 'stock', title: 'Stock', text: 'Hoja, Se termina, Full y Depósito 3D; arriba también Contar y Dosificar.', guide: 'app:stock', go: 'stock', action: 'Ir a Stock' },
    { id: 'reclamos', module: 'etiquetas', child: 'Reclamos', target: nav('etiquetas'), icon: 'reclamos', title: 'Etiquetas → Reclamos', text: 'En Etiquetas → Reclamos: los de Mercado Libre por publicación y de quién fueron.', guide: 'app:etiquetas', go: 'etiquetas', action: 'Ver reclamos' },
    { id: 'compras', module: 'compras', target: nav('compras'), icon: 'compras', title: 'Recibir mercadería', text: 'En Compras, abrí la orden y tocá «Recibir mercadería» cuando llega.', guide: '', go: 'compras', action: 'Ir a Compras' },
    HELP,
  ],
  comercial: [
    { id: 'hola', module: '', target: nav('dashboard'), icon: 'hola', title: 'Tu día, en Inicio', text: '«Mi día» junta tus tareas, clientes para llamar y pendientes.', guide: 'inicio' },
    { id: 'tareas', module: 'tasks', target: nav('tasks'), icon: 'tareas', title: 'Tareas', text: 'Anotá cada próximo paso con fecha: llamado, presupuesto o visita.', guide: 'tareas', go: 'tasks', action: 'Ir a Tareas' },
    { id: 'clientes', module: 'clients', target: nav('clients'), icon: 'clientes', title: 'Clientes', text: 'Tus empresas y contactos, con sus compras y su historia.', guide: 'empresas', go: 'clients', action: 'Ir a Clientes' },
    { id: 'presupuestos', module: 'quoter', target: nav('quoter'), icon: 'presupuestos', title: 'Presupuestos', text: 'Cotizá con los precios de lista vigentes y mandalo por WhatsApp.', guide: 'cotizador', go: 'quoter', action: 'Ir a Presupuestos' },
    { id: 'entregas', module: 'entregas', target: nav('entregas'), icon: 'entregas', title: 'Entregas', text: 'Cargá el remito y seguí el estado de tus pedidos: impreso, despachado, entregado.', guide: 'entregas', go: 'entregas', action: 'Ir a Entregas' },
    { id: 'prospeccion', module: 'prospecting', target: nav('prospecting'), icon: 'prospeccion', title: 'Prospección', text: 'En «Cola del día» tenés a quién contactar hoy, con el mensaje listo.', guide: 'prospeccion', go: 'prospecting', action: 'Ir a Prospección' },
    { id: 'asistente', module: '', target: ['assistant'], needsTarget: true, icon: 'asistente', title: 'El asistente', text: 'Preguntale por un producto, un cliente o un precio.', guide: 'asistente' },
    HELP,
  ],
  administrativo: [
    { id: 'hola', module: '', target: nav('dashboard'), icon: 'hola', title: 'Tu app de administración', text: 'En Inicio ves lo pendiente; a la izquierda, Administración.', guide: 'inicio' },
    { id: 'saldos', module: 'facturacion', target: nav('facturacion'), icon: 'facturacion', title: 'Facturación y Saldos', text: 'En Saldos, tocá un cliente para ver el desglose de lo que debe.', guide: '', go: 'facturacion', action: 'Ir a Facturación' },
    { id: 'cobros', module: 'recibos', target: nav('recibos'), icon: 'cobros', title: 'Cobros', text: 'Pagos que llegaron, cheques, cajas y recibos.', guide: '', go: 'recibos', action: 'Ir a Cobros' },
    { id: 'gastos', module: 'gastos', target: nav('gastos'), icon: 'gastos', title: 'Pagos', text: 'Cargá cada gasto con la foto del ticket o la factura, y los pagos a proveedores.', guide: 'gastos', go: 'gastos', action: 'Ir a Pagos' },
    { id: 'parciales', module: 'entregas', child: 'Entregas parciales', target: nav('entregas'), icon: 'entregas', title: 'Entregas parciales', text: 'En Entregas → Entregas parciales, lo que salió en partes y lo que falta.', guide: 'entregas', go: 'entregas', action: 'Ir a Entregas' },
    { id: 'compras', module: 'compras', target: nav('compras'), icon: 'compras', title: 'Compras', text: 'Órdenes de compra y comparar contra la factura del proveedor.', guide: '', go: 'compras', action: 'Ir a Compras' },
    HELP,
  ],
  gerencia: [
    { id: 'hola', module: 'gerencia', target: nav('gerencia'), icon: 'gerencia', title: 'Tablero de gerencia', text: 'Todo lo del negocio en un lugar, con números.', guide: 'gerencia', go: 'gerencia', action: 'Ir a Gerencia' },
    { id: 'resumen', module: 'gerencia', child: 'Resumen', target: nav('gerencia'), icon: 'resumen', title: 'Gerencia → Resumen', text: 'Los números clave; arriba elegís el período (mes, trimestre, año).', guide: 'gerencia' },
    { id: 'ventas', module: 'gerencia', child: 'Ventas', target: nav('gerencia'), icon: 'ventas', title: 'Gerencia → Ventas', text: 'Cuánto vendió cada uno en cada razón social y cuánto cumplió del objetivo.', guide: 'gerencia' },
    { id: 'ganancia', module: 'gerencia', child: 'Canales', target: nav('gerencia'), icon: 'ganancia', title: 'Gerencia → Canales', text: 'Ventas y ganancia por canal, empresa o familia, en dólares sin IVA.', guide: 'gerencia' },
    { id: 'saldos', module: 'gerencia', child: 'Administración', target: nav('gerencia'), icon: 'facturacion', title: 'Gerencia → Saldos', text: 'En Administración: quién nos debe y cuánta plata hay en cada cuenta.', guide: 'gerencia' },
    { id: 'condiciones', module: 'gerencia', child: 'Condiciones', target: nav('gerencia'), icon: 'condiciones', title: 'Gerencia → Condiciones', text: 'Precios, formas de pago y mínimos mayoristas.', guide: 'gerencia' },
    { id: 'canales', module: 'mercadolibre', target: nav('mercadolibre', 'nav:shopify'), icon: 'canales', title: 'Mercado Libre y Shopify', text: 'Ventas, reputación y qué publicación conviene mejorar.', guide: 'mercadolibre', go: 'mercadolibre', action: 'Ir a Mercado Libre' },
    HELP,
  ],
  admin: [
    { id: 'hola', module: '', target: nav('dashboard'), icon: 'hola', title: 'Ves toda la app', text: 'Vender, Depósito, Administración y Gerencia, en el menú.', guide: 'inicio' },
    { id: 'gerencia', module: 'gerencia', target: nav('gerencia'), icon: 'gerencia', title: 'Tablero de gerencia', text: 'Resumen, ventas, canales y ganancia, saldos y condiciones.', guide: 'gerencia', go: 'gerencia', action: 'Ir a Gerencia' },
    { id: 'canales', module: 'mercadolibre', target: nav('mercadolibre', 'nav:productos'), icon: 'canales', title: 'Productos y canales', text: 'Mercado Libre, Shopify y Productos por SKU.', guide: 'mercadolibre', go: 'mercadolibre', action: 'Ir a Mercado Libre' },
    { id: 'equipo', module: 'team', target: nav('team', 'profile'), icon: 'equipo', title: 'Equipo y cuentas', text: 'El perfil de cada persona y qué módulos ve.', guide: 'app:equipo', go: 'team', action: 'Ir a Equipo' },
    { id: 'datos', module: 'settings', target: nav('settings', 'profile'), icon: 'datos', title: 'Datos y conexiones', text: 'Mercado Libre, Contabilium, Shopify y si las actualizaciones andan.', guide: 'perfil', go: 'settings', action: 'Ir a Datos' },
    { id: 'vercomo', module: '', target: ['profile'], icon: 'vercomo', title: 'Ver la app como', text: 'En tus iniciales elegís un perfil y ves lo mismo que esa persona.', guide: '' },
    HELP,
  ],
};

// Pasos que ve esta persona: los de su perfil cuyo módulo (y submódulo) puede ver.
// allows(module, child) → true/false. hasTarget(target) avisa si un elemento que el paso necesita está en pantalla.
export function tourSteps(role, allows = () => true, { hasTarget = () => true } = {}) {
  const steps = TOURS[tourRoleOf(role)] || TOURS.comercial;
  return steps.filter((step) => {
    if (step.module && !allows(step.module, step.child || '')) return false;
    if (step.needsTarget && !step.target.some((target) => hasTarget(target))) return false;
    return true;
  });
}

// Lo que se guarda por persona: perfil y versión de la guía que ya vio. Si cambia el perfil o la versión, se vuelve a mostrar.
export const tourSeenKey = (email = '') => `poliplast-tour-visto:${String(email || 'local').toLowerCase()}`;
export const tourStamp = (role) => `${tourRoleOf(role)}:${TOUR_VERSION}`;
// Se guardan todos los perfiles vistos («comercial:1 admin:1»): el administrador que mira «como» otro perfil la ve una vez por perfil.
export const shouldAutoShowTour = (seen, role) => !String(seen || '').split(/\s+/).includes(tourStamp(role));
export function readTourSeen(email) {
  try { return localStorage.getItem(tourSeenKey(email)) || ''; } catch { return ''; }
}
export const addTourStamp = (seen, role) => [...new Set([...String(seen || '').split(/\s+/).filter(Boolean), tourStamp(role)])].join(' ');
export function saveTourSeen(email, role) {
  try { localStorage.setItem(tourSeenKey(email), addTourStamp(readTourSeen(email), role)); } catch { /* sin almacenamiento: vuelve a aparecer, no rompe */ }
}

// Guía completa: /guia/ (CRM) o /guia-app/ (Poliplast App) con su ancla. «app:entregas» = /guia-app/#entregas.
export function guideHref(anchor = '', { preview = false } = {}) {
  if (anchor.startsWith('app:')) return `/guia-app/#${anchor.slice(4)}`;
  const base = preview ? '/guia-app/' : '/guia/';
  return anchor && !preview ? `${base}#${anchor}` : base;
}

// Bienvenida de Inicio (para un espacio recién creado): una frase por perfil y hasta 3 accesos directos.
const INTROS = {
  expedicion: 'Esta es tu app del depósito: lo que cargues queda con tu nombre para todo el equipo.',
  deposito: 'Esta es tu app del depósito: entregas, etiquetas, stock y lo que llega de los proveedores.',
  comercial: 'Este es tu espacio personal: lo que cargues acá lo ves solo vos.',
  administrativo: 'Acá tenés facturación, saldos, cobros y gastos de la empresa.',
  gerencia: 'Acá tenés los números del negocio, todo junto en Gerencia.',
  admin: 'Ves toda la app y decidís qué ve cada persona.',
};
export function welcomeFor(role, allows = () => true, max = 3) {
  const key = tourRoleOf(role);
  return { intro: INTROS[key], steps: tourSteps(key, allows).filter((step) => step.go).slice(0, max) };
}
