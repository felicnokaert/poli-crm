// 06/12 (hoja de ruta «Academia de Mercado Libre propia, sin consultoras», investigación del 2/12): 8 lecciones cortas
// dentro de Academia → pestaña «Mercado Libre». El índice sigue el temario del curso Marketplace Manager de Milbrands
// (auditoría de cuenta, embudo, rentabilidad, posventa y reputación, logística, Product Ads, organización del equipo),
// pero el contenido es PROPIO y está atado a nuestras pantallas: cada lección abre la pantalla real de la app.
//
// Regla: no inventar números ni reglas de Mercado Libre. Lo que es de ML y puede cambiar va con «Según la doc
// oficial, verificar» y un link (verify). Los números que sí aparecen son NUESTROS (medidos en nuestras cuentas o
// reglas que decidió Felipe) y lo dicen.
//
// El progreso de cada persona vive en su espacio de trabajo: data.academiaMl = { lessons: { [id]: { answers, best,
// practiceAt, doneAt, updatedAt } } }. mergeAcademiaMl (lo usa src/workspace.mjs) junta dos copias: por lección gana
// la más nueva. Sin imports a propósito (lo importa workspace.mjs).

export const DOC_DEVELOPERS = 'https://developers.mercadolibre.com.ar/es_ar/';
export const DOC_SELLERS = 'https://vendedores.mercadolibre.com.ar/';
export const DOC_ADS = 'https://www.google.com/search?q=Mercado+Ads+Academy';

// go: adónde lleva el botón. view = pantalla de la app; tab = pestaña de Mercado Libre; productosTab / gerenciaTab
// para Productos y Gerencia (los abre App.jsx con la misma memoria que usan las alertas y el RADAR).
const ML = (tab, label) => ({ label, go: { view: 'mercadolibre', tab } });

