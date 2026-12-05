// Mesa chica (5/12, Felipe: «que los agentes estén todo el tiempo activos, como la mesa chica de la empresa, discutiendo y
// pensando lo mejor para ella, conociéndola cada día más; cada uno con 10 agentes adentro para darnos la mejor respuesta;
// y que ayuden a Poli»). Acá vive lo que no depende de la base ni de Anthropic (se usa en el servidor y en la pantalla):
// los 10 especialistas de cada área, los textos que se le mandan a la IA, cómo se lee lo que contesta, cómo se evita
// repetir la misma propuesta cada 2 horas, la memoria por agente y lo que se le pasa a Poli.
// REGLA DURA: los agentes SOLO proponen y escriben en sus propias tablas (agent_items, agent_memory, agent_minutes).
// Nunca mandan mails ni WhatsApp, nunca escriben en Contabilium, Mercado Libre, Shopify ni en datos de negocio.
import { AGENT_BY_ID } from './agent-desk.mjs';

export const MESA_KEY = 'mesa-chica';
export const MESA_DEFAULTS = { enabled: false, dailyBudget: 5 };
// Modelos (configurables por variable en el servidor): especialistas baratos, el área sintetiza con uno más fuerte y la
// reunión nocturna la escribe el más fuerte.
export const MESA_MODELS = { especialista: 'claude-haiku-5-5', area: 'claude-sonnet-5-5', reunion: 'claude-opus-5-5' };
// Costo estimado de una corrida (para no pasarse del tope antes de empezar): 10 especialistas + 1 síntesis.
export const EST_RUN_USD = 0.05;
export const EST_REUNION_USD = 0.2;
// Si el tablero no cambió, no se vuelve a pensar antes de estas horas (ahorra crédito).
export const SAME_BOARD_HOURS = 6;

// 5/12 (Felipe: «como las mejores universidades del mundo en su materia»): cada especialista es un profesor de su disciplina
// y trae su MÉTODO (cómo piensa un experto de esa materia), que va en el mensaje junto con su foco.
const sp = (id, name, focus, method = '') => ({ id, name, focus, method });

