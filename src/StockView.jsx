import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CONTEO_ANON, CONTEO_URL } from "./conteo-public.mjs";
import { STOCK_TABS } from "./screen-tabs.mjs";
import { createPortal } from "react-dom";
import { Eye, EyeOff, Info, Search, Trash2 } from "lucide-react";
import { contabiliumByCode, countInfo, dosifiedSince, latestCounts, pivotStock, searchStock, stockNow } from "./stock-model.mjs";
import { adminFetch } from "./admin-api.mjs";
import { Pager, usePaged } from "./Pager.jsx";
import { StockClasificar, useSkuConfig } from "./StockClasificar.jsx";
import { conFamiliaPropia, sinOcultos, skusOcultos } from "./stock-clasificar.mjs";
import { PRODUCTOS_ORIGEN, cellSummary, pickStatus, remitoNumbers, stockModes } from "./stock-productos.mjs";
import { bajoMinimoHoja, listaBajoMinimo, minimoDe } from "./stock-minimo.mjs";
import { STOCK_FILTRO_KEY } from "./BajoMinimoResumen.jsx";
import { runningOut as runningOut_ } from "./purchasing.mjs";
import { normCode as normCodeT } from "./quote-stock.mjs";
import { normCode as normSheet, buildSheet, contabiliumIndex, facets, filterSheet, reviewList, salesIndex, sortSheet, ventasEn, salidasPorRemito, salidoDesde, remitosDesde, conSalidas, salidasPorEtiqueta, entradasPorDevolucion, esPedidoDeML, contabiliumNegativo } from "./stock-sheet.mjs";
import { allowedGroups, gridTemplate, readColumns, saveColumns, toggleColumn, visibleColumns } from "./stock-columns.mjs";
import { COST_SOURCE, pricesBySku } from "./stock-prices.mjs";
import { loadDollar } from "./product-hub-data.js";
import { monthlyTotals, weeklyTotals } from "./stock-weekly.mjs";
import { WeeklyBars } from "./WeeklyBars.jsx";
import { MOTIVOS, avisoSkuExistente, cargarEliminados, eliminarProducto, mostrarSkus, ocultarSkus, restaurarProducto, sinEliminados } from "./productos-eliminados.mjs";
import { conteoSkus, dosifSkus, esQuimico, faltantes, faltantesCsv } from "./logistica/catalogoApps.mjs";
import { ErrorNotice } from "./StateNotice.jsx";
import { StockConciliar } from "./StockConciliar.jsx";
import { invoicedIndex, physicalCounts } from "./stock-reconcile.mjs";
import { withContabiliumPrices } from "./contabilium-precios.mjs";

