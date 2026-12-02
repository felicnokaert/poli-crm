import { useEffect, useState } from "react";
import { latestCounts } from "./stock-model.mjs";
import { filasTambores } from "./tambores.mjs";

// 02/12 (Diego): tarjeta «Tambores y máquinas» del Inicio (Gerencia, Expedición y administradores). Los SKU tildados en
// Stock → Clasificar con lo último contado en cada depósito y la presentación al lado («3 × 250 kg = 750 kg»).
const CONTEO_URL = "https://coldwrbfxpdfutbekysr.supabase.co";
const CONTEO_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNvbGR3cmJmeHBkZnV0YmVreXNyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzNjE0MzAsImV4cCI6MjEwMzkzNzQzMH0.7CloDCuNcsm4E3TcEO712RNZdTUvL_BmCrmXWHRRrrc";
const CACHE = "poliplast-tambores";
const conteoGet = async (path) => {
  const r = await fetch(`${CONTEO_URL}/rest/v1/${path}`, { headers: { apikey: CONTEO_ANON, Authorization: `Bearer ${CONTEO_ANON}` } });
  if (!r.ok) throw new Error(`conteo ${r.status}`);
  return r.json();
};
// 02/12 (testeo del orquestador): no se baja todo el historial. Primero solo los nombres de los registros
// («log:depósito:contador:fecha»), del más nuevo al más viejo, y se leen de a 20 hasta encontrar todos los SKU tildados
// (como mucho 200 registros).
async function ultimosConteos(skus) {
  const keys = (await conteoGet("kv_store?select=key&key=like.log:*")).map((r) => r.key)
    .sort((a, b) => String(b).split(":").pop().localeCompare(String(a).split(":").pop()));
  const faltan = new Set(skus.map((k) => k.toUpperCase()));
  const logs = [];
  for (let i = 0; i < Math.min(keys.length, 200) && faltan.size; i += 20) {
    const lote = keys.slice(i, i + 20).map((k) => `"${String(k).replace(/"/g, "")}"`).join(",");
    const filas = await conteoGet(`kv_store?select=key,value&key=in.(${encodeURIComponent(lote)})`);
    logs.push(...filas);
    for (const f of filas) for (const row of Array.isArray(f.value) ? f.value : []) if (row?.sku && row.cant != null && row.cant !== "") faltan.delete(String(row.sku).toUpperCase());
  }
  return latestCounts(logs);
}

export function TamboresMaquinas({ supabase = null }) {
  const [filas, setFilas] = useState(() => { try { return JSON.parse(sessionStorage.getItem(CACHE) || "null"); } catch { return null; } });
  const [error, setError] = useState("");
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let vivo = true;
    // se carga después de lo principal del Inicio
    const t = setTimeout(async () => {
      try {
        const { data, error: e } = await supabase.from("stock_sku_config").select("sku,um,presentacion,tambor_maquina").eq("tambor_maquina", true);
        if (e) throw e;
        const config = new Map((data || []).map((f) => [f.sku, f]));
        const skus = [...config.keys()];
        const [counts, nombres] = config.size ? await Promise.all([
          ultimosConteos(skus),
          supabase.from("catalog_variants").select("sku,name").in("sku", skus).then(({ data: v }) => new Map((v || []).map((x) => [String(x.sku).toUpperCase(), x.name])), () => new Map()),
        ]) : [[], new Map()];
        // SKU nunca contado: el nombre del catálogo
        const lista = filasTambores(config, counts).map((f) => (f.nombre ? f : { ...f, nombre: nombres.get(f.sku) || "" }));
        if (vivo) { setFilas(lista); try { sessionStorage.setItem(CACHE, JSON.stringify(lista)); } catch { /* sin memoria */ } }
      } catch (e) { if (vivo) setError(e?.message || "No se pudo leer."); }
    }, 1200);
    return () => { vivo = false; clearTimeout(t); };
  }, [supabase]);
  return (
    <section className="panel tambores-card">
      <div className="panel-head"><div><h2>Tambores y máquinas</h2></div></div>
      {error && !filas ? <p className="muted small">No se pudo leer ({error}).</p> : !filas ? <p className="muted small">Leyendo…</p> : !filas.length ? (
        <p className="muted small">Todavía no hay productos tildados como «Tambores y máquinas». Los marca un administrador en Stock → Clasificar.</p>
      ) : (
        <div className="tambores-lista">
          {filas.map((f) => (
            <div key={f.sku} className="tambores-fila">
              <div className="tambores-prod"><strong>{f.sku}</strong>{f.nombre ? <span>{f.nombre}</span> : null}<small>{[f.um, f.presentacion].filter(Boolean).join(" de ") || "Sin presentación"}</small></div>
              <div className="tambores-deps">
                {f.depositos.length ? f.depositos.map((d) => <span key={d.deposito}><b>{d.deposito}:</b> {d.texto}</span>) : <span className="muted">Sin contar</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