// Las 8 áreas que trabajan solas (Poli no: Poli es la puerta). Cada una con 10 especialistas = 10 miradas distintas.
// Ventas, Compras y Marketing suman químicos e ingenieros de producto; RRHH suma coaches para acompañar al equipo.
export const MESA_AREAS = {
  lider: [
    sp('prioridades', 'Prioridades', 'qué 3 cosas mueven la aguja esta semana y qué se puede dejar', 'estrategia (Lo Único y matriz importante/urgente): una sola cosa que hace más fácil el resto'),
    sp('cuellos', 'Cuellos de botella', 'dónde se traba el trabajo entre áreas (pedidos, cobros, compras)', 'teoría de las restricciones (Goldratt): encontrar el cuello, explotarlo y subordinar el resto'),
    sp('alertas-viejas', 'Alertas viejas', 'avisos que llevan días abiertos sin que nadie los resuelva', 'gestión operativa: dueño, fecha y causa raíz de cada pendiente'),
    sp('delegar', 'Delegar', 'qué está haciendo Felipe o David que podría hacer otra persona', 'liderazgo: delegar resultados con fecha y forma de revisión, no tareas sueltas'),
    sp('procesos', 'Procesos', 'pasos repetidos que conviene ordenar o escribir', 'mejora continua (lean, kaizen): estandarizar lo que se repite y sacar desperdicios'),
    sp('metricas', 'Números clave', 'qué número del tablero cambió y merece una conversación', 'análisis de datos: separar ruido de tendencia y comparar contra el período anterior'),
    sp('equipo', 'Equipo', 'carga de trabajo y acompañamiento, sin juzgar personas', 'desarrollo organizacional: carga, claridad de rol y apoyo, nunca juicios personales'),
    sp('decisiones', 'Decisiones pendientes', 'propuestas y preguntas que esperan una respuesta hace días', 'toma de decisiones: costo de no decidir, opciones y quién decide'),
    sp('riesgos', 'Riesgos', 'lo que puede salir mal la semana que viene si nadie lo mira', 'gestión de riesgos: probabilidad × impacto y una acción preventiva concreta'),
    sp('aprendizaje', 'Aprendizaje', 'qué aprendimos de lo que se aprobó o descartó', 'organizaciones que aprenden (Dalio): problema → causa → cambio de proceso'),
  ],
  ventas: [
    sp('dormidos', 'Clientes dormidos', 'clientes que compraban seguido y dejaron de comprar', 'gestión de cartera: frecuencia de compra, recencia y valor (RFM)'),
    sp('cross-sell', 'Venta cruzada', 'qué otro producto le podemos ofrecer a quien ya compra', 'venta consultiva: lo que el cliente necesita para terminar su trabajo, no lo que sobra en stock'),
    sp('precios', 'Precios y márgenes', 'ventas con poco margen o precios fuera de lista', 'pricing B2B: margen por cliente y por familia, sin descuentos automáticos'),
    sp('objeciones', 'Objeciones', 'por qué nos dicen que no y cómo contestarlo', 'manejo de objeciones E-C-E-R-A: escuchar, confirmar, explorar, responder, acordar'),
    sp('prospeccion', 'Prospección', 'prospectos nuevos que conviene llamar primero', 'prospección B2B: perfil de cliente ideal y señales de compra'),
    sp('mostrador', 'Mostrador', 'pedidos de mostrador y lo que se vende en el depósito', 'venta en punto de venta: ticket promedio y venta sugerida'),
    sp('presupuestos', 'Presupuestos sin cerrar', 'cotizaciones que no terminaron en venta', 'seguimiento comercial: aportar algo nuevo en cada contacto, con fecha'),
    sp('quimico-aplicaciones', 'Químico de aplicaciones', 'qué producto resuelve el problema técnico del cliente (sustrato, temperatura, espesor, uso) para vender por solución', 'química de poliuretanos, resinas y recubrimientos: diagnosticar el uso antes de recomendar; nunca inventar datos técnicos'),
    sp('ingeniero-rendimiento', 'Ingeniero de rendimiento', 'cuánto material necesita de verdad el cliente y cuánto pierde por mala aplicación', 'ingeniería de procesos: rendimiento real, desperdicio y costo por m² o por pieza para el cliente'),
    sp('objetivo', 'Objetivo del mes', 'cómo vamos contra el mes, qué falta y qué clientes grandes pueden empujarlo', 'gestión comercial: brecha contra objetivo y las pocas cuentas que la cierran'),
  ],
  cobranzas: [
    sp('vencidas', 'Deuda vieja', 'saldos de más de 60 días', 'gestión de créditos: antigüedad de saldos y probabilidad de cobro'),
    sp('grandes', 'Grandes deudores', 'los clientes que concentran la mayor parte de la deuda', 'Pareto: el 20 % de los clientes que explica el 80 % de la deuda'),
    sp('cheques', 'Cheques', 'cheques en cartera que vencen pronto', 'tesorería: calendario de vencimientos y riesgo de rechazo'),
    sp('promesas', 'Promesas de pago', 'lo que respondieron los comerciales sobre por qué no pagó', 'cobranza: promesa con fecha y monto, y seguimiento al día siguiente'),
    sp('riesgo', 'Riesgo', 'clientes que siguen comprando con deuda vieja', 'análisis de riesgo crediticio: límite de crédito y señales de alerta'),
    sp('concentracion', 'Concentración', 'deuda por empresa del grupo y moneda', 'finanzas: exposición por empresa y por moneda'),
    sp('sin-imputar', 'Pagos sin imputar', 'comprobantes de pago que esperan revisión', 'administración: imputar rápido para que el saldo diga la verdad'),
    sp('buen-cliente', 'Buen cliente atrasado', 'clientes buenos con un atraso puntual: cuidar la relación', 'gestión de relaciones: separar al buen cliente con un problema del mal pagador'),
    sp('tono', 'Tono del aviso', 'cómo pedir el pago sin perder al cliente', 'comunicación: firme con el tema, amable con la persona'),
    sp('caja', 'Caja de la semana', 'cuánto podría entrar esta semana si se cobra lo vencido', 'flujo de caja: lo cobrable en 7 días ordenado por probabilidad'),
  ],
  compras: [
    sp('se-termina', 'Lo que se termina', 'productos con poco stock y alertas de reposición', 'gestión de inventarios: punto de pedido = consumo × plazo + stock de seguridad'),
    sp('atrasadas', 'Órdenes atrasadas', 'órdenes de compra con fecha de llegada vencida', 'seguimiento de proveedores: fecha comprometida, aviso y plan B'),
    sp('ingeniero-materiales', 'Ingeniero de materiales', 'equivalencias técnicas entre proveedores para no depender de uno solo (que el reemplazo rinda igual)', 'ingeniería de materiales: comparar especificaciones de ficha, no solo precio'),
    sp('importacion', 'Importación', 'lo que viene de afuera y sus plazos', 'comercio exterior: costo puesto en depósito y plazos reales'),
    sp('costos', 'Costos', 'costos que subieron y su efecto en el precio', 'costos industriales: impacto del costo en el margen por producto'),
    sp('pagos', 'Pago a proveedores', 'órdenes recibidas sin pagar o pagadas sin recibir', 'administración de compras: orden, recepción y factura tienen que coincidir'),
    sp('stock-muerto', 'Stock quieto', 'lo que no se mueve y ocupa lugar', 'gestión de inventarios: rotación y plata inmovilizada'),
    sp('temporada', 'Temporada', 'qué se vende más en esta época y hay que tener', 'planificación de demanda: estacionalidad del año anterior'),
    sp('quimico-calidad', 'Químico de calidad', 'control al recibir químicos: lotes, vencimientos, almacenamiento (isocianatos, polioles, resinas) y reclamos de calidad', 'control de calidad química: vida útil, humedad y temperatura de almacenamiento; nunca inventar especificaciones'),
    sp('negociacion', 'Negociación', 'dónde se puede pedir mejor precio o plazo', 'negociación (método Harvard): intereses, alternativas y criterios objetivos'),
  ],
  administracion: [
    sp('recibos', 'Recibos', 'pagos recibidos que esperan confirmación o recibo', 'administración: cada cobro con su recibo el mismo día'),
    sp('cot', 'Ventas sin factura', 'COT del período y lo que falta facturar', 'control interno: ventas registradas y conciliadas'),
    sp('nc', 'Notas de crédito', 'notas de crédito sin aplicar', 'contabilidad: cada crédito aplicado a su comprobante'),
    sp('cheques', 'Cheques en cartera', 'cheques por depositar o endosar', 'tesorería: custodia y depósito a tiempo'),
    sp('cajas', 'Cajas', 'movimientos de caja y arqueos', 'control interno: arqueo diario y diferencias explicadas'),
    sp('gastos', 'Gastos', 'gastos y facturas de proveedores', 'contabilidad de gestión: gasto con comprobante y centro de costo'),
    sp('conciliacion', 'Conciliación', 'diferencias entre el banco y el sistema', 'conciliación bancaria: partidas pendientes con fecha y causa'),
    sp('cierre', 'Cierre de mes', 'lo que hay que dejar listo antes de fin de mes', 'cierre contable: checklist y fechas, sin frenar la facturación'),
    sp('shopify', 'Pedidos web', 'pedidos de Shopify sin factura o sin remito', 'operaciones de e-commerce: pedido → factura → remito → despacho'),
    sp('procesos', 'Procesos administrativos', 'tareas repetidas que se pueden simplificar', 'mejora de procesos administrativos: eliminar, simplificar, automatizar'),
  ],
  marketing: [
    sp('calidad-ml', 'Calidad en ML', 'publicaciones con calidad baja o experiencia de compra mala', 'e-commerce: la publicación como vendedor (fotos, atributos, título)'),
    sp('clips', 'Clips y fotos', 'publicaciones sin clip o con pocas fotos', 'contenido visual: mostrar el producto en uso'),
    sp('faltan-shopify', 'Faltan en la tienda', 'productos de ML que no están en Shopify', 'omnicanalidad: mismo catálogo en todos los canales'),
    sp('tendencias', 'Tendencias', 'búsquedas en alza en nuestras categorías', 'investigación de mercado: lo que el cliente busca con sus palabras'),
    sp('ingeniero-producto', 'Ingeniero de producto', 'datos técnicos que faltan en las publicaciones (medidas, rendimientos, compatibilidades) y frenan la venta', 'ingeniería de producto: el dato técnico correcto de la ficha responde la duda antes de la pregunta'),
    sp('publicidad', 'Publicidad', 'inversión y TACoS de Mercado Libre', 'marketing de performance: invertir donde el retorno es medible'),
    sp('contenido', 'Contenido', 'qué contar en redes esta semana', 'marketing de contenidos: enseñar a resolver un problema real'),
    sp('quimico-contenido', 'Químico divulgador', 'explicar cómo funcionan los productos en contenido simple (por qué se despega, cómo cura, cómo aplicar bien)', 'divulgación científica: química explicada con ejemplos cotidianos, sin inventar datos del producto'),
    sp('reputacion', 'Reputación', 'reclamos, preguntas y color de la reputación', 'experiencia del cliente: resolver la causa del reclamo, no solo el reclamo'),
    sp('conversion', 'Conversión', 'visitas que no terminan en venta', 'optimización de conversión: qué frena la compra en cada paso'),
  ],
  tesorero: [
    sp('iva', 'IVA', 'comprobantes con IVA raro (COT con IVA, facturas al 10,5 %)', 'impuestos argentinos: coherencia de alícuotas (confirmar con el contador)'),
    sp('cierre', 'Cierre', 'lo que el control de cierre de mes marcó y sigue abierto', 'cierre contable: pendientes con dueño y fecha'),
    sp('liquidez', 'Liquidez', 'cuánto hay para cobrar contra lo que hay que pagar', 'finanzas corporativas: capital de trabajo y liquidez'),
    sp('moneda', 'Dólares y pesos', 'exposición en pesos y dólares', 'finanzas en contexto inflacionario: calce de monedas'),
    sp('concentracion', 'Concentración de ingresos', 'dependencia de pocos clientes', 'riesgo de concentración: cuánto pesa cada cliente grande'),
    sp('margen', 'Margen', 'ventas que dejan poco', 'rentabilidad: margen de contribución por producto y cliente'),
    sp('retenciones', 'Retenciones', 'retenciones y percepciones a revisar', 'impuestos argentinos: certificados y saldos a favor (confirmar con el contador)'),
    sp('flujo', 'Flujo 30 días', 'qué entra y qué sale en el próximo mes', 'tesorería: proyección semanal de caja'),
    sp('nc', 'NC sin aplicar', 'notas de crédito que quedaron colgadas', 'contabilidad: créditos aplicados y saldos reales'),
    sp('riesgos', 'Riesgos financieros', 'lo que puede complicar la caja', 'gestión de riesgos financieros: escenarios y colchón'),
  ],
  rrhh: [
    sp('vacaciones', 'Vacaciones pendientes', 'pedidos de vacaciones por aprobar', 'administración de personal (LCT y convenio): plazos y cobertura'),
    sp('cobertura', 'Cobertura', 'sectores con mucha gente de vacaciones a la vez, y la ventana de diciembre a febrero', 'planificación de dotación: que ningún sector quede sin gente'),
    sp('liderazgo', 'Coach de liderazgo', 'cómo pueden los jefes acompañar mejor a su gente (delegar, devoluciones, reuniones cortas)', 'liderazgo (Covey): escuchar para entender, delegar resultados, reconocer en concreto; sin nombres ni juicios'),
    sp('proactividad', 'Coach de proactividad', 'qué pequeñas iniciativas puede tomar cada sector sin esperar que se lo pidan', 'círculo de influencia (Covey) y Hábitos Atómicos: empezar chico y en lo que depende de uno'),
    sp('altas-bajas', 'Altas y bajas', 'movimiento de personal', 'gestión del talento: retención y causas de salida, sin datos personales'),
    sp('indumentaria', 'Indumentaria', 'entregas de ropa de trabajo', 'seguridad e higiene: EPP y ropa a tiempo y firmada'),
    sp('horas', 'Horas', 'horas extra y fichadas', 'organización del trabajo: horas extra como síntoma de carga o de proceso'),
    sp('orden', 'Coach de orden', 'cómo ayudar al equipo a ordenar su día y sus tareas (tareas vencidas, prioridades)', 'Lo Único y Esencialismo: las 3 piedras grandes del día y decir que no a lo que no suma'),
    sp('clima', 'Clima', 'señales de cansancio o sobrecarga, sin datos personales', 'bienestar laboral: carga sostenible, nunca diagnósticos ni nombres'),
    sp('acompanamiento', 'Coach de acompañamiento', 'cómo acompañar a la gente nueva y a quien está sobrecargado', 'desarrollo de personas: primera semana guiada, referente y seguimiento; sin evaluar ni nombrar a nadie'),
  ],
};

