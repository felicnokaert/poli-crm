// 9/12 (Felipe: «Catálogo era la lista para imprimir y pasar a los clientes»): Vender → Presupuestos → «Catálogo para
// clientes». Filtros, lista minorista o mayorista, tabla o catálogo con fotos, dólares o pesos, e «Imprimir / guardar PDF»
// sin abrir pestaña nueva. Lógica en src/client-catalog.mjs; lecturas en src/client-catalog-data.js. Sin costos.
import { useEffect, useMemo, useState } from "react";
import { Printer, RotateCcw } from "lucide-react";
import { CATALOG_CURRENCIES, CATALOG_LAYOUTS, CATALOG_MODES, catalogPrintHtml, currencyNote, filterClientCatalog, formatMoney, photoSections, printBrand, subfamiliesOf, tableRows } from "./client-catalog.mjs";
import { loadClientCatalog } from "./client-catalog-data.js";
import { printHtml } from "./print-inline.mjs";

const SCREEN_LIMIT = 200; // en pantalla; al imprimir salen todos
const arDate = (iso) => { const [y, m, d] = String(iso || "").slice(0, 10).split("-"); return d ? `${d}/${m}/${y}` : ""; };
const todayAr = () => arDate(new Date(Date.now() - 3 * 3600000).toISOString());

