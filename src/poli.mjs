// Poli (3/12, Felipe: «Mesa de agentes + Poli: un asistente real, una sola puerta»). Lo que no depende de la base ni de
// Anthropic y se usa en el navegador y en el servidor: a qué agente de la mesa le toca la pregunta (el «sombrero»), quién
// puede usar cada agente, qué preguntas son difíciles (van a la arena), cómo se arma la ficha y cuánto cuesta cada consulta.
// Los agentes son los de la Mesa (src/agent-desk.mjs): Poli es su puerta, la Mesa es donde se ven y editan sus fichas.
import { AGENT_BY_ID, canSeeAgent } from './agent-desk.mjs';

const norm = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Palabras (comienzo de palabra, sin acentos) que llevan a cada agente. Las frases cuentan doble.
export const POLI_TOPICS = {
  cobranzas: ['cobr', 'deud', 'debe ', 'deben ', 'nos debe', 'moros', 'vencid', 'cheque', 'echeq', 'cuenta corriente', 'saldo', 'reclamar el pago', 'aviso de pago', 'atrasad'],
  tesorero: ['iva ', 'cierre de mes', 'nota de credito', 'nota de debito', 'cot ', 'impuest', 'retencion', 'percepcion', 'contab', 'contador', 'arca', 'afip', 'flujo de caja', 'caja', 'banco', 'tesorer', 'liquidez', 'balance', 'margen', 'rentabil'],
  administracion: ['recibo', 'factur', 'comprobante', 'emitir', 'pago a proveedor', 'pagar a', 'gasto', 'administra', 'transferencia', 'orden de pago'],
  compras: ['proveedor', 'orden de compra', 'comprar a', 'compras', 'reponer', 'reposicion', 'se termina', 'stock minimo', 'import', 'despachante', 'china', 'costo de compra', 'negociar con'],
  ventas: ['vend', 'venta', 'cliente', 'cotiz', 'presupuesto', 'prospect', 'descuento', 'seguimiento', 'oferta', 'objecion', 'precio', 'cerrar la venta', 'cartera', 'llamar a', 'compro', 'pedido'],
  marketing: ['marketing', 'redes', 'instagram', 'facebook', 'tiktok', 'publicacion', 'campana', 'publicidad', 'anuncio', 'diseno', 'contenido', 'marca', 'shopify', 'seo', 'notion', 'posteo', 'video', 'clip'],
  rrhh: ['vacacion', 'sueldo', 'licencia', 'horas extra', 'legajo', 'empleado', 'contratar', 'despid', 'aguinaldo', 'prestamo', 'indumentaria', 'rrhh', 'recursos humanos', 'fichaje', 'ausencia', 'convenio', 'liquidacion de sueldo'],
  lider: ['equipo', 'organiz', 'priorid', 'delegar', 'reunion', 'habito', 'meta ', 'metas', 'objetivo', 'lider', 'motivar', 'proceso', 'falencia', 'semana', 'foco', 'plan del dia', 'piedras grandes', 'organigrama', 'responsable'],
  // 07/12: Producción (dosificado, kits, armado, carrozados) y Sistemas y procesos (la app, conexiones, automatizaciones).
  produccion: ['produccion', 'producir', 'dosific', 'fraccion', 'armado de kit', 'armar kits', 'carrozad', 'inyeccion de', 'cuello de botella', 'desperdicio', 'seguridad e higiene', 'toyota', 'ford', '5s', 'smed', 'six sigma', 'linea de produccion'],
  sistemas: ['sistema', 'la app', 'pantalla', 'automatiz', 'integracion', 'conexion', 'no anda', 'no funciona', 'error en la app', 'permiso', 'bpmn', 'circuito', 'pedido de mejora', 'kaizen', 'usabilidad'],
  // 07/12: Imaginación e ideas (qué implementar, automatizar o mejorar; tendencias y experimentos).
  ideas: ['idea', 'imagin', 'innov', 'tendencia', 'que podemos implementar', 'que mas podemos', 'oportunidad', 'experimento', 'probar algo nuevo', 'benchmark', 'que hacen otras', 'design thinking', 'oceano azul', 'disrupt', 'jobs to be done', 'lean startup', 'scamper'],
  // 5/12: coach para todos (organizarse, liderar, acompañar). Va último: si empata con el Líder (CEO), gana el Líder.
  coach: ['coach', 'proactiv', 'acompan', 'procrastin', 'liderazgo', 'feedback', 'devolucion a', 'estres', 'agobiad', 'me ordeno', 'ordenar mi dia', 'habitos de trabajo', 'no llego'],
};

