// Gerencia → Compras y stock (02/12 v2, Felipe): solo Tambores y Máquinas, como TABLA tipo stock: SKU, producto, costo,
// contado en Villa Domínico y Mar del Plata, stock de Contabilium, precio y si está bajo el mínimo. Gerencia puede sacar o
// sumar productos (la misma clasificación de Stock → Clasificar: stock_sku_config.es_tambor / es_maquina).
import { useEffect, useMemo, useState } from "react";
import { money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { loadTablaStock } from "./gerencia-data.js";
import { aplicarCambio, filaParaGuardar, normSku } from "./stock-clasificar.mjs";

const qty = (slot) => (slot ? `${slot.cantidad.toLocaleString("es-AR", { maximumFractionDigits: 1 })}${slot.unidad ? ` ${slot.unidad}` : ""}` : "—");
const num = (value) => (value == null ? "—" : Number(value).toLocaleString("es-AR", { maximumFractionDigits: 1 }));

export function GerenciaStock({ supabase = null, who = "" }) {
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  const [reload, setReload] = useState(0);
  const [grupo, setGrupo] = useState("");
  const [soloBajos, setSoloBajos] = useState(false);
  const [aviso, setAviso] = useState("");
  const [nuevo, setNuevo] = useState({ sku: "", grupo: "es_tambor" });
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let alive = true;
    setState((current) => ({ ...current, loading: true, error: "" }));
    loadTablaStock(supabase).then((data) => { if (alive) setState({ loading: false, data, error: "" }); }, (failure) => { if (alive) setState({ loading: false, data: null, error: failure?.message || String(failure) }); });
    return () => { alive = false; };
  }, [supabase, reload]);
  const config = useMemo(() => new Map((state.data?.config || []).map((row) => [normSku(row.sku), row])), [state.data]);
  if (!supabase) return <OfflineNotice what="Tambores y máquinas" />;
  const filas = (state.data?.filas || []).filter((row) => (!grupo || row.grupo === grupo) && (!soloBajos || row.bajo));
  const bajos = (state.data?.filas || []).filter((row) => row.bajo).length;

  async function guardar(sku, cambio, texto) {
    const key = normSku(sku);
    const fila = aplicarCambio(config.get(key) || {}, cambio, "");
    setAviso("Guardando…");
    const { error } = await supabase.from("stock_sku_config").upsert([filaParaGuardar(key, fila, who)], { onConflict: "sku" });
    if (error) { setAviso(/row-level|permission|policy/i.test(error.message || "") ? "No se guardó: falta el permiso de Gerencia para clasificar (lo aprueba Felipe)." : `No se guardó: ${error.message}`); return; }
    setAviso(texto);
    setReload((n) => n + 1);
  }
  const sacar = (row) => guardar(row.sku, row.grupo === "Tambor" ? { es_tambor: false } : { es_maquina: false }, `Listo: ${row.sku} ya no está en ${row.grupo === "Tambor" ? "Tambores" : "Máquinas"}.`);
  const sumar = (event) => {
    event.preventDefault();
    const sku = normSku(nuevo.sku);
    if (!sku) return;
    guardar(sku, { [nuevo.grupo]: true }, `Listo: ${sku} sumado.`).then(() => setNuevo((current) => ({ ...current, sku: "" })));
  };

  return (
    <section className="panel gerencia-stock">
      <div className="panel-head"><div><span className="eyebrow">Conteo · Contabilium · cotizador</span><h2>Tambores y máquinas</h2></div>{bajos ? <span className="tm-alerta">⚠ {bajos} bajo el mínimo</span> : null}</div>
      <div className="gerencia-filters">
        <div className="segmented small gerencia-wrap" role="tablist" aria-label="Grupo">
          {[["", "Todos"], ["Tambor", "Tambores"], ["Máquina", "Máquinas"]].map(([id, text]) => <button key={id || "todos"} type="button" role="tab" aria-selected={grupo === id} className={grupo === id ? "selected" : ""} onClick={() => setGrupo(id)}>{text}</button>)}
        </div>
        <label className="small gerencia-check"><input type="checkbox" checked={soloBajos} onChange={(event) => setSoloBajos(event.target.checked)} /> Solo bajo el mínimo</label>
      </div>
      {aviso ? <p className="small" role="status">{aviso}</p> : null}
      {state.error ? <p className="form-notice">No se pudo leer: {state.error}</p> : state.loading && !state.data ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : !filas.length ? <p className="muted small">Nada para mostrar con ese filtro.</p> : (
        <div className="table-scroll"><table className="sales-history-table gerencia-table gerencia-stock-table">
          <thead><tr><th scope="col">Producto</th><th scope="col" className="num">Costo</th><th scope="col" className="num">Villa Domínico</th><th scope="col" className="num">Mar del Plata</th><th scope="col" className="num">Contabilium</th><th scope="col" className="num">Precio</th><th scope="col" className="num">Mínimo</th><th scope="col" aria-label="Sacar de la lista" /></tr></thead>
          <tbody>{filas.map((row) => (
            <tr key={`${row.grupo}|${row.sku}`} className={row.bajo ? "is-bajo" : ""}>
              <td data-label="Producto"><strong>{row.nombre || row.sku}</strong><br /><span className="muted small">{row.sku} · {row.grupo}{row.presentacion ? ` · ${row.presentacion}` : ""}</span></td>
              <td data-label="Costo" className="num">{row.costoUsd != null ? money(row.costoUsd, "USD") : "—"}</td>
              <td data-label="Villa Domínico" className="num">{qty(row.vd)}</td>
              <td data-label="Mar del Plata" className="num">{qty(row.mdq)}</td>
              <td data-label="Contabilium" className="num">{num(row.contabilium)}</td>
              <td data-label="Precio" className="num">{row.precioUsd != null ? money(row.precioUsd, "USD") : row.precioArs != null ? money(row.precioArs) : "—"}</td>
              <td data-label="Mínimo" className={`num${row.bajo ? " gerencia-down" : ""}`}>{row.minimo == null ? "—" : row.bajo ? `⚠ ${num(row.minimo)}` : num(row.minimo)}</td>
              <td data-label=""><button type="button" className="ghost small" onClick={() => sacar(row)} aria-label={`Sacar ${row.sku} de ${row.grupo === "Tambor" ? "Tambores" : "Máquinas"}`}>Sacar</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <form className="gerencia-add" onSubmit={sumar}>
        <input aria-label="SKU para sumar" placeholder="SKU para sumar" value={nuevo.sku} onChange={(event) => setNuevo((current) => ({ ...current, sku: event.target.value }))} />
        <select aria-label="Grupo del SKU" value={nuevo.grupo} onChange={(event) => setNuevo((current) => ({ ...current, grupo: event.target.value }))}><option value="es_tambor">a Tambores</option><option value="es_maquina">a Máquinas</option></select>
        <button type="submit" className="secondary" disabled={!nuevo.sku.trim()}>Sumar</button>
      </form>
      <p className="muted small">Costo y precio en dólares (precio de lista minorista con IVA; si no hay, el de Contabilium en pesos). Contado = lo último de la app de conteo.{state.data?.porDefecto ? " Máquinas: por ahora toda la familia PURMAC." : ""}</p>
    </section>
  );
}
