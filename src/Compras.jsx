// Compras → «Qué se termina» (28/11): lo que se vende y se está por acabar según el stock de Contabilium.
// Solo avisa: no compra ni pide nada. Proveedores y negociación llegan cuando haya lista de proveedores por producto.
import { accessAllows } from "./team-access.mjs";
import { COMPRAS_TABS, PERMISSION_TABS, visibleTabs } from "./screen-tabs.mjs";
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Pager, usePaged } from "./Pager.jsx";
import { loadStock } from "./quote-stock.mjs";
import { STATES, runningOut, stateLabel } from "./purchasing.mjs";
import PurchaseOrders, { useOrders } from "./PurchaseOrders.jsx";
import { incomingByCode } from "./purchase-orders.mjs";
import { normCode } from "./quote-stock.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { CompareSuppliers, SupplierList, SupplierSearch, useSupplierBook } from "./Suppliers.jsx";
import PurchaseNeeds from "./PurchaseNeeds.jsx";
import PurchaseImport from "./PurchaseImport.jsx";

// 7/12: otra pantalla (Stock → «Se termina») puede abrir Compras en una pestaña.
export const COMPRAS_OPEN_KEY = "poliplast-open-compras";
const openedTab = () => { try { const tab = sessionStorage.getItem(COMPRAS_OPEN_KEY) || ""; sessionStorage.removeItem(COMPRAS_OPEN_KEY); return tab; } catch { return ""; } };

const qty = (value) => (value == null ? "—" : new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 }).format(value));
const usd = (value) => `USD ${Math.round(Number(value) || 0).toLocaleString("es-AR")}`;