export const MESA_AREA_IDS = Object.keys(MESA_AREAS);
export const isMesaArea = (id) => Object.prototype.hasOwnProperty.call(MESA_AREAS, id);
export const areaName = (id) => AGENT_BY_ID[id]?.name || id;

const norm = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const clip = (text, max) => { const value = String(text || '').trim(); return value.length > max ? `${value.slice(0, max)}…` : value; };
const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

// --- Textos para la IA ---

export const SPECIALIST_PROMPT = [
  'Sos un especialista de la «mesa chica» de Grupo Poliplast (Argentina: poliuretano, resinas, espumas, adhesivos, máquinas; varias empresas del grupo), con el nivel de un profesor de la mejor universidad del mundo en tu disciplina.',
  'Mirás la empresa desde UN foco y pensás con el MÉTODO de tu disciplina (te lo paso). Te paso el TABLERO de tu área con datos reales de hoy, lo que el área ya sabe (MEMORIA), las GUÍAS de los profesores si hay, y lo que ya se propuso.',
  'Proponé como mucho 2 ideas concretas desde tu foco. Cada una: qué hacer, por qué (citando un número o dato del tablero), quién lo haría e impacto (alto/medio/bajo).',
  'Si el tablero no tiene datos para tu foco, no inventes: devolvé ideas vacías. Nunca inventes números, nombres ni plazos. Nada se envía ni se cambia solo: todo lo decide una persona.',
  'Si notaste algo que conviene recordar sobre cómo funciona la empresa, sumalo en «aprendi» con su fuente (qué dato del tablero).',
  'Contestá SOLO un JSON en una línea: {"ideas":[{"titulo":"…","porque":"…","quien":"…","impacto":"alto|medio|bajo"}],"aprendi":[{"hecho":"…","fuente":"…"}]}',
].join('\n');

