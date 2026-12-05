// Lecturas para Gerencia → Ventas → «Qué dicen los clientes» (src/client-voice.mjs). Todo con try/await: si una tabla
// falta o la persona no la puede leer (RLS), esa sección queda vacía y el resto sigue.
const PAGE = 1000;

async function rows(promise) {
  try {
    const { data, error } = await promise;
    return error ? [] : data || [];
  } catch {
    return [];
  }
}

// Hasta 3 páginas de 1.000 (una semana de preguntas entra de sobra).
async function paged(build, max = 3) {
  const out = [];
  for (let page = 0; page < max; page += 1) {
    const chunk = await rows(build().range(page * PAGE, page * PAGE + PAGE - 1));
    out.push(...chunk);
    if (chunk.length < PAGE) break;
  }
  return out;
}

/** range = { from, to } en ISO (to exclusivo). */
export async function loadVoiceData(supabase, range = {}) {
  if (!supabase?.from) return { questions: [], pending: [], notes: [], orders: [], items: {}, nickname: {} };
  const between = (query, column) => {
    let next = query;
    if (range.from) next = next.gte(column, range.from);
    if (range.to) next = next.lt(column, range.to);
    return next;
  };
  const [questions, pending, notes, orders, names] = await Promise.all([
    paged(() => between(supabase.from("ml_questions").select("id,seller_id,item_id,question,asked_at,answered_at"), "asked_at").order("asked_at", { ascending: false })),
    rows(supabase.from("ml_questions_pending").select("id,seller_id,item_id,question,asked_at,status").eq("status", "pendiente").order("asked_at", { ascending: true }).limit(500)),
    rows(between(supabase.from("team_shared_notes").select("id,kind,outcome,noted_at,author_name").eq("kind", "contacto"), "noted_at").order("noted_at", { ascending: false }).limit(2000)),
    rows(between(supabase.from("mostrador_pedidos").select("id,created_at,estado,lineas,lineas_finales,respuesta"), "created_at").limit(500)),
    rows(supabase.rpc("ml_account_names")),
  ]);
  const ids = [...new Set([...questions, ...pending].map((row) => row.item_id).filter(Boolean))];
  const items = {};
  for (let start = 0; start < ids.length; start += 200) {
    const chunk = await rows(supabase.from("ml_items").select("id,title,sku,available_quantity,status").in("id", ids.slice(start, start + 200)));
    for (const item of chunk) items[item.id] = item;
  }
  const nickname = Object.fromEntries((names || []).map((row) => [String(row.seller_id), row.nickname]));
  return { questions, pending, notes, orders, items, nickname };
}
