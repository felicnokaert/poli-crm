// Entrenamiento etapa 2 «Expertos» (5/12, Felipe: «no por la cantidad, sino por la calidad. La mesa de agentes y el
// conocimiento de todos ellos son como las mejores universidades del mundo en su materia; incluso podemos meter químicos a
// enseñarnos cómo funcionan nuestros productos. Necesitamos un equipo completo: hasta para RRHH»).
// Acá vive el «programa de estudio» (sin base ni Anthropic: lo usan el servidor y la pantalla):
//  - las familias de producto con su experto (químico o ingeniero) y a qué familia pertenece cada ficha técnica;
//  - los 3 temas que se estudian de cada ficha;
//  - las áreas de la empresa con su «profesor» y los temas de sus guías;
//  - las unidades de trabajo (una ficha × un tema, o un área × un tema) y el costo estimado.

const norm = (text = '') => String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const family = (id, name, expert, discipline, reviewer, match) => ({ id, name, expert, discipline, reviewer, match });

// Orden = prioridad al clasificar una ficha (la primera que coincide gana). La espuma rígida queda última entre las de
// poliuretano: es la que corresponde a una ficha de la familia «Poliuretano» que no dice nada más específico.
export const EXPERT_FAMILIES = [
  family('maquinas', 'Máquinas PURMAC', 'un ingeniero mecánico especialista en máquinas dosificadoras y proyectoras de poliuretano y poliurea', 'ingeniería de procesos y equipos de dosificación de dos componentes', 'un ingeniero de mantenimiento de equipos de proyección', /purmac|maquina|equipo dosificador|proyectora|\bpm-?\d/),
  family('poliurea', 'Poliurea', 'un químico especialista en recubrimientos de poliurea', 'química de polímeros y recubrimientos de alto desempeño', 'un ingeniero de recubrimientos industriales', /poliurea|magic.?coat|krypton/),
  family('imperpur', 'Impermeabilizantes Imperpur', 'un ingeniero civil especialista en impermeabilización de cubiertas', 'impermeabilización y patología de la construcción', 'un químico de membranas y recubrimientos', /imperpur|blindapro|impermeab|roofing|membrana/),
  family('penosil', 'Selladores y espumas Penosil', 'un químico especialista en espumas monocomponentes, selladores y anclajes químicos', 'química de adhesivos y selladores para la construcción', 'un ingeniero de aplicaciones en obra', /penosil|pu-4\d|tq-15|taco quimico|anclaje|sellador|easyspray|easy spray/),
  family('adhesivos', 'Adhesivos Adheplast', 'un ingeniero químico especialista en adhesivos para madera y encolado', 'química de adhesión y tecnología de la madera', 'un técnico de carpintería industrial', /adheplast|agluplast|adhesiv|pegamento|cola /),
  family('siliconas', 'Siliconas y moldes', 'un químico especialista en siliconas RTV y fabricación de moldes', 'química de siliconas y moldeo', 'un técnico moldista', /silicon|rtv|molde/),
  family('gelcoat', 'Gelcoats', 'un químico especialista en gelcoats y terminaciones de poliéster', 'química de resinas de poliéster y terminaciones', 'un técnico laminador naval', /gelcoat|gel coat/),
  family('prfv', 'PRFV y fibra de vidrio', 'un ingeniero de materiales compuestos (PRFV)', 'materiales compuestos y laminado', 'un técnico laminador industrial', /prfv|fibra de vidrio|poliester|laminad|mat \d/),
  family('resinas', 'Resinas epoxi y poliéster', 'un químico especialista en resinas epoxi y UV', 'química de resinas termorrígidas', 'un técnico de pisos y revestimientos epoxi', /epoxi|resina|joyeria|\buv\b|resinplast/),
  family('pinturas', 'Pinturas', 'un químico de pinturas y recubrimientos', 'química de pinturas', 'un técnico pintor industrial', /pintura|esmalte|barniz/),
  family('pu-proyectada', 'Espuma de poliuretano proyectada', 'un químico especialista en espuma de poliuretano proyectada para aislación', 'química de poliuretanos y aislación térmica', 'un ingeniero de aplicaciones de aislación proyectada', /\bsp\b|-sp\b|proyect|spray|isobunker 6\d\d|poli-?plus 6\d\d/),
  family('pu-flexible', 'Espuma de poliuretano flexible', 'un químico especialista en espumas flexibles (colchones, sillones, piezas)', 'química de poliuretanos flexibles y moldeados', 'un ingeniero de procesos de espuma moldeada', /flexi|visco|flexible|vo ?710|colchon|integral|inteplast/),
  family('pu-rigida', 'Espuma de poliuretano rígida', 'un químico especialista en espuma rígida de poliuretano (inyección, paneles, frío)', 'química de poliuretanos rígidos', 'un ingeniero de procesos de inyección', /poliuretano|isobunker|poli-?plus|rigid|iso-?plus|\b7\d\d-i/),
];
export const FAMILY_BY_ID = Object.fromEntries(EXPERT_FAMILIES.map((row) => [row.id, row]));

