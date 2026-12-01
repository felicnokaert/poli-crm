import { useEffect, useMemo, useState } from "react";
import { skuCleanup, skuCleanupCsv } from "./ml-sku-cleanup.mjs";

// «Ordenar los SKU de ML» (1/12, Felipe: va en Productos → Mejoras, no en Faltan en Shopify). Solo lee.
const number = (value) => (Number(value) || 0).toLocaleString("es-AR");
const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
}

async function readActive(supabase) {
  const rows = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await supabase.from("ml_items").select("id,sku,title,status,sold_quantity,permalink").eq("status", "active").order("id").range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

export function MlSkuCleanup({ supabase }) {
  const [items, setItems] = useState(null);
  useEffect(() => {
    let alive = true;
    if (!supabase) { setItems([]); return undefined; }
    (async () => { try { const rows = await readActive(supabase); if (alive) setItems(rows); } catch { if (alive) setItems([]); } })();
    return () => { alive = false; };
  }, [supabase]);
  const cleanup = useMemo(() => skuCleanup(items || []), [items]);
  if (!items || (cleanup.similar.length === 0 && cleanup.suggestions.length === 0)) return null;
  return (
    <section className="panel">
      <div className="panel-head">
        <div><span className="eyebrow">Se corrige en Mercado Libre</span><h2>Ordenar los SKU de ML</h2></div>
        <button type="button" className="ghost" onClick={() => download(`sku-mercado-libre-${today()}.csv`, skuCleanupCsv(cleanup))}>Descargar hoja para corregir ({cleanup.similar.length + cleanup.suggestions.length})</button>
      </div>
      <p className="muted small">Un mismo producto con dos SKU distintos, o sin SKU, rompe los cruces con Shopify, el cotizador y Contabilium. La app no escribe en Mercado Libre: corregilos ahí y en la próxima actualización se acomodan solos.</p>
      {cleanup.similar.length > 0 && (
        <>
          <h3 className="small">Mismo producto, SKU distinto ({cleanup.similar.length})</h3>
          <ul className="ml-simple-list">{cleanup.similar.slice(0, 10).map((row) => (
            <li key={`${row.keepSku}|${row.otherSku}`}><strong>{row.otherSku}</strong> → <strong>{row.keepSku}</strong> <small className="muted">· {row.otherLink ? <a href={row.otherLink} target="_blank" rel="noreferrer">{row.otherTitle}</a> : row.otherTitle}</small></li>
          ))}</ul>
        </>
      )}
      {cleanup.suggestions.length > 0 && (
        <>
          <h3 className="small">Sin SKU ({cleanup.suggestions.length}), las más vendidas primero</h3>
          <ul className="ml-simple-list">{cleanup.suggestions.slice(0, 15).map((row) => (
            <li key={row.id}><a href={row.permalink} target="_blank" rel="noreferrer">{row.title}</a> <small className="muted">· {number(row.sold)} vendidas · {row.suggestedSku ? <>SKU sugerido <strong>{row.suggestedSku}</strong> (por parecerse a «{row.suggestedFrom}»)</> : "SKU a definir"}</small></li>
          ))}</ul>
        </>
      )}
    </section>
  );
}