// Módulos de la app que habilitan cada agente (alcanza con uno). null = cualquiera del equipo.
// RRHH no va por módulo: solo Felipe y los lectores que él marca en la Mesa (igual que puede_ver_rrhh()).
export const AGENT_MODULES = {
  asistente: null,
  lider: ['tasks'],
  ventas: ['sales', 'clients', 'quoter'],
  marketing: ['mercadolibre', 'shopify', 'sales'],
  compras: ['compras'],
  cobranzas: ['recibos', 'facturacion'],
  administracion: ['facturacion', 'recibos', 'gastos'],
  tesorero: ['facturacion', 'gerencia'],
  coach: null,
  produccion: ['stock', 'entregas', 'compras'],
  sistemas: ['tasks'],
  ideas: ['tasks'],
};

// Roles que nunca usan agentes de oficina (expedicion@ y el depósito: solo el asistente general, sin arena).
export const FLOOR_ROLES = new Set(['expedicion']);

/** Puntaje de cada agente para la pregunta (y lo último de la charla, que pesa menos). */
export function routeTopics(question = '', history = []) {
  const text = ` ${norm(question)} `;
  const before = ` ${norm(history.filter((turn) => turn?.role === 'user').slice(-2).map((turn) => turn.text).join(' '))} `;
  const scores = [];
  for (const [id, words] of Object.entries(POLI_TOPICS)) {
    let score = 0;
    for (const word of words) {
      const weight = word.includes(' ') ? 2 : 1;
      const pattern = new RegExp(`[^a-z0-9]${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ $/, '(?![a-z0-9])')}`);
      if (pattern.test(text)) score += weight;
      else if (pattern.test(before)) score += weight / 2;
    }
    if (score > 0) scores.push({ id, score });
  }
  return scores.sort((a, b) => b.score - a.score || Object.keys(POLI_TOPICS).indexOf(a.id) - Object.keys(POLI_TOPICS).indexOf(b.id));
}

/**
 * ¿Puede esta persona usar el agente? who = { email, admin, role, allows(module) → bool, rrhhReaders }.
 * Inactivos (apagados en la Mesa) no se usan.
 */
export function agentAllowed(agentId, who = {}, profiles = {}) {
  if (!AGENT_BY_ID[agentId]) return false;
  if (profiles[agentId] && profiles[agentId].activo === false && agentId !== 'asistente') return false;
  if (agentId === 'asistente') return true;
  if (FLOOR_ROLES.has(who.role)) return false;
  if (agentId === 'rrhh') return canSeeAgent('rrhh', who.email, who.rrhhReaders || []);
  if (who.admin) return true;
  const modules = AGENT_MODULES[agentId];
  if (!modules) return true;
  const allows = typeof who.allows === 'function' ? who.allows : () => false;
  return modules.some((module) => allows(module));
}

/** Modo normal: el sombrero principal (y un segundo si la pregunta toca dos temas con fuerza parecida). */
export function pickAgents(question, who = {}, { history = [], profiles = {}, max = 2 } = {}) {
  const ranked = routeTopics(question, history).filter((entry) => agentAllowed(entry.id, who, profiles));
  if (!ranked.length) return ['asistente'];
  const top = ranked[0].score;
  return ranked.filter((entry, index) => index === 0 || entry.score >= Math.max(1, top * 0.6)).slice(0, max).map((entry) => entry.id);
}

// Si la pregunta no alcanza a 3 temas, la mesa se completa con estos (en orden), si la persona los puede usar.
export const ARENA_FILL = ['lider', 'ventas', 'administracion', 'tesorero', 'compras', 'marketing', 'cobranzas'];

