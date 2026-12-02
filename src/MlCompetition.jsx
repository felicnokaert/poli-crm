import { AccountTag } from "./MlAccountTag.jsx";
import { Fragment, useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { trendsView } from "./ml-competition-view.mjs";
import { RefreshButton } from "./RefreshButton.jsx";
import { catalogOffers, catalogView, filterCatalog, shopifyLinks } from "./ml-catalog-view.mjs";
import { Pager, usePaged } from "./Pager.jsx";
import { readPages } from "./read-pages.mjs";

// Ventas → Mercado Libre → "Competencia" y "Tendencias" (23/10). Felipe pega links de publicaciones de la
// competencia; cada día se guarda su precio y vendidas para ver cuánto venden y cómo mueven el precio, contra
// nuestra publicación vinculada. Tendencias: lo más buscado en nuestras categorías. Solo lee Mercado Libre.
const money = (value) => (typeof value === "number" ? `$ ${Math.round(value).toLocaleString("es-AR")}` : "—");
const MISSING = /ml_competitor|ml_trends|ml_catalog_status|does not exist|schema cache/i;

const readAll = (query) => readPages(query);

async function callMl(body, session) {
  const response = await adminFetch({ action: "mercadolibre", ...body }, session?.access_token);
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || `Error ${response.status}`);
  return json;
}

function useCompetitionData(supabase, reload) {
  const [state, setState] = useState({ status: "loading", competitors: [], snapshots: [], trends: [] });
  useEffect(() => {
    let alive = true;
    const since = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
    Promise.all([
      readAll(() => supabase.from("ml_competitor_items").select("*").order("id")),
      readAll(() => supabase.from("ml_competitor_snapshots").select("item_id,taken_on,price,sold_quantity").gte("taken_on", since).order("item_id")),
      readAll(() => supabase.from("ml_trends").select("category_id,taken_on,category_name,path,keywords").gte("taken_on", since).order("category_id")),
      // Sin la tabla nueva (SQL de docs/SQL_PENDIENTE_CATALOGO_2026-10-23.md) lo demás sigue andando.
      readAll(() => supabase.from("ml_catalog_status").select("*").order("item_id")).catch((error) => (MISSING.test(String(error?.message || "")) ? null : [])),
      // 02/12: link a la tienda propia por SKU (si Shopify no se puede leer, no hay link y listo).
      readAll(() => supabase.from("shopify_products").select("id,handle,status").order("id")).catch(() => []),
      readAll(() => supabase.from("shopify_variants").select("product_id,sku").order("id")).catch(() => []),
    ])
      .then(([competitors, snapshots, trends, catalog, shopProducts, shopVariants]) => { if (alive) setState({ status: "ready", competitors, snapshots, trends, catalog, shopify: shopifyLinks(shopProducts, shopVariants) }); })
      .catch((error) => { if (alive) setState({ status: MISSING.test(String(error?.message || "")) ? "missing" : "error", competitors: [], snapshots: [], trends: [] }); });
    return () => { alive = false; };
  }, [supabase, reload]);
  return state;
}

const Missing = () => <p className="muted">Falta un paso: pegar el SQL de docs/SQL_PENDIENTE_2026-10-23.md en Supabase (SQL Editor → Run).</p>;

