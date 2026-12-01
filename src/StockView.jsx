import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Info, Search } from "lucide-react";
import { adjustCsv, adjustList, contabiliumByCode, countInfo, dosifiedSince, latestCounts, pivotStock, searchStock, stockNow } from "./stock-model.mjs";
import { adminFetch } from "./admin-api.mjs";
import { Pager, usePaged } from "./Pager.jsx";
import { buildSheet, contabiliumIndex, facets, filterSheet, paginate, reviewList, salesIndex, sortSheet, ventasEn, salidasPorRemito, salidoDesde } from "./stock-sheet.mjs";
import { MOTIVOS, avisoSkuExistente, cargarEliminados, eliminarProducto, restaurarProducto, sinEliminados } from "./productos-eliminados.mjs";
import { conteoSkus, dosifSkus, esQuimico, faltantes, faltantesCsv } from "./logistica/catalogoApps.mjs";

// Stock en una sola hoja (Felipe 27/11): una fila por producto con el último conteo de Villa Domínico y de Mar del Plata
// (app de conteo, tal como se contó) y el stock de Contabilium de cada depósito. Solo lee.
// Ventas: todavía NO se restan (cuando Diego lo defina: FC y COT restan, NC y NCOT suman).
const CONTEO_URL = "https://coldwrbfxpdfutbekysr.supabase.co";
const CONTEO_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNvbGR3cmJmeHBkZnV0YmVreXNyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzNjE0MzAsImV4cCI6MjEwMzkzNzQzMH0.7CloDCuNcsm4E3TcEO712RNZdTUvL_BmCrmXWHRRrrc";
const get = async (path) => {
  const response = await fetch(`${CONTEO_URL}/rest/v1/${path}`, { headers: { apikey: CONTEO_ANON, Authorization: `Bearer ${CONTEO_ANON}` } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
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
const PAGE = 30;
const BASE_COLUMNS = [["name", "Producto"], ["family", "Familia"], ["companies", "Empresa"], ["vd", "V. Domínico (conteo)"], ["mdq", "MDQ (conteo)"], ["cbVd", "V. Domínico (Contabilium)"], ["cbMdq", "MDQ (Contabilium)"], ["lastAt", "Último conteo"], ["status", "Estado"]];
const SALES_COLUMNS = [["ventas", "Ventas"], ["lastSale", "Última venta"]];
// 30/11 (Felipe): «Ventas» con un período arriba: 1, 3, 6 o 12 meses.
const MESES = [1, 3, 6, 12];
// 01/12 (Felipe): el remito descuenta stock recién cuando la mercadería SALIÓ (despachado o retirado/entregado); antes sigue en el depósito.
const SALIO_DEL_DEPOSITO = ["despachado", "entregado", "incidencia"];

const qty = (value) => Number(value).toLocaleString("es-AR", { maximumFractionDigits: 1 });
const STATUS = { hay: ["Hay", "ok"], poco: ["Queda poco", "warn"], sin: ["Sin stock", "danger"], "sin-conteo": ["Sin conteo", ""] };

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
      {open ? <span className="stock-tip-box" role="tooltip" style={{ top: open.top, left: open.left, width: open.width }}>{text}</span> : null}
    </span>
  );
}

function CountCell({ cell, label, salio = 0 }) {
  if (!cell) return <span className="muted" data-label={label}>—</span>;
  const info = countInfo(cell);
  const shown = cell.kgNow != null ? `${qty(cell.kgNow)} kg` : `${qty(cell.count)} ${String(cell.unit || "").toLowerCase()}`;
  return (
    <span data-label={label} className="stock-cell">
      <span>{shown}{cell.kg != null && !/kilo/i.test(cell.unit) ? <span className="muted small"> · {qty(cell.count)} {String(cell.unit || "").toLowerCase()}</span> : null}
        {/* 30/11 noche (Felipe): lo que salió por remito después del conteo se descuenta */}
        {salio > 0 ? <span className="small stock-salio"><br />− {qty(salio)} por remitos{cell.kgNow == null ? <> → <strong>≈ {qty(Math.max(0, cell.count - salio))}</strong></> : null}</span> : null}</span>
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

// 30/11 (Felipe): «Qué se termina» (antes en Compras) es una pestaña de Stock; solo la ve quien tiene Compras.
export function StockView({ supabase = null, isAdmin = false, runningOut = null }) {
  const [data, setData] = useState(null);
  const [cb, setCb] = useState({ map: new Map(), at: "", loaded: false });
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState({ company: "", family: "", subfamily: "", status: "" });
  const [meses, setMeses] = useState(12);
  const [sort, setSort] = useState({ key: "name", dir: "asc" });
  const [page, setPage] = useState(1);
  const [catalog, setCatalog] = useState({ rows: [], loaded: false, error: "" });
  const [salesRows, setSalesRows] = useState(null);
  const [view, setView] = useState("hoja");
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
    try { await eliminarProducto(supabase, eliminando); setElimMsg(`Eliminado ${eliminando.sku}: ya no aparece en las listas.`); setEliminando(null); recargarElim(); }
    catch (error) { setElimMsg(`No se pudo eliminar: ${error.message || error}`); }
  };
  const volverAMostrar = async (sku) => {
    try { await restaurarProducto(supabase, sku); setElimMsg(`${sku} vuelve a aparecer.`); recargarElim(); }
    catch (error) { setElimMsg(`No se pudo: ${error.message || error}`); }
  };
  const botonEliminar = (row) => (puedeEliminar ? <button type="button" className="danger-link small" onClick={() => setEliminando({ sku: row.sku, nombre: row.name || "", motivo: MOTIVOS[0] })}>Eliminar</button> : null);
  const panelEliminar = (row) => (eliminando?.sku === row.sku ? (
    <div className="stock-eliminar" role="group" aria-label={`Eliminar ${row.sku}`}>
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
      get("dosif_lineas?select=planilla_id,sku,cantidad,componentes&limit=5000"),
    ]).then(([logs, planillas, lineas]) => {
      if (alive) setData({ rows: stockNow(latestCounts(logs), dosifiedSince(planillas, lineas)) });
    }).catch((error) => { if (alive) setData({ rows: [], error: `No se pudo leer la app de conteo (${error.message}).` }); });
    return () => { alive = false; };
  }, []);

  // 28/11 (Felipe: «todos los productos en catálogo, conteo, dosificado y stock»): qué SKU tienen la app de conteo y Dosificado.
  useEffect(() => {
    let alive = true;
    Promise.all([
      get("kv_store?select=value&key=eq.catalogo:base"),
      get("kv_store?select=value&key=eq.catalogo_extra"),
      get("dosif_catalogo?select=sku,activo&limit=10000"),
    ]).then(([base, extra, dosif]) => {
      if (alive) setApps({ conteo: conteoSkus(base?.[0]?.value, extra?.[0]?.value), dosif: dosifSkus(dosif), esQuimico });
    }).catch(() => { if (alive) setApps(null); });
    return () => { alive = false; };
  }, []);

  // remitos de Entregas (90 días) para descontar del stock contado
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let alive = true;
    const desde = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
    supabase.from("entregas_pedidos").select("fecha_remito,fecha_despacho,deposito_salida,estado,items").gte("fecha_remito", desde).limit(3000)
      .then(({ data }) => { if (alive) setRemitos((data || []).filter((p) => SALIO_DEL_DEPOSITO.includes(p.estado)).map((p) => ({ fecha: p.fecha_despacho || p.fecha_remito, deposito: p.deposito_salida, items: Array.isArray(p.items) ? p.items : [] }))); }, () => {});
    return () => { alive = false; };
  }, [supabase]);
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let alive = true;
    readSales(supabase).then((rows) => { if (alive) setSalesRows(rows); }).catch(() => {});
    readCatalog(supabase).then((rows) => { if (alive) setCatalog({ rows, loaded: true, error: "" }); })
      .catch((error) => { if (alive) setCatalog({ rows: [], loaded: true, error: `No se pudo leer el catálogo (${error.message || error}).` }); });
    return () => { alive = false; };
  }, [supabase]);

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
  const COLUMNS = sales ? [...BASE_COLUMNS.slice(0, 8), ...SALES_COLUMNS, BASE_COLUMNS[8]] : BASE_COLUMNS;
  // 01/12 (Felipe): lo «eliminado» (traslado, mano de obra, envío, ajuste…) no aparece en ninguna lista de Stock
  const sheet = useMemo(() => sinEliminados(buildSheet({ catalog: catalog.rows, products, cb: cbIndex, sales, apps }), elim.set), [catalog.rows, products, cbIndex, sales, apps, elim]);
  const missing = useMemo(() => faltantes(sheet), [sheet]);
  const missingConteo = missing.filter((row) => row.falta.includes("Conteo")).length;
  const missingDosif = missing.filter((row) => row.falta.includes("Dosificado")).length;
  const review = useMemo(() => sinEliminados(reviewList(cbIndex, sheet, sales), elim.set), [cbIndex, sheet, sales, elim]);
  const reviewPaged = usePaged(review, 25, view);
  const facet = useMemo(() => facets(sheet), [sheet]);
  const salidas = useMemo(() => salidasPorRemito(remitos, sheet.map((row) => row.sku)), [remitos, sheet]);
  const filtered = useMemo(() => sortSheet(filterSheet(sheet, { query, ...filters, meses }).map((row) => ({ ...row, ventasSel: ventasEn(row, meses) })), sort.key, sort.dir), [sheet, query, filters, sort, meses]);
  const paged = paginate(filtered, page, PAGE);
  useEffect(() => { setPage(1); }, [query, filters, sort]);
  const setFilter = (key, value) => setFilters((current) => ({ ...current, [key]: value, ...(key === "family" ? { subfamily: "" } : {}) }));
  const sortBy = (key) => setSort((current) => ({ key, dir: current.key === key && current.dir === "asc" ? "desc" : "asc" }));
  const countedTotal = sheet.filter((row) => row.counted).length;
  const inCatalog = sheet.filter((row) => row.inCatalog).length;
  const adjust = useMemo(() => adjustList(products), [products]);
  const downloadAdjust = () => {
    const url = URL.createObjectURL(new Blob([adjustCsv(adjust.rows)], { type: "text/csv;charset=utf-8" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: `para-ajustar-${new Date().toISOString().slice(0, 10)}.csv` });
    link.click();
    URL.revokeObjectURL(url);
  };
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

  return (
    <section className="panel stock-view">
      <div className="panel-head">
        <div><span className="eyebrow">Logística</span><h2>Stock</h2></div>
        {isAdmin ? <button type="button" className="secondary" disabled={Boolean(cbBusy) && cbBusy.startsWith("Leyendo")} onClick={refreshCb}>Traer stock de Contabilium</button> : null}
      </div>
      <p className="muted small">Una fila por producto. «Conteo» es lo último que contó cada depósito en la app de conteo, por bulto cerrado, tambor o tira (tocá la «i» para ver quién contó y cuándo). Lo dosificado no se resta: sale de un tambor abierto que no se cuenta. «Contabilium» es el stock que figura allá. Si algo no cierra, avisale a Diego. Puede no coincidir con Contabilium: allá descuenta el depósito que se elige al facturar.</p>
      {cbBusy ? <p className="form-notice">{cbBusy}</p> : null}
      {cb.loaded ? <p className="muted small">{cbHasDepots ? `Stock de Contabilium (Villa Domínico y Mar del Plata, todas las empresas) actualizado ${cbAt ? new Date(cbAt).toLocaleString("es-AR") : ""}: se sincroniza solo 3 veces por día.` : cbNoDepots ? `Contabilium no le muestra los depósitos al usuario de la API${cbDepotNames.length ? ` (ve: ${cbDepotNames.join(", ")})` : ""}: hay que darle acceso a Villa Domínico y Mar del Plata en Contabilium.` : "Contabilium: falta la primera sincronización del stock por depósito (tocá «Traer stock de Contabilium» o esperá la automática)."}</p> : null}
      {cbHasDepots || runningOut ? (
        <div className="segmented" role="tablist" aria-label="Vista del stock">
          <button type="button" role="tab" aria-selected={view === "hoja"} className={view === "hoja" ? "selected" : ""} onClick={() => setView("hoja")}>Hoja de stock</button>
          {cbHasDepots ? <button type="button" role="tab" aria-selected={view === "ajustar"} className={view === "ajustar" ? "selected" : ""} onClick={() => setView("ajustar")}>Para ajustar ({adjust.rows.length})</button> : null}
          {cbHasDepots ? <button type="button" role="tab" aria-selected={view === "revisar"} className={view === "revisar" ? "selected" : ""} onClick={() => setView("revisar")}>Revisar ({review.length})</button> : null}
          {puedeEliminar && elim.filas.length ? <button type="button" role="tab" aria-selected={view === "eliminados"} className={view === "eliminados" ? "selected" : ""} onClick={() => setView("eliminados")}>Eliminados ({elim.filas.length})</button> : null}
          {runningOut ? <button type="button" role="tab" aria-selected={view === "termina"} className={view === "termina" ? "selected" : ""} onClick={() => setView("termina")}>Se termina</button> : null}
        </div>
      ) : null}
      {runningOut && view === "termina" ? runningOut : null}
      {elimMsg ? <p className="form-notice" role="status">{elimMsg}</p> : null}
      {view === "eliminados" ? (
        <div className="stock-adjust">
          {elim.filas.map((f) => (
            <div key={f.sku} className="stock-row" role="row">
              <span><strong>{f.sku}</strong>{f.nombre ? <><br /><span className="muted small">{f.nombre}</span></> : null}</span>
              <span data-label="Motivo" className="small">{f.motivo || "—"}</span>
              <span data-label="Quién" className="muted small">{f.eliminado_por || "—"} · {shortDate(String(f.eliminado_at || ""))}</span>
              <span>{puedeEliminar ? <button type="button" className="ghost" onClick={() => volverAMostrar(f.sku)}>Volver a mostrar</button> : null}</span>
            </div>
          ))}
        </div>
      ) : null}
      {cbHasDepots && view === "ajustar" ? (
        <div className="stock-adjust">
          <p className="small">{adjust.pct == null ? "Todavía no hay productos contados que figuren en Contabilium." : <><strong>{adjust.pct} %</strong> de lo contado coincide con Contabilium ({adjust.matching} de {adjust.checked}). Lo contado se pasa a la unidad de Contabilium (tambores × kg, cajas × unidades). Tolerancia: 1 unidad o 2 %.</>}</p>
          {adjust.rows.length ? <button type="button" className="secondary" onClick={downloadAdjust}>Descargar CSV para el ajuste</button> : null}
          {adjust.rows.length === 0 ? <p className="muted">Nada para ajustar.</p> : (
            <div className="stock-table" role="table">
              <div className="stock-row stock-head" role="row"><span>Producto</span><span>Depósito</span><span>Contado</span><span>Contabilium</span><span>Diferencia</span><span>Contó</span></div>
              {adjust.rows.map((row) => (
                <div className="stock-row" role="row" key={`${row.sku}|${row.depot}`}>
                  <span><strong>{row.name}</strong><br /><span className="muted small">{row.sku}</span></span>
                  <span data-label="Depósito">{row.depot}</span>
                  <span data-label="Contado">{row.counted == null ? "—" : qty(row.counted)}</span>
                  <span data-label="Contabilium" style={row.cb < 0 ? { color: "var(--color-danger-text)" } : undefined}>{qty(row.cb)}</span>
                  <span data-label="Diferencia"><span className={`badge ${row.reason === "negativo" ? "danger" : "warn"}`}>{row.diff == null ? "negativo" : `${row.diff > 0 ? "+" : ""}${qty(row.diff)}`}</span></span>
                  <span data-label="Contó" className="muted small">{row.by || "—"}{row.at ? ` · ${row.at.slice(8, 10)}/${row.at.slice(5, 7)}` : ""}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
      {cbHasDepots && view === "revisar" ? (
        <div className="stock-adjust">
          <p className="small">Están en Contabilium con stock pero <strong>no</strong> en el catálogo ni en la app de conteo. Puede ser un producto que se nos pasó (hay que sumarlo al catálogo y a la app de conteo) o algo que no es producto o está obsoleto (impuesto, flete, código viejo). {sales ? "Arriba lo que más se vendió en los últimos 12 meses: eso seguro hay que sumarlo." : "Contabilium no manda el nombre por esta vía: buscá el código allá."}</p>
          {review.length === 0 ? <p className="muted">Nada para revisar.</p> : (
            <div className="stock-table" role="table">
              <div className={`stock-row stock-row-review${sales ? " with-sales" : ""} stock-head`} role="row"><span>Código</span><span>Empresa</span><span>V. Domínico</span><span>MDQ</span>{sales ? <><span>Ventas 12 m</span><span>Última venta</span></> : null}</div>
              {reviewPaged.rows.map((row) => (
                <div className={`stock-row stock-row-review${sales ? " with-sales" : ""}`} role="row" key={row.sku}>
                  <span><strong>{row.sku}</strong>{row.name ? <><br /><span className="muted small">{row.name}</span></> : null}{botonEliminar(row) ? <><br />{botonEliminar(row)}</> : null}{panelEliminar(row)}</span>
                  <span data-label="Empresa" className="small">{row.companies.map(companyName).join(", ")}</span>
                  <span data-label="V. Domínico" style={row.cbVd < 0 ? { color: "var(--color-danger-text)" } : undefined}>{row.cbVd == null ? "—" : qty(row.cbVd)}</span>
                  <span data-label="MDQ" style={row.cbMdq < 0 ? { color: "var(--color-danger-text)" } : undefined}>{row.cbMdq == null ? "—" : qty(row.cbMdq)}{row.cbGen ? <span className="muted small"> · {qty(row.cbGen)} sin depósito</span> : null}</span>
                  {sales ? <><span data-label="Ventas 12 m">{row.sales12 == null ? "—" : qty(row.sales12)}</span><span data-label="Última venta" className="small">{row.lastSale ? shortDate(row.lastSale) + "/" + row.lastSale.slice(2, 4) : "—"}</span></> : null}
                </div>
              ))}
              <Pager paged={reviewPaged} label="códigos" />
              {review.length > 300 ? <p className="muted small">Se muestran los 300 con más stock (de {review.length}).</p> : null}
            </div>
          )}
        </div>
      ) : null}
      {view !== "hoja" && (cbHasDepots || view === "termina") ? null : <>
      <p className="muted small">{catalog.loaded ? `${inCatalog} productos del catálogo activo` : "Leyendo el catálogo…"}{countedTotal ? ` · ${countedTotal} con conteo` : ""}{sheet.length - inCatalog > 0 ? ` · ${sheet.length - inCatalog} ${sheet.length - inCatalog === 1 ? "contado que no está" : "contados que no están"} en el catálogo` : ""}.</p>
      {apps && catalog.loaded && missing.length ? (
        <p className="small stock-missing">
          <strong>{missingConteo}</strong> del catálogo no están en la app de conteo{missingDosif ? <> y <strong>{missingDosif}</strong> químicos no están en Dosificado</> : null}: no se pueden contar ni dosificar.{" "}
          <button type="button" className="ghost" onClick={() => setFilter("status", "falta-conteo")}>Ver los de Conteo</button>{" "}
          {missingDosif ? <><button type="button" className="ghost" onClick={() => setFilter("status", "falta-dosif")}>Ver los de Dosificado</button>{" "}</> : null}
          <button type="button" className="secondary" onClick={downloadMissing}>Descargar la lista para Diego</button>
        </p>
      ) : null}
      {catalog.error ? <p className="form-notice">{catalog.error}</p> : null}
      <div className="list-toolbar stock-filters">
        <label className="search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar producto o SKU (ej. 618, iso, balde)" aria-label="Buscar en el stock" /></label>
        <select value={filters.company} onChange={(event) => setFilter("company", event.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{facet.companies.map((key) => <option key={key} value={key}>{companyName(key)}</option>)}</select>
        <select value={filters.family} onChange={(event) => setFilter("family", event.target.value)} aria-label="Familia"><option value="">Todas las familias</option>{facet.families.map((name) => <option key={name} value={name}>{name}</option>)}</select>
        {filters.family && facet.subfamilies(filters.family).length ? <select value={filters.subfamily} onChange={(event) => setFilter("subfamily", event.target.value)} aria-label="Subfamilia"><option value="">Todas las subfamilias</option>{facet.subfamilies(filters.family).map((name) => <option key={name} value={name}>{name}</option>)}</select> : null}
        <select value={filters.status} onChange={(event) => setFilter("status", event.target.value)} aria-label="Estado"><option value="">Todos los estados</option><option value="falta">Sin stock o con poco</option><option value="hay">Hay</option><option value="poco">Queda poco</option><option value="sin">Sin stock</option><option value="sin-conteo">Sin conteo</option>{apps ? <><option value="falta-conteo">Falta en la app de conteo</option><option value="falta-dosif">Falta en Dosificado (químicos)</option></> : null}{sales ? <><option value="vende">Con ventas en {meses === 1 ? "el último mes" : `${meses} meses`}</option><option value="obsoleto">Sin ventas en {meses === 1 ? "el último mes" : `${meses} meses`}</option></> : null}</select>
        {sales ? <div className="stock-meses-wrap"><span className="stock-meses-title">Ventas</span><div className="segmented stock-meses" role="group" aria-label="Ventas de los últimos">{MESES.map((m) => <button key={m} type="button" className={meses === m ? "selected" : ""} aria-pressed={meses === m} onClick={() => setMeses(m)}>{m === 1 ? "1 mes" : `${m} meses`}</button>)}</div></div> : null}
        <select className="stock-sort-select" value={`${sort.key}:${sort.dir}`} onChange={(event) => { const [key, dir] = event.target.value.split(":"); setSort({ key, dir }); }} aria-label="Ordenar por">{COLUMNS.flatMap(([key, label]) => [<option key={`${key}a`} value={`${key}:asc`}>Ordenar: {label} ▲</option>, <option key={`${key}d`} value={`${key}:desc`}>Ordenar: {label} ▼</option>])}</select>
      </div>
      {!data ? <p className="muted">Leyendo los conteos…</p> : data.error ? <p className="form-notice">{data.error}</p> : filtered.length === 0 ? <p className="muted">No hay productos con ese filtro.</p> : (
        <>
        <div className="stock-table" role="table">
          <div className={`stock-row stock-row-sheet${sales ? " with-sales" : ""} stock-head`} role="row">
            {COLUMNS.map(([key, label]) => (
              <span key={key} role="columnheader" aria-sort={sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
                <button type="button" className="stock-sort" onClick={() => sortBy(key)}>{label}{sort.key === key ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}</button>
              </span>
            ))}
          </div>
          {paged.rows.map((row) => {
            const [label, tone] = STATUS[row.status] || STATUS["sin-conteo"];
            return (
              <div className={`stock-row stock-row-sheet${sales ? " with-sales" : ""}`} role="row" key={row.sku}>
                <span><strong>{row.name}</strong><br /><span className="muted small">{row.sku}</span>{row.inCatalog && row.inConteo === false ? <> <span className="badge warn">Falta en Conteo</span></> : null}{row.inCatalog && row.inDosif === false ? <> <span className="badge warn">Falta en Dosificado</span></> : null}{!row.inCatalog && botonEliminar(row) ? <> {botonEliminar(row)}</> : null}{row.inCatalog && puedeEliminar ? <> <span className="muted small stock-en-catalogo">En el catálogo <InfoTip text="Este producto está en el catálogo activo: se da de baja desde el catálogo (Productos). «Eliminar» aparece solo en lo contado que no está en el catálogo." label="Por qué no se puede eliminar" /></span></> : null}{panelEliminar(row)}</span>
                <span data-label="Familia" className="small">{row.family || "—"}{row.subfamily ? <span className="muted"> · {row.subfamily}</span> : null}</span>
                <span data-label="Empresa" className="small">{row.companies.length ? row.companies.map(companyName).join(", ") : <span className="muted">—</span>}</span>
                <CountCell cell={row.vd} label="V. Domínico (conteo)" salio={row.vd ? salidoDesde(salidas, row.sku, "vd", row.vd.at) : 0} />
                <CountCell cell={row.mdq} label="MDQ (conteo)" salio={row.mdq ? salidoDesde(salidas, row.sku, "mdq", row.mdq.at) : 0} />
                <CbCell value={row.cbVd} label="V. Domínico (Contabilium)" loaded={cb.loaded} />
                <CbCell value={row.cbMdq} label="MDQ (Contabilium)" loaded={cb.loaded} extra={row.cbGen} />
                <span data-label="Último conteo" className="small">{shortDate(row.lastAt)}</span>
                {sales ? <span data-label={`Ventas ${meses === 1 ? "1 mes" : meses + " meses"}`} className={row.ventasSel > 0 ? "" : "muted"}>{row.ventasSel == null ? "—" : qty(row.ventasSel)}</span> : null}
                {sales ? <span data-label="Última venta" className="small">{row.lastSale ? shortDate(row.lastSale) + "/" + row.lastSale.slice(2, 4) : "—"}</span> : null}
                <span data-label="Estado"><span className={`badge ${tone}`}>{label}</span></span>
              </div>
            );
          })}
        </div>
        <div className="stock-pager">
          <button type="button" className="secondary" disabled={paged.page <= 1} onClick={() => setPage(paged.page - 1)} aria-label="Página anterior"><ChevronLeft size={16} /> Anterior</button>
          <span className="small">Página {paged.page} de {paged.pages} · {paged.total} productos</span>
          <button type="button" className="secondary" disabled={paged.page >= paged.pages} onClick={() => setPage(paged.page + 1)} aria-label="Página siguiente">Siguiente <ChevronRight size={16} /></button>
        </div>
        </>
      )}
      </>}
    </section>
  );
}
