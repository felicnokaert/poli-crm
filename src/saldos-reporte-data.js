// Lecturas y guardado del reporte de saldos de Contabilium (04/12). Lógica en src/saldos-reporte.mjs.
import { readZipTextEntries } from "./document-text.mjs";
import { csvTable, parseReportRows, reportMeta, xlsxTable } from "./saldos-reporte.mjs";
import { DOLLAR_URL, dollarDayUrl } from "./local-info.mjs";
import { readPages } from "./read-pages.mjs";

/** Lee un archivo (.xlsx o .csv) bajado de Contabilium → { meta, rows, error }. */
export async function readReportFile(file) {
  const meta = reportMeta(file?.name || "");
  try {
    let table;
    if (/\.csv$/i.test(file.name || "")) table = csvTable(await file.text());
    else {
      const entries = await readZipTextEntries(await file.arrayBuffer(), (name) => /^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/i.test(name));
      const sheet = entries.filter((entry) => /worksheets/.test(entry.name)).sort((a, b) => a.name.localeCompare(b.name))[0];
      if (!sheet) return { meta, rows: [], error: "El archivo no tiene hojas. Bajalo de nuevo como Excel (.xlsx)." };
      table = xlsxTable(sheet.text, entries.find((entry) => /sharedStrings/.test(entry.name))?.text || "");
    }
    const { rows, error } = parseReportRows(table);
    return { meta, rows, error };
  } catch (failure) {
    return { meta, rows: [], error: `No se pudo leer el archivo: ${failure.message || failure}` };
  }
}

/** Dólar BNA de un día (o el último anterior guardado; si no hay, el de hoy). → { rate, fecha, exacto } o null. */
export async function dollarFor(fecha = "", http = fetch) {
  try {
    if (fecha) {
      const response = await http(dollarDayUrl(fecha));
      const body = response.ok ? await response.json() : null;
      if (body?.found && Number(body.rate) > 0) return { rate: Number(body.rate), fecha, exacto: true };
      if (Number(body?.previous?.rate) > 0) return { rate: Number(body.previous.rate), fecha: body.previous.fecha, exacto: false };
    }
    const response = await http(DOLLAR_URL);
    const body = response.ok ? await response.json() : null;
    return Number(body?.rate) > 0 ? { rate: Number(body.rate), fecha: String(body.quotationDate || ""), exacto: false } : null;
  } catch { return null; }
}

const fromDb = (row) => ({ razonSocial: row.razon_social, tags: row.tags || "", tipoDoc: row.tipo_doc || "", nroDoc: row.nro_doc || "", condIva: row.cond_iva || "", saldo: Number(row.saldo) || 0, moneda: row.moneda || "USD" });

/**
 * El último reporte guardado de cada tipo y empresa. → { reports: [{ tipo, company, fecha, rows, saved: true }], missing }
 * missing = la tabla todavía no existe (migración 20261204 sin aplicar) o no hay permiso.
 */
export async function loadLatestReports(supabase) {
  if (!supabase?.from) return { reports: [], missing: true };
  try {
    const { data, error } = await supabase.from("contabilium_saldos_reporte").select("tipo,company,fecha_reporte").order("fecha_reporte", { ascending: false }).limit(400);
    if (error) return { reports: [], missing: true, error: error.message };
    const latest = new Map();
    for (const row of data || []) { const key = `${row.tipo}|${row.company}`; if (!latest.has(key)) latest.set(key, row.fecha_reporte); }
    const reports = await Promise.all([...latest.entries()].map(async ([key, fecha]) => {
      const [tipo, company] = key.split("|");
      const rows = await readPages(() => supabase.from("contabilium_saldos_reporte").select("razon_social,tags,tipo_doc,nro_doc,cond_iva,saldo,moneda").eq("tipo", tipo).eq("company", company).eq("fecha_reporte", fecha).order("id"));
      return { tipo, company, fecha, rows: rows.map(fromDb), saved: true, fileName: `Guardado el ${fecha}` };
    }));
    return { reports, missing: false };
  } catch (failure) {
    return { reports: [], missing: true, error: failure.message || String(failure) };
  }
}

/** Guarda (reemplaza) un reporte. Solo administradores (la base lo controla). */
export async function saveReport(supabase, report, dolar = null) {
  const { tipo, company, fecha, rows } = report;
  const del = await supabase.from("contabilium_saldos_reporte").delete().eq("tipo", tipo).eq("company", company).eq("fecha_reporte", fecha);
  if (del.error) throw del.error;
  for (let from = 0; from < rows.length; from += 500) {
    const chunk = rows.slice(from, from + 500).map((row) => ({ tipo, company, fecha_reporte: fecha, razon_social: row.razonSocial, tags: row.tags, tipo_doc: row.tipoDoc, nro_doc: row.nroDoc, cond_iva: row.condIva, saldo: row.saldo, moneda: row.moneda, dolar_bna: dolar?.rate || null }));
    const { error } = await supabase.from("contabilium_saldos_reporte").insert(chunk);
    if (error) throw error;
  }
}