/** A qué familia de experto corresponde una ficha técnica (por familia, título y producto). */
export function familyOf(doc = {}) {
  const text = norm(`${doc.family || ''} ${doc.title || ''} ${doc.product || ''}`);
  if (/purmac/.test(norm(doc.family))) return 'maquinas';
  return (EXPERT_FAMILIES.find((row) => row.match.test(text)) || FAMILY_BY_ID['pu-rigida']).id;
}

/** Nombre de producto corto a partir de la ficha (sin «Ficha», «TDS», extensiones ni números de archivo). */
export function productFromDoc(doc = {}) {
  if (String(doc.product || '').trim()) return String(doc.product).trim().slice(0, 120);
  const clean = String(doc.title || '')
    .replace(/\.(docx?|pdf|xlsx?|pptx?|md|txt)$/i, '')
    .replace(/_/g, ' ')
    .replace(/\b(fichas?( tecnicas?| técnicas?)?|hoja tecnica|hoja técnica|tds|pds|ft|esp)\b/gi, ' ')
    .replace(/^\d{3,}\s+/, '')
    .replace(/[-–]\s*\d+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s\-–:,.]+$/, '');
  return (clean || String(doc.title || 'Producto')).slice(0, 120);
}

// Lo que se estudia de cada ficha: 3 temas (cada uno es una llamada corta para entrar en el minuto del servidor).
export const DOC_GROUPS = [
  {
    id: 'funciona', name: 'Cómo funciona',
    topics: 'cómo funciona químicamente: qué reacciona con qué, cómo cura, por qué importa respetar la relación de mezcla y la temperatura, qué pasa si no se respeta',
    machineTopics: 'cómo funciona la máquina: dosificación de los dos componentes, presión, temperatura, calentadores, relación de mezcla y por qué cada parámetro importa',
    temas: ['quimica', 'curado', 'mezcla', 'temperatura'],
  },
  {
    id: 'fallas', name: 'Fallas y superficies',
    topics: 'fallas típicas y su causa (espuma que no crece o se cae, se despega, burbujas, poros, curado lento, pegajoso, amarilleo, fisuras), compatibilidades, sustratos aptos y preparación de la superficie',
    machineTopics: 'fallas típicas de la máquina y del material proyectado y su causa (presión despareja, mezcla fuera de relación, pistola que se tapa, espuma mala), mantenimiento y limpieza',
    temas: ['fallas', 'sustratos', 'preparacion', 'compatibilidad'],
  },
  {
    id: 'seguro', name: 'Seguridad y cómo explicarlo',
    topics: 'seguridad (EPP, ventilación, riesgos), almacenamiento y vencimiento, y cómo explicarle a un cliente en palabras simples qué es, para qué sirve y cómo se usa bien',
    machineTopics: 'seguridad del operador (EPP, ventilación, presión), cuidado del equipo, y cómo explicarle a un cliente qué máquina le conviene y qué necesita para usarla',
    temas: ['seguridad', 'almacenamiento', 'explicar-cliente'],
  },
];
export const DOC_GROUP_BY_ID = Object.fromEntries(DOC_GROUPS.map((row) => [row.id, row]));

const area = (id, name, professor, mesa, topics) => ({ id, name, professor, mesa, topics, product: `Guía · ${name}` });

