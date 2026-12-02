import { useEffect, useState } from "react";
import { latestCounts } from "./stock-model.mjs";
import { filasTambores } from "./tambores.mjs";

// 02/12 (Diego): tarjeta «Tambores y máquinas» del Inicio (Gerencia, Expedición y administradores). Los SKU tildados en
// Stock → Clasificar con lo último contado en cada depósito y la presentación al lado («3 × 250 kg = 750 kg»).
const CONTEO_URL = "https://coldwrbfxpdfutbekysr.supabase.co";
const CONTEO_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNvbGR3cmJmeHBkZnV0YmVreXNyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzNjE0MzAsImV4cCI6MjEwMzkzNzQzMH0.7CloDCuNcsm4E3TcEO712RNZdTUvL_BmCrmXWHRRrrc";
const CACHE = "poliplast-tambores";

export function TamboresMaquinas({ supabase = null }) {
  const [filas, setFilas] = useState(() => { try { return JSON.parse(sessionStorage.getItem(CACHE) || "null"); } catch { return null; } });
  const [error, setError] = useState("");
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let vivo = true;
    (async () => {
      try {
        const { data, error: e } = await supabase.from("stock_sku_config").select("sku,um,presentacion,tambor_maquina").eq("tambor_maquina", true);
        if (e) throw e;
        const config = new Map((data || []).map((f) => [f.sku, f]));
        let counts = [];
        if (config.size) {
          const r = await fetch(`${CONTEO_URL}/rest/v1/kv_store?select=key,value&key=like.log:*`, { headers: { apikey: CONTEO_ANON, Authorization: `Bearer ${CONTEO_ANON}` } });
          if (!r.ok) throw new Error(`conteo ${r.status}`);
          counts = latestCounts(await r.json());
        }
        const lista = filasTambores(config, counts);
        if (vivo) { setFilas(lista); try { sessionStorage.setItem(CACHE, JSON.stringify(lista)); } catch { /* sin memoria */ } }
      } catch (e) { if (vivo) setError(e?.message || "No se pudo leer."); }
    })();
    return () => { vivo = false; };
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