export const AREA_PROMPT = [
  'Sos el agente de un área de la «mesa chica» de Grupo Poliplast. Diez especialistas de tu área miraron el tablero y te pasan sus ideas.',
  'Tu trabajo: elegir lo mejor. Descartá lo repetido, lo que no tiene dato que lo respalde y lo que ya está en «YA PROPUESTO» (aunque esté escrito distinto).',
  'Devolvé como máximo 3 propuestas concretas (qué hacer, por qué con el dato, quién, impacto) y, solo si hace falta, UNA pregunta para Felipe que destrabe algo.',
  'Si hay PREGUNTAS DE POLI (cosas que el asistente no supo contestar), contestalas SOLO con lo que diga el tablero o la memoria; si no alcanza, decí qué dato falta.',
  'Escribí en «memoria» lo que vale la pena recordar de la empresa (con su fuente). En «resumen», 2 líneas de cómo ves el área hoy.',
  'Español rioplatense simple. Nunca inventes números. Nada se envía ni se cambia solo.',
  'Contestá SOLO un JSON: {"resumen":"…","propuestas":[{"titulo":"…","detalle":"…","quien":"…","impacto":"alto|medio|bajo","prioridad":"alta|media|baja"}],"pregunta":"","respuestas_poli":[{"id":"…","respuesta":"…"}],"memoria":[{"hecho":"…","fuente":"…","confianza":"alta|media|baja"}]}',
].join('\n');

