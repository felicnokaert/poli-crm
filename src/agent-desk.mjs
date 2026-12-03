// Mesa de agentes (3/12, Felipe: «todos los agentes trabajando sobre la empresa todo el día, proponiendo y preguntándome,
// con aprobación de una persona»). Acá vive lo que no depende de la base: quiénes son, qué vigilan, el banco de preguntas
// para llenarlos de información (se muestran de a 3 por día) y cómo se ordena y agrupa lo que proponen, para que Felipe
// vea primero lo importante y no 50 avisos sueltos.

export const RRHH_OWNER = 'felipe@grupopoliplast.com.ar';

export const AGENTS = [
  {
    id: 'asistente', name: 'Poli', role: 'Puerta de entrada', color: '#2563eb', stage: 'El chat de la app',
    watches: 'Recibe lo que pide cada persona y contesta con la ficha del agente que corresponde; lo difícil lo piensa con la mesa.',
    questions: [
      '¿Qué le pregunta más seguido el equipo al asistente y no sabe contestar?',
      '¿A quién derivo cuando nadie sabe la respuesta: a vos o a Yuliani?',
      '¿Querés un resumen diario de la mesa? ¿A qué hora y por dónde (CRM, mail, WhatsApp)?',
      '¿Hay temas que el asistente NO debe tocar nunca (precios especiales, sueldos, clientes puntuales)?',
      '¿Qué tono querés: formal, rioplatense de confianza o directo y corto?',
    ],
  },
  {
    id: 'lider', name: 'Líder', role: '7 hábitos', color: '#7c3aed', stage: 'Etapa 3',
    watches: 'Piedras grandes, cierre del día, tareas vencidas y en qué se traba el equipo.',
    questions: [
      '¿Cuáles son las 3 metas del trimestre que el equipo tiene que tener siempre a la vista?',
      '¿Cómo te gusta que te marquen una falencia: directo, con ejemplo o en privado?',
      '¿Qué reunión fija tiene el equipo (día y hora) para revisar la semana?',
      '¿Quién del equipo necesita más acompañamiento hoy y en qué?',
      '¿Qué cuenta como «semana ganada» para vos?',
      '¿Querés que el Líder también le escriba al equipo, o solo te propone a vos?',
    ],
  },
  {
    id: 'tesorero', name: 'Tesorero + Contador', role: 'Que no se escape nada', color: '#16a34a', stage: 'Trabaja solo (cada mañana)',
    watches: 'Cierre de mes en Contabilium: COT con IVA, facturas sin IVA o al 10,5 %, ND sin IVA y NC sin aplicar.',
    questions: [
      '¿Qué cuentas bancarias tiene cada empresa (POLIPLAST, COMARG, FOAMFACTORY, POLIOCHO) y cuál se usa para qué?',
      '¿Quién es el contador de la empresa y cada cuánto se reúnen?',
      '¿Qué productos se facturan al 10,5 % (máquinas, compresores…)? Con la lista confirmo solo.',
      'Las ND sin IVA, ¿son siempre intereses? ¿Las puedo dejar pasar sin avisar?',
      '¿Quién corrige los comprobantes en Contabilium cuando aviso: Nahuel, Brenda u otra persona?',
      '¿Qué saldo mínimo querés en cada cuenta antes de que te avise?',
      '¿Qué pagos fijos hay por mes (alquiler, impuestos, sueldos) y en qué fechas?',
    ],
  },
  {
    id: 'administracion', name: 'Administración', role: 'Recibos, pagos y facturación', color: '#0f766e', stage: 'Etapa 2',
    watches: 'Recibos de PoliRecibos, pagos a proveedores y facturas que faltan emitir.',
    questions: [
      '¿Quién emite los recibos y en cuántos días después de cobrar?',
      '¿Qué días se pagan los proveedores?',
      '¿Qué facturas se emiten a mano y cuáles salen solas (Mercado Libre)?',
      '¿Quién aprueba un pago grande y desde qué monto?',
      '¿Dónde se guardan las facturas de proveedores (Drive, mail, Contabilium)?',
    ],
  },
  {
    id: 'cobranzas', name: 'Cobranzas', role: 'Máx. 1 aviso por día por cliente', color: '#d97706', stage: 'Etapa 2 (con aprobación)',
    watches: 'Facturas vencidas, cheques por vencer y clientes con saldo; arma el aviso, una persona lo aprueba.',
    questions: [
      '¿Qué tono usamos con un cliente que debe: amable, firme o depende del cliente?',
      '¿Cuántos días de gracia damos después del vencimiento antes del primer aviso?',
      '¿Quién aprueba los primeros envíos de avisos?',
      '¿Por dónde avisamos: mail, WhatsApp o los dos?',
      '¿Hay clientes a los que nunca se les manda un aviso automático?',
      '¿Desde qué monto de deuda conviene llamar en vez de escribir?',
    ],
  },
  {
    id: 'ventas', name: 'Ventas', role: 'Estilo Girard / Covey', color: '#ed1c24', stage: 'Etapa 2',
    watches: 'Cola del día, clientes que se pasaron de su frecuencia y cotizaciones sin respuesta.',
    questions: [
      '¿Cuántos contactos por día por comercial te parece un buen número?',
      '¿Qué familia de productos hay que empujar este mes?',
      '¿Qué descuento máximo puede ofrecer un comercial sin preguntar?',
      '¿Qué clientes grandes no se tocan sin hablar con David o Juan?',
      '¿Cada cuánto querés el seguimiento de un cliente que compró (gracias, cómo le fue)?',
    ],
  },
  {
    id: 'compras', name: 'Compras y proveedores', role: 'Ayuda a Diego', color: '#0891b2', stage: 'Etapa 2',
    watches: 'Lo que se termina, órdenes de compra, facturas de proveedor y la importación.',
    questions: [
      '¿Cuáles son los 5 proveedores más importantes y quién habla con cada uno?',
      '¿Cuánto stock mínimo querés de lo que más se vende (en días)?',
      '¿Qué se importa, cada cuánto y con qué despachante?',
      '¿Qué condiciones de pago tenemos con cada proveedor?',
      '¿Hasta qué monto Diego puede comprar sin preguntar?',
      '¿Qué querés que negocie el agente: precio, plazo o las dos cosas?',
    ],
  },
  {
    id: 'marketing', name: 'Marketing', role: 'Aprende de Notion', color: '#db2777', stage: 'Etapa 3',
    watches: 'Notion «Bienvenidos equipo!» → cada marca → «Diseño y visuales», redes y publicaciones.',
    questions: [
      '¿Qué marcas priorizamos este trimestre (Poliplast, Resinplast, Penosil, Imperpur, RAPYP)?',
      '¿Cuántas publicaciones por semana por marca?',
      '¿Quién aprueba una pieza antes de publicarla?',
      '¿Qué campañas pagas están activas y con qué presupuesto?',
      '¿Qué competidor hace buen marketing y conviene mirar?',
    ],
  },
  {
    id: 'rrhh', name: 'RRHH', role: 'Muy sensible: solo Felipe', color: '#475569', stage: 'Etapa 4', private: true,
    watches: 'Vacaciones, feriados, horas extras, sueldos desde PDF y préstamos descontados del variable.',
    questions: [
      '¿Quién manda los PDF de sueldos y cuándo?',
      '¿Cómo es el esquema de comisiones (variable) de cada comercial?',
      '¿Desde qué cajas o cuentas se pagan los sueldos?',
      '¿Cómo se descuentan los préstamos del variable (cuotas, tope por mes)?',
      '¿Quién más puede ver RRHH además de vos?',
      '¿Cuántos días de vacaciones tiene cada persona y quién las aprueba?',
      '¿Cómo se registran hoy las horas extras?',
    ],
  },
];

