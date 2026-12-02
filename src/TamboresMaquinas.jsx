import { useEffect, useState } from "react";
import { cargarTamboresMaquinas } from "./tambores-datos.js";

// 02/12 (Felipe y Diego): dos tarjetas separadas, simples para Gerencia («a prueba de vagos»): «Tambores» y «Máquinas y
// repuestos». Lo que está por debajo del stock mínimo va arriba, en rojo. Cada SKU con lo último contado en cada depósito
// y la presentación («3 × 250 kg = 750 kg»). Inicio (Gerencia, Expedición y administradores) y Gerencia → Compras y stock.
const CACHE = "poliplast-tambores-v2";

export function TamboresMaquinas({ supabase = null }) {
  const [datos, setDatos] = useState(() => { try { return JSON.parse(sessionStorage.getItem(CACHE) || "null"); } catch { return null; } });
  const [error, setError] = useState("");
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let vivo = true;
    // se carga después de lo principal del Inicio
    const t = setTimeout(async () => {
      try {
        const d = await cargarTamboresMaquinas(supabase);
        if (vivo) { setDatos(d); try { sessionStorage.setItem(CACHE, JSON.stringify(d)); } catch { /* sin memoria */ } }
      } catch (e) { if (vivo) setError(e?.message || "No se pudo leer."); }
    }, 1200);
    return () => { vivo = false; clearTimeout(t); };
  }, [supabase]);
  if (error && !datos) return <section className="panel tambores-card"><p className="muted small">No se pudo leer tambores y máquinas ({error}).</p></section>;
  if (!datos) return <section className="panel tambores-card"><p className="muted small">Leyendo tambores y máquinas…</p></section>;
  return (
    <div className="tm-grid">
      <Grupo titulo="Tambores" filas={datos.tambores} vacio="Todavía no hay tambores tildados. Los marca Diego en Stock → Clasificar (columna «Tambor»)." />
      <Grupo titulo="Máquinas y repuestos" filas={datos.maquinas} nota={datos.porDefecto ? "Por ahora: toda la familia PURMAC (Diego elige cuáles en Stock → Clasificar, columna «Máquina»)." : ""} vacio="Todavía no hay máquinas ni repuestos tildados." />
    </div>
  );
}

function Grupo({ titulo, filas = [], vacio, nota = "" }) {
  const [todos, setTodos] = useState(false);
  const bajos = filas.filter((f) => f.bajo).length;
  const visibles = todos ? filas : filas.slice(0, 12);
  return (
    <section className="panel tambores-card">
      <div className="panel-head"><div><h2>{titulo}</h2>{bajos ? <span className="tm-alerta">⚠ {bajos} bajo el mínimo</span> : filas.some((f) => f.minimo != null) ? <span className="tm-ok">Todo sobre el mínimo</span> : null}</div></div>
      {nota ? <p className="muted small">{nota}</p> : null}
      {!filas.length ? <p className="muted small">{vacio}</p> : (
        <div className="tambores-lista">
          {visibles.map((f) => (
            <div key={f.sku} className={`tambores-fila${f.bajo ? " bajo" : ""}`}>
              <div className="tambores-prod"><strong>{f.nombre || f.sku}</strong>{f.nombre ? <span>{f.sku}</span> : null}<small>{[f.um, f.presentacion].filter(Boolean).join(" de ") || ""}</small></div>
              <div className="tambores-deps">
                {f.minimo != null ? <span className={f.bajo ? "tm-min bajo" : "tm-min"}>{f.bajo ? "Bajo el mínimo: " : ""}hay {f.total.toLocaleString("es-AR")} · mínimo {f.minimo.toLocaleString("es-AR")}{f.demora != null ? ` · demora ${f.demora} días` : ""}</span> : null}
                {f.depositos.length ? f.depositos.map((d) => <span key={d.deposito}><b>{d.deposito}:</b> {d.texto}</span>) : <span className="muted">Sin contar</span>}
              </div>
            </div>
          ))}
          {filas.length > 12 ? <button type="button" className="ghost" onClick={() => setTodos(!todos)}>{todos ? "Ver menos" : `Ver todos (${filas.length})`}</button> : null}
        </div>
      )}
    </section>
  );
}
