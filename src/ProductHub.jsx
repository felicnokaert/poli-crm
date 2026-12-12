import { Pager, usePaged } from "./Pager.jsx";
import { useEffect, useMemo, useState } from "react";
import { AccountTag } from "./MlAccountTag";
import { attachKits, filterHub, HUB_FILTERS, listingShort } from "./product-hub.mjs";
import { loadControlPrecios } from "./precio-control-data.js";
import { InfoTip } from "./StockView.jsx";
import { cachedHub, loadKits, loadProductHub } from "./product-hub-data.js";
import { PhotoBulkUpload } from "./PhotoBulkUpload.jsx";
import { OfflineNotice } from "./StateNotice.jsx";
import { PRODUCT_TABS, visibleTabs } from "./screen-tabs.mjs";
import { ShopifyApplyPrices } from "./ShopifyApplyPrices.jsx";
import { SkuComparison } from "./SkuComparison.jsx";
import { companyLabel } from "./sku-compare.mjs";

// 20/11: Productos = una ficha por SKU que junta cotizador, Mercado Libre y Shopify, con dónde conviene venderlo
// y avisos (⚠ precio raro, catálogo perdido, calidad, tendencia). Solo mira: no cambia nada en ningún canal.
const money = (value) => (value == null ? "—" : `$\u00a0${Number(value).toLocaleString("es-AR")}`);
// 01/12 (Felipe): Contabilium y la lista se muestran en USD; lo que está en pesos va ÷ dólar BNA.
const usd = (value) => (value == null ? "—" : `USD\u00a0${Number(value).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

function Photo({ url, name }) {
  return /^https:\/\//.test(url || "") ? <img className="ph-photo" src={url} alt="" loading="lazy" /> : <span className="ph-photo ph-photo-empty" aria-label={`Sin foto: ${name}`}>sin foto</span>;
}

// Ficha de un SKU (1/12, Felipe: «una sola ficha por SKU»): precios lado a lado con su link, qué trae el combo, peso,
// avisos y, solo para administradores, la ganancia estimada sin IVA por canal.
function priceRows(row, dollar) {
  const rows = [];
  if (row.contabilium) rows.push({ key: "contabilium", label: "Contabilium", usd: row.contabilium.usd, price: row.contabilium.ars, note: `$ ${row.contabilium.ars.toLocaleString("es-AR")} en Contabilium ÷ dólar BNA`, net: row.contabilium.ars });
  if (row.list) rows.push({ key: "lista", label: "Lista de la app", usd: row.list.currency === "USD" ? row.list.gross : null, price: row.list.ars, note: row.list.currency === "USD" ? "" : `${row.list.currency} ${row.list.gross.toLocaleString("es-AR")}`, net: row.list.ars });
  for (const listing of row.ml) rows.push({ key: listing.id, label: `Mercado Libre · ${listingShort(listing.type)}`, account: listing.account, price: listing.price, url: listing.permalink, linkText: listing.id, note: listing.net == null ? "comisión sin medir" : `queda $ ${listing.net.toLocaleString("es-AR")} (comisión ${listing.feePct} %${listing.shipping ? ` + envío` : ""})`, net: listing.net, measured: listing.measured, stock: listing.stock });
  for (const [index, variant] of row.shopify.entries()) rows.push({ key: `shop-${index}`, label: `Shopify${variant.active ? "" : " (no activo)"}`, price: variant.price, url: variant.url, linkText: "Ver en la tienda", note: variant.compareAt ? `tachado $ ${Math.round(variant.compareAt).toLocaleString("es-AR")}` : "", net: variant.price });
  return rows;
}

// 01/12 (Felipe): lo de fotos que estaba en «Fotos y Mercado Libre» pasa a la ficha (solo administradores).
function PhotoActions({ row, onPhoto }) {
  const [busy, setBusy] = useState(false);
  const run = async (action) => { setBusy(true); try { await onPhoto(row, action); } finally { setBusy(false); } };
  const canUse = row.productId && row.mlPhoto && (!row.catalogPhoto || row.photoReview);
  if (!row.productId || (!canUse && !row.catalogPhoto)) return null;
  return (
    <div className="ph-photo-actions">
      {row.photoReview && <span className="badge warn">Foto sin revisar</span>}
      {row.mlPhoto && !row.catalogPhoto ? <img className="ph-photo-ml" src={row.mlPhoto.url} alt="Foto de Mercado Libre" loading="lazy" /> : null}
      {row.photoReview && <button type="button" className="secondary" disabled={busy} onClick={() => run("aprobar")}>Está bien</button>}
      {canUse && !row.photoReview && <button type="button" className="secondary" disabled={busy} onClick={() => run("usar")}>Usar la foto de Mercado Libre</button>}
      {row.catalogPhoto && row.catalogPhoto !== "propia" && <button type="button" className="danger-link" disabled={busy} onClick={() => run("quitar")}>Quitar foto</button>}
    </div>
  );
}

// 11/12 (Felipe: «sumale lo de Contabilium a todo»): nombre en cada empresa, stock por depósito y vendidas 30/90 días.
const qty = (value) => Number(value).toLocaleString("es-AR", { maximumFractionDigits: 1 });
function ContabiliumBlock({ cb, loaded }) {
  if (!loaded) return null;
  if (!cb) return <p className="small"><strong>Contabilium:</strong> <span className="badge warn">no está con este SKU</span></p>;
  const names = Object.entries(cb.names || {});
  const sameName = new Set(names.map(([, name]) => name)).size <= 1;
  const stock = cb.stock;
  return (
    <div className="ph-cb small">
      <h4>Contabilium</h4>
      <p><strong>Nombre:</strong> {sameName ? (cb.name || "—") : names.map(([company, name]) => `${companyLabel(company)}: ${name}`).join(" · ")}</p>
      <p><strong>Empresas:</strong> {cb.companies.length ? cb.companies.map(companyLabel).join(", ") : "—"}</p>
      <p><strong>Stock:</strong> {stock ? <>{qty(stock.total)}{Object.keys(stock.byCompany || {}).length ? <span className="muted"> ({Object.entries(stock.byCompany).map(([company, part]) => `${companyLabel(company)}: ${[part.vd != null ? `VD ${qty(part.vd)}` : "", part.mdq != null ? `MdP ${qty(part.mdq)}` : "", part.gen != null ? `sin depósito ${qty(part.gen)}` : ""].filter(Boolean).join(" · ")}`).join(" | ")})</span> : null}</> : <span className="muted">sin dato</span>}</p>
      <p><strong>Vendidas:</strong> {qty(cb.u30)} el último mes · {qty(cb.u90)} en 3 meses</p>
    </div>
  );
}

function Detail({ row, dollar, motivos = [], onPhoto = null }) {
  const prices = priceRows(row, dollar);
  return (
    <div className="ph-detail">
      {/^https:\/\//.test(row.photo || "") ? <img className="ph-photo-big" src={row.photo} alt={row.name} loading="lazy" /> : null}
      {onPhoto ? <PhotoActions row={row} onPhoto={onPhoto} /> : null}
      {motivos.length > 0 && <ul className="ph-alerts">{motivos.map((texto) => <li key={texto} className="ph-alert ph-media">{texto}</li>)}</ul>}
      {row.alerts.length > 0 && <ul className="ph-alerts">{row.alerts.map((alert) => <li key={alert.text} className={`ph-alert ph-${alert.level}`}>{alert.text}</li>)}</ul>}
      <h4>Precios</h4>
      {prices.length === 0 ? <p className="muted small">Sin precios cargados en ningún lado.</p> : (
        <div className="table-scroll"><table className="sales-history-table ph-prices">
          <thead><tr><th>Dónde</th><th>Precio (con IVA)</th><th>Detalle</th></tr></thead>
          <tbody>{prices.map((entry) => (
            <tr key={entry.key}>
              <td data-label="Dónde">{entry.account ? <><AccountTag name={entry.account} /> </> : null}{entry.label}{entry.url ? <><br /><a className="small" href={entry.url} target="_blank" rel="noreferrer">{entry.linkText} ↗</a></> : null}</td>
              <td data-label="Precio">{entry.usd != null ? usd(entry.usd) : money(entry.price)}{entry.stock === 0 ? <span className="badge danger"> sin stock</span> : null}</td>
              <td data-label="Detalle" className="muted small">{entry.note || "—"}</td>
            </tr>))}</tbody>
        </table></div>
      )}
      {row.kind === "combo" && <>
        <h4>Qué trae</h4>
        {row.components?.length ? <ul className="ph-components">{row.components.map((part) => <li key={`${part.sku}-${part.name}`}>{part.qty ? `${part.qty.toLocaleString("es-AR")} ${part.unit} · ` : ""}{part.name}{part.sku ? <span className="muted"> ({part.sku})</span> : null}</li>)}</ul>
          : <p className="muted small">Todavía no está cargado qué trae (se carga como kit en Dosificado).</p>}
      </>}
      <ContabiliumBlock cb={row.cb} loaded={row.cb !== undefined} />
      <p className="small"><strong>Peso:</strong> {row.weight ? `${row.weight >= 1000 ? `${(row.weight / 1000).toLocaleString("es-AR")} kg` : `${row.weight} g`} (Shopify)` : <span className="muted">sin dato</span>}</p>
      {row.advice.length > 0 && <ul className="ph-advice">{row.advice.map((line) => <li key={line}>{line}</li>)}</ul>}
      {row.ml.length > 0 && <details className="ph-more">
        <summary>Más detalle de Mercado Libre</summary>
        <div className="table-scroll"><table className="sales-history-table">
          <thead><tr><th>Cuenta</th><th>Vendidas 30 d</th><th>Visitas 30 d</th><th>Calidad</th><th>Catálogo</th><th>Preguntas</th></tr></thead>
          <tbody>{row.ml.map((listing) => (
            <tr key={listing.id}>
              <td data-label="Cuenta"><AccountTag name={listing.account} /> {listingShort(listing.type)}</td>
              <td data-label="Vendidas 30 d">{listing.units30}</td>
              <td data-label="Visitas 30 d">{listing.visits30}{listing.rising ? <span className="ph-up" title="Visitas en alza esta semana"> ↑</span> : null}</td>
              <td data-label="Calidad">{listing.quality || "sin revisar"}{listing.px === "red" ? " · experiencia en rojo" : ""}</td>
              <td data-label="Catálogo">{listing.catalog ? (listing.catalog.winning ? "ganando" : `perdiendo${listing.catalog.priceToWin ? ` (ganar: ${money(listing.catalog.priceToWin)})` : ""}`) : "—"}</td>
              <td data-label="Preguntas">{listing.questions}</td>
            </tr>))}</tbody>
        </table></div>
      </details>}
    </div>
  );
}

// 1/12 (Felipe): Productos pasa a ser UNA ficha por SKU (precios lado a lado, foto, peso, combo y margen para
// administradores). 01/12 (Felipe: «menús siempre arriba», «fotos repite lo mismo»): dos pestañas fijas.
// «Productos» = la lista; lo de fotos son filtros y botones de la ficha. «Mejoras» = el Centro de mejoras de ML y Shopify. Ranking y Costos y kits
// están en Stock (StockHub).
// 03/12: pestañas y permisos en src/screen-tabs.mjs (PRODUCT_TABS). «Mejoras» además necesita su pantalla.
export function ProductHub({ supabase, isAdmin = false, userEmail = "", improvements = null, allowsTab = null }) {
  const tabs = visibleTabs(PRODUCT_TABS, allowsTab).filter((item) => item.id !== "mejoras" || improvements);
  const [pickedTab, setTab] = useState(() => { try { const key = sessionStorage.getItem("poliplast-productos-tab"); sessionStorage.removeItem("poliplast-productos-tab"); return key === "mejoras" || key === "comparativa" ? key : "productos"; } catch { return "productos"; } });
  const tab = tabs.some((item) => item.id === pickedTab) ? pickedTab : tabs[0]?.id || "";
  return (
    <div className="content-stack">
      {tabs.length > 1 && <div className="segmented ph-tabs" role="tablist" aria-label="Productos">
        {tabs.map(({ id: key, label }) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "selected" : ""} onClick={() => setTab(key)}>{label}</button>)}
      </div>}
      {/* 02/12 (Felipe): los SKU de ML pasaron a Mercado Libre → SKU y «Lo que preguntan» a Mercado Libre → Publicaciones. */}
      {tab === "productos" ? <ProductChannels supabase={supabase} isAdmin={isAdmin} userEmail={userEmail} /> : tab === "comparativa" ? <SkuComparison supabase={supabase} /> : tab === "mejoras" ? improvements : <p className="muted">No tenés pestañas de Productos habilitadas.</p>}
    </div>
  );
}

// 01/12 (Felipe): el control de precios va en Productos, con un punto de color en vez de texto; sin problema, sin punto.
const PUNTOS = { raro: ["is-raro", "Precio raro"], contabilium: ["is-cb", "Contabilium no coincide con la app"], empresas: ["is-emp", "Distinto entre empresas"], canal: ["is-canal", "Más cara que ML o Shopify (¿promo?)"] };
const ORDEN_PUNTOS = ["raro", "contabilium", "empresas", "canal"];
const LEYENDA = "Rojo: precio raro (Contabilium o la lista contra Mercado Libre: menos de la mitad o más de 2,5 veces). Naranja: el precio de Contabilium no coincide con el de la app (más de ±5 %). Azul: el mismo SKU tiene precio distinto entre empresas. Gris: la app está más cara que Mercado Libre o Shopify (puede ser una promo). Sin punto: está bien. Lo que no coincide se corrige en Contabilium.";
const DOT_FILTERS = [["dot:raro", "🔴 Precio raro"], ["dot:contabilium", "🟠 Contabilium no coincide"], ["dot:empresas", "🔵 Distinto entre empresas"], ["dot:canal", "⚪ Más cara que ML/Shopify"]];
const CHIPS = [["todos", "Todos"], ["dot:raro", "🔴 Raro"], ["dot:contabilium", "🟠 Contabilium"], ["dot:empresas", "🔵 Empresas"], ["avisos", "Con avisos"]];
const MAS_PRECIOS = [["dot:canal", "⚪ Más cara que ML/Shopify"], ["precio-raro", "Lista contra ML (raro)"], ["shopify-regla", "Shopify fuera de ML −10 %"]];
const MAS_CANALES = [["catalogo", "Perdiendo el catálogo de ML"], ["tendencia", "En tendencia o en alza"]];
const MAS_CATALOGO = [["no-cotizador", "Sin precio de lista"], ["combos", "Combos"], ["sin-foto", "Sin foto"], ["foto-ml", "Tiene foto en ML para usar"]];

// 9/12: rótulo largo en la compu y corto en el celular (ML, VD, MdP) para que entren dos datos por renglón.
const L = ({ l, c }) => <><span className="lbl-l">{l}</span><span className="lbl-c">{c}</span></>;
function ProductChannels({ supabase, isAdmin = false, userEmail = "" }) {
  const [upload, setUpload] = useState(false);
  const [photoMsg, setPhotoMsg] = useState("");
  const [state, setState] = useState({ status: "loading", rows: [], dollar: null });
  // Desde «Qué atender hoy» se abre ya filtrado (ej. Shopify fuera de la regla).
  const [filter, setFilter] = useState(() => { try { const key = sessionStorage.getItem("poliplast-open-productos"); sessionStorage.removeItem("poliplast-open-productos"); return key || "todos"; } catch { return "todos"; } });
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState("");
  const [reloadKey, setReloadKey] = useState(0); // 11/12: después de aplicar precios en Shopify se vuelve a leer

  // 01/12 (Felipe: «tarda mucho»): lo último leído se muestra al instante; la lista aparece con la primera tanda y los
  // detalles (calidad, catálogo, preguntas, tendencias) y los combos se suman después sin frenar la pantalla.
  useEffect(() => {
    if (!supabase?.from) { setState({ status: "offline", rows: [], dollar: null }); return undefined; }
    let alive = true;
    let kits = [];
    const show = (data) => { if (alive) setState({ status: "ready", ...data, rows: kits.length ? attachKits(data.rows, kits) : data.rows }); };
    const cached = cachedHub();
    if (cached) show(cached);
    loadKits().then((list) => { kits = list; if (alive && list.length) setState((current) => (current.rows?.length ? { ...current, rows: attachKits(current.rows, list) } : current)); });
    loadProductHub(supabase, { onBase: (data) => { if (!cached) show(data); } })
      .then(show)
      .catch(() => { if (alive && !cached) setState({ status: "error", rows: [], dollar: null }); });
    return () => { alive = false; };
  }, [supabase, reloadKey]);

  // Control de precios: llega después de la lista y no la frena.
  const [control, setControl] = useState(null);
  useEffect(() => {
    if (state.status !== "ready" || !supabase?.from) return undefined;
    let alive = true;
    loadControlPrecios(supabase, state.dollar?.rate || 0, state.raw || {}).then((data) => { if (alive) setControl(data); }).catch(() => {});
    return () => { alive = false; };
  }, [supabase, state.status, state.dollar]);
  const puntos = useMemo(() => {
    const map = new Map();
    for (const fila of control?.filas || []) map.set(fila.sku, { tipos: new Set(fila.problemas.map((p) => p.tipo)), textos: fila.problemas.map((p) => p.texto) });
    for (const row of state.rows) {
      const raro = row.alerts.find((alert) => alert.key === "precio-raro");
      if (!raro) continue;
      const entry = map.get(row.sku) || { tipos: new Set(), textos: [] };
      entry.tipos.add("raro"); entry.textos.unshift(raro.text);
      map.set(row.sku, entry);
    }
    return map;
  }, [control, state.rows]);
  const list = useMemo(() => {
    if (filter.startsWith("dot:")) { const tipo = filter.slice(4); return filterHub(state.rows, { filter: "todos", query }).filter((row) => puntos.get(row.sku)?.tipos.has(tipo)); }
    return filterHub(state.rows, { filter, query });
  }, [state.rows, filter, query, puntos]);
  const paged = usePaged(list, 25, [filter, query].join("|"));
  const counts = useMemo(() => ({
    ...Object.fromEntries(HUB_FILTERS.map(([key]) => [key, filterHub(state.rows, { filter: key }).length])),
    ...Object.fromEntries(DOT_FILTERS.map(([key]) => [key, state.rows.filter((row) => puntos.get(row.sku)?.tipos.has(key.slice(4))).length])),
  }), [state.rows, puntos]);


  // Usar la foto de ML, aprobar la que subió Claude o quitarla (catalog_product_photos, como en «Fotos y Mercado Libre»).
  const onPhoto = async (row, action) => {
    setPhotoMsg("");
    const now = new Date().toISOString();
    const patch = (change) => setState((current) => ({ ...current, rows: current.rows.map((item) => (item.productId === row.productId ? { ...item, ...change } : item)) }));
    if (action === "quitar") {
      const { error } = await supabase.from("catalog_product_photos").delete().eq("product_id", row.productId);
      if (error) { setPhotoMsg("No se pudo quitar la foto."); return; }
      patch({ catalogPhoto: "", photo: row.mlPhoto?.url || "", photoReview: false });
      setPhotoMsg(`Foto quitada de ${row.name}.`);
      return;
    }
    const saved = action === "aprobar"
      ? await supabase.from("catalog_product_photos").update({ approved_by: String(userEmail || ""), approved_at: now }).eq("product_id", row.productId)
      : await supabase.from("catalog_product_photos").upsert([{ product_id: row.productId, url: row.mlPhoto.url, source: "mercadolibre", item_id: row.mlPhoto.itemId || "", sku: row.sku, approved_by: String(userEmail || ""), approved_at: now }], { onConflict: "product_id" });
    if (saved.error) { setPhotoMsg("No se pudo guardar la foto. Probá de nuevo."); return; }
    if (action === "aprobar") patch({ photoReview: false });
    else patch({ catalogPhoto: row.mlPhoto.url, photo: row.mlPhoto.url, photoReview: false });
    setPhotoMsg(action === "aprobar" ? `Foto de ${row.name} revisada.` : `Foto de Mercado Libre puesta en ${row.name}.`);
  };
  const masCatalogo = isAdmin ? [...MAS_CATALOGO, ["foto-revisar", "Foto sin revisar"]] : MAS_CATALOGO;

  if (state.status === "loading") return <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div>;
  if (state.status === "offline") return <OfflineNotice what="Productos" />;
  if (state.status === "error") return <section className="panel"><p className="muted">No se pudieron leer los productos. Probá de nuevo en un rato.</p></section>;

  return (
    <div className="content-stack ml-board product-hub">
      <section className="panel">
        <div className="panel-head"><div><h2 className="visually-hidden">Productos</h2>
          {!state.dollar ? <p className="form-notice small">Sin dólar del día: la lista en USD no se pasa a pesos ni se controla el precio.</p> : null}</div>
          {isAdmin && <div className="panel-head-actions"><button type="button" className={upload ? "primary" : "secondary"} aria-expanded={upload} onClick={() => setUpload(!upload)}>Subir fotos</button></div>}</div>
        {isAdmin && upload && <div className="ph-upload"><PhotoBulkUpload supabase={supabase} isAdmin={isAdmin} userEmail={userEmail} /></div>}
        {photoMsg && <p className="form-notice small" role="status">{photoMsg}</p>}
        <div className="price-legend small">
          <span><i className="price-dot is-raro" /> Raro</span><span><i className="price-dot is-cb" /> Contabilium</span><span><i className="price-dot is-emp" /> Empresas</span><span><i className="price-dot is-canal" /> ML/Shopify</span>
          <InfoTip text={LEYENDA + (state.dollar ? ` Dólar BNA $ ${state.dollar.rate.toLocaleString("es-AR")}.` : "")} label="Qué significa cada color" />
        </div>
        <div className="ph-toolbar">
          <input type="search" placeholder="Buscar por SKU o nombre" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Buscar producto" />
        </div>
        {/* 01/12 (Felipe: «el desplegable no se entiende»): chips para lo más usado y el resto en «Más filtros», con nombres cortos. */}
        <div className="ph-chips-filtro" role="group" aria-label="Filtro rápido">
          {CHIPS.map(([key, label]) => <button key={key} type="button" className={`ph-chip-f${filter === key ? " selected" : ""}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label} <b>{counts[key] || 0}</b></button>)}
          <select className={`ph-mas-filtros${CHIPS.some(([key]) => key === filter) ? "" : " selected"}`} value={CHIPS.some(([key]) => key === filter) ? "" : filter} onChange={(event) => setFilter(event.target.value || "todos")} aria-label="Filtro">
            <option value="">Más filtros…</option>
            <optgroup label="Precios">{MAS_PRECIOS.map(([key, label]) => <option key={key} value={key}>{label} ({counts[key] || 0})</option>)}</optgroup>
            <optgroup label="Mercado Libre y Shopify">{MAS_CANALES.map(([key, label]) => <option key={key} value={key}>{label} ({counts[key] || 0})</option>)}</optgroup>
            <optgroup label="Catálogo y fotos">{masCatalogo.map(([key, label]) => <option key={key} value={key}>{label} ({counts[key] || 0})</option>)}</optgroup>
          </select>
        </div>
        {isAdmin && filter === "shopify-regla" && <ShopifyApplyPrices supabase={supabase} hubRows={list} onApplied={() => setReloadKey((key) => key + 1)} />}
        {list.length === 0 ? <p className="muted">No hay productos con ese filtro.</p> : (
          <>
          {/* 9/12 (Felipe: «en la PC cada producto es gigante»): en la compu, un renglón por producto con los títulos arriba. */}
          <div className="ph-colhead" aria-hidden="true"><span /><span /><span className="ph-colhead-cols"><span>Producto</span><span>Lista</span><span>Mercado Libre</span><span>Shopify</span></span><span>Vendidas 30 d</span></div>
          <ul className="ph-list">
            {paged.rows.map((row) => {
              const marca = puntos.get(row.sku);
              const tipos = ORDEN_PUNTOS.filter((tipo) => marca?.tipos.has(tipo));
              const isOpen = open === row.sku;
              return (
                <li key={row.sku} className={`ph-row${isOpen ? " open" : ""}`}>
                  <button type="button" className="ph-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? "" : row.sku)}>
                    <span className="price-dots ph-dots" aria-label={tipos.map((tipo) => PUNTOS[tipo][1]).join(", ") || "Sin problemas de precio"}>{tipos.map((tipo) => <i key={tipo} className={`price-dot ${PUNTOS[tipo][0]}`} title={PUNTOS[tipo][1]} />)}</span>
                    <Photo url={row.photo} name={row.name} />
                    <span className="ph-main">
                      <strong>{row.name}</strong>
                      <span className="ph-subline"><span className="muted small">{row.sku}{row.kind === "combo" ? " · Combo" : ""}{row.weight ? ` · ${row.weight >= 1000 ? `${(row.weight / 1000).toLocaleString("es-AR")} kg` : `${row.weight} g`}` : ""}{row.inQuoter ? "" : " · no está en el cotizador"}{row.cb === null ? " · no está en Contabilium" : ""}</span></span>
                      <span className="ph-prices-strip">
                        <span><small>Lista</small>{row.list?.currency === "USD" ? usd(row.list.gross) : money(row.list?.ars)}</span>
                        <span><small><L l="Mercado Libre" c="ML" /></small>{money(row.ml[0]?.price)}{row.ml.length > 1 ? <small className="ph-mas-n"> +{row.ml.length - 1}</small> : null}</span>
                        <span><small><L l="Shopify" c="Shop." /></small>{money(row.shopify.find((variant) => variant.active)?.price ?? row.shopify[0]?.price)}</span>
                      </span>
                    </span>
                    <span className="ph-num"><strong>{row.units30}</strong><small className="muted"><L l="vendidas 30 d" c="30 d" /></small></span>
                  </button>
                  {isOpen && <Detail row={row} dollar={state.dollar?.rate || null} onPhoto={isAdmin ? onPhoto : null} motivos={(marca?.textos || []).filter((texto) => !row.alerts.some((alert) => alert.text === texto))} />}
                </li>
              );
            })}
          </ul>
          </>
        )}
        <Pager paged={paged} label="productos" />
      </section>
    </div>
  );
}
