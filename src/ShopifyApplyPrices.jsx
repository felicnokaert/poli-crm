import { useCallback, useEffect, useMemo, useState } from "react";
import { ApplyChanges } from "./ApplyChanges.jsx";
import { adminFetch } from "./admin-api.mjs";
import { readPaged } from "./ml-improve-data.js";
import { batches, candidateSummary, changePayload, KIND_LABELS, priceCandidates } from "./shopify-apply-prices.mjs";

// 11/12 (Felipe): corregir los precios de Shopify con la regla ML − 10 % y el precio de ML tachado, desde Productos con
// el filtro «Shopify fuera de la regla». Solo administradores. El servidor vuelve a controlar todo antes de escribir.
const money = (value) => (value == null || !(Number(value) > 0) ? "sin precio" : `$ ${Math.round(Number(value)).toLocaleString("es-AR")}`);
const when = (iso) => { try { return new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Buenos_Aires" }); } catch { return ""; } };

async function call(body) {
  const response = await adminFetch({ action: "shopify", ...body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || `Error ${response.status}`);
  return data;
}

function PriceItem({ item }) {
  return (
    <>
      <p className="apply-title"><strong>{item.title}</strong>{item.variantTitle ? <span className="muted"> · {item.variantTitle}</span> : null}</p>
      <p className="muted small apply-meta">{item.sku} · <span className={`badge ${item.kind === "revisar" ? "danger" : item.kind === "tachado" ? "" : "warn"}`}>{KIND_LABELS[item.kind]}</span>{item.mlUrl ? <> · <a href={item.mlUrl} target="_blank" rel="noreferrer">ML {money(item.mlPrice)} ↗</a></> : ` · ML ${money(item.mlPrice)}`}</p>
      <p className="small apply-prices">
        <span>Precio: {money(item.price)}{item.kind !== "tachado" && item.kind !== "revisar" ? <> → <strong>{money(item.newPrice)}</strong></> : null}</span>
        <span>Tachado: {item.compareAt ? money(item.compareAt) : "sin tachado"}{item.kind !== "revisar" ? <> → <strong>{money(item.newCompareAt)}</strong></> : null}</span>
      </p>
    </>
  );
}

export function ShopifyApplyPrices({ supabase, hubRows = [], onApplied = null }) {
  const [shop, setShop] = useState({ status: "loading", variants: [], products: [] });
  const [log, setLog] = useState([]);

  const loadLog = useCallback(() => call({ op: "apply-prices-log" }).then((data) => setLog(Array.isArray(data.changes) ? data.changes : [])).catch(() => {}), []);
  useEffect(() => {
    let alive = true;
    Promise.all([
      readPaged(() => supabase.from("shopify_variants").select("id,product_id,sku,title,price,compare_at_price").order("id")),
      readPaged(() => supabase.from("shopify_products").select("id,title,status").order("id")),
    ]).then(([variants, products]) => { if (alive) setShop({ status: "ready", variants, products }); })
      .catch(() => { if (alive) setShop({ status: "error", variants: [], products: [] }); });
    loadLog();
    return () => { alive = false; };
  }, [supabase, loadLog]);

  const items = useMemo(() => priceCandidates({ hubRows, variants: shop.variants, products: shop.products }), [hubRows, shop]);
  const summary = candidateSummary(items);

  const apply = async (chosen, onProgress) => {
    const applied = [];
    const failed = [];
    const label = (entry) => `${entry.title || entry.sku}${entry.variantTitle ? ` · ${entry.variantTitle}` : ""} (${entry.sku})`;
    let queue = batches(chosen.map(changePayload));
    let done = 0;
    for (let round = 0; queue.length && round < 20; round += 1) {
      const next = [];
      for (const batch of queue) {
        onProgress(`Aplicando en Shopify… ${done} de ${chosen.length}`);
        try {
          const result = await call({ op: "apply-prices", changes: batch });
          applied.push(...(result.applied || []));
          failed.push(...(result.failed || []).map((fail) => ({ ...fail, label: label(fail) })));
          if (result.pending?.length) next.push(...batches(result.pending));
          done += (result.applied?.length || 0) + (result.failed?.length || 0);
        } catch (error) {
          failed.push(...batch.map((entry) => ({ id: entry.id, label: label(entry), error: String(error?.message || error) })));
          done += batch.length;
        }
      }
      queue = next;
    }
    if (applied.length) {
      const byId = new Map(applied.map((entry) => [entry.id, entry.after]));
      setShop((current) => ({ ...current, variants: current.variants.map((variant) => (byId.has(variant.id) ? { ...variant, price: byId.get(variant.id).price, compare_at_price: byId.get(variant.id).compareAt } : variant)) }));
      loadLog();
      onApplied?.();
    }
    return { applied: applied.map((entry) => entry.id), failed };
  };

  if (shop.status === "loading") return <p className="muted small" role="status">Leyendo las variantes de Shopify…</p>;
  if (shop.status === "error") return <p className="muted small">No se pudieron leer las variantes de Shopify para corregir precios.</p>;

  const intro = (
    <p className="muted small">
      Regla: precio = Mercado Libre − 10 % y el precio de ML como tachado (la publicación activa que más vendió). Solo productos activos.
      {" "}{summary.bajar} para bajar · {summary.subir} para subir{summary.cargar ? ` · ${summary.cargar} sin precio` : ""} · {summary.tachado} solo falta el tachado · {summary.revisar} para revisar a mano (no se pueden tildar).
    </p>
  );
  return (
    <ApplyChanges
      title="Corregir precios en Shopify"
      intro={intro}
      items={items}
      renderItem={(item) => <PriceItem item={item} />}
      onApply={apply}
      confirmTitle="¿Aplicar estos precios en Shopify?"
      confirmNote={<p className="form-notice small">Se escriben en la tienda ya publicada. Si el precio de Mercado Libre tiene una promoción, el tachado va a ser ese precio con promoción.</p>}
      emptyText="No hay variantes activas fuera de la regla con estos filtros."
      log={log}
      renderLog={(entry) => <span className="small"><strong>{entry.title}</strong>{entry.variantTitle ? ` · ${entry.variantTitle}` : ""} <span className="muted">({entry.sku})</span>: precio {money(entry.priceBefore)} → {money(entry.priceAfter)}, tachado {entry.compareBefore ? money(entry.compareBefore) : "sin tachado"} → {money(entry.compareAfter)} <span className="muted">· {entry.by} · {when(entry.at)}</span></span>}
    />
  );
}