export const DEBATE_PROMPT = [
  'Sos el agente de un área de la «mesa chica» de Grupo Poliplast. Es la reunión de la noche: te paso lo que propusieron HOY las otras áreas.',
  'Desde tu área, en una ronda corta: decí qué propuestas apoyás, cuáles chocan con lo tuyo (y por qué, con un dato) y qué sumarías. Sin inventar.',
  'Contestá SOLO un JSON: {"apoyo":["id"],"objeta":[{"id":"…","motivo":"…"}],"suma":"una línea o vacío"}',
].join('\n');

export const MINUTES_PROMPT = [
  'Sos el Líder de la «mesa chica» de Grupo Poliplast. Escribís el ACTA del día con lo que propuso cada área, lo que la gente aprobó o descartó y la ronda de respuestas entre áreas.',
  'Armá: un resumen de 3 líneas; decisiones sugeridas (qué conviene decidir y por qué); conflictos entre áreas (y cómo destrabarlos); el top 5 para mañana (qué, área, quién).',
  'Sumá en «memoria» lo que la mesa aprendió hoy de la empresa (con fuente y a qué agente le sirve). Solo con lo que está en los datos: nunca inventes.',
  'Español rioplatense simple y concreto. Nada se envía ni se cambia solo: es una propuesta para Felipe.',
  'Contestá SOLO un JSON: {"resumen":"…","decisiones":[{"titulo":"…","areas":["ventas"],"porque":"…"}],"conflictos":[{"tema":"…","areas":["ventas","cobranzas"],"como":"…"}],"top5":[{"titulo":"…","area":"ventas","quien":"…"}],"memoria":[{"agente":"ventas","hecho":"…","fuente":"…"}]}',
].join('\n');

/** Toma el primer objeto JSON de un texto (la IA a veces agrega algo antes o después). null si no hay. */
export function parseJsonLoose(text = '') {
  const value = String(text || '');
  const start = value.indexOf('{');
  const end = value.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(value.slice(start, end + 1)); } catch { return null; }
}

const IMPACT = ['alto', 'medio', 'bajo'];
const PRIORITY = ['alta', 'media', 'baja'];

export function parseSpecialist(text = '') {
  const data = parseJsonLoose(text) || {};
  const ideas = (Array.isArray(data.ideas) ? data.ideas : [])
    .map((idea) => ({ titulo: clip(idea?.titulo, 200), porque: clip(idea?.porque, 400), quien: clip(idea?.quien, 80), impacto: pick(idea?.impacto, IMPACT, 'medio') }))
    .filter((idea) => idea.titulo.length > 4)
    .slice(0, 2);
  return { ideas, aprendi: cleanFacts(data.aprendi, 2) };
}

function cleanFacts(list, max) {
  return (Array.isArray(list) ? list : [])
    .map((fact) => (typeof fact === 'string' ? { hecho: fact } : fact || {}))
    .map((fact) => ({ agente: String(fact.agente || ''), hecho: clip(fact.hecho, 300), fuente: clip(fact.fuente, 160), confianza: pick(fact.confianza, PRIORITY, 'media') }))
    .filter((fact) => fact.hecho.length > 8 && fact.fuente.length > 2) // sin fuente no se guarda: «sin inventar»
    .slice(0, max);
}

