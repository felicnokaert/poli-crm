// Notion para el Genio CM de Marketing (07/12, Felipe: «vinculado con Notion, aprendiendo de lo creado»).
// SOLO LECTURA: lee las últimas páginas de UNA base de datos de contenido (título, estado, fecha, canal y un pedacito de
// texto) con la API oficial (POST https://api.notion.com/v1/databases/{id}/query). Nunca escribe en Notion.
// Necesita en Vercel NOTION_TOKEN (integración interna de Notion, compartida con esa base) y NOTION_CONTENT_DB (el id de
// la base). Sin las dos, no llama a nada y avisa «falta conectar Notion». Host: api.notion.com.
export const NOTION_API = 'https://api.notion.com/v1';
export const NOTION_VERSION = '2022-06-28';
export const NOTION_LIMIT = 30;
export const NOTION_MISSING = 'Falta conectar Notion: sin NOTION_TOKEN y NOTION_CONTENT_DB en Vercel el Genio CM no puede aprender de lo que ya se creó.';
const TIMEOUT_MS = 8000;

const clip = (text, max) => { const value = String(text || '').replace(/\s+/g, ' ').trim(); return value.length > max ? `${value.slice(0, max)}…` : value; };
const norm = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** El id de la base: acepta el id suelto (con o sin guiones) o el link de Notion. '' si no parece un id. */
export function notionDbId(value = '') {
  const raw = String(value || '').trim();
  const match = raw.replace(/-/g, '').match(/([0-9a-f]{32})(?![0-9a-f])/i);
  return match ? match[1].toLowerCase() : '';
}

export const notionConfigured = (environment = {}) => Boolean(String(environment.NOTION_TOKEN || '').trim() && notionDbId(environment.NOTION_CONTENT_DB));

const plain = (list) => (Array.isArray(list) ? list.map((part) => part?.plain_text || part?.text?.content || '').join('') : '');

function propValue(prop = {}) {
  switch (prop.type) {
    case 'title': return plain(prop.title);
    case 'rich_text': return plain(prop.rich_text);
    case 'select': return prop.select?.name || '';
    case 'status': return prop.status?.name || '';
    case 'multi_select': return (prop.multi_select || []).map((row) => row?.name).filter(Boolean).join(', ');
    case 'date': return prop.date?.start || '';
    default: return '';
  }
}

const STATUS_NAMES = /estado|status|etapa/;
const CHANNEL_NAMES = /canal|channel|red|redes|plataforma|cuenta|marca|formato/;
const DATE_NAMES = /fecha|date|publica|dia/;

/** Una página de Notion → { title, status, date, channel, excerpt } (lo que haya; cada campo puede quedar vacío). */
export function pageSummary(page = {}) {
  const entries = Object.entries(page.properties || {});
  const by = (test) => entries.find(([name, prop]) => test(norm(name), prop));
  const title = propValue((entries.find(([, prop]) => prop?.type === 'title') || [])[1]);
  const status = propValue((by((name, prop) => prop?.type === 'status') || by((name, prop) => STATUS_NAMES.test(name) && ['select', 'status'].includes(prop?.type)) || [])[1]);
  const date = propValue((by((name, prop) => prop?.type === 'date' && DATE_NAMES.test(name)) || by((name, prop) => prop?.type === 'date') || [])[1]);
  const channel = propValue((by((name, prop) => CHANNEL_NAMES.test(name) && ['select', 'multi_select'].includes(prop?.type)) || [])[1]);
  const excerpt = entries.filter(([, prop]) => prop?.type === 'rich_text').map(([, prop]) => propValue(prop)).filter(Boolean).join(' · ');
  return {
    title: clip(title, 120), status: clip(status, 40), date: String(date || page.created_time || '').slice(0, 10),
    channel: clip(channel, 60), excerpt: clip(excerpt, 200),
  };
}

/**
 * Lee las últimas NOTION_LIMIT páginas (las editadas más recientemente). Nunca tira error: devuelve
 * { ok, configured, pages, error }. Sin token o sin base: configured false y no llama a nada.
 */
export async function readNotionContent(environment = process.env, http = fetch, { limit = NOTION_LIMIT, timeoutMs = TIMEOUT_MS } = {}) {
  if (!notionConfigured(environment)) return { ok: false, configured: false, pages: [], error: NOTION_MISSING };
  const id = notionDbId(environment.NOTION_CONTENT_DB);
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await http(`${NOTION_API}/databases/${id}/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${String(environment.NOTION_TOKEN).trim()}`, 'Notion-Version': environment.NOTION_VERSION || NOTION_VERSION, 'Content-Type': 'application/json' },
      body: JSON.stringify({ page_size: Math.min(100, Math.max(1, limit)), sorts: [{ timestamp: 'last_edited_time', direction: 'descending' }] }),
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!response.ok) {
      // Nunca se muestra el token: solo el estado y el código de error de Notion.
      let code = '';
      try { code = (await response.json())?.code || ''; } catch { /* sin cuerpo */ }
      const hint = response.status === 401 ? ' (el token no es válido)' : response.status === 404 ? ' (la base no existe o no está compartida con la integración)' : '';
      return { ok: false, configured: true, pages: [], error: `Notion respondió HTTP ${response.status}${code ? ` ${code}` : ''}${hint}.` };
    }
    const data = await response.json();
    const pages = (Array.isArray(data?.results) ? data.results : []).slice(0, limit).map(pageSummary).filter((row) => row.title || row.excerpt);
    return { ok: true, configured: true, pages, error: '' };
  } catch (error) {
    return { ok: false, configured: true, pages: [], error: error?.name === 'AbortError' ? 'Notion no respondió a tiempo.' : `No se pudo leer Notion: ${clip(error?.message || error, 120)}` };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Resumen compacto para el tablero del CM (pocos tokens): cuántas, por estado y por canal, y las últimas 12. */
export function notionSummary(result = {}) {
  if (!result.configured) return `Notion: ${NOTION_MISSING}`;
  if (!result.ok) return `Notion: ${result.error || 'no se pudo leer.'} Se trabaja sin lo ya creado.`;
  const pages = result.pages || [];
  if (!pages.length) return 'Notion: la base de contenido está vacía.';
  const count = (key) => {
    const map = new Map();
    for (const page of pages) for (const value of String(page[key] || 'sin dato').split(', ')) map.set(value, (map.get(value) || 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, n]) => `${name} ${n}`).join(', ');
  };
  return [
    `Notion (solo lectura, últimas ${pages.length} piezas creadas): por estado ${count('status')}; por canal ${count('channel')}.`,
    ...pages.slice(0, 12).map((page) => `- ${page.date || 's/f'} · ${page.title || '(sin título)'}${page.channel ? ` · ${page.channel}` : ''}${page.status ? ` · ${page.status}` : ''}${page.excerpt ? ` — ${clip(page.excerpt, 120)}` : ''}`),
    'No repetir lo que ya está creado; aprender qué formatos y temas se usan más.',
  ].join('\n');
}
