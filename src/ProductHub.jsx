import { Pager, usePaged } from "./Pager.jsx";
import { useEffect, useMemo, useState } from "react";
import { AccountTag } from "./MlAccountTag";
import { attachKits, filterHub, HUB_FILTERS, listingShort } from "./product-hub.mjs";
import { loadControlPrecios } from "./precio-control-data.js";
import { InfoTip } from "./StockView.jsx";
import { cachedHub, loadKits, loadProductHub } from "./product-hub-data.js";
import { MlCatalogLink } from "./MlCatalogLink.jsx";
import { PhotoBulkUpload } from "./PhotoBulkUpload.jsx";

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

function Detail({ row, dollar, motivos = [] }) {
  const prices = priceRows(row, dollar);
  return (
    <div className="ph-detail">
      {/^https:\/\//.test(row.photo || "") ? <img className="ph-photo-big" src={row.photo} alt={row.name} loading="lazy" /> : null}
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

// Sección plegada que recién carga lo de adentro cuando se abre (así no lee datos de más al entrar a Productos).
function Fold({ title, hint, initiallyOpen = false, children }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary><strong>{title}</strong> <span className="muted small">{hint}</span></summary>
      {open ? children : null}
    </details>
  );
}

// 1/12 (Felipe): Productos pasa a ser UNA ficha por SKU (precios lado a lado, foto, peso, combo y margen para
// administradores). «Por canal», «Costos y kits», «Catálogo y fotos» y «Mejoras» se absorben: la lista con sus filtros
// («Con avisos» reemplaza a Mejoras) y abajo, plegadas, las herramientas que siguen sirviendo (lista de mejoras por
// canal, fotos y cruce con ML). 01/12 (Felipe): Ranking de ventas y Costos y kits pasan a Stock (StockHub).
export function ProductHub({ supabase, isAdmin = false, userEmail = "", improvements = null }) {
  const [opened] = useState(() => { try { const key = sessionStorage.getItem("poliplast-productos-tab"); sessionStorage.removeItem("poliplast-productos-tab"); return key || ""; } catch { return ""; } });
  return (
    <div className="content-stack">
      <>
        <ProductChannels supabase={supabase} />
        <section className="panel ph-tools">
          <h3 className="ph-tools-title">Herramientas</h3>
          {improvements ? <Fold title="Mejoras por canal" hint="Qué arreglar en Mercado Libre y Shopify" initiallyOpen={opened === "mejoras"}>{improvements}</Fold> : null}
          <Fold title="Fotos y Mercado Libre" hint="Fotos, SKU sin producto y descripciones">
            <MlCatalogLink supabase={supabase} isAdmin={isAdmin} userEmail={userEmail} />
            {isAdmin && <PhotoBulkUpload supabase={supabase} isAdmin={isAdmin} userEmail={userEmail} />}
          </Fold>
        </section>
      </>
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
const MAS_CATALOGO = [["no-cotizador", "Sin precio de lista"], ["combos", "Combos"], ["sin-foto", "Sin foto"]];

function ProductChannels({ supabase }) {
  const [state, setState] = useState({ status: "loading", rows: [], dollar: null });
  // Desde «Qué atender hoy» se abre ya filtrado (ej. Shopify fuera de la regla).
  const [filter, setFilter] = useState(() => { try { const key = sessionStorage.getItem("poliplast-open-productos"); sessionStorage.removeItem("poliplast-open-productos"); return key || "todos"; } catch { return "todos"; } });
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState("");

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
  }, [supabase]);

  // Control de precios: llega después de la lista y no la frena.
  const [control, setControl] = useState(null);
  useEffect(() => {
    if (state.status !== "ready" || !supabase?.from) return undefined;
    let alive = true;
    loadControlPrecios(supabase, state.dollar?.rate || 0).then((data) => { if (alive) setControl(data); }).catch(() => {});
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


  if (state.status === "loading") return <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div>;
  if (state.status === "offline") return <section className="panel"><p className="muted">Productos necesita la cuenta en línea.</p></section>;
  if (state.status === "error") return <section className="panel"><p className="muted">No se pudieron leer los productos. Probá de nuevo en un rato.</p></section>;

  return (
    <div className="content-stack ml-board product-hub">
      <section className="panel">
        <div className="panel-head"><div><span className="eyebrow">Canales online</span><h2>Productos</h2>
          {!state.dollar ? <p className="form-notice small">Sin dólar del día: la lista en USD no se pasa a pesos ni se controla el precio.</p> : null}</div></div>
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
            <optgroup label="Catálogo">{MAS_CATALOGO.map(([key, label]) => <option key={key} value={key}>{label} ({counts[key] || 0})</option>)}</optgroup>
          </select>
        </div>
        {list.length === 0 ? <p className="muted">No hay productos con ese filtro.</p> : (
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
                      <span className="muted small">{row.sku}{row.kind === "combo" ? " · Combo" : ""}{row.weight ? ` · ${row.weight >= 1000 ? `${(row.weight / 1000).toLocaleString("es-AR")} kg` : `${row.weight} g`}` : ""}{row.inQuoter ? "" : " · no está en el cotizador"}</span>
                      <span className="ph-prices-strip">
                        <span><small>Contabilium</small>{usd(row.contabilium?.usd)}</span>
                        <span><small>Lista</small>{row.list?.currency === "USD" ? usd(row.list.gross) : money(row.list?.ars)}</span>
                        <span><small>Mercado Libre</small>{money(row.ml[0]?.price)}{row.ml.length > 1 ? <small> +{row.ml.length - 1}</small> : null}</span>
                        <span><small>Shopify</small>{money(row.shopify.find((variant) => variant.active)?.price ?? row.shopify[0]?.price)}</span>
                      </span>
                      <span className="ph-chips">
                        {row.alerts.filter((alert) => alert.key !== "precio-raro" && alert.level !== "baja").length > 0 && <span className="badge warn">{row.alerts.filter((alert) => alert.key !== "precio-raro" && alert.level !== "baja").length} aviso(s)</span>}
                        {row.ml.some((listing) => listing.trend || listing.rising) && <span className="badge ph-trend">En alza</span>}
                      </span>
                    </span>
                    <span className="ph-num"><strong>{row.units30}</strong><small className="muted">vendidas 30 d</small></span>
                  </button>
                  {isOpen && <Detail row={row} dollar={state.dollar?.rate || null} motivos={(marca?.textos || []).filter((texto) => !row.alerts.some((alert) => alert.text === texto))} />}
                </li>
              );
            })}
          </ul>
        )}
        <Pager paged={paged} label="productos" />
      </section>
    </div>
  );
}
