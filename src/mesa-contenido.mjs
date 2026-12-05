// Genio CM de Marketing en la mesa chica (07/12, Felipe: «el mejor community manager: conoce el mercado, qué se hace
// viral, cómo escribir ganchos; plan de contenido por cuenta, estados de WhatsApp, TikTok, Shorts y Reels; vinculado con
// Notion, aprendiendo de lo creado»). Lo que no depende de la base: las cuentas de cada marca, la temporada, el tablero de
// contenido y cómo se leen las piezas del plan. SOLO PROPONE: nunca publica ni escribe en Notion ni en redes.

const clip = (text, max) => { const value = String(text || '').replace(/\s+/g, ' ').trim(); return value.length > max ? `${value.slice(0, max)}…` : value; };
const section = (title, lines) => `## ${title}\n${lines.filter(Boolean).join('\n') || '(sin datos)'}`;

// Las cuentas de cada marca (docs/PLAN_INSTAGRAM_FACEBOOK_2026-10-31.md: mismo usuario en Instagram y Facebook).
export const BRAND_ACCOUNTS = [
  { marca: 'Grupo Poliplast', usuario: 'grupopoliplast', publico: 'aplicadores y fabricantes: poliuretano, kits dosificados, institucional del grupo' },
  { marca: 'Resinplast', usuario: 'resinplast1', publico: 'resinas epoxi y poliéster, fibra de vidrio, náutica, artesanos y reparación' },
  { marca: 'Imperpur', usuario: 'imperpur', publico: 'impermeabilización y carrozados (planchas de poliuretano para cajas)' },
  { marca: 'PURMAC', usuario: 'purmac_', publico: 'máquinas de proyección e inyección de poliuretano y repuestos' },
  { marca: 'RAPYP', usuario: 'rapyp.red', publico: 'red de aplicadores de poliuretano y poliurea: obras terminadas y aplicadores' },
  { marca: 'Foam Factory', usuario: 'foamfactory_', publico: 'espumas, almohadas y productos para el hogar' },
];
export const CM_CHANNELS = ['Reel de Instagram/Facebook', 'TikTok', 'YouTube Shorts', 'Carrusel', 'Historia', 'Estado de WhatsApp', 'Difusión de WhatsApp'];

export const SOCIAL_METRICS_MISSING = 'No hay API de Instagram, Facebook, TikTok ni YouTube conectada: NO hay métricas de redes (alcance, guardados, compartidos, retención). No las supongas: medí con lo que hay y pedí el acceso o la exportación.';
export const METRICS_QUESTION = 'Genio CM (Marketing): para medir qué contenido funciona necesito las métricas de redes, y hoy no hay ninguna conectada. ¿Me pasás una de estas? (a) acceso a Meta Business Suite de las 6 cuentas (Instagram profesional vinculado a su página) para leer alcance, guardados, compartidos y retención de Reels; (b) cada lunes, la exportación de «Estadísticas» de Meta Business Suite y de TikTok Studio (CSV de los últimos 7 días); (c) si hay YouTube, YouTube Studio → Estadísticas → Exportar. Mientras tanto mido con lo que vende y lo que preguntan en Mercado Libre.';
export const METRICS_QUESTION_KEY = 'mesa:marketing:pregunta-metricas-redes';
export const NOTION_FACT = { hecho: 'Falta conectar Notion (NOTION_TOKEN y NOTION_CONTENT_DB en Vercel): el Genio CM trabaja sin ver lo que ya se creó.', fuente: 'configuración del servidor', confianza: 'alta' };

// Temporada (calendario general de Argentina, no sale de nuestras ventas: va marcado «verificar con ventas»).
const SEASONS = [
  { months: [12, 1, 2], name: 'verano', temas: 'piletas (reparación con resina y fibra), náutica y tablas de surf, techos antes de las tormentas, cámaras y cajas de frío, vacaciones del equipo' },
  { months: [3, 4, 5], name: 'otoño', temas: 'aislación térmica antes del frío, techos y filtraciones por lluvias, vuelta al trabajo de obras' },
  { months: [6, 7, 8], name: 'invierno', temas: 'aislación térmica (espuma proyectada, calefacción que se escapa), condensación y humedad, colchones y almohadas' },
  { months: [9, 10, 11], name: 'primavera', temas: 'preparar piletas y lanchas para la temporada, techos antes del verano, obras que arrancan' },
];
export function seasonFor(today = '') {
  const month = Number(String(today).slice(5, 7)) || 1;
  return SEASONS.find((row) => row.months.includes(month)) || SEASONS[0];
}

