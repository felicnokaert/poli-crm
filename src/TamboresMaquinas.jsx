import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { cargarTamboresMaquinas } from "./tambores-datos.js";
import { depositosDe, filtrarTM, separarMaquinas } from "./tambores.mjs";

// 02/12 (Felipe y Diego): tambores, máquinas y repuestos con lo último contado en cada depósito y la presentación
// («3 × 250 kg = 750 kg»). Lo que está por debajo del stock mínimo va arriba, en rojo.
// 03/12 (Felipe: «en Inicio no»): es la pestaña «Tambores y máquinas» de Stock (junto a Contar y Dosificar), con filtro
// Tambores / Máquinas / Repuestos. La ven Expedición, depósito, Gerencia y administradores.
// 03/12 (Felipe: «hay que mejorarlo»): Expedición ve el stock de SU depósito (el elegido en la franja de arriba), con
// lupa y filtros. Sin costos ni precios (esta pantalla nunca los lee).
const CACHE = "poliplast-tambores-v2";

export function TamboresMaquinas({ supabase = null, deposito = "" }) {
  const [datos, setDatos] = useState(() => { try { return JSON.parse(sessionStorage.getItem(CACHE) || "null"); } catch { return null; } });
  const [error, setError] = useState("");
  const [filtro, setFiltro] = useState("tambores");
  const [texto, setTexto] = useState("");
  const [elegido, setElegido] = useState("");
  const [soloHay, setSoloHay] = useState(false);
  const [soloBajos, setSoloBajos] = useState(false);
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let vivo = true;
    (async () => {
      try {
        const d = await cargarTamboresMaquinas(supabase);
        if (vivo) { setDatos(d); try { sessionStorage.setItem(CACHE, JSON.stringify(d)); } catch { /* sin memoria */ } }
      } catch (e) { if (vivo) setError(e?.message || "No se pudo leer."); }
    })();
    return () => { vivo = false; };
  }, [supabase]);
  // Depósito: el de la franja (Expedición) manda; los demás eligen (vacío = todos).
  const dep = deposito || elegido;
  const depositos = useMemo(() => depositosDe([...(datos?.tambores || []), ...(datos?.maquinas || [])]), [datos]);
  const grupos = useMemo(() => {
    const { maquinas, repuestos } = separarMaquinas(datos?.maquinas || []);
    const f = (filas) => filtrarTM(filas, { texto, deposito: dep, soloHay, soloBajos });
    return { tambores: f(datos?.tambores || []), maquinas: f(maquinas), repuestos: f(repuestos) };
  }, [datos, texto, dep, soloHay, soloBajos]);
  if (error && !datos) return <section className="panel tambores-card"><p className="muted small">No se pudo leer tambores y máquinas ({error}).</p></section>;
  if (!datos) return <section className="panel tambores-card"><p className="muted small">Leyendo tambores y máquinas…</p></section>;
  const nota = datos.porDefecto ? "Por ahora: toda la familia PURMAC (Diego elige cuáles en Stock → Clasificar, columna «Máquina»)." : "";
  const pestañas = [["tambores", "Tambores"], ["maquinas", "Máquinas"], ["repuestos", "Repuestos"]];
  const vacioFiltro = texto || soloHay || soloBajos ? "Nada coincide con la búsqueda o los filtros." : "";
  return (
    <div className="tm-vista">
      <div className="tm-filtro" role="group" aria-label="Qué mirar">
        {pestañas.map(([id, label]) => {
          const bajos = grupos[id].filter((f) => f.bajo).length;
          return <button key={id} type="button" className={filtro === id ? "selected" : ""} aria-pressed={filtro === id} onClick={() => setFiltro(id)}>{label} <span className="tm-cuenta">{grupos[id].length}</span>{bajos ? <span className="tm-cuenta bajo" title="Bajo el mínimo">⚠ {bajos}</span> : null}</button>;
        })}
      </div>
      <div className="tm-herramientas">
        <label className="tm-buscar"><Search size={16} aria-hidden="true" /><input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar producto o SKU" aria-label="Buscar producto o SKU" /></label>
        {deposito ? <span className="tm-dep-fijo">📍 {deposito}</span> : (
          <select value={elegido} onChange={(e) => setElegido(e.target.value)} aria-label="Depósito">
            <option value="">Todos los depósitos</option>
            {depositos.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        )}
        <label className="tm-check"><input type="checkbox" checked={soloHay} onChange={(e) => setSoloHay(e.target.checked)} /> Solo lo que hay</label>
        <label className="tm-check"><input type="checkbox" checked={soloBajos} onChange={(e) => setSoloBajos(e.target.checked)} /> Bajo el mínimo</label>
      </div>
      {filtro === "tambores" ? <Grupo key="t" titulo="Tambores" filas={grupos.tambores} deposito={dep} vacio={vacioFiltro || "Todavía no hay tambores tildados. Los marca Diego en Stock → Clasificar (columna «Tambor»)."} /> : null}
      {filtro === "maquinas" ? <Grupo key="m" titulo="Máquinas" filas={grupos.maquinas} deposito={dep} nota={nota} vacio={vacioFiltro || "Todavía no hay máquinas tildadas."} /> : null}
      {filtro === "repuestos" ? <Grupo key="r" titulo="Repuestos" filas={grupos.repuestos} deposito={dep} nota={`Repuestos = lo del grupo de máquinas que por el nombre no es una máquina completa (kits, o-rings, válvulas…).${nota ? " " + nota : ""}`} vacio={vacioFiltro || "No hay repuestos en el grupo de máquinas."} /> : null}
    </div>
  );
}