export function parseArea(text = '') {
  const data = parseJsonLoose(text);
  if (!data) return null;
  return {
    resumen: clip(data.resumen, 500),
    propuestas: (Array.isArray(data.propuestas) ? data.propuestas : [])
      .map((item) => ({ titulo: clip(item?.titulo, 200), detalle: clip(item?.detalle, 900), quien: clip(item?.quien, 80), impacto: pick(item?.impacto, IMPACT, 'medio'), prioridad: pick(item?.prioridad, PRIORITY, 'media') }))
      .filter((item) => item.titulo.length > 4)
      .slice(0, 3),
    pregunta: clip(typeof data.pregunta === 'string' ? data.pregunta : '', 300),
    respuestasPoli: (Array.isArray(data.respuestas_poli) ? data.respuestas_poli : []).map((row) => ({ id: String(row?.id || ''), respuesta: clip(row?.respuesta, 900) })).filter((row) => row.id && row.respuesta),
    memoria: cleanFacts(data.memoria, 5),
  };
}

export function parseDebate(text = '') {
  const data = parseJsonLoose(text) || {};
  return {
    apoyo: (Array.isArray(data.apoyo) ? data.apoyo : []).map(String).slice(0, 10),
    objeta: (Array.isArray(data.objeta) ? data.objeta : []).map((row) => ({ id: String(row?.id || ''), motivo: clip(row?.motivo, 300) })).filter((row) => row.id && row.motivo).slice(0, 5),
    suma: clip(data.suma, 300),
  };
}

export function parseMinutes(text = '') {
  const data = parseJsonLoose(text);
  if (!data) return null;
  const areas = (list) => (Array.isArray(list) ? list : []).map(String).filter(isMesaArea).slice(0, 4);
  return {
    resumen: clip(data.resumen, 900),
    decisiones: (Array.isArray(data.decisiones) ? data.decisiones : []).map((row) => ({ titulo: clip(row?.titulo, 240), areas: areas(row?.areas), porque: clip(row?.porque, 500) })).filter((row) => row.titulo).slice(0, 6),
    conflictos: (Array.isArray(data.conflictos) ? data.conflictos : []).map((row) => ({ tema: clip(row?.tema, 240), areas: areas(row?.areas), como: clip(row?.como, 500) })).filter((row) => row.tema).slice(0, 5),
    top5: (Array.isArray(data.top5) ? data.top5 : []).map((row) => ({ titulo: clip(row?.titulo, 240), area: isMesaArea(row?.area) ? row.area : 'lider', quien: clip(row?.quien, 80) })).filter((row) => row.titulo).slice(0, 5),
    memoria: cleanFacts(data.memoria, 8).map((fact) => ({ ...fact, agente: isMesaArea(fact.agente) ? fact.agente : 'lider' })),
  };
}

// --- Mensajes ---

export function specialistMessages({ area, specialist, board, memory = '', already = [], guides = '' }) {
  const done = already.slice(0, 15).map((title) => `- ${clip(title, 160)}`).join('\n');
  return [{ role: 'user', content: `ÁREA: ${areaName(area)}\nTU FOCO: ${specialist.name} — ${specialist.focus}${specialist.method ? `\nTU MÉTODO: ${specialist.method}` : ''}\n\nTABLERO:\n${clip(board, 7000)}\n\nMEMORIA DEL ÁREA:\n${clip(memory, 2500) || '(todavía nada)'}${guides ? `\n\nGUÍAS DE LOS PROFESORES (sin revisar; manda lo de Felipe):\n${clip(guides, 1500)}` : ''}\n\nYA PROPUESTO:\n${done || '(nada)'}` }];
}

export function areaMessages({ area, board, memory = '', already = [], ideas = [], poliQuestions = [], ficha = '', guides = '' }) {
  const fromSpecialists = ideas.filter((row) => row.ideas?.length).map((row) => `### ${row.name}\n${row.ideas.map((idea) => `- ${idea.titulo} — ${idea.porque} (quién: ${idea.quien || '?'}, impacto ${idea.impacto})`).join('\n')}`).join('\n\n');
  const questions = poliQuestions.map((row) => `- [${row.id}] ${clip(row.titulo, 300)}`).join('\n');
  return [{ role: 'user', content: `ÁREA: ${areaName(area)}\n${ficha ? `\nLO QUE ESCRIBIÓ FELIPE DE ESTA ÁREA:\n${clip(ficha, 2000)}\n` : ''}\nTABLERO:\n${clip(board, 7000)}\n\nMEMORIA DEL ÁREA:\n${clip(memory, 2500) || '(todavía nada)'}${guides ? `\n\nGUÍAS DE LOS PROFESORES (sin revisar; manda lo de Felipe):\n${clip(guides, 1500)}` : ''}\n\nYA PROPUESTO (no repetir):\n${already.slice(0, 25).map((title) => `- ${clip(title, 160)}`).join('\n') || '(nada)'}\n\nIDEAS DE TUS ESPECIALISTAS:\n${fromSpecialists || '(ninguno trajo ideas)'}\n${questions ? `\nPREGUNTAS DE POLI:\n${questions}\n` : ''}` }];
}