/** Lo que más se vende el último mes (contabilium_ventas_por_codigo), para elegir qué mostrar. */
export function bestSellers(rows = [], limit = 8) {
  return rows.filter((row) => Number(row.unidades_1m) > 0)
    .sort((a, b) => Number(b.unidades_1m) - Number(a.unidades_1m))
    .slice(0, limit)
    .map((row) => ({ codigo: row.codigo, nombre: clip(row.nombre, 70), unidades: Number(row.unidades_1m) }));
}

/** Tablero de contenido del Genio CM: cuentas, temporada, lo que más se vende, lo nuevo, métricas y Notion. */
export function contentSection({ today = '', ventas = null, nuevos = null, notion = '' } = {}) {
  const season = seasonFor(today);
  const top = ventas ? bestSellers(ventas) : [];
  return section('Contenido y redes (Genio CM)', [
    `Cuentas (mismo usuario en Instagram y Facebook): ${BRAND_ACCOUNTS.map((row) => `${row.marca} @${row.usuario} (${row.publico})`).join('; ')}.`,
    `Formatos posibles: ${CM_CHANNELS.join(', ')}.`,
    `Temporada: ${season.name} → ${season.temas} (calendario general, verificar con ventas).`,
    ventas ? (top.length ? `Lo que más se vendió el último mes: ${top.map((row) => `${row.nombre} (${row.codigo}) ${row.unidades} u.`).join('; ')}.` : 'Ventas del último mes: sin datos.') : 'Ventas del último mes: no se pudieron leer.',
    nuevos ? (nuevos.length ? `Productos nuevos en el catálogo (45 días): ${nuevos.slice(0, 8).map((row) => `${clip(row.name, 60)} (${row.family || 'sin familia'})`).join('; ')}.` : 'Productos nuevos en el catálogo (45 días): ninguno.') : '',
    `Métricas de redes: ${SOCIAL_METRICS_MISSING}`,
    notion || '',
  ]);
}

// --- Las piezas del plan de contenido (las devuelve la síntesis del área) ---

/** Limpia las piezas de un plan: 3 a 5 por propuesta, cada una con cuenta, formato, gancho, guion y CTA. [] si no vienen. */
export function contentPieces(list) {
  return (Array.isArray(list) ? list : []).map((row) => ({
    cuenta: clip(row?.cuenta, 40), formato: clip(row?.formato, 40), gancho: clip(row?.gancho, 160),
    guion: clip(row?.guion, 300), cta: clip(row?.cta, 120),
  })).filter((row) => row.gancho.length > 4 && row.formato).slice(0, 5);
}

/** Las piezas como texto para el detalle de la propuesta (lo que ve la gente en la Mesa). */
export function piecesText(pieces = []) {
  return pieces.map((row, index) => `${index + 1}) ${row.formato}${row.cuenta ? ` · ${row.cuenta}` : ''} — Gancho: ${row.gancho}${row.guion ? ` · Guion: ${row.guion}` : ''}${row.cta ? ` · CTA: ${row.cta}` : ''}`).join('\n');
}

export const CM_TEMA = 'contenido';
export const MARKETING_ROLE = [
  'Sos Marketing. Tu especialista estrella es el Genio CM (community manager): cuando lo que trae es lo mejor, una de tus propuestas puede ser el PLAN DE CONTENIDO DE LA SEMANA de UNA cuenta.',
  'Esa propuesta lleva "tema":"contenido", el título «Plan de contenido: @cuenta, semana del <fecha>» y "piezas":[{"cuenta":"@…","formato":"Reel|TikTok|Short|Carrusel|Historia|Estado de WhatsApp|Difusión de WhatsApp","gancho":"lo que se dice o ve en los primeros 2 segundos","guion":"problema → demo → resultado, en una línea","cta":"…"}] (3 a 5 piezas).',
  'Usá datos reales del tablero (lo que más se vende, lo que preguntan en Mercado Libre, lo nuevo, la temporada). Números técnicos SOLO de las fichas; nunca inventes resultados, precios, testimonios ni métricas.',
  'No hay métricas de redes conectadas: no digas cuánto rindió una pieza. Nada se publica solo: lo publica una persona.',
].join(' ');