export function ClientCatalog({ supabase = null, initialData = null }) {
  const [data, setData] = useState(initialData);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [family, setFamily] = useState("");
  const [subfamily, setSubfamily] = useState("");
  const [brand, setBrand] = useState("");
  const [priced, setPriced] = useState("todos");
  const [mode, setMode] = useState("minorista");
  const [layout, setLayout] = useState("lista");
  const [currency, setCurrency] = useState("USD");

  useEffect(() => {
    if (initialData || !supabase) return undefined;
    let alive = true;
    loadClientCatalog(supabase).then((value) => { if (alive) setData(value); }).catch((err) => { if (alive) setError(err?.message || "No se pudo leer el catálogo."); });
    return () => { alive = false; };
  }, [supabase, initialData]);

  const dollar = data?.dollar?.rate || null;
  const dollarDate = arDate(data?.dollar?.date);
  const useCurrency = currency === "ARS" && !dollar ? "USD" : currency;
  const filtered = useMemo(() => (data ? filterClientCatalog(data.products, { search, family, subfamily, brand, priced, mode }) : []), [data, search, family, subfamily, brand, priced, mode]);
  const subfamilies = useMemo(() => (data ? subfamiliesOf(data.products, family) : []), [data, family]);
  const opts = { mode, currency: useCurrency, dollar };
  const rows = useMemo(() => (layout === "lista" ? tableRows(filtered, opts) : []), [filtered, layout, mode, useCurrency, dollar]); // eslint-disable-line react-hooks/exhaustive-deps
  const sections = useMemo(() => (layout === "fotos" ? photoSections(filtered, opts) : []), [filtered, layout, mode, useCurrency, dollar]); // eslint-disable-line react-hooks/exhaustive-deps
  const head = printBrand(filtered);
  const skuCount = filtered.reduce((sum, product) => sum + product.variants.length, 0);
  const hasFilters = Boolean(search || family || subfamily || brand || priced !== "todos");
  const clear = () => { setSearch(""); setFamily(""); setSubfamily(""); setBrand(""); setPriced("todos"); };

  const print = () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    printHtml(catalogPrintHtml(filtered, { mode, layout, currency: useCurrency, dollar, dollarDate, family, origin, date: todayAr() }));
  };

  if (!supabase && !initialData) return <p className="muted">El catálogo necesita conexión con la base.</p>;
  if (error) return <p className="form-warning" role="alert">{error}</p>;
  if (!data) return <p className="muted">Cargando el catálogo…</p>;

  let shown = 0;
  return (
    <section className="client-catalog content-stack" aria-label="Catálogo para clientes">
      <div className="panel client-catalog-controls">
        <p className="muted small">La lista de precios para imprimir o mandar en PDF a un cliente. Precios de lista vigentes, finales con IVA; nunca muestra costos.</p>
        <div className="client-catalog-filters">
          <input type="search" aria-label="Buscar productos" placeholder="Buscar por nombre, SKU, familia…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select aria-label="Familia" value={family} onChange={(e) => { setFamily(e.target.value); setSubfamily(""); }}>
            <option value="">Todas las familias</option>
            {data.families.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select aria-label="Subfamilia" value={subfamily} onChange={(e) => setSubfamily(e.target.value)}>
            <option value="">Todas las subfamilias</option>
            {subfamilies.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select aria-label="Marca" value={brand} onChange={(e) => setBrand(e.target.value)}>
            <option value="">Todas las marcas</option>
            {data.brands.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select aria-label="Precio" value={priced} onChange={(e) => setPriced(e.target.value)}>
            <option value="todos">Precio: todos</option>
            <option value="con_precio">Con precio vigente</option>
            <option value="sin_precio">Sin precio (Consultar)</option>
          </select>
          {hasFilters && <button type="button" className="secondary" onClick={clear}><RotateCcw size={15} /> Limpiar</button>}
        </div>
        <div className="client-catalog-print">
          <select aria-label="Lista" value={mode} onChange={(e) => setMode(e.target.value)}>
            {CATALOG_MODES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <select aria-label="Formato" value={layout} onChange={(e) => setLayout(e.target.value)}>
            {CATALOG_LAYOUTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <select aria-label="Moneda" value={useCurrency} onChange={(e) => setCurrency(e.target.value)}>
            {CATALOG_CURRENCIES.map(([id, label]) => <option key={id} value={id} disabled={id === "ARS" && !dollar}>{label}{id === "ARS" && dollar ? ` · $ ${dollar.toLocaleString("es-AR")}` : ""}</option>)}
          </select>
          <button type="button" className="primary" onClick={print} disabled={!skuCount}><Printer size={16} /> Imprimir / guardar PDF</button>
        </div>
        <p className="muted small" aria-live="polite">
          {filtered.length} producto{filtered.length === 1 ? "" : "s"} · {skuCount} SKU · {currencyNote({ currency: useCurrency, dollar, dollarDate })}
          {currency === "ARS" && !dollar ? " · No se pudo leer el dólar BNA: va en dólares." : ""}
        </p>
      </div>

      <div className="panel client-catalog-preview">
        <header className="client-catalog-head" style={{ "--cc-accent": head.accent }}>
          <span className="client-catalog-logos">
            <img src="/poliplast-logo.png" alt="Grupo Poliplast" />
            {head.logo ? <img src={head.logo} alt={head.brand} /> : head.brand !== "Grupo Poliplast" ? <strong>{head.brand}</strong> : null}
          </span>
          <span>
            <strong className="client-catalog-title">{layout === "fotos" ? "Catálogo" : "Lista de precios"}{mode === "mayorista" ? " mayorista" : ""}</strong>
            <span className="muted small">{family || "Todas las familias"}</span>
          </span>
        </header>
        {!skuCount ? <p className="muted">No hay productos para esta selección.</p> : layout === "lista" ? (
          <>
            <ul className="client-catalog-rows">
              {rows.slice(0, SCREEN_LIMIT).map((row) => (
                <li key={row.id}>
                  <span className="cc-sku">{row.sku}</span>
                  <span className="cc-name">{row.product}<small className="muted"> · {row.presentation}</small></span>
                  <b className={row.amount == null ? "cc-ask" : ""}>{formatMoney(row.amount, useCurrency)}</b>
                </li>
              ))}
            </ul>
            {rows.length > SCREEN_LIMIT && <p className="muted small">Se ven {SCREEN_LIMIT} de {rows.length}: al imprimir salen todos.</p>}
          </>
        ) : (
          <>
            {sections.map((section) => {
              if (shown >= SCREEN_LIMIT) return null;
              const cards = section.cards.slice(0, SCREEN_LIMIT - shown);
              shown += cards.length;
              return (
                <div key={`${section.family}-${section.subfamily}`} className="client-catalog-section">
                  <h3>{section.family} · {section.subfamily}</h3>
                  <div className="client-catalog-grid">
                    {cards.map((card) => (
                      <article key={card.id} className="client-catalog-card">
                        {card.photo ? <img src={card.photo} alt="" loading="lazy" /> : <span className="cc-nophoto">Sin foto</span>}
                        {card.pair ? card.pair.map((item) => (
                          <span key={item.sku} className="cc-pair"><strong>{item.name}</strong><small className="muted">{item.sku}</small><b className={item.amount == null ? "cc-ask" : ""}>{formatMoney(item.amount, useCurrency)}{item.amount == null ? "" : " / u."}</b></span>
                        )) : (
                          <>
                            <strong>{card.name}</strong>
                            <small className="muted">{card.sku}</small>
                            {card.options.length ? (
                              <ul>{card.options.map((option) => <li key={option.label}><span>{option.label}</span><b>{formatMoney(option.amount, useCurrency)}</b></li>)}</ul>
                            ) : <b className={card.amount == null ? "cc-ask" : ""}>{formatMoney(card.amount, useCurrency)}{card.amount == null ? "" : " / u."}</b>}
                          </>
                        )}
                      </article>
                    ))}
                  </div>
                </div>
              );
            })}
            {shown >= SCREEN_LIMIT && <p className="muted small">En pantalla se ven los primeros {SCREEN_LIMIT}: al imprimir salen todos.</p>}
          </>
        )}
      </div>
    </section>
  );
}
