import { useEffect, useMemo, useState } from "react";
import { cargarTamboresMaquinas } from "./tambores-datos.js";
import { separarMaquinas } from "./tambores.mjs";

// 02/12 (Felipe y Diego): dos tarjetas separadas, simples para Gerencia («a prueba de vagos»): «Tambores» y «Máquinas y
// repuestos». Lo que está por debajo del stock mínimo va arriba, en rojo. Cada SKU con lo último contado en cada depósito
// y la presentación («3 × 250 kg = 750 kg»).
// 03/12 (Felipe: «en Inicio no, no me sobrecargues el Inicio de expedición»): ya no es tarjeta del Inicio. Es la pestaña
// «Tambores y máquinas» de Stock (junto a Contar y Dosificar), con un filtro Tambores / Máquinas / Repuestos.
// La ven Expedición, depósito, Gerencia y administradores.
const CACHE = "poliplast-tambores-v2";

export function TamboresMaquinas({ supabase = null }) {
  const [datos, setDatos] = useState(() => { try { return JSON.parse(sessionStorage.getItem(CACHE) || "null"); } catch { return null; } });
  const [error, setError] = useState("");
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let vivo = true;
    const t = setTimeout(async () => {
      try {
        const d = await cargarTamboresMaquinas(supabase);
        if (vivo) { setDatos(d); try { sessionStorage.setItem(CACHE, JSON.stringify(d)); } catch { /* sin memoria */ } }
      } catch (e) { if (vivo) setError(e?.message || "No se pudo leer."); }
    }, 0);
    return () => { vivo = false; clearTimeout(t); };
  }, [supabase]);
  const grupos = useMemo(() => {
    const { maquinas, repuestos } = separarMaquinas(datos?.maquinas || []);
    return { tambores: datos?.tambores || [], maquinas, repuestos };
  }, [datos]);
  const [filtro, setFiltro] = useState("tambores");
  if (error && !datos) return <section className="panel tambores-card"><p className="muted small">No se pudo leer tambores y máquinas ({error}).</p></section>;
  if (!datos) return <section className="panel tambores-card"><p className="muted small">Leyendo tambores y máquinas…</p></section>;
  const nota = datos.porDefecto ? "Por ahora: toda la familia PURMAC (Diego elige cuáles en Stock → Clasificar, columna «Máquina»)." : "";
  const pestañas = [["tambores", "Tambores"], ["maquinas", "Máquinas"], ["repuestos", "Repuestos"]];
  return (
    <div className="tm-vista">
      <div className="tm-filtro" role="group" aria-label="Qué mirar">
        {pestañas.map(([id, label]) => {
          const bajos = grupos[id].filter((f) => f.bajo).length;
          return <button key={id} type="button" className={filtro === id ? "selected" : ""} aria-pressed={filtro === id} onClick={() => setFiltro(id)}>{label} <span className="tm-cuenta">{grupos[id].length}</span>{bajos ? <span className="tm-cuenta bajo" title="Bajo el mínimo">⚠ {bajos}</span> : null}</button>;
        })}
      </div>
      {filtro === "tambores" ? <Grupo key="t" titulo="Tambores" filas={grupos.tambores} vacio="Todavía no hay tambores tildados. Los marca Diego en Stock → Clasificar (columna «Tambor»)." /> : null}
      {filtro === "maquinas" ? <Grupo key="m" titulo="Máquinas" filas={grupos.maquinas} nota={nota} vacio="Todavía no hay máquinas tildadas." /> : null}
      {filtro === "repuestos" ? <Grupo key="r" titulo="Repuestos" filas={grupos.repuestos} nota={`Repuestos = lo del grupo de máquinas que por el nombre no es una máquina completa (kits, o-rings, válvulas…).${nota ? " " + nota : ""}`} vacio="No hay repuestos en el grupo de máquinas." /> : null}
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
