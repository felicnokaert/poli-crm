// Lecturas de la base para «Sugerir» respuesta en Mercado Libre → Preguntas (04/12). Todo con try/await: si una lectura
// falla, la sugerencia sigue con lo que haya (nunca deja la pantalla colgada).
import { fichaSnippet } from "./ml-question-suggest.mjs";

const QUESTION_COLUMNS = "question,answer,answered_at,item_id";

async function rows(promise) {
  try {
    const { data, error } = await promise;
    return error ? [] : data || [];
  } catch {
    return [];
  }
}

/** La publicación completa (descripción, atributos, envío) y las respuestas de la misma publicación y del mismo SKU. */
export async function loadSuggestionData(supabase, row, item = {}) {
  const out = { item: { ...(item || {}) }, sameItem: [], sameProduct: [], ficha: null };
  if (!supabase || !row?.item_id) return out;
  // select("*"): trae shipping si la columna ya existe, sin fallar si todavía no.
  try {
    const { data } = await supabase.from("ml_items").select("*").eq("id", row.item_id).maybeSingle();
    if (data) out.item = { ...data, ...(item || {}), description: data.description || "", attributes: data.attributes || [], shipping: data.shipping || null, logistic_type: data.logistic_type || item?.logistic_type || null };
  } catch { /* sigue con lo que trajo la lista */ }
  out.sameItem = await rows(supabase.from("ml_questions").select(QUESTION_COLUMNS).eq("item_id", row.item_id).order("answered_at", { ascending: false }).limit(120));
  const sku = String(out.item.sku || "").trim();
  if (sku) {
    const siblings = (await rows(supabase.from("ml_items").select("id").eq("sku", sku).limit(40))).map((entry) => entry.id).filter((id) => id && id !== row.item_id);
    if (siblings.length) out.sameProduct = await rows(supabase.from("ml_questions").select(QUESTION_COLUMNS).in("item_id", siblings).order("answered_at", { ascending: false }).limit(200));
    out.ficha = await loadFicha(supabase, sku, row.question);
  }
  return out;
}

/** Ficha técnica vigente del producto: por SKU exacto y, si no hay, por la familia del SKU (sin el último tramo). */
async function loadFicha(supabase, sku, question) {
  const family = sku.includes("-") ? sku.slice(0, sku.lastIndexOf("-")) : "";
  const tries = [["eq", sku], ...(family.length >= 3 ? [["ilike", `${family}%`]] : [])];
  for (const [method, value] of tries) {
    const found = await rows(supabase.from("technical_documents").select("title,extracted_text").eq("status", "vigente")[method]("sku", value).limit(3));
    const doc = found.find((entry) => String(entry.extracted_text || "").trim());
    if (doc) {
      const text = fichaSnippet(doc.extracted_text, question);
      if (text) return { title: doc.title || "Ficha técnica", text };
    }
  }
  return null;
}