export const AGENT_BY_ID = Object.fromEntries(AGENTS.map((agent) => [agent.id, agent]));
export const questionId = (agentId, index) => `${agentId}:q${index + 1}`;

export function canSeeAgent(agentId, email = '', rrhhReaders = []) {
  if (agentId !== 'rrhh') return true;
  const mine = String(email || '').toLowerCase();
  return mine === RRHH_OWNER || rrhhReaders.map((entry) => String(entry).toLowerCase()).includes(mine);
}

// Banco de preguntas: ronda entre agentes (empieza por uno distinto cada día) y de a 3 por día.
export function dailyQuestions({ today, answered = new Set(), answeredToday = 0, skipped = [], perDay = 3, visible = () => true } = {}) {
  const quota = Math.max(0, perDay - answeredToday);
  if (!quota) return [];
  const agents = AGENTS.filter((agent) => visible(agent.id));
  if (!agents.length) return [];
  const day = Math.floor(Date.parse(`${today}T12:00:00Z`) / 86400000) || 0;
  const start = day % agents.length;
  const rotated = [...agents.slice(start), ...agents.slice(0, start)];
  const queues = rotated.map((agent) => agent.questions.map((text, index) => ({ id: questionId(agent.id, index), agent: agent.id, text })).filter((q) => !answered.has(q.id) && !skipped.includes(q.id)));
  const out = [];
  for (let round = 0; out.length < quota && queues.some((queue) => queue.length > round); round += 1) {
    for (const queue of queues) {
      if (queue[round] && out.length < quota) out.push(queue[round]);
    }
  }
  return out;
}

