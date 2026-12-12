// Lecturas y escrituras de «Subir Excel de Contabilium» (12/12). Lógica pura en src/purchase-ctb-import.mjs.
import { readZipTextEntries } from "./document-text.mjs";
import { csvTable, xlsxTable } from "./saldos-reporte.mjs";
import { IMPORT_TAG, fileKind } from "./purchase-ctb-import.mjs";

/** Archivo .xlsx o .csv de Contabilium → { name, kind, table, error }. */
export async function readCtbFile(file) {
  const name = file?.name || "";
  try {
    let table;
    if (/\.csv$/i.test(name)) table = csvTable(await file.text());
    else {
      const entries = await readZipTextEntries(await file.arrayBuffer(), (entry) => /^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/i.test(entry));
      const sheet = entries.filter((entry) => /worksheets/.test(entry.name)).sort((a, b) => a.name.localeCompare(b.name))[0];
      if (!sheet) return { name, kind: "", table: [], error: "El archivo no tiene hojas: bajalo de nuevo como Excel (.xlsx)." };
      table = xlsxTable(sheet.text, entries.find((entry) => /sharedStrings/.test(entry.name))?.text || "");
    }
    const kind = fileKind(table);
    return { name, kind, table, error: kind ? "" : "No parece el Excel de órdenes ni el de compras de Contabilium." };
  } catch (failure) {
    return { name, kind: "", table: [], error: `No se pudo leer: ${failure.message || failure}` };
  }
}

/** Órdenes que ya se importaron (para no repetirlas y para poder borrar las de práctica). */
export async function loadImported(supabase) {
  const { data, error } = await supabase.from("purchase_orders").select("id,number,company,is_test").ilike("notes", `${IMPORT_TAG}%`).limit(5000);
  if (error) throw error;
  return data || [];
}

/** SKU del catálogo que existen entre los códigos de las órdenes. */
export async function catalogSkus(supabase, codes = []) {
  const found = new Set();
  const list = [...new Set(codes.filter(Boolean))];
  for (let index = 0; index < list.length; index += 150) {
    const { data, error } = await supabase.from("catalog_variants").select("sku").in("sku", list.slice(index, index + 150));
    if (error) throw error;
    for (const row of data || []) found.add(String(row.sku || "").toUpperCase());
  }
  return found;
}

/**
 * Crea las órdenes del plan (de a 25) con sus renglones y su historial. onProgress(hechas, total).
 * Devuelve { created, lines, ms }.
 */
export async function runImport(supabase, plan, onProgress = () => {}) {
  const started = Date.now();
  let created = 0;
  let lines = 0;
  for (let index = 0; index < plan.create.length; index += 25) {
    const chunk = plan.create.slice(index, index + 25);
    const { data: orders, error } = await supabase.from("purchase_orders").insert(chunk.map((entry) => entry.row)).select("id,number");
    if (error) throw error;
    const idOf = new Map((orders || []).map((row) => [row.number, row.id]));
    const items = [];
    const events = [];
    for (const entry of chunk) {
      const id = idOf.get(entry.row.number);
      if (!id) continue;
      for (const item of entry.items) items.push({ order_id: id, sku: item.sku || "", name: item.name || item.sku || "Sin nombre", unit: "unidad", quantity: Number(item.quantity) || 0, unit_cost: item.unit_cost });
      events.push({ order_id: id, kind: "creada", detail: { importada: "contabilium", oc: entry.source.number, estado: entry.source.ctbState || "" } });
      if (entry.accepted) events.push({ order_id: id, kind: "aceptada", detail: { nota: "Aceptada en Contabilium (importada)" } });
    }
    for (let at = 0; at < items.length; at += 200) {
      const { error: itemsError } = await supabase.from("purchase_order_items").insert(items.slice(at, at + 200));
      if (itemsError) throw itemsError;
    }
    if (events.length) {
      const { error: eventsError } = await supabase.from("purchase_order_events").insert(events);
      if (eventsError) throw eventsError;
    }
    created += idOf.size;
    lines += items.length;
    onProgress(created, plan.create.length);
  }
  return { created, lines, ms: Date.now() - started };
}

/** Borra las órdenes de PRÁCTICA importadas de Contabilium (sus renglones e historial se van en cascada). */
export async function deleteImportedPractice(supabase) {
  const { data, error } = await supabase.from("purchase_orders").delete().eq("is_test", true).ilike("notes", `${IMPORT_TAG}%`).select("id");
  if (error) throw error;
  return (data || []).length;
}
