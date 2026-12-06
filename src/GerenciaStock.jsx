// Gerencia → Stock (4/12, Felipe; antes «Compras y stock»): pestañas Todos · Tambores · Máquinas · Repuestos con SOLO lo
// que Diego habilita en Stock → Clasificar (stock_sku_config.es_tambor / es_maquina; mientras no tilde ninguna máquina
// entra la familia PURMAC). Repuestos = lo del grupo de máquinas que por el nombre no es una máquina (separarMaquinas).
// Columnas: Producto y SKU, costo, Villa Domínico, Mar del Plata (lo último CONTADO, con quién y cuándo), precio y mínimo.
// Solo mirar: sumar o sacar productos se hace en Stock → Clasificar (antes había «Sumar/Sacar» acá).
import { useEffect, useMemo, useState } from "react";
import { money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { loadTablaStock } from "./gerencia-data.js";
import { separarMaquinas } from "./tambores.mjs";
import { Pager, usePaged } from "./Pager.jsx";

const num = (value) => (value == null ? "—" : Number(value).toLocaleString("es-AR", { maximumFractionDigits: 1 }));
const fecha = (iso) => {
  const d = new Date(iso || "");
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", timeZone: "America/Argentina/Buenos_Aires" }) : "";
};
const primerNombre = (por) => String(por || "").split("@")[0].split(/\s+/)[0];

export const PESTANAS_STOCK = [["todos", "Todos"], ["tambores", "Tambores"], ["maquinas", "Máquinas"], ["repuestos", "Repuestos"]];

/** filas de tablaStock → { todos, tambores, maquinas, repuestos } (repuestos sale del grupo de máquinas por el nombre). */
export function gruposStock(filas = []) {
  const tambores = filas.filter((row) => row.grupo === "Tambor");
  const { maquinas, repuestos } = separarMaquinas(filas.filter((row) => row.grupo === "Máquina"));
  return { todos: [...tambores, ...maquinas, ...repuestos], tambores, maquinas, repuestos };
}

function Contado({ slot }) {
  if (!slot) return <span className="muted">—</span>;
  const quien = [primerNombre(slot.por), fecha(slot.at)].filter(Boolean).join(" · ");
  return (
    <>
      {slot.cantidad.toLocaleString("es-AR", { maximumFractionDigits: 1 })}{slot.unidad ? ` ${slot.unidad}` : ""}
      {quien ? <span className="gerencia-stock-quien" title="Quién lo contó y cuándo">{quien}</span> : null}
    </>
  );
}

// 6/12 (Felipe): Expedición y depósito ven ESTA misma tabla (Stock → Tambores y máquinas) pero `sinPlata`: sin costo, sin
// precio y sin mínimo (ni se leen de la base). Con `deposito` (franja de Expedición) muestran solo el conteo de ese depósito.
const slotDe = (nombre = "") => (/mar\s*del\s*plata|\bmdq\b|\bmdp\b/i.test(nombre) ? "mdq" : /dom[ií]nico|\bvd\b/i.test(nombre) ? "vd" : "");
export function GerenciaStock({ supabase = null, sinPlata = false, deposito = "" }) {
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  const [pestana, setPestana] = useState("todos");
  const [soloBajos, setSoloBajos] = useState(false);
  const [busca, setBusca] = useState("");
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let alive = true;
    loadTablaStock(supabase, { sinPlata }).then((data) => { if (alive) setState({ loading: false, data, error: "" }); }, (failure) => { if (alive) setState({ loading: false, data: null, error: failure?.message || String(failure) }); });
    return () => { alive = false; };
  }, [supabase, sinPlata]);
  const grupos = useMemo(() => gruposStock(state.data?.filas || []), [state.data]);
  const texto = busca.trim().toLowerCase();
  const filas = (grupos[pestana] || []).filter((row) => (sinPlata || !soloBajos || row.bajo) && (!texto || `${row.sku} ${row.nombre}`.toLowerCase().includes(texto)));
  const paged = usePaged(filas, 25, `${pestana}|${soloBajos}|${texto}`);
  if (!supabase) return <OfflineNotice what="Stock" />;
  const bajos = sinPlata ? 0 : grupos.todos.filter((row) => row.bajo).length;
  const verSlot = slotDe(deposito); // "" = los dos depósitos

  return (
    <section className="panel gerencia-stock">
      <div className="panel-head"><div><span className="eyebrow">Lo que habilita Diego · stock del conteo</span><h2>{sinPlata ? "Tambores y máquinas" : "Stock"}{sinPlata && deposito ? <small className="muted"> · {deposito}</small> : null}</h2></div>{bajos ? <span className="tm-alerta">⚠ {bajos} bajo el mínimo</span> : null}</div>
      <div className="gerencia-filters">
        <div className="segmented small gerencia-wrap" role="tablist" aria-label="Grupo">
          {PESTANAS_STOCK.map(([id, text]) => <button key={id} type="button" role="tab" aria-selected={pestana === id} className={pestana === id ? "selected" : ""} onClick={() => setPestana(id)}>{text} · {grupos[id].length}</button>)}
        </div>
        <input className="gerencia-stock-busca" type="search" aria-label="Buscar producto o SKU" placeholder="Buscar producto o SKU" value={busca} onChange={(event) => setBusca(event.target.value)} />
        {sinPlata ? null : <label className="small gerencia-check"><input type="checkbox" checked={soloBajos} onChange={(event) => setSoloBajos(event.target.checked)} /> Solo bajo el mínimo</label>}
      </div>
      {state.error ? <p className="form-notice">No se pudo leer: {state.error}</p> : state.loading && !state.data ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : !filas.length ? <p className="muted small">{grupos[pestana].length ? "Nada para mostrar con ese filtro." : (sinPlata ? "Todavía no hay productos para mostrar acá. Si falta alguno, avisale a Diego." : "Diego todavía no habilitó productos para esta pestaña (Stock → Clasificar).")}</p> : (
        <div className="table-scroll"><table className="sales-history-table gerencia-table gerencia-stock-table">
          {/* 7/12 (Felipe: «las columnas se corren según el largo del título»): anchos fijos, iguales en todas las pestañas. */}
          <colgroup><col className="gs-col-prod" />{!sinPlata ? <col className="gs-col-num" /> : null}{verSlot !== "mdq" ? <col className="gs-col-dep" /> : null}{verSlot !== "vd" ? <col className="gs-col-dep" /> : null}{!sinPlata ? <><col className="gs-col-num" /><col className="gs-col-min" /></> : null}</colgroup>
          <thead><tr><th scope="col">Producto y SKU</th>{!sinPlata ? <th scope="col" className="num">Costo</th> : null}{verSlot !== "mdq" ? <th scope="col" className="num">V. Domínico</th> : null}{verSlot !== "vd" ? <th scope="col" className="num">Mar del Plata</th> : null}{!sinPlata ? <><th scope="col" className="num">Precio</th><th scope="col" className="num">Mínimo</th></> : null}</tr></thead>
          <tbody>{paged.rows.map((row) => (
            <tr key={`${row.grupo}|${row.sku}`} className={row.bajo ? "is-bajo" : ""}>
              <td data-label="Producto" className="gs-prod" title={[row.nombre || row.sku, row.sku, row.presentacion].filter(Boolean).join(" · ")}><strong className="gs-name">{row.nombre || row.sku}</strong><span className="muted small gs-sku">{row.sku}{row.presentacion ? ` · ${row.presentacion}` : ""}</span></td>
              {!sinPlata ? <td data-label="Costo" className="num">{row.costoUsd != null ? money(row.costoUsd, "USD") : "—"}</td> : null}
              {verSlot !== "mdq" ? <td data-label="V. Domínico" className="num"><Contado slot={row.vd} /></td> : null}
              {verSlot !== "vd" ? <td data-label="Mar del Plata" className="num"><Contado slot={row.mdq} /></td> : null}
              {!sinPlata ? <><td data-label="Precio" className="num">{row.precioUsd != null ? money(row.precioUsd, "USD") : row.precioArs != null ? money(row.precioArs) : "—"}</td>
              <td data-label="Mínimo" className={`num${row.bajo ? " gerencia-down" : ""}`}>{row.minimo == null ? "—" : row.bajo ? `⚠ ${num(row.minimo)}` : num(row.minimo)}</td></> : null}
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <Pager paged={paged} label="productos" />
      {/* 06/12: a Expedición (sin plata) se le explica en una línea, sin rutas de pantallas que no ve. */}
      {sinPlata ? <p className="muted small">Lo que se ve es lo último contado: abajo dice quién lo contó y cuándo.</p> : <p className="muted small">Stock = lo último contado en la app de conteo (abajo, quién lo contó y cuándo, para confirmarlo con esa persona). {sinPlata ? "" : "Costo y precio en dólares (precio de lista minorista con IVA; si no hay, el de Contabilium en pesos). "}Qué productos aparecen lo elige Diego en Stock → Clasificar.{state.data?.porDefecto ? " Máquinas y repuestos: mientras Diego no tilde ninguna, entra toda la familia PURMAC." : ""}</p>}
    </section>
  );
}