export function MlCompetition({ supabase, session, isAdmin, items = [], nickname = {} }) {
  const [reload, setReload] = useState(0);
  const data = useCompetitionData(supabase, reload);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [probe, setProbe] = useState(null);
  const catalog = useMemo(() => catalogView(data.catalog || [], { nickname, items, shopify: data.shopify || {} }), [data.catalog, data.shopify, nickname, items]);
  const sellers = useMemo(() => [...new Set(items.map((item) => String(item.seller_id || "")).filter(Boolean))], [items]);
  const checkedAt = useMemo(() => (data.catalog || []).map((row) => row.checked_at).filter(Boolean).sort().at(-1), [data.catalog]);

  // Recorre las cuentas por tandas (cada pedido menos de 60 s) hasta revisar todas las publicaciones de catálogo.
  async function refreshCatalog() {
    setBusy(true); setMessage("");
    const parts = [];
    try {
      for (const sellerId of sellers) {
        const name = nickname[sellerId] || sellerId;
        let offset = 0;
        let last = null;
        for (let guard = 0; guard < 60; guard += 1) {
          setMessage(`${name}: revisando publicaciones de catálogo${last ? ` ${last.next} de ${last.total}` : ""}…`);
          last = await callMl({ op: "catalog-refresh", sellerId, offset }, session);
          offset = last.next;
          if (last.done || !last.total) break;
        }
        parts.push(`${name} ${last?.total || 0}`);
      }
      setMessage(`Listo: publicaciones de catálogo revisadas (${parts.join(", ")}).`);
    } catch (error) {
      setMessage(MISSING.test(error.message) ? "Falta un paso: pegar el SQL de docs/SQL_PENDIENTE_CATALOGO_2026-10-23.md en Supabase (SQL Editor → Run)." : error.message);
    }
    setReload((value) => value + 1);
    setBusy(false);
  }

  async function run(body, done) {
    setBusy(true); setMessage("");
    try { const result = await callMl(body, session); setMessage(done(result)); setReload((value) => value + 1); } catch (error) { setMessage(error.message); }
    setBusy(false);
  }

  if (data.status === "loading") return <p className="muted" role="status">Cargando la competencia…</p>;
  if (data.status === "missing") return <Missing />;
  if (data.status === "error") return <p className="muted">No se pudo leer la competencia.</p>;
  return (
    <div className="content-stack">
      {isAdmin && message && <p className="muted small" role="status">{message}</p>}
      {isAdmin && probe && (
        <section className="panel">
          <div className="table-scroll"><table className="sales-history-table" aria-label="Diagnóstico">
            <thead><tr><th>Prueba</th><th>Estado</th><th>Detalle</th></tr></thead>
            <tbody>{probe.map((test) => <tr key={test.name}><td>{test.name}</td><td>{test.ok ? "✅" : "❌"} {test.status || "—"}</td><td className="small">{test.detail}</td></tr>)}</tbody>
          </table></div>
        </section>
      )}
      <CatalogPanel catalog={catalog} missing={data.catalog === null} isAdmin={isAdmin} competitors={data.competitors} nickname={nickname} items={items}
        actions={<>
          <RefreshButton onClick={isAdmin && sellers.length ? refreshCatalog : null} busy={busy} at={checkedAt} />
          {isAdmin && <button type="button" className="ghost" disabled={busy} title="Prueba qué deja leer Mercado Libre a nuestra app" onClick={() => run({ op: "competitors-probe" }, (result) => { setProbe(result.results || []); return "Diagnóstico listo."; })}>Diagnóstico</button>}
        </>} />
    </div>
  );
}

const STATE_CLASS = { bad: "badge bad", warn: "badge warn", good: "badge ok", muted: "badge" };

const CATALOG_STATES = [["pierdo", "Perdemos o compartimos"], ["competing", "Perdemos"], ["sharing_first_place", "Compartimos"], ["winning", "Ganamos"], ["propio", "Gana otra publicación nuestra"], ["listed", "Sin competir"], ["revisar", "Revisar (otra presentación o precio raro)"]];