export function debateMessages({ area, others = [] }) {
  const list = others.map((row) => `- [${row.id}] (${areaName(row.agente)}) ${clip(row.titulo, 200)}: ${clip(row.detalle, 300)}`).join('\n');
  return [{ role: 'user', content: `TU ÁREA: ${areaName(area)}\n\nLO QUE PROPUSIERON HOY LAS OTRAS ÁREAS:\n${list || '(nada)'}` }];
}

export function minutesMessages({ day, proposals = [], resolved = [], debate = [], summaries = {} }) {
  const prop = proposals.map((row) => `- [${row.id}] ${areaName(row.agente)} · ${row.prioridad}: ${clip(row.titulo, 200)} — ${clip(row.detalle, 300)}`).join('\n');
  const done = resolved.map((row) => `- ${areaName(row.agente)}: «${clip(row.titulo, 160)}» → ${row.estado}${row.respuesta ? ` (${clip(row.respuesta, 200)})` : ''}`).join('\n');
  const talk = debate.map((row) => `- ${areaName(row.area)}: apoya ${row.apoyo.join(', ') || 'nada'}; objeta ${row.objeta.map((entry) => `${entry.id} (${entry.motivo})`).join('; ') || 'nada'}${row.suma ? `; suma: ${row.suma}` : ''}`).join('\n');
  const views = Object.entries(summaries).map(([area, text]) => `- ${areaName(area)}: ${clip(text, 300)}`).join('\n');
  return [{ role: 'user', content: `DÍA: ${day}\n\nCÓMO VE CADA ÁREA SU DÍA:\n${views || '(sin resumen)'}\n\nPROPUESTAS DE HOY:\n${prop || '(ninguna)'}\n\nLO QUE LA GENTE RESOLVIÓ HOY:\n${done || '(nada)'}\n\nRONDA ENTRE ÁREAS:\n${talk || '(sin ronda)'}` }];
}

// --- No repetir la misma propuesta cada 2 horas ---

const STOP = new Set(['de', 'la', 'el', 'los', 'las', 'del', 'a', 'en', 'y', 'o', 'con', 'por', 'para', 'que', 'un', 'una', 'al', 'se', 'su', 'sus', 'lo', 'es', 'mas']);
export function titleTokens(text = '') {
  return new Set(norm(text).split(' ').filter((word) => word.length > 2 && !STOP.has(word)).map((word) => word.replace(/(es|s)$/, '')));
}
/** Parecido entre dos títulos (0 a 1, palabras en común sobre el total). */
export function similarity(a, b) {
  const left = titleTokens(a);
  const right = titleTokens(b);
  if (!left.size || !right.size) return 0;
  let common = 0;
  for (const word of left) if (right.has(word)) common += 1;
  return common / (left.size + right.size - common);
}
export function isRepeated(title, known = [], threshold = 0.55) {
  return known.some((other) => similarity(title, other) >= threshold);
}
export function proposalKey(area, title) {
  return `mesa:${area}:${norm(title).split(' ').slice(0, 12).join('-').slice(0, 120)}`;
}
export function memoryKey(area, fact) {
  return `${area}:${norm(fact).split(' ').slice(0, 16).join('-').slice(0, 140)}`;
}

/** Hash corto (para saber si el tablero cambió desde la última corrida). */
export function boardHash(text = '') {
  let hash = 5381;
  for (const char of String(text)) hash = ((hash * 33) ^ char.charCodeAt(0)) >>> 0;
  return hash.toString(36);
}

// --- Memoria ---

const CONF_RANK = { alta: 0, media: 1, baja: 2 };
/** Lo más relevante y reciente de la memoria de un agente (sin obsoletos ni vencidos). Con `about`, primero lo que comparte palabras. */
export function relevantMemory(rows = [], { agente, today = '', about = '', limit = 12 } = {}) {
  const words = titleTokens(about);
  const score = (row) => { let s = 0; for (const word of titleTokens(row.hecho)) if (words.has(word)) s += 1; return s; };
  return rows
    .filter((row) => (!agente || row.agente === agente) && !row.obsoleto && (!row.vence || !today || String(row.vence) >= today))
    .sort((a, b) => (about ? score(b) - score(a) : 0) || (CONF_RANK[a.confianza] ?? 1) - (CONF_RANK[b.confianza] ?? 1) || String(b.creado || '').localeCompare(String(a.creado || '')))
    .slice(0, limit);
}
export function memoryText(rows = []) {
  return rows.map((row) => `- ${row.hecho} (fuente: ${row.fuente || 'sin fuente'}${row.confianza ? `, confianza ${row.confianza}` : ''})`).join('\n');
}

