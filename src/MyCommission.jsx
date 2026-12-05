// Ventas → Mis ventas → «Mi comisión» (5/12, testeo de Felipe). La línea de UNA persona de Gerencia → Comisiones, con la
// misma cuenta (liquidate, src/commissions.mjs). La base decide qué se ve (RLS de comision_*): cada comercial lee SOLO su
// esquema y sus liquidaciones, y solo si gerencia tildó «Que la persona vea su propia liquidación»; gerencia y RRHH leen
// todo. Nunca se muestra la de otro a un comercial. Solo lee: aprobar y pagar sigue en Gerencia → Comisiones.
import { useEffect, useMemo, useState } from "react";
import { money } from "./billing-view.mjs";
import { cobradoPct, liquidate, monthLabel, normalizeScheme, paidKeys, recentMonths } from "./commissions.mjs";
import { loadLiquidations, loadSales, loadSchemes } from "./commissions-data.js";

const usd = (value) => money(value, "USD");
const LIQ_STATE = { aprobada: "Aprobada · a pagar", pagada: "Pagada" };

export default function MyCommission({ supabase = null, persona = "", name = "", today }) {
  const months = useMemo(() => recentMonths(today, 6), [today]);
  const [period, setPeriod] = useState(() => months[0]);
  const [base, setBase] = useState({ loading: true, scheme: null, missing: false, liqs: null, error: "" });
  const [sales, setSales] = useState(null);
  const key = String(persona || "").toLowerCase();

  useEffect(() => {
    if (!supabase || !key) return undefined;
    let alive = true;
    setBase({ loading: true, scheme: null, missing: false, liqs: null, error: "" });
    (async () => {
      const [saved, liqs] = await Promise.all([loadSchemes(supabase), loadLiquidations(supabase)]);
      if (!alive) return;
      const row = (saved.rows || []).find((item) => String(item.persona || "").toLowerCase() === key);
      setBase({ loading: false, scheme: row ? normalizeScheme(row) : null, missing: saved.missing, liqs, error: saved.error || "" });
    })();
    return () => { alive = false; };
  }, [supabase, key]);

  const scheme = base.scheme;
  const from = scheme && scheme.desde <= period ? `${scheme.desde}-01` : `${period}-01`;
  useEffect(() => {
    if (!supabase || !scheme || scheme.tipo !== "ventas") return undefined;
    let alive = true;
    setSales(null);
    (async () => {
      try {
        const data = await loadSales(supabase, { from, period });
        if (alive) setSales(data);
      } catch (failure) {
        if (alive) setSales({ error: failure?.message || String(failure), comprobantes: [], items: [] });
      }
    })();
    return () => { alive = false; };
  }, [supabase, scheme, from, period]);

  const result = useMemo(() => {
    if (!scheme || !sales || sales.error) return null;
    const liqs = base.liqs || { liquidaciones: [], lineas: [] };
    return liquidate({ scheme, period, comprobantes: sales.comprobantes, items: sales.items, paid: paidKeys(liqs.lineas, liqs.liquidaciones, scheme.persona, period) });
  }, [scheme, sales, base.liqs, period]);
  const frozen = (base.liqs?.liquidaciones || []).find((liq) => liq.persona === scheme?.persona && liq.periodo === period && liq.estado !== "anulada") || null;

  if (!supabase || !key) return null;
  const who = name ? `de ${name}` : "";
  let body;
  if (base.loading) body = <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /></div>;
  else if (base.missing) body = <p className="muted small">Las comisiones todavía no están activas en la base. Cuando gerencia las active, tu liquidación aparece acá.</p>;
  else if (!scheme) body = <p className="muted small">Tu comisión {who} todavía no está habilitada para verla acá. La define gerencia en Gerencia → Comisiones → Esquemas (casilla «Que la persona vea su propia liquidación»).</p>;
  else if (scheme.tipo !== "ventas") body = <p className="muted small">Tu esquema no es por ventas ({scheme.tipo === "fijo" ? "monto fijo" : "productividad"}): lo liquida gerencia cada mes.</p>;
  else if (!sales) body = <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /></div>;
  else if (sales.error) body = <p className="form-notice">No se pudieron leer las ventas: {sales.error}</p>;
  else if (result) {
    const pct = cobradoPct(result.totals);
    body = (
      <>
        <div className="gerencia-kpi-grid">
          <article className="gerencia-kpi"><span>Facturado del mes</span><strong>{usd(result.totals.facturado)}</strong></article>
          <article className="gerencia-kpi"><span>Cobrado del mes</span><strong>{usd(result.totals.cobradoMes)}</strong>{pct != null ? <div className="gerencia-kpi-sub"><small>{pct} % de lo facturado</small></div> : null}</article>
          <article className={`gerencia-kpi${result.totals.pendienteMes ? " is-bad" : ""}`}><span>Pendiente de cobro</span><strong>{usd(result.totals.pendienteMes)}</strong></article>
          <article className="gerencia-kpi"><span>{frozen ? LIQ_STATE[frozen.estado] || "Liquidación" : "Comisión estimada"}</span><strong>{usd(frozen ? frozen.monto_usd : result.totals.aPagar)}</strong>{frozen ? null : <div className="gerencia-kpi-sub"><small className="muted">sin aprobar todavía</small></div>}</article>
        </div>
        {result.pending.length ? <p className="muted small">{result.pending.length} comprobante(s) esperan cobro: su comisión pasa al mes en que se cobren.{result.totals.stale ? ` ${result.totals.stale} con «saldo sin verificar» (pueden estar cobrados).` : ""}</p> : null}
      </>
    );
  } else body = null;

  return (
    <section className="panel my-commission">
      <div className="panel-head"><div><span className="eyebrow">Solo la tuya · venta neta sin IVA en USD</span><h2>Mi comisión {who}</h2></div></div>
      <div className="billing-filters">
        <select value={period} onChange={(event) => setPeriod(event.target.value)} aria-label="Mes de la comisión">
          {months.map((month) => <option key={month} value={month}>{monthLabel(month)}</option>)}
        </select>
      </div>
      <p className="muted small">La comisión se paga cuando la factura está cobrada; lo pendiente pasa al mes siguiente. Es la misma cuenta que usa gerencia para liquidar.</p>
      {body}
    </section>
  );
}