function Grupo({ titulo, filas = [], vacio, nota = "", deposito = "" }) {
  const [todos, setTodos] = useState(false);
  const bajos = filas.filter((f) => f.bajo).length;
  const visibles = todos ? filas : filas.slice(0, 30);
  return (
    <section className="panel tambores-card">
      <div className="panel-head"><div><h2>{titulo}{deposito ? <small className="muted"> · {deposito}</small> : null}</h2>{bajos ? <span className="tm-alerta">⚠ {bajos} bajo el mínimo</span> : filas.some((f) => f.minimo != null) ? <span className="tm-ok">Todo sobre el mínimo</span> : null}</div></div>
      {nota ? <p className="muted small">{nota}</p> : null}
      {!filas.length ? <p className="muted small">{vacio}</p> : (
        <div className="tambores-lista">
          {visibles.map((f) => (
            <div key={`${f.sku}-${f.nombre}`} className={`tambores-fila${f.bajo ? " bajo" : ""}`}>
              <div className="tambores-prod"><strong>{f.nombre || f.sku}</strong>{f.nombre ? <span>{f.sku}</span> : null}<small>{[f.um, f.presentacion].filter(Boolean).join(" de ") || ""}</small></div>
              <div className="tambores-deps">
                {f.minimo != null ? <span className={f.bajo ? "tm-min bajo" : "tm-min"}>{f.bajo ? "Bajo el mínimo: " : ""}hay {f.total.toLocaleString("es-AR")} en total · mínimo {f.minimo.toLocaleString("es-AR")}{f.demora != null ? ` · demora ${f.demora} días` : ""}</span> : null}
                {f.depositos.length ? f.depositos.map((d, i) => <span key={`${d.deposito}-${i}`}><b>{d.deposito}:</b> {d.texto}</span>) : <span className="muted">{deposito ? `Sin contar en ${deposito}` : "Sin contar"}</span>}
              </div>
            </div>
          ))}
          {filas.length > 30 ? <button type="button" className="ghost" onClick={() => setTodos(!todos)}>{todos ? "Ver menos" : `Ver todos (${filas.length})`}</button> : null}
        </div>
      )}
    </section>
  );
}
