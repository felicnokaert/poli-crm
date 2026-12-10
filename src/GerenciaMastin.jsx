// Gerencia → Ventas → «Histórico MAS TIN» (9/12, David y Felipe, para la reunión de David con MAS TIN).
// Poliuretano a granel comprado a MAS TIN (isocianato y polioles rígidos, flexibles y acústicos, como las fichas técnicas) por año y mes, con el uso propio (10/12): facturado y por la cuenta
// promo (COT, venta sin factura), sistemas bonificados («10 + 1»), precio promedio por kilo y meses que cayeron fuerte
// (pista de «no hubo mercadería», a confirmar). Solo lee contabilium_items. La lógica: src/mastin-history.mjs.
import { useMemo, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { readPages } from "./read-pages.mjs";
import { draftKeys, withoutDraftItems } from "./contabilium-draft.mjs";
import { CODES, COMPANIES, INTERNOS, FAMILIES, GROUPS, SISTEMA_KG, buildHistory, monthCompare, monthLabel, tons } from "./mastin-history.mjs";
import { Kpi, useLoad } from "./Gerencia.jsx";

const COLS = "company,comprobante_id,fecha,tipo,signo,codigo,nombre,cantidad,neto,neto_usd,moneda";
const FC = "var(--canal-directo, #2563eb)";
const COT = "var(--canal-ml, #f59e0b)";
const usd = (value) => `USD ${Math.round(value).toLocaleString("es-AR")}`;
const pct = (value) => `${Math.round(value * 100)} %`;

export async function loadMastinRows(supabase, since = "2020-01-01") {
  const [coded, isos, viscoplast, drafts, internos] = await Promise.all([
    readPages(() => supabase.from("contabilium_items").select(COLS).in("company", COMPANIES).in("codigo", CODES).gte("fecha", since).order("fecha").order("comprobante_id").order("linea")),
    readPages(() => supabase.from("contabilium_items").select(COLS).in("company", COMPANIES).like("codigo", "ISO%").gte("fecha", since).order("fecha").order("comprobante_id").order("linea")),
    readPages(() => supabase.from("contabilium_items").select(COLS).in("company", COMPANIES).is("codigo", null).gte("fecha", since).order("fecha").order("comprobante_id").order("linea")),
    draftKeys(supabase),
    readPages(() => supabase.from("contabilium_comprobantes").select("company,id").in("company", COMPANIES).gte("fecha", since)
      .or(INTERNOS.map((k) => `cliente.ilike.%${k}%`).join(",")).order("id")).catch(() => []),
  ]);
  const propios = new Set((internos || []).map((c) => `${c.company}:${c.id}`));
  return withoutDraftItems([...coded, ...isos, ...viscoplast], drafts).map((row) => (propios.has(`${row.company}:${row.comprobante_id}`) ? { ...row, propio: true } : row));
}

function Bars({ rows, labelOf, picked, onPick }) {
  const max = Math.max(...rows.map((row) => row.kg), 1);
  const index = picked >= 0 && picked < rows.length ? picked : rows.length - 1;
  const point = rows[index];
  return (
    <figure className="grs-chart">
      <figcaption className="grs-readout" aria-live="polite">
        <strong>{labelOf(point)}</strong>
        <span className="grs-readout-value">{tons(point.kg)}</span>
        <span className="grs-readout-part"><i className="ger-canal-dot" style={{ background: FC }} />Facturado {tons(point.kgFc)}</span>
        <span className="grs-readout-part"><i className="ger-canal-dot" style={{ background: COT }} />Promo (COT) {tons(point.kgCot)}</span>
        {point.bonusIso ? <span className="grs-readout-part">· {point.bonusIso} sistemas bonificados</span> : null}
        {point.kg ? <span className="grs-readout-part muted">· USD {point.usdKg.toFixed(2)}/kg</span> : null}
      </figcaption>
      <div className="grs-bars" role="group" aria-label="Kilos vendidos, facturado y promo">
        {rows.map((row, i) => {
          const h = Math.max(2, (Math.max(0, row.kg) / max) * 100);
          const sum = Math.max(1, row.kg);
          return (
            <button key={labelOf(row)} type="button" className={`grs-col${i === index ? " is-picked" : ""}`} aria-pressed={i === index} aria-label={`${labelOf(row)}: ${tons(row.kg)}`} onClick={() => onPick(i)}>
              <span className="grs-area">
                <span className="grs-stack" style={{ height: `${h}%` }}>
                  {row.kgFc > 0 ? <i style={{ height: `${(row.kgFc / sum) * 100}%`, background: FC }} /> : null}
                  {row.kgCot > 0 ? <i style={{ height: `${(row.kgCot / sum) * 100}%`, background: COT }} /> : null}
                </span>
              </span>
              <small>{labelOf(row).replace(/^20/, "")}</small>
            </button>
          );
        })}
      </div>
    </figure>
  );
}

const kgText = (kg) => `${Math.round(kg).toLocaleString("es-AR")} kg`;

function KgCell({ kg, strong = false }) {
  if (!kg) return "—";
  const t = tons(kg);
  return <span className="mastin-kg">{strong ? <strong>{t}</strong> : t}<small className="muted">{kgText(kg)}</small></span>;
}

const STATUS_FILTERS = [["todos", "Todos"], ["vende", "Se venden"], ["nuevo", "Nuevos"], ["quieto", "Sin ventas hace meses"], ["dejo", "Dejaron de venderse"]];

// Cada producto (varios códigos de Contabilium pueden ser el mismo producto: tambor y lata) con su familia, kilos por año
// y si se sigue vendiendo.
function Productos({ products = [], years = [] }) {
  const [filter, setFilter] = useState("todos");
  const [group, setGroup] = useState("todos");
  const list = products.filter((prod) => (filter === "todos" || prod.status.id === filter) && (group === "todos" || prod.group === group));
  const famLabel = (id) => FAMILIES.find((fam) => fam.id === id)?.label.replace(/ \(.*$/, "") || id;
  const count = (id) => products.filter((prod) => prod.status.id === id).length;
  return (
    <section className="panel">
      <h3>Productos: cuáles se venden y cuáles dejaron de venderse</h3>
      <p className="muted small">{products.length} productos de MAS TIN vendidos desde 2020: {count("vende")} se venden, {count("nuevo")} nuevos, {count("quieto")} sin ventas hace más de 6 meses y {count("dejo")} dejaron de venderse (más de un año sin ventas).</p>
      <div className="list-toolbar">
        <div className="segmented small" role="group" aria-label="Estado">
          {STATUS_FILTERS.map(([id, text]) => <button key={id} type="button" aria-pressed={filter === id} className={filter === id ? "selected" : ""} onClick={() => setFilter(id)}>{text}</button>)}
        </div>
        <label className="small">Familia{" "}
          <select value={group} onChange={(event) => setGroup(event.target.value)}>
            <option value="todos">Todas</option>
            {GROUPS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
        </label>
      </div>
      <div className="table-scroll">
        <table className="sales-history-table gerencia-table">
          <thead><tr><th scope="col">Producto</th><th scope="col">Familia</th>{years.map((y) => <th key={y} scope="col" className="num">{y}</th>)}<th scope="col" className="num">Total</th><th scope="col">Estado</th></tr></thead>
          <tbody>
            {list.map((prod) => (
              <tr key={prod.name}>
                <th scope="row">{prod.name}<small className="muted"> · {prod.codes.join(", ")}</small></th>
                <td data-label="Familia">{famLabel(prod.fam)}</td>
                {years.map((y) => <td key={y} className="num" data-label={y}>{prod.byYear[y] ? kgText(prod.byYear[y]) : "—"}</td>)}
                <td className="num" data-label="Total"><strong>{kgText(prod.kg)}</strong></td>
                <td data-label="Estado"><span className={`badge mastin-status-${prod.status.id}`}>{prod.status.label}</span></td>
              </tr>
            ))}
            {!list.length ? <tr><td colSpan={years.length + 4} className="muted">No hay productos con ese filtro.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// Promo por volumen: 3 % cada 3 sistemas, 5 % cada 5 y uno sin cargo cada 10. Se recalcula con cada factura nueva.
const MEASURES = [["kg", "Todo"], ["kgFc", "Facturado"], ["kgCot", "Cuenta promo"]];

function Delta({ change, partial = false }) {
  if (!change) return <span className="muted">—</span>;
  const tone = partial || Math.abs(change.kg) < 1 ? "is-flat" : change.kg > 0 ? "is-good" : "is-bad";
  const sign = change.kg > 0 ? "+" : change.kg < 0 ? "−" : "";
  return (
    <span className={`ger-delta ${tone}`}>
      {change.pct === null ? "nuevo" : `${sign}${Math.round(Math.abs(change.pct) * 100)} %`}
      <small>{sign}{tons(Math.abs(change.kg))}</small>
    </span>
  );
}

// Comparación mes a mes en kilos (Felipe, 9/12): cuánto cambió cada mes contra el anterior y contra el mismo mes del
// año pasado, por familia y por facturado o cuenta promo.
function MonthCompare({ months = [], today }) {
  const [group, setGroup] = useState("");
  const [measure, setMeasure] = useState("kg");
  const [all, setAll] = useState(false);
  const rows = monthCompare(months, { group, measure, today });
  const shown = all ? rows : rows.slice(0, 24);
  const groupLabel = GROUPS.find((item) => item.id === group)?.label || "todo";
  return (
    <section className="panel">
      <h3>Comparación mes a mes</h3>
      <p className="muted small">Kilos de cada mes contra el mes anterior y contra el mismo mes del año anterior. En verde sube, en rojo baja. El mes en curso va en gris: todavía no terminó y lo compara contra meses completos.</p>
      <div className="mastin-compare-filters">
        <label className="small">Familia <select value={group} onChange={(event) => setGroup(event.target.value)}><option value="">Todas</option>{GROUPS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
        <div className="segmented small" role="tablist" aria-label="Qué kilos">
          {MEASURES.map(([id, text]) => <button key={id} type="button" role="tab" aria-selected={measure === id} className={measure === id ? "selected" : ""} onClick={() => setMeasure(id)}>{text}</button>)}
        </div>
      </div>
      <div className="table-scroll">
        <table className="sales-history-table gerencia-table mastin-compare-table" aria-label={`Kilos por mes, ${groupLabel}`}>
          <thead><tr><th scope="col">Mes</th><th scope="col" className="num">Kilos</th><th scope="col" className="num">Contra el mes anterior</th><th scope="col" className="num">Contra el mismo mes del año anterior</th></tr></thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.month}>
                <th scope="row">{monthLabel(row.month)}{row.partial ? <small className="muted"> (en curso)</small> : null}</th>
                <td className="num" data-label="Kilos"><KgCell kg={row.kg} strong /></td>
                <td className="num" data-label="Contra el mes anterior"><Delta change={row.vsPrev} partial={row.partial} /></td>
                <td className="num" data-label="Contra el año anterior"><Delta change={row.vsLastYear} partial={row.partial} />{row.lastYear !== null ? <small className="muted mastin-was"> antes {tons(row.lastYear)}</small> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 24 ? <button type="button" className="secondary small" onClick={() => setAll(!all)}>{all ? "Ver los últimos 24 meses" : `Ver los ${rows.length} meses`}</button> : null}
    </section>
  );
}

function PromoVolumen({ promo = [], bonus, today }) {
  const rows = [
    ...promo.map((tier) => ({ label: `${tier.pct} % de descuento`, sistemas: tier.sistemas, facturas: tier.facturas, kg: tier.kg, desde: tier.first })),
    { label: "10 + 1 sin cargo", sistemas: bonus?.sistemas || 0, facturas: null, kg: (bonus?.sistemas || 0) * SISTEMA_KG, desde: bonus?.first ? `${bonus.first}-01` : "" },
  ];
  const total = rows.reduce((acc, row) => ({ sistemas: acc.sistemas + row.sistemas, kg: acc.kg + row.kg }), { sistemas: 0, kg: 0 });
  return (
    <section className="panel">
      <div className="panel-head"><div><span className="eyebrow">Promo por volumen · al {today.split("-").reverse().join("/")}</span><h3>{total.sistemas} sistemas facturados con promo</h3></div></div>
      <p className="muted small">3 % cada 3 sistemas, 5 % cada 5 y uno sin cargo cada 10. El descuento se ve en el precio por kilo de cada factura (97 % o 95 % del precio de lista del mes), así que es una estimación. Sistema = poliol 220 kg + isocianato 250 kg.</p>
      <div className="table-scroll">
        <table className="sales-history-table gerencia-table">
          <thead><tr><th>Promo</th><th>Sistemas</th><th>Facturas</th><th>Toneladas</th><th>Kilos</th><th>Desde</th></tr></thead>
          <tbody>
            {rows.map((row) => <tr key={row.label}><td>{row.label}</td><td>{row.sistemas}</td><td>{row.facturas ?? "—"}</td><td>{tons(row.kg)}</td><td>{kgText(row.kg)}</td><td>{row.desde ? row.desde.slice(0, 7).split("-").reverse().join("/") : "—"}</td></tr>)}
            <tr><td><b>Total</b></td><td><b>{total.sistemas}</b></td><td></td><td><b>{tons(total.kg)}</b></td><td><b>{kgText(total.kg)}</b></td><td></td></tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function GerenciaMastin({ supabase = null, today = arToday(), loader = loadMastinRows }) {
  const state = useLoad(supabase ? () => loader(supabase) : null, [supabase]);
  const history = useMemo(() => (state.data ? buildHistory(state.data, { today }) : null), [state.data, today]);
  const [view, setView] = useState("anual");
  const [pickedYear, setPickedYear] = useState(-1);
  const [pickedMonth, setPickedMonth] = useState(-1);
  if (!supabase) return <section className="panel"><p className="muted">Sin conexión: el histórico se lee de la base.</p></section>;
  if (state.error) return <section className="panel"><p className="muted">No se pudo leer el histórico: {state.error}</p></section>;
  if (state.loading || !history) return <section className="panel"><p className="muted">Leyendo 6 años de tambores…</p></section>;
  if (!history.years.length) return <section className="panel"><p className="muted">Todavía no hay compras de poliuretano a granel en la copia de Contabilium.</p></section>;
  const years = history.years;
  const last = years[years.length - 1];
  const prev = years[years.length - 2];
  const months = history.months.slice(-36);
  const stop = history.promoStop;
  return (
    <div className="content-stack">
      <section className="panel">
        <div className="panel-head"><div><span className="eyebrow">Poliuretano a granel de MAS TIN · POLIPLAST hasta feb-24 y POLIOCHO después</span><h2>Histórico de compras MAS TIN</h2></div></div>
        <p className="muted small">Kilos que le compramos a MAS TIN: lo que se vendió por cuenta y orden más lo que compramos nosotros (Imperpur para bloques, Poliplast para dosificado). Isocianato, polioles rígidos, flexibles y acústicos y poliurea (familias de las fichas técnicas). Sin los kits fraccionados. «Promo» = cuenta promo (COT, venta sin factura). Dólares sin IVA. El año en curso va hasta hoy. Se actualiza solo con Contabilium: queda acá fijo para cualquier reunión con MAS TIN.</p>
        <div className="gerencia-kpi-grid">
          <Kpi label={`Kilos ${last.year}`} value={tons(last.kg)} sub={prev ? <small className="muted">{prev.year}: {tons(prev.kg)}</small> : null} />
          <Kpi label={`Facturado ${last.year}`} value={usd(last.usd)} sub={<small className="muted">USD {last.usdKg.toFixed(2)} por kilo</small>} />
          <Kpi label={`Por la promo ${last.year}`} value={pct(last.promoShare)} sub={<small className="muted">{tons(last.kgCot)} sin factura</small>} />
          <Kpi label={`Uso propio ${last.year}`} value={tons(last.kgPropio)} sub={<small className="muted">bloques y dosificado · ya incluido arriba</small>} />
          <Kpi label="Sistemas bonificados" value={String(history.bonus.sistemas)} sub={history.bonus.sistemas ? <small className="muted">desde {monthLabel(history.bonus.first)} · {tons(history.bonus.kg)} sin cargo</small> : <small className="muted">no hay tambores sin cargo</small>} />
        </div>
        {stop ? (
          <p className="automation-note is-warning">Desde {monthLabel(stop.lastMonth)} casi no hay ventas por la promo ({stop.monthsSince} {stop.monthsSince === 1 ? "mes" : "meses"}). Antes: {tons(stop.avgBefore)} por mes ({tons(stop.avgCotBefore)} por promo); después: {tons(stop.avgAfter)} por mes.</p>
        ) : null}
      </section>

      <PromoVolumen promo={history.promo} bonus={history.bonus} today={today} />

      <section className="panel">
        <div className="segmented small" role="tablist" aria-label="Ver por">
          {[["anual", "Por año"], ["mensual", "Por mes (36 meses)"]].map(([id, text]) => <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? "selected" : ""} onClick={() => setView(id)}>{text}</button>)}
        </div>
        <span className="grs-legend"><span><i className="ger-canal-dot" style={{ background: FC }} />Facturado</span><span><i className="ger-canal-dot" style={{ background: COT }} />Promo (COT)</span><span className="muted">Tocá una barra para ver el detalle</span></span>
        {view === "anual"
          ? <Bars rows={years} labelOf={(row) => row.year} picked={pickedYear} onPick={setPickedYear} />
          : <Bars rows={months} labelOf={(row) => monthLabel(row.month)} picked={pickedMonth} onPick={setPickedMonth} />}
      </section>

      <MonthCompare months={history.months} today={today} />

      <section className="panel">
        <h3>Kilos por familia y año</h3>
        <p className="muted small">Isocianato aparte; los polioles por familia como en las fichas técnicas. Arriba la tonelada, abajo el kilo exacto.</p>
        <div className="table-scroll">
          <table className="sales-history-table gerencia-table mastin-fam-table">
            <thead><tr><th scope="col">Familia</th>{years.map((row) => <th key={row.year} scope="col" className="num">{row.year}</th>)}<th scope="col" className="num">Total</th></tr></thead>
            <tbody>
              {GROUPS.map((group) => {
                const subs = FAMILIES.filter((fam) => fam.group === group.id && years.some((row) => row.fam[fam.id].kg));
                const gid = `g:${group.id}`;
                const groupTotal = years.reduce((sum, row) => sum + row.fam[gid].kg, 0);
                return [
                  <tr key={gid} className="mastin-group-row">
                    <th scope="row"><strong>{group.label}</strong></th>
                    {years.map((row) => <td key={row.year} className="num" data-label={row.year}><KgCell kg={row.fam[gid].kg} strong /></td>)}
                    <td className="num" data-label="Total"><KgCell kg={groupTotal} strong /></td>
                  </tr>,
                  ...subs.map((fam) => (
                    <tr key={fam.id}>
                      <th scope="row" className="mastin-sub">{fam.label}</th>
                      {years.map((row) => <td key={row.year} className="num" data-label={row.year}><KgCell kg={row.fam[fam.id].kg} />{row.fam[fam.id].kgCot ? <small className="muted"> ({pct(row.fam[fam.id].kgCot / row.fam[fam.id].kg)} promo)</small> : null}</td>)}
                      <td className="num" data-label="Total"><KgCell kg={years.reduce((sum, row) => sum + row.fam[fam.id].kg, 0)} /></td>
                    </tr>
                  )),
                ];
              })}
              <tr><th scope="row">Total</th>{years.map((row) => <td key={row.year} className="num" data-label={row.year}><KgCell kg={row.kg} strong /></td>)}<td className="num" data-label="Total"><KgCell kg={history.total.kg} strong /></td></tr>
              <tr><th scope="row">USD por kilo</th>{years.map((row) => <td key={row.year} className="num" data-label={row.year}>{row.usdKg.toFixed(2)}</td>)}<td className="num">{history.total.kg ? (history.total.usd / history.total.kg).toFixed(2) : "—"}</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <Productos products={history.products} years={years.map((row) => row.year)} />

      <section className="panel">
        <h3>Meses que cayeron fuerte</h3>
        <p className="muted small">Menos de la mitad del promedio de los 6 meses anteriores. Puede ser falta de mercadería o un mes flojo: confirmarlo con David.</p>
        {history.dips.length ? (
          <ul className="small">
            {history.dips.slice().reverse().map((dip) => <li key={dip.month}><strong>{monthLabel(dip.month)}</strong> · {tons(dip.kg)} (promedio {tons(dip.avg)}, −{pct(dip.drop)})</li>)}
          </ul>
        ) : <p className="muted small">No hubo caídas fuertes.</p>}
      </section>
    </div>
  );
}

export default GerenciaMastin;
