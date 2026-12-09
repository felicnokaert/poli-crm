// Gerencia → Stock (4/12, Felipe; antes «Compras y stock»): pestañas Todos · Tambores · Máquinas · Repuestos con SOLO lo
// que Diego habilita en Stock → Clasificar (stock_sku_config.es_tambor / es_maquina; mientras no tilde ninguna máquina
// entra la familia PURMAC). Repuestos = lo del grupo de máquinas que por el nombre no es una máquina (separarMaquinas).
// Columnas: Producto y SKU, Villa Domínico y Mar del Plata (lo último CONTADO, con quién y cuándo).
// Solo mirar: sumar o sacar productos se hace en Stock → Clasificar (antes había «Sumar/Sacar» acá).
import { useEffect, useMemo, useState } from "react";
import { OfflineNotice } from "./StateNotice.jsx";
import { loadTablaStock } from "./gerencia-data.js";
import { separarMaquinas } from "./tambores.mjs";
import { Pager, usePaged } from "./Pager.jsx";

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

// 9/12 (Felipe y Diego: «costo y precio no le sirven a Gerencia; el mínimo tampoco; un renglón gigante por producto, una
// locura»): la tabla es SOLO producto, SKU y cuánto hay en cada depósito, en todos lados (Gerencia y Stock → Tambores y
// máquinas). Costo y precio siguen en Compras. En el celular queda como tabla de 3 columnas, un renglón chico por producto.
// Con `deposito` (franja de Expedición) muestra solo el conteo de ese depósito.
const slotDe = (nombre = "") => (/mar\s*del\s*plata|\bmdq\b|\bmdp\b/i.test(nombre) ? "mdq" : /dom[ií]nico|\bvd\b/i.test(nombre) ? "vd" : "");
export function GerenciaStock({ supabase = null, deposito = "", titulo = "Tambores y máquinas" }) {
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  const [pestana, setPestana] = useState("todos");
  const [busca, setBusca] = useState("");
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let alive = true;
    loadTablaStock(supabase, { sinPlata: true }).then((data) => { if (alive) setState({ loading: false, data, error: "" }); }, (failure) => { if (alive) setState({ loading: false, data: null, error: failure?.message || String(failure) }); });
    return () => { alive = false; };
  }, [supabase]);
  const grupos = useMemo(() => gruposStock(state.data?.filas || []), [state.data]);
  const texto = busca.trim().toLowerCase();
  const filas = (grupos[pestana] || []).filter((row) => !texto || `${row.sku} ${row.nombre}`.toLowerCase().includes(texto));
  const paged = usePaged(filas, 50, `${pestana}|${texto}`);
  if (!supabase) return <OfflineNotice what="Stock" />;
  const verSlot = slotDe(deposito); // "" = los dos depósitos

  return (
    <section className="panel gerencia-stock">
      <div className="panel-head"><div><span className="eyebrow">Stock del conteo</span><h2>{titulo}{deposito ? <small className="muted"> · {deposito}</small> : null}</h2></div></div>
      <div className="gerencia-filters">
        <div className="segmented small gerencia-wrap" role="tablist" aria-label="Grupo">
          {PESTANAS_STOCK.map(([id, text]) => <button key={id} type="button" role="tab" aria-selected={pestana === id} className={pestana === id ? "selected" : ""} onClick={() => setPestana(id)}>{text} · {grupos[id].length}</button>)}
        </div>
        <input className="gerencia-stock-busca" type="search" aria-label="Buscar producto o SKU" placeholder="Buscar producto o SKU" value={busca} onChange={(event) => setBusca(event.target.value)} />
      </div>
      {state.error ? <p className="form-notice">No se pudo leer: {state.error}</p> : state.loading && !state.data ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : !filas.length ? <p className="muted small">{grupos[pestana].length ? "Nada para mostrar con ese filtro." : "Todavía no hay productos para mostrar acá. Si falta alguno, avisale a Diego."}</p> : (
        <table className="gerencia-stock-table">
          <colgroup><col />{verSlot !== "mdq" ? <col className="gs-col-dep" /> : null}{verSlot !== "vd" ? <col className="gs-col-dep" /> : null}</colgroup>
          <thead><tr><th scope="col">Producto</th>{verSlot !== "mdq" ? <th scope="col" className="num">V. Domínico</th> : null}{verSlot !== "vd" ? <th scope="col" className="num">Mar del Plata</th> : null}</tr></thead>
          <tbody>{paged.rows.map((row) => {
            const nombre = row.nombre && row.nombre !== row.sku ? row.nombre : "";
            const sub = [nombre ? row.sku : "", row.presentacion].filter(Boolean).join(" · ");
            return (
              <tr key={`${row.grupo}|${row.sku}`}>
                <td className="gs-prod" title={[nombre, row.sku, row.presentacion].filter(Boolean).join(" · ")}><span className="gs-name">{nombre || row.sku}</span>{sub ? <span className="gs-sku">{sub}</span> : null}</td>
                {verSlot !== "mdq" ? <td className="num"><Contado slot={row.vd} /></td> : null}
                {verSlot !== "vd" ? <td className="num"><Contado slot={row.mdq} /></td> : null}
              </tr>
            );
          })}</tbody>
        </table>
      )}
      <Pager paged={paged} label="productos" />
      <p className="muted small">Es lo último contado: abajo de cada número dice quién lo contó y cuándo. Qué productos aparecen lo elige Diego en Stock → Clasificar.{state.data?.porDefecto ? " Máquinas y repuestos: mientras Diego no tilde ninguna, entra toda la familia PURMAC." : ""}</p>
    </section>
  );
}