export const ML_LESSONS = [
  {
    id: 'auditoria',
    title: 'Auditoría de la cuenta en 5 minutos',
    minutes: 5,
    que: 'Mirar la cuenta como la mira un comprador y como la mide Mercado Libre: reputación (el color del termómetro), ventas y visitas de los últimos 30 días, preguntas sin responder y cuántas publicaciones tienen algo para arreglar.',
    plata: 'Una cuenta con reputación baja o con muchas publicaciones flojas vende menos aunque tenga buen precio. Revisar una vez por semana evita enterarse tarde, cuando la caída ya se ve en la facturación.',
    pasos: [
      'Abrí Mercado Libre → Resumen y elegí tu cuenta (cada cuenta tiene su color).',
      'Anotá: color de reputación, ventas y visitas de 30 días y si hay alertas arriba.',
      'Abrí Productos → Mejoras: es la lista única de lo que falta arreglar en Mercado Libre y Shopify, con el % de publicaciones «limpias».',
    ],
    abrir: [ML('resumen', 'Abrir Resumen de Mercado Libre'), { label: 'Abrir Productos → Mejoras', go: { view: 'productos', productosTab: 'mejoras' } }],
    practica: 'Hacé la auditoría de UNA cuenta: anotá el color de reputación, el % de publicaciones limpias y el problema que más se repite en Mejoras. Mandáselo a tu jefe en un mensaje de 3 líneas.',
    verificar: { texto: 'Cómo calcula Mercado Libre la reputación y qué pesa en el color: según la doc oficial, verificar (cambia seguido).', url: DOC_SELLERS },
    quiz: [
      { q: '¿Dónde está la lista única de lo que hay que arreglar en las publicaciones?', options: ['En Productos → Mejoras', 'En una planilla aparte', 'Solo en el panel de Mercado Libre'], answer: 0, why: 'Mejoras junta Mercado Libre y Shopify en una sola lista, con lo accionable primero.' },
      { q: '¿Cada cuánto conviene hacer esta auditoría?', options: ['Una vez por año', 'Una vez por semana', 'Solo cuando bajan las ventas'], answer: 1, why: 'Semanal: así se ve el problema antes de que llegue a la facturación.' },
      { q: 'Si una cuenta tiene buen precio pero reputación baja…', options: ['Vende igual, el precio manda', 'Puede vender menos: el comprador y Mercado Libre miran la reputación', 'La reputación solo importa en Full'], answer: 1, why: 'La reputación pesa en la confianza del comprador y en cómo te muestra Mercado Libre.' },
    ],
  },
  {
    id: 'embudo',
    title: 'El embudo: de visitas a ventas',
    minutes: 5,
    que: 'Toda venta pasa por tres pasos: alguien VE la publicación (visita), se CONVENCE (fotos, precio, envío, descripción, preguntas) y COMPRA. La conversión es ventas ÷ visitas.',
    plata: 'Si las visitas siguen iguales y las ventas bajan, el problema no es de tráfico: es de la publicación (precio, stock, envío, fotos). Pasó en POLIPLAST en octubre: visitas estables y conversión de 2,1 % a 1,1 % (medición nuestra del 31/10).',
    pasos: [
      'En Mercado Libre → Resumen mirá visitas, ventas y conversión de 30 días de tu cuenta.',
      'Muchas visitas y pocas ventas = revisar la publicación. Pocas visitas = revisar título, categoría, publicidad.',
      'En Productos → Mejoras está «Visitas sin ventas»: las publicaciones que atraen gente y no venden.',
    ],
    abrir: [ML('resumen', 'Abrir Resumen (visitas y conversión)'), { label: 'Abrir Productos → Mejoras', go: { view: 'productos', productosTab: 'mejoras' } }],
    practica: 'Buscá 3 publicaciones con muchas visitas y sin ventas (Mejoras → «Visitas sin ventas»). Para cada una, escribí una posible causa: precio, sin stock, envío, fotos o descripción.',
    verificar: { texto: 'Cómo cuenta Mercado Libre una visita y qué hace con el posicionamiento: según la doc oficial, verificar.', url: DOC_DEVELOPERS },
    quiz: [
      { q: 'La conversión es…', options: ['Visitas ÷ ventas', 'Ventas ÷ visitas', 'Ventas − visitas'], answer: 1, why: 'De cada 100 visitas, cuántas terminan en venta.' },
      { q: 'Visitas iguales y ventas en baja. ¿Dónde mirás primero?', options: ['En la publicación: precio, stock, envío, fotos', 'En conseguir más tráfico', 'En nada, es temporada'], answer: 0, why: 'Si la gente llega pero no compra, el problema está en lo que ve al llegar.' },
      { q: '¿Dónde ves las publicaciones que atraen gente y no venden?', options: ['En Productos → Mejoras', 'En Facturación', 'En Tareas'], answer: 0, why: 'Mejoras tiene el problema «Visitas sin ventas».' },
    ],
  },
  {
    id: 'calidad-clips',
    title: 'Calidad de la publicación y clips',
    minutes: 5,
    que: 'Mercado Libre le pone a cada publicación una calidad (Básica, Estándar o Profesional) con una lista de lo que falta: fotos, atributos, descripción y, entre otras cosas, un clip (video corto). La app lee esa calidad todos los días.',
    plata: 'Una publicación incompleta compite peor contra la de otro vendedor que vende lo mismo. Cuando a una publicación le falta el clip, el aviso de Mercado Libre dice textualmente «Creá un video para no perder ventas».',
    pasos: [
      'En Mercado Libre → Publicaciones está la columna Clip (la app la llena sola leyendo la calidad).',
      'En el RADAR (filtrado a Mercado Libre) aparecen las publicaciones sin clip con más ventas: son las que más conviene hacer primero.',
      'Calidad menor a Profesional figura en Productos → Mejoras, con la acción que pide Mercado Libre.',
    ],
    abrir: [ML('publicaciones', 'Abrir Publicaciones (columna Clip)'), ML('radar', 'Abrir RADAR de Mercado Libre')],
    practica: 'Elegí 3 publicaciones sin clip del RADAR (las que más venden) y anotalas para grabarles el clip. Si sos administrador, marcalas en Publicaciones cuando el clip esté subido.',
    verificar: { texto: 'Requisitos del clip (duración, formato) y cómo se calcula la calidad: según la doc oficial, verificar.', url: DOC_SELLERS },
    quiz: [
      { q: '¿Cómo sabe la app si una publicación tiene clip?', options: ['Lo carga alguien a mano siempre', 'Lo lee de la calidad que informa Mercado Libre', 'No se puede saber'], answer: 1, why: 'La calidad trae la regla del video: cumplida = tiene clip. La carga a mano quedó de respaldo.' },
      { q: '¿Por cuáles conviene empezar a grabar clips?', options: ['Por las que menos venden', 'Por las que más venden y no tienen clip', 'Por cualquiera'], answer: 1, why: 'El mismo esfuerzo rinde más donde ya hay ventas.' },
      { q: 'Los niveles de calidad son…', options: ['Bronce, plata y oro', 'Básica, Estándar y Profesional', 'Del 1 al 5'], answer: 1, why: 'Es lo que muestra Mercado Libre y lo que lee la app.' },
    ],
  },
  {
    id: 'catalogo',
    title: 'Catálogo: quién gana la venta',
    minutes: 5,
    que: 'En el catálogo, varias publicaciones del MISMO producto compiten en una sola página y Mercado Libre elige una ganadora que se lleva el botón de compra. La app muestra en qué productos ganamos, compartimos o perdemos y el precio para ganar.',
    plata: 'En un producto de catálogo, si no ganás, casi no te ven. Es la única forma que nos deja Mercado Libre de mirar a la competencia: buscar publicaciones de otros vendedores está bloqueado para nuestra app.',
    pasos: [
      'Abrí Mercado Libre → Mercado → Competencia → «Catálogo: quién gana».',
      'Mirá los productos donde perdemos y el «precio para ganar».',
      'Antes de bajar un precio, fijate cuánto queda por unidad (lección de rentabilidad): ganar el catálogo perdiendo plata no sirve.',
    ],
    abrir: [ML('competencia', 'Abrir Competencia (catálogo)')],
    practica: 'Encontrá 1 producto donde perdemos el catálogo. Anotá nuestro precio, el precio para ganar y la diferencia en %. ¿Lo bajarías? Escribí por qué sí o por qué no.',
    verificar: { texto: 'Qué factores usa Mercado Libre para elegir la ganadora además del precio (envío, reputación, etc.): según la doc oficial, verificar.', url: DOC_DEVELOPERS },
    quiz: [
      { q: 'En catálogo, la publicación ganadora…', options: ['Se lleva el botón de compra', 'Paga menos comisión', 'Aparece en la portada'], answer: 0, why: 'Varias compiten por el mismo producto y una gana el botón de compra.' },
      { q: '¿Por qué miramos la competencia por el catálogo y no con búsquedas?', options: ['Porque es más lindo', 'Porque Mercado Libre bloquea buscar publicaciones ajenas a nuestra app', 'Porque no hay competencia'], answer: 1, why: 'Lo probamos: la búsqueda da «prohibido» con todas las cuentas.' },
      { q: 'Antes de bajar el precio para ganar el catálogo…', options: ['Lo bajo y listo', 'Miro cuánto queda por unidad después de comisión y envío', 'Le pregunto a la competencia'], answer: 1, why: 'Ganar vendiendo a pérdida no conviene.' },
    ],
  },
  {
    id: 'rentabilidad',
    title: 'Rentabilidad por publicación',
    minutes: 5,
    que: 'Lo que queda de una venta = precio − comisión de Mercado Libre − envío que pagamos − costo del producto. La app usa la comisión REAL de las ventas de 30 días, no una estimada. Si falta un dato, dice «sin medir», nunca 0.',
    plata: 'Vender mucho no es ganar mucho. Medido en nuestras cuentas el 20/11: la comisión promedio fue 19,1 % en Clásica y 25,5 % en Premium (cuotas sin interés). Premium vendió más unidades, pero cada venta deja menos.',
    pasos: [
      'Abrí Gerencia → Canales → «Por publicación (ML)» (si lo tenés habilitado) o Productos y canales → Productos.',
      'Por cada publicación mirá precio, comisión, envío y lo que queda por unidad.',
      'Compará Clásica contra Premium del mismo producto: ¿la diferencia de ventas paga la comisión más alta?',
    ],
    abrir: [{ label: 'Abrir Gerencia → Por publicación (ML)', go: { view: 'gerencia', gerenciaTab: 'canales/ganancia-ml' } }, { label: 'Abrir Productos (dónde conviene)', go: { view: 'productos' } }],
    practica: 'Elegí 3 publicaciones que vendan bien. Para cada una anotá lo que queda por unidad. Si alguna dice «sin medir», anotá qué dato falta (costo, envío o comisión).',
    verificar: { texto: 'Tabla de comisiones por categoría y tipo de publicación: según la doc oficial, verificar (cambian por categoría y fecha).', url: DOC_SELLERS },
    quiz: [
      { q: 'Lo que queda de una venta es…', options: ['El precio', 'Precio − comisión − envío − costo', 'Precio − IVA'], answer: 1, why: 'Es la cuenta que usa la app por publicación.' },
      { q: 'Si falta el costo de un producto, la app muestra…', options: ['0', '«Sin medir»', 'Un promedio inventado'], answer: 1, why: 'Un 0 engaña: parece que no gana nada. «Sin medir» avisa que falta el dato.' },
      { q: 'En nuestras cuentas (20/11), ¿qué tipo de publicación pagó más comisión?', options: ['Clásica', 'Premium (cuotas sin interés)', 'Pagaron lo mismo'], answer: 1, why: 'Premium 25,5 % contra 19,1 % de Clásica: las cuotas sin interés las pagamos nosotros.' },
    ],
  },
  {
    id: 'posventa',
    title: 'Preguntas, posventa, reputación y quién hace qué',
    minutes: 5,
    que: 'Responder rápido y bien las preguntas, cuidar los reclamos y ordenar quién hace cada cosa. En Poliplast las preguntas y reclamos de Mercado Libre los atiende Brenda; el resto ayuda mejorando las descripciones para que haya menos preguntas.',
    plata: 'Una pregunta sin responder es una venta que se va a otro vendedor. Un reclamo mal llevado baja la reputación y eso afecta a TODAS las publicaciones de la cuenta.',
    pasos: [
      'Mercado Libre → Preguntas: las preguntas sin responder de todas las cuentas, para contestarlas desde la app.',
      'Mercado Libre → Publicaciones → «Lo que preguntan»: lo que la gente pregunta seguido y NO está en la descripción.',
      'Si una respuesta se repite, que pase a la descripción: menos preguntas y compras más rápidas.',
    ],
    abrir: [ML('responder', 'Abrir Preguntas'), ML('preguntas', 'Abrir «Lo que preguntan»')],
    practica: 'Leé 5 preguntas repetidas en «Lo que preguntan» y elegí una que debería estar en la descripción. Escribí el texto corto para sumarla y pasáselo a Brenda.',
    verificar: { texto: 'Plazos de respuesta, reclamos y cómo pesan en la reputación: según la doc oficial, verificar.', url: DOC_SELLERS },
    quiz: [
      { q: '¿Quién atiende las preguntas y reclamos de Mercado Libre?', options: ['Felipe', 'Brenda', 'Cada vendedor'], answer: 1, why: 'Así está organizado: Brenda, siempre al día.' },
      { q: 'Si una pregunta se repite mucho…', options: ['Se responde cada vez', 'Conviene sumar la respuesta a la descripción', 'Se ignora'], answer: 1, why: 'Menos preguntas y el comprador decide antes.' },
      { q: 'Un reclamo mal llevado afecta…', options: ['Solo a esa publicación', 'A la reputación de toda la cuenta', 'A nada'], answer: 1, why: 'La reputación es de la cuenta, no de una publicación.' },
    ],
  },
  {
    id: 'logistica',
    title: 'Logística: Full, Flex y colecta',
    minutes: 5,
    que: 'Tres formas de despachar. Full: la mercadería está en el depósito de Mercado Libre y ellos preparan y envían. Colecta: preparamos nosotros y Mercado Libre la retira. Flex: entregamos nosotros en el día, en zonas cercanas.',
    plata: 'El envío cambia lo que queda de cada venta y la velocidad de entrega cambia cuánto se vende. En Full además hay que vigilar el stock: sin stock la publicación deja de vender, y el stock que queda mucho tiempo allá puede generar cargos.',
    pasos: [
      'Mercado Libre → Publicaciones → Full: qué tenemos en Full y cuánto stock queda.',
      'Etiquetas (Logística) muestra lo que hay que preparar para colecta y Flex.',
      'El costo de envío que pagamos se ve en la rentabilidad por publicación.',
    ],
    abrir: [ML('full', 'Abrir Publicaciones → Full'), ML('publicaciones', 'Abrir Publicaciones')],
    practica: 'En Full, buscá 3 publicaciones con poco stock y que vendan. Anotá cuántos días de stock les quedan al ritmo actual y pasáselo a quien repone.',
    verificar: { texto: 'Condiciones de Full (cargos por almacenamiento y stock antiguo), zonas y horarios de Flex y colecta: según la doc oficial, verificar.', url: DOC_SELLERS },
    quiz: [
      { q: 'En Full, ¿quién prepara y envía?', options: ['Nosotros', 'Mercado Libre, desde su depósito', 'El comprador lo retira'], answer: 1, why: 'Por eso hay que mandar stock y vigilarlo.' },
      { q: 'Flex es…', options: ['Entregar nosotros en el día en zonas cercanas', 'Que retire Mercado Libre', 'Un tipo de publicidad'], answer: 0, why: 'Flex = entrega propia.' },
      { q: 'Colecta es…', options: ['Mercado Libre retira lo que preparamos', 'Entrega en el día', 'Retiro en sucursal'], answer: 0, why: 'Preparamos nosotros y pasa Mercado Libre a buscarlo.' },
    ],
  },
  {
    id: 'publicidad',
    title: 'Product Ads y TACoS',
    minutes: 5,
    que: 'Product Ads es la publicidad dentro de Mercado Libre. Dos números: ACOS = inversión ÷ ventas que vinieron por la publicidad. TACoS = inversión ÷ TODAS las ventas de la cuenta. La app muestra el TACoS por cuenta con nuestro objetivo: menos de 17 %.',
    plata: 'La publicidad puede traer ventas que igual iban a llegar. El TACoS dice cuánto de lo que vendemos se va en publicidad; si sube y las ventas no, estamos pagando de más. Si no hay dato, la app dice «sin datos», nunca 0 %.',
    pasos: [
      'Mercado Libre → Resumen: tarjeta TACoS por cuenta (en rojo si pasa el 17 %).',
      'Mercado Libre → Publicidad (Felipe): campañas, presupuesto y ROAS.',
      'Regla de la casa: subir presupuesto de a poco (+20 %) en lo que supera el objetivo y medir 7 días; no tocar lo que todavía «aprende».',
    ],
    abrir: [ML('resumen', 'Abrir Resumen (TACoS)'), ML('publicidad', 'Abrir Publicidad')],
    practica: 'Mirá el TACoS de cada cuenta. ¿Cuál está más lejos del 17 %? Escribí una idea para bajarlo (pausar algo que no vende o mejorar la publicación que más gasta).',
    verificar: { texto: 'Cómo funcionan las campañas, el ACOS objetivo y la fase de aprendizaje: Mercado Ads Academy (gratis), verificar.', url: DOC_ADS },
    quiz: [
      { q: 'TACoS es…', options: ['Inversión ÷ ventas por publicidad', 'Inversión ÷ todas las ventas de la cuenta', 'Ventas ÷ visitas'], answer: 1, why: 'El ACOS mira solo las ventas de publicidad; el TACoS, todas.' },
      { q: 'Nuestro objetivo de TACoS es…', options: ['Menos de 17 %', 'Más de 50 %', 'No hay objetivo'], answer: 0, why: 'Es el objetivo que usa la tarjeta de la app.' },
      { q: 'Si una campaña supera el objetivo, la regla de la casa es…', options: ['Duplicar el presupuesto', 'Subir de a poco (+20 %) y medir 7 días', 'Pausarla'], answer: 1, why: 'Subir gradual evita romper lo que anda.' },
    ],
  },
];