// Stock en una sola hoja (Felipe 27/11): una fila por producto con el último conteo de Villa Domínico y de Mar del Plata
// (app de conteo, tal como se contó) y el stock de Contabilium de cada depósito. Solo lee.
// Ventas: todavía NO se restan (cuando Diego lo defina: FC y COT restan, NC y NCOT suman).
const get = async (path) => {
  const response = await fetch(`${CONTEO_URL}/rest/v1/${path}`, { headers: { apikey: CONTEO_ANON, Authorization: `Bearer ${CONTEO_ANON}` } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
};
// 7/12 (revisión): la base de la app de conteo corta cada consulta en 1.000 filas aunque se pida más (limit=10000).
// dosif_catalogo ya tiene 1.311 y se perdían 311 SKU. Se lee de a 1.000 con un orden fijo hasta que no quede nada.
const getAll = async (path, max = 50000) => {
  const out = [];
  for (let offset = 0; offset < max; offset += 1000) {
    const rows = await get(`${path}&limit=1000&offset=${offset}`);
    out.push(...(rows || []));
    if (!rows || rows.length < 1000) break;
  }
  return out;
};
// Catálogo maestro (la limpieza con Diego): todas las variantes activas con su familia y subfamilia, en tandas de 1000.
async function readCatalog(supabase) {
  const out = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await supabase.from("catalog_variants").select("sku,name,active,catalog_products(name,family,subfamily)").eq("active", true).range(from, from + 999);
    if (error) throw error;
    for (const row of data || []) out.push({ sku: row.sku, name: row.name || row.catalog_products?.name || row.sku, family: row.catalog_products?.family || "", subfamily: row.catalog_products?.subfamily || "" });
    if (!data || data.length < 1000) break;
  }
  return out;
}
async function readSalesViejo(supabase) {
  const out = [];
  for (let from = 0; from < 50000; from += 1000) {
    const { data, error } = await supabase.from("contabilium_ventas_por_codigo").select("codigo,nombre,unidades_6m,unidades_12m,ultima_venta").range(from, from + 999);
    if (error) return null;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out.length ? out : null;
}
// Ventas por producto (vista del CRM armada desde los renglones de Contabilium). Si todavía no existe, la hoja sigue sin ventas.
async function readSales(supabase) {
  const out = [];
  for (let from = 0; from < 50000; from += 1000) {
    const { data, error } = await supabase.from("contabilium_ventas_por_codigo").select("codigo,nombre,unidades_1m,unidades_3m,unidades_6m,unidades_12m,ultima_venta").range(from, from + 999);
    if (error) return from === 0 ? readSalesViejo(supabase) : null;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out.length ? out : null;
}
const COMPANY = { POLIPLAST: "Poliplast", POLIOCHO: "Poliocho", FOAMFACTORY: "Foam Factory", COMARG: "Comarg" };
const companyName = (key) => COMPANY[key] || key;
const shortDate = (at) => (at ? `${at.slice(8, 10)}/${at.slice(5, 7)}` : "—");
// 6/12 (Felipe): toda lista larga de Stock de a 50, con números de página (Pager).
const PAGE = 50;
// 30/11 (Felipe): «Ventas» con un período arriba: 1, 3, 6 o 12 meses.
const MESES = [1, 3, 6, 12];
const HIDE_NEGATIVE_KEY = "poliplast-stock-ocultar-negativo";
// 01/12 (Felipe): el remito descuenta stock recién cuando la mercadería SALIÓ (despachado o retirado/entregado); antes sigue en el depósito.
const SALIO_DEL_DEPOSITO = ["despachado", "entregado", "incidencia"];

const qty = (value) => Number(value).toLocaleString("es-AR", { maximumFractionDigits: 1 });
const STATUS = { negativo: ["Negativo", "danger"], hay: ["Hay", "ok"], poco: ["Queda poco", "warn"], sin: ["Sin stock", "danger"], "sin-conteo": ["Sin conteo", ""] };

// 01/12 (Felipe, celular): el «title» no aparece al tocar. Globito que abre/cierra al tocar y se cierra al tocar afuera.
export function InfoTip({ text, label }) {
  const [open, setOpen] = useState(null);
  const ref = useRef(null);
  const abrir = () => {
    if (open) return setOpen(null);
    const r = ref.current?.getBoundingClientRect();
    const ancho = Math.min(260, window.innerWidth - 24);
    const left = r ? Math.max(12, Math.min(r.left + r.width / 2 - ancho / 2, window.innerWidth - ancho - 12)) : 12;
    setOpen({ top: r ? r.bottom + 6 : 0, left, width: ancho });
  };
  useEffect(() => {
    if (!open) return undefined;
    const cerrar = (event) => { if (ref.current && !ref.current.contains(event.target)) setOpen(null); };
    const esc = (event) => { if (event.key === "Escape") setOpen(null); };
    const mover = () => setOpen(null);
    document.addEventListener("pointerdown", cerrar);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", mover, true);
    window.addEventListener("resize", mover);
    return () => { document.removeEventListener("pointerdown", cerrar); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", mover, true); window.removeEventListener("resize", mover); };
  }, [open]);
  return (
    <span className="stock-tip" ref={ref}>
      <button type="button" className="stock-info" aria-label={label || text} aria-expanded={Boolean(open)} onClick={abrir}><Info size={14} /></button>
      {open ? createPortal(<span className="stock-tip-box" role="tooltip" style={{ top: open.top, left: open.left, width: open.width }}>{text}</span>, document.body) : null}
    </span>
  );
}

function CountCell({ cell, label, salio = 0, ml = 0, dev = 0 }) {
  if (!cell) return <span className="muted" data-label={label}>—</span>;
  const sum = cellSummary(cell, { salio, ml, dev });
  const info = `${countInfo(cell)}${sum.detail ? ` Se contaron ${sum.detail}.` : ""}${sum.moves ? ` Contado: ${sum.counted}. Después: ${sum.moves} → quedan ${sum.main.replace("≈ ", "≈")}. El detalle (con los remitos) está al tocar la fila.` : ""}`;
  return (
    <span data-label={label} className="stock-cell">
      <span className={sum.negative ? "stock-negativo" : ""}>{sum.main}</span>
      <InfoTip text={info} />
    </span>
  );
}

// extra: stock general de una empresa sin depósitos en Contabilium (POLIPLAST): va aparte, no se suma a un depósito.
function CbCell({ value, label, loaded, extra = null }) {
  const more = extra ? <span className="muted small"> · {qty(extra)} sin depósito</span> : null;
  if (value == null) return <span data-label={label} className={more ? "" : "muted"}>{more ? <>—{more}</> : (loaded ? "sin dato" : "—")}</span>;
  return <span data-label={label}>{qty(value)}{more}</span>;
}

const usdTxt = (value) => (value == null ? "—" : `USD ${Number(value).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const saleDate = (at) => (at ? `${shortDate(at)}/${at.slice(2, 4)}` : "—");

// Ventas por semana de UN producto en el panel: si ya están los renglones de la hoja, se usan; si no, se piden solo los de ese SKU.
function PanelWeekly({ sku, items, loadSku, days }) {
  const [own, setOwn] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { setOwn(null); setOpen(false); }, [sku]);
  useEffect(() => {
    if (!open || items || own) return;
    loadSku(sku).then((rows) => setOwn({ rows })).catch(() => setOwn({ error: true }));
  }, [open, items, own, sku, loadSku]);
  const source = items || own?.rows;
  return (
    <details className="stock-semanal" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Ventas por semana</summary>
      {!open ? null : own?.error ? <p className="muted small">No se pudieron leer las ventas.</p> : !source ? <p className="muted small">Leyendo ventas…</p> : <WeeklyBars rows={weeklyTotals(source, { skus: [sku], days })} label={`Ventas por semana de ${sku}`} />}
    </details>
  );
}

// Una celda de la hoja según la columna elegida (01/12, columnas elegibles).
function SheetCell({ column, title, row, cb, salidas, mov = {} }) {
  const p = row.precio;
  switch (column) {
    case "vd": return <CountCell cell={row.vd} label={title} salio={row.vd ? salidoDesde(salidas, row.sku, "vd", row.vd.at) : 0} ml={row.vd && mov.ml ? salidoDesde(mov.ml, row.sku, "vd", row.vd.at) : 0} dev={row.vd && mov.dev ? salidoDesde(mov.dev, row.sku, "vd", row.vd.at) : 0} />;
    case "mdq": return <CountCell cell={row.mdq} label={title} salio={row.mdq ? salidoDesde(salidas, row.sku, "mdq", row.mdq.at) : 0} ml={row.mdq && mov.ml ? salidoDesde(mov.ml, row.sku, "mdq", row.mdq.at) : 0} dev={row.mdq && mov.dev ? salidoDesde(mov.dev, row.sku, "mdq", row.mdq.at) : 0} />;
    case "cbVd": return <CbCell value={row.cbVd} label={title} loaded={cb.loaded} />;
    case "cbMdq": return <CbCell value={row.cbMdq} label={title} loaded={cb.loaded} extra={row.cbGen} />;
    case "lastAt": return <span data-label={title} className="small">{shortDate(row.lastAt)}</span>;
    case "ventas": return <span data-label={title} className={row.ventasSel > 0 ? "" : "muted"}>{row.ventasSel == null ? "—" : qty(row.ventasSel)}</span>;
    case "lastSale": return <span data-label={title} className="small">{saleDate(row.lastSale)}</span>;
    case "alcanza": { const a = row.alcanza; return <span data-label={title}>{!a ? <span className="muted">—</span> : <span className={`purchasing-chip is-${a.state}`} title={a.suggest ? `Para 60 días faltan ${qty(a.suggest)}` : ""}>{a.state === "negativo" ? "Revisar" : a.state === "sin-stock" ? "Sin stock" : `${a.days} ${a.days === 1 ? "día" : "días"}`}</span>}</span>; }
    case "family": return <span data-label={title} className="small">{row.family || "—"}{row.subfamily ? <span className="muted"> · {row.subfamily}</span> : null}</span>;
    case "companies": return <span data-label={title} className="small">{row.companies.length ? row.companies.map(companyName).join(", ") : <span className="muted">—</span>}</span>;
    case "minorista": return <span data-label={title} className={p?.minorista ? "" : "muted"}>{usdTxt(p?.minorista?.usd)}</span>;
    case "contabilium": return <span data-label={title} className={p?.contabilium ? "" : "muted"}>{usdTxt(p?.contabilium?.usd)}</span>;
    case "mayorista": return <span data-label={title} className={p?.mayorista ? "" : "muted"}>{usdTxt(p?.mayorista?.usd)}</span>;
    case "costo": return <span data-label={title} className={p?.cost ? "" : "muted"}>{usdTxt(p?.cost?.usd)}{p?.cost?.source ? <span className="muted small"><br />{COST_SOURCE[p.cost.source] || p.cost.source}</span> : null}</span>;
    case "margen": return <span data-label={title} className={p?.margen == null ? "muted" : p.margen < 15 ? "stock-margen-bajo" : ""}>{p?.margen == null ? "—" : `${p.margen} %`}</span>;
    default: return <span data-label={title}>—</span>;
  }
}

// Panel de una fila (01/12, boceto): al costado en la compu, abajo en el celular.
// 6/12 (Felipe: «repite cosas»): un bloque de stock por depósito (con lo que salió por remito, compacto), una línea de
// ventas, una de precio y una de costo. Sin fotos (las fotos y «Contar con foto» van en Conteo, Dosificado y Presupuestos).
function StockRowPanel({ row, salidas, mov = {}, cbLoaded, canPrices, isAdmin, renderPriceEditor, saveCost, onClose, weekly = null }) {
  const [editing, setEditing] = useState("");
  const [costText, setCostText] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => { setEditing(""); setMsg(""); setCostText(""); }, [row.sku]);
  useEffect(() => {
    const esc = (event) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  const p = row.precio;
  const depots = [["vd", "Villa Domínico", row.vd, row.cbVd], ["mdq", "Mar del Plata", row.mdq, row.cbMdq]];
  const guardarCosto = async () => {
    const usd = Number(String(costText).replace(/\./g, "").replace(",", "."));
    if (!(usd > 0)) { setMsg("Escribí el costo en USD sin IVA (por ejemplo 9,40)."); return; }
    try {
      const result = await saveCost(row.sku, usd);
      setMsg(result?.skipped ? `No se cambió: el costo de ${COST_SOURCE[result.skipped] || result.skipped} manda sobre el cargado a mano.` : "Costo guardado.");
      if (!result?.skipped) { setEditing(""); setCostText(""); }
    } catch (error) { setMsg(`No se pudo guardar: ${error.message || error}`); }
  };
  const ventas = row.ventas ? [1, 3, 6, 12].map((m) => `${m === 1 ? "1 m" : `${m} m`} ${row.ventas[m] == null ? "—" : qty(row.ventas[m])}`).join(" · ") : row.sales12 != null ? `12 m ${qty(row.sales12)}` : "";
  const precioLinea = p ? [p.minorista ? `minorista ${usdTxt(p.minorista.usd)}` : "", p.mayorista ? `mayorista ${usdTxt(p.mayorista.usd)}` : "", p.contabilium ? `Contabilium ${usdTxt(p.contabilium.usd)}` : ""].filter(Boolean).join(" · ") : "";
  return createPortal(
    <div className="stock-panel-fondo" onClick={onClose}>
      <aside className="stock-panel" role="dialog" aria-modal="true" aria-label={`Detalle de ${row.name}`} onClick={(event) => event.stopPropagation()}>
        <header className="stock-panel-head">
          <div><strong>{row.name}</strong><br /><span className="muted small">{row.sku}{row.family ? ` · ${row.family}` : ""}{row.subfamily ? ` · ${row.subfamily}` : ""}</span></div>
          <button type="button" className="ghost" onClick={onClose} aria-label="Cerrar">✕</button>
        </header>
        <h4>Stock por depósito</h4>
        <ul className="stock-panel-list stock-panel-dep">
          {depots.map(([dep, name, cell, cbValue]) => {
            const fuera = cell ? remitosDesde(salidas, row.sku, dep, cell.at) : [];
            const sum = cellSummary(cell, { salio: fuera.reduce((total, item) => total + item.cantidad, 0), ml: cell && mov.ml ? salidoDesde(mov.ml, row.sku, dep, cell.at) : 0, dev: cell && mov.dev ? salidoDesde(mov.dev, row.sku, dep, cell.at) : 0 });
            const nums = remitoNumbers(fuera);
            return (
              <li key={dep}>
                <b>{name}</b>
                <span>{sum ? <><strong className={sum.negative ? "stock-negativo" : ""}>{sum.main}</strong>{sum.net != null ? <span className="muted small"> (contado {sum.counted})</span> : null} <span className="muted small">· {cell.by || "sin nombre"} · {shortDate(cell.at)}</span></> : <span className="muted">Sin conteo</span>}
                  <span className="muted small"> · Contabilium {cbValue == null ? (cbLoaded ? "sin dato" : "—") : qty(cbValue)}</span></span>
                {sum?.moves ? <span className="small stock-salio">{sum.moves}{nums.shown.length ? ` · remito ${nums.shown.join(", ")}${nums.more ? ` y ${nums.more} más` : ""}` : ""}</span> : null}
              </li>
            );
          })}
        </ul>
        <p className="small stock-panel-linea"><b>Ventas</b> {ventas || <span className="muted">sin ventas leídas</span>}{row.lastSale ? <span className="muted"> · última {saleDate(row.lastSale)}</span> : null}</p>
        {weekly ? <PanelWeekly sku={row.sku} items={weekly.items} loadSku={weekly.loadSku} days={weekly.days} /> : null}
        {canPrices || isAdmin ? (
          <div className="stock-panel-linea small">
            <b>Precio</b> {!p ? <span className="muted">leyendo…</span> : precioLinea || <span className="muted">sin precio de lista vigente</span>}
            {p?.tiers?.length > 1 ? (
              <details className="stock-panel-tramos"><summary>Tramos ({p.tiers.length})</summary>
                <ul className="stock-panel-list">{p.tiers.map((tier) => <li key={`${tier.list}-${tier.from}`}><b>{tier.list}</b><span>{tier.to ? `de ${tier.from} a ${tier.to} u.` : tier.from > 1 ? `desde ${tier.from} u.` : "desde 1 u."}: <strong>{usdTxt(tier.usd)}</strong></span></li>)}</ul>
              </details>
            ) : null}
            {canPrices && renderPriceEditor && p?.variantId && editing !== "precio" ? <button type="button" className="ghost small" onClick={() => setEditing("precio")}>Editar</button> : null}
            {editing === "precio" ? <div className="stock-panel-edit">{renderPriceEditor({ id: p.variantId, sku: row.sku, name: row.name })}<button type="button" className="ghost" onClick={() => setEditing("")}>Cerrar edición</button></div> : null}
          </div>
        ) : null}
        {isAdmin ? (
          <div className="stock-panel-linea small">
            <b>Costo</b> {p?.cost ? <><strong>{usdTxt(p.cost.usd)}</strong> sin IVA <span className="muted">· {COST_SOURCE[p.cost.source] || p.cost.source || "sin fuente"}{p.cost.at ? ` · ${shortDate(p.cost.at)}` : ""}</span>{p.margen != null ? ` · margen ${p.margen} %` : ""}</> : <span className="muted">sin costo cargado</span>}
            {saveCost && editing !== "costo" ? <button type="button" className="ghost small" onClick={() => setEditing("costo")}>Editar</button> : null}
            {saveCost && editing === "costo" ? (
              <div className="stock-panel-edit">
                <label className="small">Costo en USD sin IVA <input inputMode="decimal" value={costText} onChange={(event) => setCostText(event.target.value)} placeholder="9,40" /></label>
                <button type="button" className="primary" onClick={guardarCosto}>Guardar costo</button> <button type="button" className="ghost" onClick={() => setEditing("")}>Cancelar</button>
                <p className="muted small">Se guarda como «cargado a mano»: el costo de una orden de compra o de Contabilium manda sobre este.</p>
              </div>
            ) : null}
          </div>
        ) : null}
        {msg ? <p className="form-notice small" role="status">{msg}</p> : null}
      </aside>
    </div>,
    document.body,
  );
}

// 30/11 (Felipe): «Qué se termina» (antes en Compras) es una pestaña de Stock; solo la ve quien tiene Compras.
export function StockView({ sectionLinks = [], supabase = null, isAdmin = false, runningOut = null, extraTabs = [], canPrices = false, userEmail = "", renderPriceEditor = null, saveCost = null, getFirma = null, persona = "", canClasificar = false, canRevision = true, onOpenCompras = null }) {
  const [data, setData] = useState(null);
  const [cb, setCb] = useState({ map: new Map(), at: "", loaded: false });
  const [query, setQuery] = useState("");
  // 02/12: la campanita y Gerencia abren la Hoja ya filtrada («Bajo el mínimo»)
  const [filters, setFilters] = useState(() => { let status = ""; try { status = sessionStorage.getItem(STOCK_FILTRO_KEY) || ""; sessionStorage.removeItem(STOCK_FILTRO_KEY); } catch { /* sin almacenamiento */ } return { company: "", family: "", subfamily: "", status }; });
  const [meses, setMeses] = useState(12);
  // 5/12 (testeo): «Ocultar stock negativo» (Contabilium), se recuerda en este navegador.
  const [hideNegative, setHideNegative] = useState(() => { try { return localStorage.getItem(HIDE_NEGATIVE_KEY) === "1"; } catch { return false; } });
  const toggleHideNegative = (value) => { setHideNegative(value); try { localStorage.setItem(HIDE_NEGATIVE_KEY, value ? "1" : "0"); } catch { /* sin almacenamiento */ } };
  // 01/12 (Felipe): el Ranking queda como orden de la hoja: más vendidos arriba (sin ventas leídas, por nombre).
  const [sort, setSort] = useState({ key: "ventas", dir: "desc" });
  const [chosen, setChosen] = useState(() => readColumns(userEmail));
  const [columnsOpen, setColumnsOpen] = useState(false);
  // 02/12 (Felipe: «Columnas se sale de la pantalla»): el menú abre hacia el lado donde hay lugar.
  const [columnsAlign, setColumnsAlign] = useState("right");
  const openColumns = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setColumnsAlign(rect.right < Math.min(320, window.innerWidth - 32) + 16 ? "left" : "right");
    setColumnsOpen(!columnsOpen);
  };
  // 02/12: «Ventas por semana» pasó a ser un botón de la barra (antes un desplegable que no se entendía).
  const [ventasOpen, setVentasOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const [subview, setSubview] = useState("conciliar");
  // 6/12 (Felipe): Hoja, Clasificar y Conciliar / Revisar son UNA vista «Productos»; «Mostrar» elige qué columnas ver.
  const [modo, setModo] = useState("stock");
  const [precios, setPrecios] = useState(null);
  const [ventasItems, setVentasItems] = useState({ status: "idle", items: null });
  const [catalog, setCatalog] = useState({ rows: [], loaded: false, error: "" });
  const [salesRows, setSalesRows] = useState(null);
  // 10/12 (Felipe: «mini bug al iniciar Stock, se nota y mucho»): la hoja se mostraba antes de tener ventas, catálogo y
  // Contabilium, y después saltaba (otro orden, otra barra, otras columnas). Ahora espera todo junto (como mucho 12 s).
  const [salesListo, setSalesListo] = useState(false);
  const [esperaVencida, setEsperaVencida] = useState(false);
  useEffect(() => { const t = setTimeout(() => setEsperaVencida(true), 12000); return () => clearTimeout(t); }, []);
  // 02/12: una pestaña pedida desde afuera (p. ej. el enlace viejo al Depósito 3D)
  const [view, setView] = useState(() => { let t = ""; try { t = sessionStorage.getItem("poliplast-stock-tab") || ""; sessionStorage.removeItem("poliplast-stock-tab"); } catch { /* sin almacenamiento */ } return t && extraTabs.some((tab) => tab.id === t) ? t : "hoja"; });
  const [cbBusy, setCbBusy] = useState("");
  const [apps, setApps] = useState(null);
  const [remitos, setRemitos] = useState([]);
  const [elim, setElim] = useState({ ok: false, set: new Set(), filas: [] });
  const [eliminando, setEliminando] = useState(null); // { sku, nombre, motivo }
  const [elimMsg, setElimMsg] = useState("");
  const recargarElim = useCallback(() => { cargarEliminados(supabase).then(setElim).catch(() => {}); }, [supabase]);
  useEffect(() => { recargarElim(); }, [recargarElim]);
  const puedeEliminar = isAdmin && elim.ok;
  const confirmarEliminar = async () => {
    try { await eliminarProducto(supabase, eliminando); setElimMsg(`Eliminado ${eliminando.sku}: ya no aparece en ninguna lista de la app.`); setEliminando(null); recargarElim(); }
    catch (error) { setElimMsg(`No se pudo eliminar: ${error.message || error}`); }
  };
  const volverAMostrar = async (sku) => {
    try { await restaurarProducto(supabase, sku); setElimMsg(`${sku} vuelve a aparecer.`); recargarElim(); }
    catch (error) { setElimMsg(`No se pudo: ${error.message || error}`); }
  };
  // 6/12 (Felipe: «"Eliminar" es muy grande»): un tachito chico.
  const botonEliminar = (row) => (puedeEliminar ? <button type="button" className="icon-button stock-tacho" title="Eliminar" aria-label={`Eliminar ${row.sku}`} onClick={(event) => { event.stopPropagation(); setEliminando({ sku: row.sku, nombre: row.name || "", motivo: MOTIVOS[0] }); }}><Trash2 size={15} aria-hidden="true" /></button> : null);
  const panelEliminar = (row) => (eliminando?.sku === row.sku ? (
    <div className="stock-eliminar" role="group" aria-label={`Eliminar ${row.sku}`} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      {avisoSkuExistente(row.sku, catalog.rows) ? <p className="small form-notice">{avisoSkuExistente(row.sku, catalog.rows)}</p> : null}
      <select value={eliminando.motivo} onChange={(event) => setEliminando({ ...eliminando, motivo: event.target.value })} aria-label="Motivo">{MOTIVOS.map((m) => <option key={m}>{m}</option>)}</select>
      <button type="button" className="danger-link" onClick={confirmarEliminar}>Eliminar de las listas</button>
      <button type="button" className="ghost" onClick={() => setEliminando(null)}>Cancelar</button>
    </div>
  ) : null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      get("kv_store?select=key,value&key=like.log:*"),
      get("dosif_planillas?select=id,fecha,hora,deposito&order=fecha.desc&limit=500"),
      getAll("dosif_lineas?select=planilla_id,sku,cantidad,componentes&order=id"),
    ]).then(([logs, planillas, lineas]) => {
      if (alive) setData({ rows: stockNow(latestCounts(logs), dosifiedSince(planillas, lineas)), logs });
    }).catch((error) => { if (alive) setData({ rows: [], error: `No se pudo leer la app de conteo (${error.message}).` }); });
    return () => { alive = false; };
  }, []);

  // 28/11 (Felipe: «todos los productos en catálogo, conteo, dosificado y stock»): qué SKU tienen la app de conteo y Dosificado.
  useEffect(() => {
    let alive = true;
    Promise.all([
      get("kv_store?select=value&key=eq.catalogo:base"),
      get("kv_store?select=value&key=eq.catalogo_extra"),
      getAll("dosif_catalogo?select=sku,activo,tipo,descripcion,componentes&order=sku"),
    ]).then(([base, extra, dosif]) => {
      // 02/12: los kits de Dosificado (con sus componentes) dan el desglose de los combos en Clasificar
      const kits = new Map((dosif || []).filter((d) => d.tipo === "kit" && d.activo !== false).map((d) => [String(d.sku || "").trim().toUpperCase(), d]));
      if (alive) setApps({ conteo: conteoSkus(base?.[0]?.value, extra?.[0]?.value), dosif: dosifSkus(dosif), esQuimico, kits });
    }).catch(() => { if (alive) setApps(null); });
    return () => { alive = false; };
  }, []);

  // remitos de Entregas (90 días) para descontar del stock contado
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let alive = true;
    const desde = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
    supabase.from("entregas_pedidos").select("n_remito,fecha_remito,fecha_despacho,deposito_salida,estado,items,cliente,nota").gte("fecha_remito", desde).limit(3000)
      .then(({ data }) => { if (alive) setRemitos((data || []).filter((p) => SALIO_DEL_DEPOSITO.includes(p.estado)).map((p) => ({ numero: p.n_remito || "", cliente: p.cliente || "", nota: p.nota || "", n_remito: p.n_remito || "", fecha: p.fecha_despacho || p.fecha_remito, deposito: p.deposito_salida, items: Array.isArray(p.items) ? p.items : [] }))); }, () => {});
    return () => { alive = false; };
  }, [supabase]);
  // 02/12 (Felipe): etiquetas de ML escaneadas (restan) y devoluciones recibidas (suman), de la app de conteo, 90 días.
  const [ml, setMl] = useState({ escaneos: [], devoluciones: [] });
  useEffect(() => {
    let alive = true;
    const desde = new Date(Date.now() - 90 * 86400000).toISOString();
    Promise.all([
      getAll(`etq_escaneos?select=envio,creado,estado,lineas,deposito&creado=gte.${desde}&estado=eq.preparado&order=envio`).catch(() => []),
      getAll(`etq_devoluciones?select=creado,deposito,lineas&creado=gte.${desde}&order=id`).catch(() => []),
    ]).then(([escaneos, devoluciones]) => { if (alive) setMl({ escaneos: escaneos || [], devoluciones: devoluciones || [] }); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let alive = true;
    setSalesListo(false);
    readSales(supabase).then((rows) => { if (alive) setSalesRows(rows); }).catch(() => {}).finally(() => { if (alive) setSalesListo(true); });
    readCatalog(supabase).then((rows) => { if (alive) setCatalog({ rows, loaded: true, error: "" }); })
      .catch((error) => { if (alive) setCatalog({ rows: [], loaded: true, error: `No se pudo leer el catálogo (${error.message || error}).` }); });
    return () => { alive = false; };
  }, [supabase]);

  // Precios y costo por SKU (columnas de Precios y Costo y el panel de cada fila). Solo quien puede verlos.
  const verPrecios = canPrices || isAdmin;
  const loadPrecios = useCallback(async () => {
    if (!verPrecios || !supabase?.from) return;
    const all = async (build) => {
      const out = [];
      for (let from = 0; from < 30000; from += 1000) {
        const { data, error } = await build().range(from, from + 999);
        if (error) throw error;
        out.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      return out;
    };
    try {
      const [variants, prices, lists, costRows, unique, dollar] = await Promise.all([
        all(() => supabase.from("catalog_variants").select("id,sku,name").eq("active", true).order("id")),
        all(() => supabase.from("variant_prices").select("price_list_id,variant_id,min_quantity,max_quantity,amount,status").order("id")),
        Promise.resolve(supabase.from("price_lists").select("id,name,currency,vat_rate,valid_from,valid_until,status")).then(({ data }) => data || []),
        isAdmin || canPrices ? all(() => supabase.from("product_costs").select("sku,cost,currency,source,detail,updated_at,updated_by").order("sku")).catch(() => []) : [],
        isAdmin ? all(() => supabase.from("v_costo_sku").select("sku,costo,moneda,fuente").order("sku")).catch(() => null) : null,
        loadDollar().catch(() => null),
      ]);
      // 02/12 (seguridad): sin permiso de costos la base no devuelve product_costs; el precio de Contabilium llega aparte.
      const costs = await withContabiliumPrices(costRows, () => all(() => supabase.rpc("contabilium_precios_sku").order("sku")));
      const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
      const map = pricesBySku({ variants, prices, lists, costs, unique, rate: dollar?.rate || 0, today });
      // Sin permiso de costo, el costo no viaja a la pantalla.
      if (!isAdmin) for (const row of map.values()) { row.cost = null; row.margen = null; }
      setPrecios({ map, rate: dollar?.rate || 0 });
    } catch { setPrecios({ map: new Map(), rate: 0, error: true }); }
  }, [supabase, verPrecios, isAdmin, canPrices]);
  useEffect(() => { loadPrecios(); }, [loadPrecios]);

  // Renglones de ventas de Contabilium (12 meses), solo cuando se abre el gráfico por semana.
  const COLS_ITEMS = "fecha,signo,codigo,cantidad,neto_usd";
  const pageItems = useCallback(async (build) => {
    const out = [];
    for (let from = 0; from < 80000; from += 1000) {
      const { data, error } = await build().range(from, from + 999);
      if (error) throw error;
      out.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return out;
  }, []);
  const since12 = () => new Date(Date.now() - 370 * 86400000).toISOString().slice(0, 10);
  const loadVentas = useCallback(() => {
    if (!supabase?.from || ventasItems.status !== "idle") return;
    setVentasItems({ status: "loading", items: null });
    pageItems(() => supabase.from("contabilium_items").select(COLS_ITEMS).gte("fecha", since12()).order("fecha", { ascending: false }))
      .then((items) => setVentasItems({ status: "ready", items }))
      .catch(() => setVentasItems({ status: "error", items: null }));
  }, [supabase, ventasItems.status, pageItems]);
  const loadSkuItems = useCallback((sku) => pageItems(() => supabase.from("contabilium_items").select(COLS_ITEMS).ilike("codigo", sku).gte("fecha", since12()).order("fecha", { ascending: false })), [supabase, pageItems]);

  const loadCb = async () => {
    if (!supabase?.from) return;
    try {
      const { data: rows } = await supabase.from("crm_system_status").select("detail,last_run_at").eq("key", "contabilium-stock").limit(1);
      const detail = rows?.[0]?.detail || {};
      setCb({ map: contabiliumByCode(detail), at: rows?.[0]?.last_run_at || "", loaded: Boolean(rows?.[0]), detail });
    } catch { setCb((current) => ({ ...current, loaded: false })); }
  };
  useEffect(() => { loadCb(); }, [supabase]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshCb = async () => {
    setCbBusy("Leyendo Contabilium…");
    try {
      for (let round = 0, cortes = 0; round < 12; round += 1) {
        // 30/11 (Felipe: «No se pudo: Failed to fetch»): cada pasada tarda ~40 s y en el celular la conexión a veces se corta;
        // lo leído ya quedó guardado, así que se reintenta la pasada (hasta 3 cortes) en vez de abandonar.
        let response;
        try { response = await adminFetch({ action: "contabilium", op: "stock", company: "POLIPLAST" }); }
        catch (error) {
          cortes += 1;
          if (cortes > 3) { setCbBusy("Se cortó la conexión varias veces. Lo que ya se leyó quedó guardado: tocá «Traer stock de Contabilium» de nuevo para seguir."); await loadCb(); return; }
          setCbBusy(`Leyendo Contabilium… (se cortó la conexión, reintento ${cortes} de 3)`); round -= 1; continue;
        }
        const body = await response.json().catch(() => ({}));
        if (!response.ok || body.error) { setCbBusy(`No se pudo: ${body.error || `HTTP ${response.status}`}`); return; }
        setCbBusy(`Leyendo Contabilium… ${body.products || 0} productos`);
        if (body.done) break;
      }
      await loadCb();
      setCbBusy("");
    } catch (error) { setCbBusy(`No se pudo: ${error.message}`); }
  };

  const products = useMemo(() => pivotStock(data?.rows || [], cb.map), [data, cb.map]);
  const cbIndex = useMemo(() => contabiliumIndex(cb.detail || {}), [cb.detail]);
  const sales = useMemo(() => (salesRows ? salesIndex(salesRows) : null), [salesRows]);
  // 02/12: «Se termina» dentro de la Hoja (columna y filtro), con la misma cuenta que tenía la pestaña (purchasing.mjs).
  const canCompras = Boolean(runningOut);
  const alcanza = useMemo(() => (canCompras && salesRows && cb.loaded ? new Map(runningOut_(salesRows, cb.map).map((r) => [normCodeT(r.code), r])) : null), [canCompras, salesRows, cb]);
  const access = { isAdmin, canPrices, hasSales: Boolean(sales), canCompras };
  const shownColumns = visibleColumns(chosen, access);
  const COLUMNS = [["name", "Producto"], ...shownColumns, ["status", "Estado"]];
  const setColumns = (list) => { setChosen(list); saveColumns(userEmail, list); };
  // 01/12 (Felipe): lo «eliminado» (traslado, mano de obra, envío, ajuste…) no aparece en ninguna lista de Stock
  const sheetAll = useMemo(() => sinEliminados(buildSheet({ catalog: catalog.rows, products, cb: cbIndex, sales, apps }), elim.set), [catalog.rows, products, cbIndex, sales, apps, elim]);
  // 02/12 (Felipe: «elegir la familia de cada SKU»): la familia (y desde el 6/12 la subfamilia) que se elige en
  // Clasificación pisa la del catálogo en toda la hoja.
  const skuConfig = useSkuConfig(supabase);
  // 6/12 (Felipe: «ocultar productos que no usamos»): lo oculto no aparece en ninguna lista de Stock (solo en «Ocultos»).
  const ocultos = useMemo(() => skusOcultos(skuConfig.config || new Map(), elim.ocultos || new Set()), [skuConfig.config, elim]);
  const sheet = useMemo(() => sinOcultos(sheetAll, ocultos), [sheetAll, ocultos]);
  const sheetFam = useMemo(() => (skuConfig.config?.size ? sheet.map((row) => conFamiliaPropia(row, skuConfig.config.get(String(row.sku).trim().toUpperCase()))) : sheet), [sheet, skuConfig.config]);
  const missing = useMemo(() => faltantes(sheet), [sheet]);
  const missingConteo = missing.filter((row) => row.falta.includes("Conteo")).length;
  const missingDosif = missing.filter((row) => row.falta.includes("Dosificado")).length;
  const review = useMemo(() => sinOcultos(sinEliminados(reviewList(cbIndex, sheet, sales), elim.set), ocultos), [cbIndex, sheet, sales, elim, ocultos]);
  const reviewPaged = usePaged(review, PAGE, `${view}|${modo}`);
  const facet = useMemo(() => facets(sheetFam), [sheetFam]);
  // Sin doble conteo: un pedido de Entregas que es venta de ML resta por su etiqueta, no por el remito.
  const enviosML = useMemo(() => new Set(ml.escaneos.map((e) => String(e.envio))), [ml.escaneos]);
  const salidas = useMemo(() => salidasPorRemito(remitos.filter((p) => !esPedidoDeML(p, enviosML)), sheet.map((row) => row.sku)), [remitos, sheet, enviosML]);
  const movML = useMemo(() => ({ ml: salidasPorEtiqueta(ml.escaneos, sheet.map((row) => row.sku)), dev: entradasPorDevolucion(ml.devoluciones, sheet.map((row) => row.sku)) }), [ml, sheet]);
  // 02/12: el estado tiene en cuenta lo que salió por remito y puede quedar en negativo.
  const sheetNeto = useMemo(() => sheetFam.map((row) => conSalidas(row, salidas, movML)), [sheetFam, salidas, movML]);
  const filtered = useMemo(() => {
    const termina = filters.status === "termina";
    const minimo = filters.status === "minimo";
    const base = filterSheet(sheetNeto, { query, ...filters, status: termina || minimo ? "" : filters.status, meses, hideNegative })
      .map((row) => ({ ...row, ventasSel: ventasEn(row, meses), precio: precios?.map.get(row.sku) || null, alcanza: alcanza?.get(normCodeT(row.sku)) || null }));
    // «Se termina»: sin stock o menos de 15 días, lo que menos dura primero
    if (termina) return base.filter((row) => row.alcanza && (row.alcanza.state === "sin-stock" || row.alcanza.state === "critico")).sort((a, b) => a.alcanza.days - b.alcanza.days || b.alcanza.usd6 - a.alcanza.usd6);
    // 02/12 (Felipe): «Bajo el mínimo» para TODOS los productos con mínimo (Clasificar), lo que más falta primero
    if (minimo) return listaBajoMinimo(base, skuConfig.config || new Map());
    return sortSheet(base, sort.key, sort.dir);
  }, [sheetNeto, query, filters, sort, meses, precios, alcanza, skuConfig.config, hideNegative]);
  const hayMinimos = useMemo(() => [...(skuConfig.config?.values() || [])].some((f) => f?.stock_minimo != null && f.stock_minimo !== ""), [skuConfig.config]);
  const filtersActive = Boolean(query.trim() || filters.company || filters.family || filters.subfamily || filters.status || hideNegative);
  const selectedRow = selected ? filtered.find((row) => row.sku === selected) || sheet.find((row) => row.sku === selected) : null;
  const paged = usePaged(filtered, PAGE, JSON.stringify([query, filters, sort, hideNegative, meses]));
  const negativosCb = useMemo(() => sheetNeto.filter(contabiliumNegativo).length, [sheetNeto]);
  const setFilter = (key, value) => setFilters((current) => ({ ...current, [key]: value, ...(key === "family" ? { subfamily: "" } : {}) }));
  const sortBy = (key) => setSort((current) => ({ key, dir: current.key === key && current.dir === "asc" ? "desc" : "asc" }));
  // 7/12 (Felipe: «los stocks los vamos a hacer coincidir»): Conciliar reemplaza a «Para ajustar». Lo facturado en
  // Contabilium (renglones de 120 días) se lee recién al abrir la pestaña, para explicar «remito sin factura».
  const [invoicedRows, setInvoicedRows] = useState(null);
  useEffect(() => {
    if (modo !== "diferencias" || invoicedRows || !supabase?.from) return undefined;
    let alive = true;
    const since = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
    (async () => {
      try { const rows = await pageItems(() => supabase.from("contabilium_items").select("fecha,signo,codigo,cantidad").gte("fecha", since).order("fecha", { ascending: false })); if (alive) setInvoicedRows(rows); }
      catch { if (alive) setInvoicedRows([]); }
    })();
    return () => { alive = false; };
  }, [modo, invoicedRows, supabase, pageItems]);
  const conciliar = useMemo(() => ({
    counts: physicalCounts(data?.logs || []),
    invoiced: invoicedRows ? invoicedIndex(invoicedRows) : null,
    costs: new Map([...(precios?.map?.entries() || [])].filter(([, row]) => row?.cost?.usd != null).map(([sku, row]) => [normSheet(sku), row.cost.usd])),
    names: new Map(sheet.map((row) => [normSheet(row.sku), row.name])),
    companies: new Map([...cbIndex.entries()].map(([code, item]) => [code, item.companies.map(companyName)])),
    moves: { remitos: salidas, ml: movML.ml, dev: movML.dev },
  }), [data, invoicedRows, precios, sheet, cbIndex, salidas, movML]);
  const downloadMissing = () => {
    const url = URL.createObjectURL(new Blob([faltantesCsv(missing)], { type: "text/csv;charset=utf-8" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: `faltan-en-conteo-y-dosificado-${new Date().toISOString().slice(0, 10)}.csv` });
    link.click();
    URL.revokeObjectURL(url);
  };
  const cbCompanies = Object.values(cb.detail?.companies || {});
  const cbAt = cbCompanies.map((company) => company.at).filter(Boolean).sort().pop() || "";
  const cbDepotNames = [...new Set(cbCompanies.flatMap((company) => company.allDepots || []))];
  const cbNoDepots = cbCompanies.some((company) => company.at && Array.isArray(company.depots)) && !cbCompanies.some((company) => company.depots?.length);
  const cbHasDepots = [...cb.map.values()].some((item) => item.vd != null || item.mdq != null);

  // 6/12 (Felipe): ocultar / mostrar de nuevo (Diego y administradores; sin la columna nueva, solo administradores).
  const puedeOcultar = Boolean(supabase?.from) && (isAdmin || canClasificar);
  const ocultar = async (skus = []) => {
    const lista = [...new Set(skus.map((sku) => normSheet(sku)).filter(Boolean))];
    if (!lista.length) return false;
    try {
      const nombres = new Map(sheetAll.map((row) => [normSheet(row.sku), row.name]));
      const result = await ocultarSkus(supabase, lista, { quien: userEmail, nombres, puedeEliminados: isAdmin });
      if (result.modo === "columna") skuConfig.setConfig((current) => { const next = new Map(current || []); for (const sku of lista) next.set(sku, { ...(next.get(sku) || {}), oculto: true }); return next; });
      else recargarElim();
      setElimMsg(`${lista.length === 1 ? `${lista[0]} quedó oculto` : `${lista.length} productos quedaron ocultos`}: ya no aparece${lista.length === 1 ? "" : "n"} en las listas de Stock. Se ven en «Ocultos».`);
      return true;
    } catch (error) { setElimMsg(`No se pudo ocultar: ${error.message || error}`); return false; }
  };
  const mostrar = async (sku) => {
    try {
      await mostrarSkus(supabase, [sku], { quien: userEmail });
      skuConfig.setConfig((current) => { const next = new Map(current || []); const key = normSheet(sku); if (next.has(key)) next.set(key, { ...next.get(key), oculto: false }); return next; });
      recargarElim();
      setElimMsg(`${sku} vuelve a aparecer.`);
    } catch (error) { setElimMsg(`No se pudo: ${error.message || error}`); }
  };
  const botonOcultar = (row) => (puedeOcultar ? <button type="button" className="icon-button stock-ocultar" title="Ocultar (no lo usamos)" aria-label={`Ocultar ${row.sku}`} onClick={(event) => { event.stopPropagation(); ocultar([row.sku]); }}><EyeOff size={15} aria-hidden="true" /></button> : null);
  // Lo oculto, con su nombre (de la hoja o de la clasificación) y lo eliminado, para la vista «Ocultos».
  const ocultosRows = useMemo(() => {
    const porSku = new Map(sheetAll.map((row) => [normSheet(row.sku), row]));
    return [...ocultos].map((sku) => porSku.get(sku) || { sku, name: "" }).sort((a, b) => String(a.name || a.sku).localeCompare(String(b.name || b.sku), "es"));
  }, [ocultos, sheetAll]);
  const ocultosPaged = usePaged(ocultosRows, PAGE, `ocultos|${ocultos.size}`);
  const eliminadosPaged = usePaged(elim.filas, PAGE, `elim|${elim.filas.length}`);
  const modos = stockModes({ canClasificar: (isAdmin || canClasificar) && Boolean(supabase?.from), canRevision, cbHasDepots, ocultos: ocultos.size, eliminados: elim.filas.length, puedeEliminar });
  const modoActual = modos.some(([id]) => id === modo) ? modo : "stock";
  const elegirEstado = (value) => {
    const next = pickStatus(value, { modes: modos });
    if (next.mode) setModo(next.mode);
    setFilter("status", next.status);
  };
  // En Diferencias, los filtros de arriba (búsqueda, empresa, familia) achican la lista de Conciliar.
  const filtrosArriba = Boolean(query.trim() || filters.company || filters.family || filters.subfamily);
  const rowsClasif = useMemo(() => (modoActual === "clasificar" ? filterSheet(sheetNeto, { query, ...filters, status: "" }) : []), [modoActual, sheetNeto, query, filters]);
  const skusFiltrados = useMemo(() => (filtrosArriba ? new Set(filterSheet(sheetFam, { query, ...filters, status: "" }).map((row) => normSheet(row.sku))) : null), [filtrosArriba, sheetFam, query, filters]);

  const hojaLista = Boolean(data) && (!supabase?.from || esperaVencida || (salesListo && catalog.loaded && cb.loaded));
  return (
    <section className="panel stock-view">
      <div className="panel-head">
        <div><h2 className="visually-hidden">Stock</h2></div>
        {isAdmin ? <button type="button" className="secondary" disabled={Boolean(cbBusy) && cbBusy.startsWith("Leyendo")} onClick={refreshCb}>Traer stock de Contabilium</button> : null}
      </div>
      {cbBusy ? <p className="form-notice">{cbBusy}</p> : null}
      {cb.loaded ? (cbHasDepots ? (cbAt ? <p className="muted small">Contabilium al {new Date(cbAt).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</p> : null) : <p className="form-notice small">{cbNoDepots ? `Contabilium no muestra los depósitos a la API${cbDepotNames.length ? ` (ve: ${cbDepotNames.join(", ")})` : ""}.` : "Contabilium: falta la primera sincronización por depósito."}</p>) : null}
      {(() => {
        // 6/12 (Felipe): una sola pestaña «Productos» (antes Hoja, Clasificar y Conciliar / Revisar) + Depósito 3D, FULL y
        // Productos y kits. Rótulos en src/screen-tabs.mjs (STOCK_TABS); Clasificar y Conciliar / Revisar siguen siendo
        // permisos de «Qué ve» y ahora habilitan su vista dentro de «Productos».
        const rotulo = (id) => STOCK_TABS.find((tab) => tab.id === id)?.label || id;
        const vistas = [["hoja", rotulo("hoja")]];
        for (const tab of extraTabs.filter((item) => item.id === "condiciones")) vistas.push([tab.id, tab.label]);
        // «Productos y kits» va dentro de Clasificación (el editor abajo) para los administradores.
        for (const tab of extraTabs.filter((item) => item.id !== "condiciones" && !(item.id === "productos" && isAdmin && supabase?.from))) vistas.push([tab.id, tab.label]);
        const links = Array.isArray(sectionLinks) ? sectionLinks : [];
        if (vistas.length + links.length < 2) return null;
        return (
          <div className="stock-vistas">
            <div className="segmented stock-vistas-tabs" role="tablist" aria-label="Vista del stock">
              {vistas.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? "selected" : ""} onClick={() => setView(id)}>{label}</button>)}
              {links.map(([id, label, go]) => <button key={id} type="button" role="tab" aria-selected={false} onClick={go}>{label}</button>)}
            </div>
            <select className="stock-vistas-select" value={view} onChange={(event) => { const link = links.find(([id]) => id === event.target.value); if (link) link[2](); else setView(event.target.value); }} aria-label="Vista del stock">{vistas.map(([id, label]) => <option key={id} value={id}>{label}</option>)}{links.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
          </div>
        );
      })()}
      {extraTabs.some((tab) => tab.id === view) ? <div className="stock-view-extra">{extraTabs.find((tab) => tab.id === view).node}</div> : null}
      {view !== "hoja" ? null : <>
      <p className="muted small stock-origen">{PRODUCTOS_ORIGEN}</p>
      {modos.length > 1 ? (
        <div className="stock-mostrar" role="group" aria-label="Mostrar">
          <span className="small stock-mostrar-titulo">Mostrar</span>
          <div className="segmented">
            {modos.map(([id, label]) => <button key={id} type="button" aria-pressed={modoActual === id} className={modoActual === id ? "selected" : ""} onClick={() => setModo(id)}>{label}</button>)}
          </div>
        </div>
      ) : null}
      {elimMsg ? <p className="form-notice" role="status">{elimMsg}</p> : null}
      {modoActual === "stock" && hojaLista && apps && catalog.loaded && missing.length ? (
        <div className="stock-missing">
          {missingConteo ? <button type="button" className="ghost" onClick={() => setFilter("status", "falta-conteo")}>Faltan en Conteo ({missingConteo})</button> : null}
          {missingDosif ? <button type="button" className="ghost" onClick={() => setFilter("status", "falta-dosif")}>Faltan en Dosificado ({missingDosif})</button> : null}
          <button type="button" className="ghost" onClick={downloadMissing}>Descargar faltantes</button>
        </div>
      ) : null}
      {catalog.error ? <p className="form-notice">{catalog.error}</p> : null}
      {modoActual === "ocultos" || (modoActual === "stock" && !hojaLista) ? null : (
      <div className="list-toolbar stock-filters">
        <label className="search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Producto o SKU" aria-label="Buscar en el stock" /></label>
        <select value={filters.company} onChange={(event) => setFilter("company", event.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{facet.companies.map((key) => <option key={key} value={key}>{companyName(key)}</option>)}</select>
        <select value={filters.family} onChange={(event) => setFilter("family", event.target.value)} aria-label="Familia"><option value="">Todas las familias</option>{facet.families.map((name) => <option key={name} value={name}>{name}</option>)}</select>
        {filters.family && facet.subfamilies(filters.family).length ? <select value={filters.subfamily} onChange={(event) => setFilter("subfamily", event.target.value)} aria-label="Subfamilia"><option value="">Todas las subfamilias</option>{facet.subfamilies(filters.family).map((name) => <option key={name} value={name}>{name}</option>)}</select> : null}
        {modoActual === "stock" ? <select value={filters.status} onChange={(event) => elegirEstado(event.target.value)} aria-label="Estado"><option value="">Todos los estados</option>{hayMinimos || filters.status === "minimo" ? <option value="minimo">Bajo el mínimo</option> : null}{alcanza ? <option value="termina">Se termina (sin stock o menos de 15 días)</option> : null}<option value="falta">Sin stock o con poco</option><option value="hay">Hay</option><option value="poco">Queda poco</option><option value="sin">Sin stock</option><option value="negativo">Negativo (salió más de lo contado)</option><option value="sin-conteo">Sin conteo</option>{apps ? <><option value="falta-conteo">Falta en la app de conteo</option><option value="falta-dosif">Falta en Dosificado (químicos)</option></> : null}{sales ? <><option value="vende">Con ventas en {meses === 1 ? "el último mes" : `${meses} meses`}</option><option value="obsoleto">Sin ventas en {meses === 1 ? "el último mes" : `${meses} meses`}</option></> : null}{modos.some(([id]) => id === "clasificar") ? <option value="sin-clasificar">Sin clasificar</option> : null}{modos.some(([id]) => id === "diferencias") ? <option value="diferencia">Con diferencia contra Contabilium</option> : null}{modos.some(([id]) => id === "ocultos") ? <option value="ocultos">Ocultos ({ocultos.size})</option> : null}</select> : null}
        {modoActual === "stock" && (negativosCb > 0 || hideNegative) ? <label className="check-row stock-hide-negative" title="Contabilium trae productos con stock por debajo de 0"><input type="checkbox" checked={hideNegative} onChange={(event) => toggleHideNegative(event.target.checked)} /> Ocultar stock negativo{negativosCb ? ` (${negativosCb})` : ""}</label> : null}
        {modoActual === "stock" && sales ? <div className="stock-meses-wrap"><span className="stock-meses-title">Ventas</span><div className="segmented stock-meses" role="group" aria-label="Ventas de los últimos">{MESES.map((m) => <button key={m} type="button" className={meses === m ? "selected" : ""} aria-pressed={meses === m} onClick={() => setMeses(m)}>{m === 1 ? "1 mes" : `${m} meses`}</button>)}</div></div> : null}
        {modoActual === "stock" ? <select className="stock-sort-select" value={`${sort.key}:${sort.dir}`} onChange={(event) => { const [key, dir] = event.target.value.split(":"); setSort({ key, dir }); }} aria-label="Ordenar por">{sales ? <option value="ventas:desc">Más vendidos arriba</option> : null}{COLUMNS.flatMap(([key, label]) => [<option key={`${key}a`} value={`${key}:asc`}>Ordenar: {label} ▲</option>, <option key={`${key}d`} value={`${key}:desc`}>Ordenar: {label} ▼</option>])}</select> : null}
        {modoActual === "stock" ? <div className="stock-columnas">
          <button type="button" className="secondary" aria-expanded={columnsOpen} onClick={openColumns}>Columnas ▾</button>
          {columnsOpen ? (
            <div className={`stock-columnas-menu align-${columnsAlign}`} role="group" aria-label="Columnas de la hoja">
              <p className="muted small">Producto y Estado van siempre. Lo que elijas queda guardado en este navegador.{modos.some(([id]) => id === "clasificar") ? (isAdmin ? " Familia, zona, preparador, tildes y mínimos se editan en «Mostrar: Clasificación»." : " Unidad, si se cuenta, si se dosifica, preparador, zona y pasillo se editan en «Mostrar: Clasificación».") : ""}</p>
              {allowedGroups(access).map((group) => (
                <fieldset key={group.id}>
                  <legend>{group.label}</legend>
                  {group.columns.map(([key, label]) => (
                    <label key={key}><input type="checkbox" checked={shownColumns.some(([shown]) => shown === key)} onChange={() => setColumns(toggleColumn(chosen || shownColumns.map(([k]) => k), key))} /> {label}</label>
                  ))}
                </fieldset>
              ))}
              <p className="stock-columnas-acciones"><button type="button" className="ghost" onClick={() => setColumns(null)}>Volver a las de siempre</button> <button type="button" className="secondary" onClick={() => setColumnsOpen(false)}>Listo</button></p>
            </div>
          ) : null}
        </div> : null}
      </div>
      )}
      {modoActual === "stock" && filters.status === "termina" && onOpenCompras ? <p className="form-notice stock-termina-compras">«Se termina» dice cuánto dura el stock. Para saber qué pedir, cuánto y a quién (con el plazo de cada proveedor, lo ya pedido y Producción) y armar la orden borrador: <button type="button" className="secondary" onClick={onOpenCompras}>Compras → Qué comprar</button></p> : null}
      {modoActual === "stock" && supabase?.from && ventasOpen ? (
        <section className="stock-ventas-panel" aria-label="Ventas">
          <div className="stock-ventas-panel-head">
            <h3>Ventas · {meses === 1 ? "último mes" : `${meses} meses`}{filtersActive ? ` · lo filtrado (${filtered.length} productos)` : " · todos los productos"}</h3>
            <button type="button" className="secondary" onClick={() => setVentasOpen(false)}>Cerrar</button>
          </div>
          {ventasItems.status === "ready" ? (() => { const opts = { skus: filtersActive ? filtered.map((row) => row.sku) : null, days: meses * 31 }; return <WeeklyBars key={meses} rows={weeklyTotals(ventasItems.items, opts)} monthRows={monthlyTotals(ventasItems.items, opts)} label="Ventas" />; })() : ventasItems.status === "error" ? <p className="muted small">No se pudieron leer las ventas de Contabilium.</p> : <p className="muted small">Leyendo ventas…</p>}
          <p className="muted small">Contabilium, todas las empresas: FC y COT suman, NC y NCT restan; USD sin IVA al dólar del día de cada factura.</p>
        </section>
      ) : null}

      {modoActual === "clasificar" ? <StockClasificar rows={rowsClasif} supabase={supabase} who={userEmail} skuConfig={skuConfig} kits={apps?.kits || new Map()} familias={facet.families} subfamilias={facet.subfamilies} editor={extraTabs.find((tab) => tab.id === "productos")?.node || null} getFirma={getFirma} persona={persona} onOcultar={puedeOcultar ? ocultar : null} vistaCompleta={isAdmin} /> : null}

      {modoActual === "diferencias" ? (
        <div className="segmented stock-subvistas" role="group" aria-label="Diferencias con Contabilium">
          {[["conciliar", "Conciliar"], ["revisar", `Revisar (${review.length})`]].map(([id, label]) => (
            <button key={id} type="button" aria-pressed={subview === id} className={subview === id ? "selected" : ""} onClick={() => setSubview(id)}>{label}</button>
          ))}
        </div>
      ) : null}
      {modoActual === "diferencias" && subview === "conciliar" ? (
        <StockConciliar counts={conciliar.counts} cb={cb.map} moves={conciliar.moves} invoiced={conciliar.invoiced} costs={conciliar.costs} names={conciliar.names} companies={conciliar.companies} esQuimico={esQuimico} showUsd={isAdmin && conciliar.costs.size > 0} today={new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10)} onlySkus={skusFiltrados} exclude={ocultos} hideQuery />
      ) : null}
      {modoActual === "diferencias" && subview === "revisar" ? (
        <div className="stock-adjust">
          <p className="muted small">Códigos con stock en Contabilium que no están en la lista de productos: revisá si son productos de verdad, si hay que ocultarlos o eliminarlos.</p>
          {review.length === 0 ? <p className="muted">Nada para revisar.</p> : (
            <div className="stock-table" role="table">
              <div className={`stock-row stock-row-review${sales ? " with-sales" : ""} stock-head`} role="row"><span>Código</span><span>Empresa</span><span>V. Domínico</span><span>MDQ</span>{sales ? <><span>Ventas 12 m</span><span>Última venta</span></> : null}</div>
              {reviewPaged.rows.map((row) => (
                <div className={`stock-row stock-row-review${sales ? " with-sales" : ""}`} role="row" key={row.sku}>
                  <span><strong>{row.sku}</strong>{row.name ? <><br /><span className="muted small">{row.name}</span></> : null}<span className="stock-fila-acciones">{botonOcultar(row)}{botonEliminar(row)}</span>{panelEliminar(row)}</span>
                  <span data-label="Empresa" className="small">{row.companies.map(companyName).join(", ")}</span>
                  <span data-label="V. Domínico" style={row.cbVd < 0 ? { color: "var(--color-danger-text)" } : undefined}>{row.cbVd == null ? "—" : qty(row.cbVd)}</span>
                  <span data-label="MDQ" style={row.cbMdq < 0 ? { color: "var(--color-danger-text)" } : undefined}>{row.cbMdq == null ? "—" : qty(row.cbMdq)}{row.cbGen ? <span className="muted small"> · {qty(row.cbGen)} sin depósito</span> : null}</span>
                  {sales ? <><span data-label="Ventas 12 m">{row.sales12 == null ? "—" : qty(row.sales12)}</span><span data-label="Última venta" className="small">{row.lastSale ? shortDate(row.lastSale) + "/" + row.lastSale.slice(2, 4) : "—"}</span></> : null}
                </div>
              ))}
              <Pager paged={reviewPaged} label="códigos" />
            </div>
          )}
        </div>
      ) : null}

      {modoActual === "ocultos" ? (
        <div className="stock-adjust stock-ocultos">
          <p className="muted small">Productos que no usamos: no aparecen en ninguna lista de Stock. «Mostrar de nuevo» los devuelve; el tachito los elimina de toda la app (no toca Contabilium).</p>
          {!ocultosRows.length ? <p className="muted">No hay productos ocultos.</p> : (
            <div className="stock-table" role="table">
              {ocultosPaged.rows.map((row) => (
                <div key={row.sku} className="stock-row stock-row-oculto" role="row">
                  <span><strong>{row.name || row.sku}</strong>{row.name ? <><br /><span className="muted small">{row.sku}</span></> : null}{panelEliminar(row)}</span>
                  <span className="stock-fila-acciones">
                    {puedeOcultar ? <button type="button" className="ghost small" onClick={() => mostrar(row.sku)}><Eye size={15} aria-hidden="true" /> Mostrar de nuevo</button> : null}
                    {botonEliminar(row)}
                  </span>
                </div>
              ))}
              <Pager paged={ocultosPaged} label="ocultos" />
            </div>
          )}
          {puedeEliminar && elim.filas.length ? (
            <details className="stock-eliminados">
              <summary>Eliminados de toda la app ({elim.filas.length})</summary>
              <div className="stock-table" role="table">
                {eliminadosPaged.rows.map((f) => (
                  <div key={f.sku} className="stock-row" role="row">
                    <span><strong>{f.sku}</strong>{f.nombre ? <><br /><span className="muted small">{f.nombre}</span></> : null}</span>
                    <span data-label="Motivo" className="small">{f.motivo || "—"}</span>
                    <span data-label="Quién" className="muted small">{f.eliminado_por || "—"} · {shortDate(String(f.eliminado_at || ""))}</span>
                    <span><button type="button" className="ghost" onClick={() => volverAMostrar(f.sku)}>Volver a mostrar</button></span>
                  </div>
                ))}
                <Pager paged={eliminadosPaged} label="eliminados" />
              </div>
            </details>
          ) : null}
        </div>
      ) : null}

      {modoActual !== "stock" ? null : !hojaLista ? <p className="muted stock-cargando" role="status">Leyendo el stock (conteos, Contabilium y ventas)…</p> : data.error ? <ErrorNotice error={data.error} /> : filtered.length === 0 ? <p className="muted">{sheetNeto.length === 0 ? "Todavía no hay productos cargados." : "No hay productos con ese filtro."}</p> : (
        <div className="stock-table" role="table">
          <div className="stock-row stock-row-sheet dyn stock-head" role="row" style={{ "--stock-cols": gridTemplate(shownColumns) }}>
            {COLUMNS.map(([key, label]) => (
              <span key={key} role="columnheader" aria-sort={sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
                <button type="button" className="stock-sort" onClick={() => sortBy(key)}>{key === "ventas" ? `Ventas ${meses === 1 ? "1 mes" : `${meses} m`}` : label}{sort.key === key ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}</button>
              </span>
            ))}
          </div>
          {paged.rows.map((row) => {
            const [label, tone] = STATUS[row.status] || STATUS["sin-conteo"];
            const open = () => setSelected(row.sku);
            return (
              <div className={`stock-row stock-row-sheet dyn is-clickable${selected === row.sku ? " is-selected" : ""}`} role="row" key={row.sku} style={{ "--stock-cols": gridTemplate(shownColumns) }} tabIndex={0} aria-label={`Abrir ${row.name}`} onClick={open} onKeyDown={(event) => { if (event.key === "Enter") open(); }}>
                <span><strong>{row.name}</strong><br /><span className="muted small">{row.sku}</span>{bajoMinimoHoja(row, skuConfig.config || new Map()) ? <> <span className="badge danger" title={`Mínimo: ${minimoDe(skuConfig.config, row.sku)}`}>Bajo el mínimo</span></> : null}{row.inCatalog && row.inConteo === false ? <> <span className="badge warn">Falta en Conteo</span></> : null}{row.inCatalog && row.inDosif === false ? <> <span className="badge warn">Falta en Dosificado</span></> : null}{botonOcultar(row) || botonEliminar(row) ? <span className="stock-fila-acciones">{botonOcultar(row)}{botonEliminar(row)}</span> : null}{panelEliminar(row)}</span>
                {shownColumns.map(([key, title]) => <SheetCell key={key} column={key} title={key === "ventas" ? `Ventas ${meses === 1 ? "1 mes" : meses + " meses"}` : title} row={row} cb={cb} salidas={salidas} mov={movML} />)}
                <span data-label="Estado"><span className={`badge ${tone}`}>{label}</span></span>
              </div>
            );
          })}
          <Pager paged={paged} label="productos" />
        </div>
      )}
      </>}
      {selectedRow && view === "hoja" && modoActual === "stock" ? <StockRowPanel row={selectedRow} salidas={salidas} mov={movML} cbLoaded={cb.loaded} canPrices={canPrices} isAdmin={isAdmin} renderPriceEditor={renderPriceEditor} saveCost={saveCost ? async (sku, usd) => { const result = await saveCost(sku, usd); await loadPrecios(); return result; } : null} onClose={() => setSelected("")} weekly={supabase?.from ? { items: ventasItems.status === "ready" ? ventasItems.items : null, loadSku: loadSkuItems, days: meses * 31 } : null} /> : null}
    </section>
  );
}