function RunningOut({ supabase = null, incoming = new Map() }) {
  const [state, setState] = useState({ sales: [], stock: { map: new Map(), at: "" }, loading: true, error: "" });
  const [text, setText] = useState("");
  const [status, setStatus] = useState("urgente");
  const [rubro, setRubro] = useState("");
  const [order, setOrder] = useState("dias");
  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    (async () => {
      try {
        const sales = [];
        for (let from = 0; from < 20000; from += 1000) {
          const { data, error } = await supabase.from("contabilium_ventas_por_codigo").select("codigo,unidades_6m,unidades_12m,usd_6m,ultima_venta,nombre,rubro,subrubro").gt("unidades_6m", 0).range(from, from + 999);
          if (error) throw error;
          sales.push(...(data || []));
          if (!data || data.length < 1000) break;
        }
        const stock = await loadStock(supabase);
        if (alive) setState({ sales, stock, loading: false, error: "" });
      } catch (failure) {
        if (alive) setState((current) => ({ ...current, loading: false, error: failure.message || String(failure) }));
      }
    })();
    return () => { alive = false; };
  }, [supabase]);
  const rows = useMemo(() => runningOut(state.sales, state.stock.map), [state.sales, state.stock]);
  const rubros = useMemo(() => [...new Set(rows.map((row) => row.rubro).filter(Boolean))].sort(), [rows]);
  const counts = useMemo(() => rows.reduce((acc, row) => { acc[row.state] = (acc[row.state] || 0) + 1; return acc; }, {}), [rows]);
  const filtered = useMemo(() => {
    const words = text.trim().toLowerCase();
    const list = rows.filter((row) => (status === "urgente" ? row.state === "sin-stock" || row.state === "critico" : !status || row.state === status)
      && (!rubro || row.rubro === rubro) && (!words || `${row.code} ${row.name}`.toLowerCase().includes(words)));
    if (order === "ventas") return [...list].sort((a, b) => b.usd6 - a.usd6);
    return list;
  }, [rows, text, status, rubro, order]);
  const paged = usePaged(filtered, 25, `${text}|${status}|${rubro}|${order}`);
  if (!supabase) return <OfflineNotice what="Compras" />;
  const when = state.stock.at ? new Date(state.stock.at).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  return (
    <div className="content-stack purchasing">
      <section className="panel">
        <span className="eyebrow">Compras</span>
        <h2>Qué se termina</h2>
        <p className="muted small">Lo que se vendió en los últimos 6 meses contra el stock de Contabilium (V. Domínico + Mar del Plata{when ? `, actualizado ${when}` : ""}). Los días son cuánto alcanza al ritmo de venta; «Para 60 días» es cuánto faltaría para cubrir dos meses. Solo avisa: no pide nada. «Negativo en Contabilium» = allá se descuenta lo vendido pero no se carga lo que entra (pasa con los químicos de V. Domínico): ese número no sirve para reponer; mirá el conteo en Logística → Stock. Mano de obra, aplicaciones e impuestos no aparecen.</p>
        <div className="metric-grid purchasing-counts">
          {STATES.map(([id, label]) => (
            <button key={id} type="button" className={`metric-card purchasing-state is-${id}${status === id ? " selected" : ""}`} onClick={() => setStatus(status === id ? "" : id)}>
              <span>{label}</span><strong>{counts[id] || 0}</strong>
            </button>
          ))}
        </div>
        <div className="billing-filters">
          <label className="search"><Search size={15} /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Código o producto" aria-label="Buscar producto" /></label>
          <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Estado"><option value="urgente">Sin stock y menos de 15 días</option><option value="">Todos</option>{STATES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
          <select value={rubro} onChange={(event) => setRubro(event.target.value)} aria-label="Rubro"><option value="">Todos los rubros</option>{rubros.map((item) => <option key={item} value={item}>{item}</option>)}</select>
          <select value={order} onChange={(event) => setOrder(event.target.value)} aria-label="Orden"><option value="dias">Lo que menos dura primero</option><option value="ventas">Lo que más se vende primero</option></select>
        </div>
        {state.error ? <p className="form-notice">No se pudo leer: {state.error}</p> : state.loading ? <p className="muted">Cruzando ventas y stock…</p> : filtered.length === 0 ? <p className="muted">Nada con esos filtros.</p> : (
          <div className="table-scroll"><table className="billing-table">
            <thead><tr><th scope="col">Producto</th><th scope="col">Rubro</th><th scope="col" className="num">V. Domínico</th><th scope="col" className="num">MDQ</th><th scope="col" className="num">Vende por mes</th><th scope="col" className="num">Alcanza</th><th scope="col" className="num">En camino</th><th scope="col" className="num">Para 60 días</th></tr></thead>
            <tbody>{paged.rows.map((row) => (
              <tr key={row.code}>
                <td data-label="Producto"><strong>{row.code}</strong>{row.name ? <><br /><span className="muted small">{row.name}</span></> : null}</td>
                <td data-label="Rubro" className="small">{row.rubro || "—"}</td>
                <td data-label="V. Domínico" className="num">{qty(row.vd)}</td>
                <td data-label="MDQ" className="num">{qty(row.mdq)}</td>
                <td data-label="Vende por mes" className="num">{qty(row.perMonth)}<br /><span className="muted small">{usd(row.usd6)} en 6 m</span></td>
                <td data-label="Alcanza" className="num"><span className={`purchasing-chip is-${row.state}`}>{row.state === "negativo" ? "Revisar" : row.state === "sin-stock" ? "Sin stock" : `${row.days} ${row.days === 1 ? "día" : "días"}`}</span></td>
                {(() => { const coming = incoming.get(normCode(row.code)); return <td data-label="En camino" className="num">{coming ? <>{qty(coming.qty)}<br /><span className="muted small">{coming.orders.join(", ")}{coming.eta ? ` · ${coming.eta.slice(8, 10)}/${coming.eta.slice(5, 7)}` : ""}</span></> : "—"}</td>; })()}
                {(() => { const coming = incoming.get(normCode(row.code))?.qty || 0; const left = Math.max(0, row.suggest - coming); return <td data-label="Para 60 días" className="num">{row.state === "negativo" ? <span className="muted small">—</span> : left ? qty(left) : row.suggest ? <span className="muted small">cubierto</span> : "—"}</td>; })()}
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <Pager paged={paged} label="productos" />
      </section>
    </div>
  );
}

// «Se termina» con lo que ya está pedido a proveedores descontado. 30/11: se muestra en Stock (pestaña «Se termina»).
export function RunningOutPanel({ supabase = null }) {
  const orders = useOrders(supabase);
  const incoming = useMemo(() => incomingByCode(orders[0].orders, orders[0].items), [orders[0]]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!supabase) return null;
  return <RunningOut supabase={supabase} incoming={incoming} />;
}

// Compras (30/11): órdenes de compra. «Qué se termina» pasó a Stock → Se termina.
// 03/12: los botones con IA son permisos de «Qué ve». 06/12: queda uno, «Subir comprobante de compra (IA)» (#589 sacó
// «Leer documento del proveedor» y «Comparar con la factura»; la clave sigue siendo compras.leer-documento-del-proveedor-ia).
// 04/12 (Felipe: «Compras súper inteligente»): pestañas Proveedores (ranking por cantidad de compras + ficha con
// condiciones), Comparar proveedores y Buscar nuevos (src/Suppliers.jsx). Pestañas y permisos en COMPRAS_TABS.
// 7/12: «Qué comprar» (src/PurchaseNeeds.jsx): qué pedir, cuánto y a quién; arma órdenes BORRADOR.
// 7/12: «Importación» (src/PurchaseImport.jsx): la planilla de solicitudes de importación de Juan, que se completa sola.
export default function Compras({ supabase = null, who = "", access = null }) {
  const orders = useOrders(supabase);
  const allowsTab = access ? (label) => accessAllows(access, "compras", label) : null;
  const tabs = visibleTabs(COMPRAS_TABS, allowsTab);
  const [tab, setTab] = useState(() => openedTab() || "ordenes");
  const current = tabs.some((item) => item.id === tab) ? tab : "ordenes";
  const book = useSupplierBook(current === "ordenes" ? null : supabase, orders[0]);
  if (!supabase) return <OfflineNotice what="Compras" />;
  return (
    <div className="content-stack">
      {tabs.length > 1 && (
        <div className="segmented compras-tabs" role="tablist" aria-label="Compras">
          {tabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={current === item.id} className={current === item.id ? "selected" : ""} onClick={() => setTab(item.id)}>{item.label}</button>)}
        </div>
      )}
      {current === "ordenes" && <PurchaseOrders supabase={supabase} who={who} data={orders} canRead={!access || accessAllows(access, "compras", PERMISSION_TABS.compras[0])} />}
      {current === "necesidades" && <PurchaseNeeds supabase={supabase} ordersData={orders} book={book.book || []} onOpenOrders={() => setTab("ordenes")} />}
      {current === "importacion" && <PurchaseImport supabase={supabase} ordersData={orders} book={book.book || []} />}
      {current === "proveedores" && <SupplierList data={book} supabase={supabase} who={who} />}
      {current === "comparar" && <CompareSuppliers data={book} />}
      {current === "buscar" && <SupplierSearch supabase={supabase} data={book} />}
    </div>
  );
}