// Los «profesores» de cada área: escriben guías prácticas cortas aplicadas a Poliplast (Poli y la Mesa chica las usan).
// `mesa` = agentes de la Mesa chica que reciben esas guías.
export const PROFESSOR_AREAS = [
  area('ventas', 'Ventas consultivas', 'profesor de ventas consultivas B2B industriales (método SPIN, venta por solución y E-C-E-R-A para objeciones)', ['ventas'], [
    'cómo diagnosticar qué necesita un aplicador o fabricante antes de ofrecer un producto',
    'cómo vender por solución técnica y no por precio',
    'cómo responder «es caro» y «ya tengo proveedor» sin bajar el precio primero',
    'cómo hacer un seguimiento después de cotizar que aporte algo nuevo',
    'cómo detectar venta cruzada en un cliente que ya compra (ej. espuma + pistola + limpiador)',
    'cómo reactivar un cliente que dejó de comprar',
    // 5/12 (Felipe: «Joe Girard o los mejores vendedores»): métodos aplicados, al final para no mover los ids de antes.
    'cómo aplicar el método de Joe Girard (ley de 250, seguimiento constante, contacto personal) con la cartera de clientes',
    'cómo calificar antes de cotizar con el método Sandler (dolor, presupuesto, decisión y próximo paso acordado)',
    'cómo enseñarle algo nuevo al cliente con el método Challenger usando el dato técnico de la ficha',
    'cómo armar el embudo diario de contactos para llegar al objetivo del mes (método de Brian Tracy)',
  ]),
  area('cobranzas', 'Cobranzas', 'profesor de gestión de créditos y cobranzas en empresas industriales argentinas', ['cobranzas'], [
    'cómo pedir un pago vencido sin perder al cliente',
    'cómo priorizar a quién llamar primero cuando hay muchos saldos vencidos',
    'qué hacer con un cliente que promete pagar y no paga',
    'cómo manejar cheques y e-cheq con riesgo (fechas, rechazos, endosos)',
    'cuándo frenar ventas a un cliente con deuda vieja y cómo decírselo',
  ]),
  area('compras', 'Compras y negociación', 'profesor de abastecimiento y negociación con proveedores (método Harvard de negociación)', ['compras'], [
    'cómo negociar precio y plazo con un proveedor sin romper la relación',
    'cómo evitar depender de un solo proveedor',
    'cómo calcular cuándo reponer para no quedarse sin stock ni inmovilizar plata',
    'qué controlar al recibir mercadería (cantidades, lotes, vencimientos, factura contra orden)',
    'cómo planificar una importación (plazos, costos totales, riesgos)',
  ]),
  area('administracion', 'Administración contable argentina', 'profesor de administración y contabilidad para pymes argentinas (contador público)', ['administracion', 'tesorero'], [
    'cómo ordenar el cierre de mes sin frenar la facturación',
    'qué revisar en una factura, nota de crédito y nota de débito antes de emitirla',
    'cómo llevar las cajas y el arqueo diario',
    'cómo conciliar el banco con el sistema',
    'cómo pensar el flujo de caja de los próximos 30 días',
  ]),
  area('logistica', 'Logística y depósito', 'profesor de logística y operaciones de depósito (lean, 5S)', ['lider'], [
    'cómo ordenar un depósito con 5S',
    'cómo preparar pedidos sin errores (control por SKU, doble chequeo)',
    'cómo coordinar despachos con expresos y avisar al cliente',
    'cómo hacer un conteo de stock confiable',
    'cómo almacenar químicos de forma segura (temperatura, vencimientos, primero que vence primero que sale)',
  ]),
  area('marketing', 'Marketing digital y Mercado Libre', 'profesor de marketing digital y comercio electrónico (Mercado Libre y tiendas online)', ['marketing'], [
    'cómo mejorar la calidad de una publicación de Mercado Libre (fotos, clip, título, atributos, descripción)',
    'cómo responder preguntas en Mercado Libre para que terminen en venta',
    'cómo leer el TACoS y decidir cuánto invertir en publicidad',
    'cómo armar contenido técnico simple para redes que genere consultas',
    'cómo cuidar la reputación y la experiencia de compra',
  ]),
  area('liderazgo', 'Liderazgo', 'profesor de liderazgo y gestión de equipos (Covey, conversaciones difíciles, delegación)', ['lider', 'rrhh', 'coach'], [
    'cómo delegar una tarea con resultado esperado, fecha y seguimiento',
    'cómo dar una devolución (feedback) clara y respetuosa',
    'cómo armar una reunión corta de equipo que sirva',
    'cómo priorizar la semana del equipo (importante y no urgente primero)',
    'cómo reconocer el buen trabajo de forma concreta',
  ]),
  area('acompanamiento', 'Acompañamiento al equipo', 'profesor de desarrollo de personas y hábitos de trabajo (Hábitos Atómicos, Lo Único, Esencialismo)', ['rrhh', 'coach'], [
    'cómo organizar el día para terminar lo importante',
    'cómo ser proactivo: proponer en vez de esperar',
    'cómo armar un hábito de orden que dure (empezar chico)',
    'cómo acompañar a una persona nueva en su primera semana',
    'qué hacer cuando la carga de trabajo no alcanza el día',
  ]),
];
export const AREA_BY_ID = Object.fromEntries(PROFESSOR_AREAS.map((row) => [row.id, row]));
export const guideProduct = (areaId) => AREA_BY_ID[areaId]?.product || '';
/** Productos de guía que le sirven a un agente de la Mesa chica. */
export const guidesForMesa = (mesaArea) => PROFESSOR_AREAS.filter((row) => row.mesa.includes(mesaArea)).map((row) => row.product);