// Ofertas del mismo producto de catálogo lado a lado (nuestras de todas las cuentas + otros vendedores).
function CatalogOffers({ row, rows, competitors, nickname, items }) {
  const { offers, oursCount } = catalogOffers(row, rows, competitors, { nickname, items });
  if (!offers.length) return <p className="muted small">Sin ofertas guardadas para este producto.</p>;
  return (
    <div className="ml-catalog-offers">
      {oursCount > 1 && <p className="small"><span className="badge warn">Competimos entre nosotros</span> {oursCount} cuentas nuestras publican este mismo producto de catálogo.</p>}
      <div className="table-scroll"><table className="sales-history-table" aria-label={`Ofertas de ${row.product_name}`}>
        <thead><tr><th>Vendedor</th><th>Precio</th><th>Contra la más barata</th><th></th></tr></thead>
        <tbody>{offers.map((offer) => (
          <tr key={`${offer.ours ? "n" : "o"}-${offer.id}`} className={offer.ours ? "ml-offer-ours" : ""}>
            <td>{offer.ours ? <AccountTag name={offer.who} /> : <strong>{offer.who}</strong>}{offer.winner ? <span className="badge ok"> Gana</span> : null}<div className="muted small">{[offer.full ? "Full" : "", offer.freeShipping ? "envío gratis" : ""].filter(Boolean).join(" · ")}</div></td>
            <td>{money(offer.price)}</td>
            <td>{offer.vsCheapest ? `+${offer.vsCheapest.toLocaleString("es-AR")} %` : offer.price != null ? "la más barata" : "—"}</td>
            <td>{offer.permalink ? <a href={offer.permalink} target="_blank" rel="noreferrer">{offer.ours ? "La nuestra" : "Ver"} <ExternalLink size={11} /></a> : null}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}

function CatalogPanel({ catalog, missing, isAdmin, competitors = [], nickname = {}, items = [], actions = null }) {
  const [account, setAccount] = useState("");
  const [state, setState] = useState("pierdo");
  const [text, setText] = useState("");
  const [open, setOpen] = useState("");
  const { rows, counts } = catalog;
  const accounts = useMemo(() => [...new Set(rows.map((row) => String(row.seller_id || "")).filter(Boolean))].sort((a, b) => String(nickname[a] || a).localeCompare(String(nickname[b] || b))), [rows, nickname]);
  const shown = useMemo(() => filterCatalog(rows, { account, state, text }), [rows, account, state, text]);
  const paged = usePaged(shown, 20, [account, state, text].join("|"));
  if (missing) return isAdmin ? <section className="panel"><h2>Catálogo: quién gana</h2><p className="muted">Falta un paso: pegar el SQL de docs/SQL_PENDIENTE_CATALOGO_2026-10-23.md en Supabase (SQL Editor → Run).</p></section> : null;
  return (
    <section className="panel">
      <div className="panel-head"><div><h2>Catálogo: quién gana</h2>
        <p className="muted small">Varios vendedores en la misma página de producto; «Comparar» muestra todos los precios.</p></div>
        {actions && <div className="panel-head-actions">{actions}</div>}</div>
      {counts.total === 0 ? <p className="muted">Todavía no hay datos{isAdmin ? ": tocá Actualizar." : "."}</p> : (
        <>
          <div className="ml-catalog-counts">
            <div><strong>{counts.total}</strong><span>en catálogo</span></div>
            <div className="bad"><strong>{counts.losing}</strong><span>perdemos</span></div>
            <div className="warn"><strong>{counts.sharing}</strong><span>compartimos</span></div>
            <div className="good"><strong>{counts.winning}</strong><span>ganamos</span></div>
            {counts.alone > 0 && <div><strong>{counts.alone}</strong><span>sin competencia</span></div>}
            {counts.own > 0 && <div><strong>{counts.own}</strong><span>gana otra nuestra</span></div>}
            {counts.review > 0 && <div className="warn"><strong>{counts.review}</strong><span>revisar</span></div>}
          </div>
          <div className="cleanup-filters">
            <label>Cuenta
              <select value={account} onChange={(event) => setAccount(event.target.value)}>
                <option value="">Todas</option>
                {accounts.map((id) => <option key={id} value={id}>{nickname[id] || id}</option>)}
              </select>
            </label>
            <label>Estado
              <select value={state} onChange={(event) => setState(event.target.value)}>
                <option value="">Todos</option>
                {CATALOG_STATES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label>Buscar
              <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Producto, MLA o vendedor" />
            </label>
          </div>
          {shown.length === 0 ? <p className="muted small">{state === "pierdo" && !account && !text ? "Ganamos en todas. 🎉" : "No hay publicaciones con ese filtro."}</p> : (
            <div className="table-scroll"><table className="sales-history-table">
              <thead><tr><th>Producto</th><th>Estado</th><th>Nuestro precio</th><th title="El precio que Mercado Libre le pide a ESTA publicación para ganar. Puede no ser igual al del que gana: ML también pesa envío, cuotas y reputación.">Precio para ganar (según ML)</th><th>Quién gana</th><th>Más barato de otro</th><th>Otros</th></tr></thead>
              <tbody>{paged.rows.map((row) => (
                <Fragment key={row.item_id}>
                  <tr>
                    <td>{row.ourLink ? <a href={row.ourLink} target="_blank" rel="noreferrer" title="Nuestra publicación">{String(row.product_name).slice(0, 60)} <ExternalLink size={11} /></a> : String(row.product_name).slice(0, 60)}<div className="muted small">{row.account ? <AccountTag name={row.account} /> : null} {row.item_id}</div>
                      <div className="ml-catalog-links">
                        <button type="button" className="link-button small" aria-expanded={open === row.item_id} onClick={() => setOpen((current) => (current === row.item_id ? "" : row.item_id))}>{open === row.item_id ? "Ocultar" : "Comparar"}</button>
                        {row.shopifyLink && <a className="small" href={row.shopifyLink} target="_blank" rel="noreferrer">En la tienda <ExternalLink size={11} /></a>}
                      </div></td>
                    <td><span className={STATE_CLASS[row.state.tone]}>{row.state.label}</span>{row.listing ? <div className="muted small">Nuestra publicación: {row.listing}</div> : null}{row.issue ? <div className="muted small">{row.issue}</div> : null}</td>
                    <td>{money(row.our_price == null ? null : Number(row.our_price))}</td>
                    <td>{money(row.price_to_win == null ? null : Number(row.price_to_win))}{row.cut ? <div className="muted small">bajar {money(row.cut.amount)} ({Math.abs(row.cut.pct).toLocaleString("es-AR")} %)</div> : null}</td>
                    <td>{row.winner || "—"}{row.winner_price != null ? <div className="muted small">{money(Number(row.winner_price))}</div> : null}</td>
                    <td>{money(row.cheapest_price == null ? null : Number(row.cheapest_price))}{row.vsCheapest != null && row.vsCheapest !== 0 ? <div className="muted small">{row.vsCheapest > 0 ? `estamos ${row.vsCheapest.toLocaleString("es-AR")} % arriba` : `estamos ${Math.abs(row.vsCheapest).toLocaleString("es-AR")} % abajo`}</div> : null}</td>
                    <td>{row.others_count ?? "—"}</td>
                  </tr>
                  {open === row.item_id && <tr className="ml-offers-row"><td colSpan={7}><CatalogOffers row={row} rows={rows} competitors={competitors} nickname={nickname} items={items} /></td></tr>}
                </Fragment>
              ))}</tbody>
            </table></div>
          )}
          <Pager paged={paged} label="publicaciones" />
        </>
      )}
    </section>
  );
}

export function MlTrends({ supabase, session, isAdmin, items = [] }) {
  const [reload, setReload] = useState(0);
  const data = useCompetitionData(supabase, reload);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [onlyOpen, setOnlyOpen] = useState(true);
  const trendsAt = useMemo(() => (data.trends || []).map((row) => row.taken_on).filter(Boolean).sort().at(-1), [data.trends]);
  const view = useMemo(() => trendsView(data.trends, items.filter((item) => item.status === "active").map((item) => item.title)), [data.trends, items]);
  if (data.status === "loading") return <p className="muted" role="status">Cargando tendencias…</p>;
  if (data.status === "missing") return <Missing />;
  if (data.status === "error") return <p className="muted">No se pudieron leer las tendencias.</p>;
  async function refresh() {
    setBusy(true); setMessage("");
    try { const result = await callMl({ op: "trends-refresh" }, session); setMessage(`Tendencias de ${result.saved} categorías.${result.errors?.length ? ` Faltó: ${result.errors.slice(0, 2).join(" · ")}` : ""}`); setReload((value) => value + 1); } catch (error) { setMessage(error.message); }
    setBusy(false);
  }
  return (
    <section className="panel">
      <div className="panel-head">
        <div><span className="eyebrow">Lo más buscado en Mercado Libre</span><h2>Tendencias de nuestras categorías</h2>
          <p className="muted small">Lo que más crece en nuestras categorías; en naranja, lo que ningún título nuestro nombra.</p></div>
        <RefreshButton onClick={isAdmin ? refresh : null} busy={busy} at={trendsAt} />
      </div>
      {message && <p className="muted small" role="status">{message}</p>}
      <label className="small"><input type="checkbox" checked={onlyOpen} onChange={(event) => setOnlyOpen(event.target.checked)} /> Solo las que no cubrimos</label>
      {view.length === 0 ? <p className="muted">Todavía no hay tendencias: se traen solas cada día.</p> : view.map((row) => {
        const keywords = row.keywords.filter((trend) => !onlyOpen || !trend.covered);
        return (
          <div key={row.category_id} className="ml-trend">
            <h3>{row.category_name || row.category_id} <span className="muted small">{row.path}</span></h3>
            {keywords.length === 0 ? <p className="muted small">Cubrimos todas.</p> : (
              <div className="ml-trend-words">{keywords.map((trend) => <a key={trend.keyword} href={trend.url} target="_blank" rel="noreferrer" className={trend.covered ? "badge" : "badge warn"}>{trend.rank}. {trend.keyword}</a>)}</div>
            )}
          </div>
        );
      })}
    </section>
  );
}