export const LESSON_IDS = ML_LESSONS.map((lesson) => lesson.id);
export const PASS_SCORE = 2; // de 3 preguntas

const isoOrEmpty = (value) => (typeof value === 'string' && value ? value : '');

// Limpia lo guardado: solo lecciones conocidas y respuestas válidas.
export function normalizeProgress(raw) {
  const lessons = {};
  const source = raw && typeof raw === 'object' && raw.lessons && typeof raw.lessons === 'object' ? raw.lessons : {};
  for (const lesson of ML_LESSONS) {
    const row = source[lesson.id];
    if (!row || typeof row !== 'object') continue;
    const answers = {};
    for (const [key, value] of Object.entries(row.answers || {})) {
      const index = Number(key);
      const choice = Number(value);
      if (Number.isInteger(index) && index >= 0 && index < lesson.quiz.length && Number.isInteger(choice) && choice >= 0 && choice < lesson.quiz[index].options.length) answers[index] = choice;
    }
    lessons[lesson.id] = {
      answers,
      best: Math.max(0, Math.min(lesson.quiz.length, Number(row.best) || 0)),
      practiceAt: isoOrEmpty(row.practiceAt),
      doneAt: isoOrEmpty(row.doneAt),
      updatedAt: isoOrEmpty(row.updatedAt),
    };
  }
  return { lessons };
}