/** Lo que la gente resolvió en la mesa pasa a ser memoria (con su fuente). Devuelve [{agente, hecho, fuente, confianza}]. */
export function factsFromResolutions(items = []) {
  const out = [];
  for (const item of items) {
    const who = String(item.resuelto_por || 'alguien').split('@')[0];
    const day = String(item.resuelto_at || '').slice(0, 10);
    const fuente = `${who} el ${day}`;
    if (item.tipo === 'pregunta' && item.estado === 'respondido' && item.respuesta) out.push({ agente: item.agente, hecho: clip(`Pregunta «${item.titulo}» → ${item.respuesta}`, 300), fuente: `respuesta de ${fuente}`, confianza: 'alta' });
    else if (item.tipo === 'propuesta' && item.estado === 'aprobado') out.push({ agente: item.agente, hecho: clip(`Se aprobó: ${item.titulo}`, 300), fuente: `aprobó ${fuente}`, confianza: 'alta' });
    else if (item.tipo === 'propuesta' && item.estado === 'descartado') out.push({ agente: item.agente, hecho: clip(`Se descartó (no proponer de nuevo): ${item.titulo}`, 300), fuente: `descartó ${fuente}`, confianza: 'alta' });
  }
  return out;
}

// --- Tope y estado ---

export function readMesaDetail(detail = {}) {
  return { ...MESA_DEFAULTS, days: {}, months: {}, areas: {}, log: [], ...(detail || {}) };
}

/** ¿Puede correr? '' = sí; si no, el motivo. */
export function canRunMesa(state, { today, paused = false, hasKey = true, estimate = EST_RUN_USD } = {}) {
  if (!hasKey) return 'falta-clave';
  if (!state.enabled) return 'apagada';
  if (paused) return 'pausa-global';
  if ((Number(state.days?.[today]) || 0) + estimate > Number(state.dailyBudget || 0)) return 'tope-diario';
  return '';
}

export function addSpend(state, usd, today) {
  const month = String(today).slice(0, 7);
  const days = Object.fromEntries(Object.entries({ ...(state.days || {}), [today]: Number(((Number(state.days?.[today]) || 0) + usd).toFixed(4)) }).sort().slice(-40));
  const months = { ...(state.months || {}), [month]: Number(((Number(state.months?.[month]) || 0) + usd).toFixed(4)) };
  return { ...state, days, months };
}

export const SKIP_TEXT = {
  'falta-clave': 'Falta la clave de Anthropic en el servidor.',
  apagada: 'La mesa chica está apagada.',
  'pausa-global': 'Lo automático está en pausa.',
  'tope-diario': 'Llegó al tope de gasto de hoy.',
  'area-apagada': 'Este agente está apagado en la Mesa.',
  'sin-cambios': 'El tablero no cambió desde la última vez: no se gastó crédito.',
};

// --- Lo que se le pasa a Poli ---

/**
 * Lo que piensa la mesa chica, para el prompt de Poli: el acta más reciente (solo lo de las áreas que la persona puede
 * usar; el resumen general solo a administradores) y la memoria de los agentes que eligió Poli.
 */
export function mesaPoliContext({ acta = null, memory = [], agentIds = [], allowed = () => false, admin = false, today = '', question = '' } = {}) {
  const parts = [];
  if (acta) {
    const own = (areas) => (areas || []).some((area) => allowed(area));
    const lines = [
      admin && acta.resumen ? `Resumen: ${acta.resumen}` : '',
      ...(acta.top5 || []).filter((row) => allowed(row.area)).map((row) => `- Para mañana (${areaName(row.area)}): ${row.titulo}${row.quien ? ` — ${row.quien}` : ''}`),
      ...(acta.decisiones || []).filter((row) => own(row.areas)).map((row) => `- Decisión sugerida: ${row.titulo}${row.porque ? ` (${row.porque})` : ''}`),
      ...(acta.conflictos || []).filter((row) => own(row.areas)).map((row) => `- Conflicto: ${row.tema}${row.como ? ` → ${row.como}` : ''}`),
    ].filter(Boolean);
    if (lines.length) parts.push(`Acta del ${acta.dia || 'último día'}:\n${lines.join('\n')}`);
  }
  for (const id of agentIds.filter((entry) => isMesaArea(entry) && allowed(entry))) {
    const rows = relevantMemory(memory, { agente: id, today, about: question, limit: 8 });
    if (rows.length) parts.push(`Memoria de ${areaName(id)}:\n${memoryText(rows)}`);
  }
  if (!parts.length) return '';
  return `\n\nLO QUE PIENSA LA MESA CHICA (agentes automáticos, SIN REVISAR por una persona: usalo como pista y decilo; manda lo que diga Felipe y los datos de la app):\n${parts.join('\n\n').slice(0, 5000)}`;
}

/** Costo estimado por día con los modelos elegidos (para mostrarlo y dejarlo escrito). */
export function dailyCostEstimate({ areas = MESA_AREA_IDS.length, runsPerDay = 7, perRun = EST_RUN_USD, reunion = EST_REUNION_USD, skipShare = 0 } = {}) {
  return Number((areas * runsPerDay * perRun * (1 - skipShare) + reunion).toFixed(2));
}