/** Arena: de 3 a 5 agentes relevantes que la persona puede usar. Menos de 2 = no hay mesa para armar. */
export function arenaAgents(question, who = {}, { history = [], profiles = {}, min = 3, max = 5 } = {}) {
  if (FLOOR_ROLES.has(who.role)) return [];
  const chosen = routeTopics(question, history).map((entry) => entry.id).filter((id) => agentAllowed(id, who, profiles)).slice(0, max);
  for (const id of ARENA_FILL) {
    if (chosen.length >= min) break;
    if (!chosen.includes(id) && agentAllowed(id, who, profiles)) chosen.push(id);
  }
  return chosen.length >= 2 ? chosen : [];
}

// Preguntas que conviene pensar con la mesa: decisiones, estrategia, comparar opciones, o muy largas.
const HARD = /\b(que (me |nos |te )?conviene|conviene mas|estrategia|que harias|como encaro|como encarar|pros y contras|ventajas y desventajas|decidir|decision|plan para|como organizo|como organizar|que priorizo|como mejoro|como mejorar|que hacemos con|vale la pena|es buena idea|deberia|deberiamos|riesgos?)\b/;
export function isHardQuestion(question = '') {
  const text = norm(question);
  if (text.length > 280) return true;
  return HARD.test(text);
}

/** La ficha de la Mesa (jsonb) en texto para el prompt: cada clave con texto, sin vacíos, recortada. */
export function fichaText(ficha = {}, limit = 3500) {
  if (!ficha || typeof ficha !== 'object') return '';
  const label = (key) => key === 'notas' ? 'Notas de Felipe' : key.startsWith('procesos') ? 'Cómo trabaja hoy la empresa' : key.replace(/_/g, ' ');
  const out = Object.entries(ficha)
    .filter(([, value]) => typeof value === 'string' ? value.trim() : Array.isArray(value) && value.length)
    .map(([key, value]) => `${label(key)}: ${Array.isArray(value) ? value.join('; ') : String(value).trim()}`)
    .join('\n');
  return out.length > limit ? `${out.slice(0, limit)}…` : out;
}

/** Lo que respondió la mesa (preguntas del banco ya contestadas) también es parte de lo que sabe el agente. */
export function answersText(items = [], agentId, limit = 1500) {
  const out = items
    .filter((item) => item.agente === agentId && item.tipo === 'pregunta' && item.estado === 'respondido' && item.respuesta)
    .map((item) => `- ${item.titulo} → ${String(item.respuesta).trim()}`)
    .join('\n');
  return out.length > limit ? `${out.slice(0, limit)}…` : out;
}

export function agentLabel(agentId) {
  const agent = AGENT_BY_ID[agentId];
  if (!agent) return { id: agentId, name: agentId, color: '#6b7280' };
  return { id: agent.id, name: agent.id === 'asistente' ? 'Poli' : agent.name, color: agent.color };
}

// Precios por millón de tokens (US$, entrada / salida). El pensamiento se cobra como salida (ya viene en output_tokens).
export const MODEL_PRICES = [
  [/^claude-haiku-5/, 0.1, 0.5],
  [/^claude-haiku-4/, 1, 5],
  [/^claude-sonnet-5/, 2, 10],
  [/^claude-sonnet-4/, 3, 15],
  [/^claude-opus-5-5/, 4, 20],
  [/^claude-opus/, 5, 25],
  [/^claude-(fable|mythos)-5-2/, 8, 40],
  [/^claude-(fable|mythos)/, 10, 50],
];
export function estimateUsd(model, usage = {}) {
  const row = MODEL_PRICES.find(([pattern]) => pattern.test(String(model || ''))) || [null, 4, 20];
  const input = Number(usage.input ?? usage.input_tokens) || 0;
  const output = Number(usage.output ?? usage.output_tokens) || 0;
  return (input * row[1] + output * row[2]) / 1e6;
}

export const formatUsd = (usd) => `US$ ${(Number(usd) || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 3 })}`;