export function scoreOf(lesson, answers = {}) {
  return lesson.quiz.reduce((sum, item, index) => sum + (answers[index] === item.answer ? 1 : 0), 0);
}

export function lessonState(progress, id) {
  const lesson = ML_LESSONS.find((item) => item.id === id);
  const row = normalizeProgress(progress).lessons[id];
  if (!lesson || !row) return { status: 'nueva', answered: 0, score: 0, best: 0, practice: false };
  const answered = Object.keys(row.answers).length;
  const passed = row.best >= PASS_SCORE;
  const practice = Boolean(row.practiceAt);
  const status = passed && practice ? 'hecha' : answered || practice ? 'empezada' : 'nueva';
  return { status, answered, score: scoreOf(lesson, row.answers), best: row.best, practice };
}

// Respuesta a una pregunta: se puede cambiar (reintentar); el mejor puntaje queda.
export function answerQuestion(progress, id, index, choice, now = new Date().toISOString()) {
  const lesson = ML_LESSONS.find((item) => item.id === id);
  const base = normalizeProgress(progress);
  if (!lesson || !lesson.quiz[index] || !(choice >= 0 && choice < lesson.quiz[index].options.length)) return base;
  const row = base.lessons[id] || { answers: {}, best: 0, practiceAt: '', doneAt: '', updatedAt: '' };
  const answers = { ...row.answers, [index]: choice };
  const complete = Object.keys(answers).length === lesson.quiz.length;
  const best = complete ? Math.max(row.best, scoreOf(lesson, answers)) : row.best;
  const next = { ...row, answers, best, updatedAt: now };
  next.doneAt = !next.doneAt && best >= PASS_SCORE && next.practiceAt ? now : next.doneAt;
  return { lessons: { ...base.lessons, [id]: next } };
}