/** Todas las unidades de trabajo, en orden: primero las fichas (de a una familia por vez, alternando) y entre medio las áreas. */
export function expertUnits(docs = []) {
  const usable = docs.filter((doc) => String(doc.extracted_text ?? 'x').trim().length > 300 || doc.hasText);
  const docUnits = usable.flatMap((doc) => DOC_GROUPS.map((group) => ({ id: `doc:${doc.id}:${group.id}`, kind: 'doc', docId: doc.id, group: group.id, family: familyOf(doc), product: productFromDoc(doc) })));
  // Se alternan familias: así no se gasta todo en las 29 fichas de máquinas antes de mirar las resinas.
  const byFamily = new Map();
  for (const unit of docUnits) byFamily.set(unit.family, [...(byFamily.get(unit.family) || []), unit]);
  const interleaved = [];
  for (let index = 0; [...byFamily.values()].some((list) => index < list.length); index += 1) {
    for (const list of byFamily.values()) if (list[index]) interleaved.push(list[index]);
  }
  const areaUnits = PROFESSOR_AREAS.flatMap((row) => row.topics.map((topic, index) => ({ id: `area:${row.id}:${index}`, kind: 'area', area: row.id, topic, product: row.product })));
  // Una de área cada tres de fichas.
  const out = [];
  while (interleaved.length || areaUnits.length) {
    out.push(...interleaved.splice(0, 3));
    if (areaUnits.length) out.push(areaUnits.shift());
  }
  return out;
}

/** Avance por familia y por área (para la pantalla). */
export function expertProgress(units = [], { done = [], saved = {} } = {}) {
  const finished = new Set(done);
  const families = EXPERT_FAMILIES.map((row) => {
    const list = units.filter((unit) => unit.kind === 'doc' && unit.family === row.id);
    return { id: row.id, name: row.name, total: list.length, done: list.filter((unit) => finished.has(unit.id)).length, saved: Number(saved[row.id]) || 0 };
  });
  const areas = PROFESSOR_AREAS.map((row) => {
    const list = units.filter((unit) => unit.kind === 'area' && unit.area === row.id);
    return { id: row.id, name: row.name, total: list.length, done: list.filter((unit) => finished.has(unit.id)).length, saved: Number(saved[`area:${row.id}`]) || 0 };
  });
  return { families, areas };
}

// Costo estimado (US$) por unidad con Opus 5.5: generar (~6 mil tokens de entrada, ~2 mil de salida con el pensamiento)
// + revisar (~7 mil de entrada, ~800 de salida). Las guías de área leen menos texto.
export const EST_DOC_UNIT_USD = 0.11;
export const EST_AREA_UNIT_USD = 0.07;
export function expertsCostEstimate(units = []) {
  const total = units.reduce((sum, unit) => sum + (unit.kind === 'doc' ? EST_DOC_UNIT_USD : EST_AREA_UNIT_USD), 0);
  return Number(total.toFixed(2));
}
