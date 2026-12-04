// Preguntas para administración (04/12, Felipe): dudas sobre saldos y cuentas que tiene que responder administración
// (Juan Manuel, perfil Administrativo). Las preguntas de partida están acá; las respuestas y las preguntas nuevas se
// guardan en crm_system_status key «preguntas-administracion» (sin migración; escribe solo el servidor). Felipe las ve
// en la misma pantalla. Lógica pura: el servidor está en lib/admin-questions.mjs.

export const QUESTIONS_KEY = 'preguntas-administracion';
const clip = (value, max) => String(value ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);

/** Preguntas de partida. `datos` dice qué cuadro en vivo muestra la pantalla al lado de la pregunta. */
export const DEFAULT_QUESTIONS = [
  {
    id: 'corte-2026',
    titulo: 'Corte de saldos al 01/01/2026',
    texto: 'La consultora de finanzas dejó las cuentas en cero hasta diciembre/enero. Por eso la app da por compensado (ajuste de cuenta) todo comprobante de ANTES del 01/01/2026 que siga con saldo: no suma deuda ni saldo a favor, pero se sigue viendo en el historial. Abajo está cuánto cambia, por empresa, y qué clientes todavía figuran con saldo anterior en el reporte de Contabilium.',
    pregunta: '¿Te parece bien esta fecha (01/01/2026) u otra? Si es otra, indicá cuál.',
    datos: 'corte',
    campoFecha: true,
    orden: 1,
  },
  {
    id: 'nct-ajuste',
    titulo: 'Notas de crédito de «ajuste de cuenta corriente»',
    texto: 'Gaglio (NCT 0006-00000164), Rizzo (NCT 0006-00000161) y Bircher (NCT 0006-00000162) tienen una nota de crédito en pesos con un dólar viejo (entre 133 y 205). En Contabilium cada comprobante figura con saldo (sin aplicar), pero el reporte de saldos da a esos clientes en 0. La app hoy las muestra como saldo a favor (USD 11.642, 11.283 y 1.327).',
    pregunta: '¿Esas notas de crédito ya están aplicadas? ¿A qué comprobantes? Si están aplicadas, ¿se pueden imputar en Contabilium para que su saldo quede en 0?',
    datos: 'notas-ajuste',
    orden: 2,
  },
  {
    id: 'cobros-parciales',
    titulo: 'Cobros parciales o a cuenta sin imputar',
    texto: 'En estos clientes el reporte de Contabilium da MENOS deuda que la suma de sus facturas: hay cobros que se cargaron a cuenta pero no se imputaron a la factura (la factura sigue con todo su saldo). La API de Contabilium no da los recibos, así que la app no los ve. Medido el 04/12 en POLIPLAST: Wilson Adán Acosta Prieto (USD 4.379), Daira Maldonado Gándara (USD 1.500), Leonardelli Adrián (USD 165), Sumiagro Córdoba (USD 120), Tecnar (USD 94), Headway Holding (USD 41), Química Llana (USD 20). Además, 29 clientes con saldo a favor en Contabilium (anticipos) que la app no ve.',
    pregunta: '¿Se pueden imputar esos cobros a sus facturas en Contabilium? Así la app y Contabilium dan lo mismo.',
    datos: 'cobros',
    orden: 3,
  },
];

/** Respuesta limpia (lo que se guarda). */
export function cleanAnswer(input = {}, caller = {}, now = new Date()) {
  const texto = clip(input.texto, 2000);
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(input.fecha || '')) ? String(input.fecha) : '';
  if (!texto && !fecha) return { error: 'Escribí la respuesta.' };
  return { answer: { texto, fecha, by: String(caller.email || '').toLowerCase(), at: now.toISOString() } };
}

/** Pregunta nueva (solo administradores). */
export function cleanQuestion(input = {}, caller = {}, now = new Date()) {
  const titulo = clip(input.titulo, 120);
  const pregunta = clip(input.pregunta, 1000);
  if (titulo.length < 3 || pregunta.length < 5) return { error: 'Poné un título y la pregunta.' };
  return { question: { id: `p-${now.getTime().toString(36)}`, titulo, pregunta, texto: clip(input.texto, 2000), by: String(caller.email || '').toLowerCase(), at: now.toISOString(), orden: 100 } };
}

/** Junta las de partida con las nuevas y les pega su respuesta (la última y el historial). */
export function mergeQuestions(detail = {}) {
  const extra = Array.isArray(detail?.extra) ? detail.extra : [];
  const answers = detail?.answers && typeof detail.answers === 'object' ? detail.answers : {};
  const closed = detail?.closed && typeof detail.closed === 'object' ? detail.closed : {};
  return [...DEFAULT_QUESTIONS, ...extra]
    .map((question) => {
      const history = Array.isArray(answers[question.id]) ? answers[question.id] : [];
      return { ...question, respuestas: history, respuesta: history[history.length - 1] || null, cerrada: Boolean(closed[question.id]) };
    })
    .sort((a, b) => (a.cerrada - b.cerrada) || (Boolean(a.respuesta) - Boolean(b.respuesta)) || (a.orden || 100) - (b.orden || 100));
}

/** Suma una respuesta al historial (máx. 20 por pregunta). */
export function withAnswer(detail = {}, id, answer) {
  const answers = { ...(detail?.answers || {}) };
  answers[id] = [...(Array.isArray(answers[id]) ? answers[id] : []), answer].slice(-20);
  return { ...detail, answers };
}