export function resetQuiz(progress, id, now = new Date().toISOString()) {
  const base = normalizeProgress(progress);
  const row = base.lessons[id];
  if (!row) return base;
  return { lessons: { ...base.lessons, [id]: { ...row, answers: {}, updatedAt: now } } };
}

export function togglePractice(progress, id, done, now = new Date().toISOString()) {
  if (!LESSON_IDS.includes(id)) return normalizeProgress(progress);
  const base = normalizeProgress(progress);
  const row = base.lessons[id] || { answers: {}, best: 0, practiceAt: '', doneAt: '', updatedAt: '' };
  const practiceAt = done ? row.practiceAt || now : '';
  const doneAt = practiceAt && row.best >= PASS_SCORE ? row.doneAt || now : '';
  return { lessons: { ...base.lessons, [id]: { ...row, practiceAt, doneAt, updatedAt: now } } };
}

export function progressSummary(progress) {
  const states = ML_LESSONS.map((lesson) => lessonState(progress, lesson.id));
  const done = states.filter((state) => state.status === 'hecha').length;
  const next = ML_LESSONS.find((lesson, index) => states[index].status !== 'hecha') || null;
  return { done, total: ML_LESSONS.length, percent: Math.round((done / ML_LESSONS.length) * 100), next };
}

// Junta la copia de este navegador con la de la base: por lección gana la más nueva (updatedAt).
export function mergeAcademiaMl(remote, local) {
  const a = normalizeProgress(remote).lessons;
  const b = normalizeProgress(local).lessons;
  const lessons = {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!a[id]) lessons[id] = b[id];
    else if (!b[id]) lessons[id] = a[id];
    else lessons[id] = String(b[id].updatedAt) >= String(a[id].updatedAt) ? b[id] : a[id];
  }
  return { lessons };
}