const RANK = { alta: 0, media: 1, baja: 2 };
export const LEVELS = [
  { key: 'alta', label: 'Lo importante', help: 'Hay que corregirlo o decidirlo.' },
  { key: 'media', label: 'Para confirmar', help: 'Puede estar bien: confirmalo con un toque.' },
  { key: 'baja', label: 'Lo chico', help: 'Informativo, agrupado.' },
];

// Lo pendiente, ordenado y agrupado: lo importante suelto (hasta 6), el resto en grupos por agente y tema.
export function deskBoard(items = [], { filterAgent = '', maxLoose = 6 } = {}) {
  const pending = items
    .filter((item) => item.tipo === 'propuesta' && item.estado === 'pendiente' && (!filterAgent || item.agente === filterAgent))
    .sort((a, b) => (RANK[a.prioridad] ?? 1) - (RANK[b.prioridad] ?? 1) || String(b.creado || '').localeCompare(String(a.creado || '')));
  const levels = LEVELS.map((level) => {
    const mine = pending.filter((item) => (item.prioridad || 'media') === level.key);
    const groups = new Map();
    for (const item of mine) {
      const key = `${item.agente}|${item.grupo || item.id}`;
      if (!groups.has(key)) groups.set(key, { key, agente: item.agente, grupo: item.grupo || '', items: [] });
      groups.get(key).items.push(item);
    }
    let rows = [...groups.values()];
    if (level.key === 'alta' && mine.length <= maxLoose) rows = mine.map((item) => ({ key: item.id, agente: item.agente, grupo: item.grupo || '', items: [item] }));
    return { ...level, count: mine.length, rows };
  }).filter((level) => level.count);
  return { total: pending.length, levels };
}

// Resumen de una tarjeta: cuántas propuestas pendientes, preguntas abiertas y lo último que hizo (últimos 3 días).
export function agentSummary(agentId, items = [], { today } = {}) {
  const mine = items.filter((item) => item.agente === agentId);
  const pending = mine.filter((item) => item.tipo === 'propuesta' && item.estado === 'pendiente');
  const done = mine.filter((item) => item.tipo === 'hecho' && item.grupo !== 'arena').sort((a, b) => String(b.creado || '').localeCompare(String(a.creado || '')))[0] || null;
  const fresh = done && today && Date.parse(`${today}T12:00:00Z`) - Date.parse(done.creado) < 3 * 86400000 ? done : null;
  return {
    pending: pending.length,
    important: pending.filter((item) => item.prioridad === 'alta').length,
    openQuestions: mine.filter((item) => item.tipo === 'pregunta' && item.estado === 'pendiente').length,
    lastDone: fresh,
    answers: mine.filter((item) => item.tipo === 'pregunta' && item.estado === 'respondido' && item.respuesta).sort((a, b) => String(b.resuelto_at || '').localeCompare(String(a.resuelto_at || ''))),
  };
}

// Título de un grupo: «5 ND sin IVA (¿intereses?)» con el texto del primero si es uno solo.
export function groupTitle(row, labels = {}) {
  if (row.items.length === 1) return row.items[0].titulo;
  return `${row.items.length} · ${labels[row.grupo] || row.items[0].titulo.split(':')[0]}`;
}

export function isMissingTable(error) {
  const text = `${error?.code || ''} ${error?.message || ''}`;
  return /42P01|PGRST205|does not exist|Could not find the table/i.test(text);
}

// Consultas a la arena de Poli (agent_items tipo 'hecho', grupo 'arena'), las más nuevas primero, con filtro de texto y agente.
export function arenaHistory(items = [], { text = '', agent = '' } = {}) {
  const needle = String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  return items
    .filter((item) => item.tipo === 'hecho' && item.grupo === 'arena')
    .filter((item) => !agent || (item.datos?.agents || []).some((entry) => entry.id === agent))
    .filter((item) => !needle || `${item.titulo} ${item.detalle}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(needle))
    .sort((a, b) => String(b.creado || '').localeCompare(String(a.creado || '')));
}
