import { useEffect, useMemo, useState } from "react";
import { AccountTag } from "./MlAccountTag.jsx";

// 1/12 (Felipe: «ya tenemos la API de Publicidad»): campañas leídas de la API de Product Ads (lib/ml-ads.mjs, cada mañana
// 08:30 y con «Actualizar inversión»). Por campaña: inversión, ventas por publicidad, ACOS, ROAS y, si ML lo da, el objetivo.
const pesos = (value) => (typeof value === "number" ? value.toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }) : "—");
const pct = (value) => (typeof value === "number" ? `${(value * 100).toLocaleString("es-AR", { maximumFractionDigits: 1 })} %` : "—");
const roas = (cost, revenue) => (cost > 0 && revenue > 0 ? `${(revenue / cost).toLocaleString("es-AR", { maximumFractionDigits: 1 })}x` : "—");
const when = (iso) => (iso ? new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");

// ACOS contra el objetivo de la campaña (ML lo da en %; menor es mejor). Sin objetivo: sin comparación.
export function acosVerdict(campaign) {
  if (campaign.acos == null) return campaign.cost > 0 ? ["Gasta sin ventas", "bad"] : ["Sin datos", ""];
  const target = campaign.acosTarget == null ? null : campaign.acosTarget > 1 ? campaign.acosTarget / 100 : campaign.acosTarget;
  if (!target) return ["Sin objetivo", ""];
  const ratio = campaign.acos / target;
  return ratio <= 1 ? ["Dentro del objetivo", "ok"] : ratio <= 1.15 ? ["Cerca del objetivo", "warn"] : ["Por encima del objetivo", "bad"];
}

// 07/12 (revisión): dentro del tablero de Mercado Libre la cuenta ya se elige arriba (chips en la compu, desplegable en el
// celular): con `seller` definido se usa esa y no se muestra un segundo «Cuenta». Sin `seller`, el desplegable propio de siempre.
export function MlAdsLive({ supabase, accounts = [], seller = undefined }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let alive = true;
    if (!supabase) { setRows([]); return undefined; }
    (async () => {
      try {
        const { data } = await supabase.from("crm_system_status").select("key,detail,last_run_at").like("key", "ml-ads:%");
        if (alive) setRows(data || []);
      } catch { if (alive) setRows([]); }
    })();
    return () => { alive = false; };
  }, [supabase]);
  const byAccount = useMemo(() => (rows || []).map((row) => row.detail).filter((detail) => detail && Array.isArray(detail.campaigns)).sort((a, b) => (b.spend || 0) - (a.spend || 0)), [rows]);
  const [pick, setPick] = useState("");
  if (rows === null) return <p className="muted" role="status">Leyendo campañas…</p>;
  if (!byAccount.length) return <p className="muted">Todavía no hay campañas leídas de la API. Tocá «Actualizar inversión (TACoS)».</p>;
  const boardControls = seller !== undefined;
  const chosen = boardControls ? String(seller ?? "") : pick;
  const shown = chosen ? byAccount.filter((detail) => String(detail.sellerId) === chosen) : byAccount;
  const total = shown.reduce((sum, detail) => ({ spend: sum.spend + (detail.spend || 0), revenue: sum.revenue + (detail.adsRevenue || 0) }), { spend: 0, revenue: 0 });
  const last = byAccount.map((detail) => detail.fetchedAt).filter(Boolean).sort().at(-1);
  return (
    <div className="ml-ads-live">
      <p className="muted small">Leído de Mercado Libre el {when(last)} · últimos 30 días{byAccount[0]?.from ? ` (${byAccount[0].from} a ${byAccount[0].to})` : ""}. Solo lee: no cambia presupuestos ni pausa campañas.</p>
      {boardControls ? null : <label className="ml-accounts-select ml-ads-account">Cuenta
        <select value={pick} onChange={(event) => setPick(event.target.value)}>
          <option value="">Todas las cuentas</option>
          {byAccount.map((detail) => <option key={detail.sellerId} value={detail.sellerId}>{detail.nickname}</option>)}
        </select>
      </label>}
      <div className="ml-metrics">
        {[["Inversión 30 días", pesos(total.spend)], ["Ventas por publicidad", pesos(total.revenue)], ["ACOS", total.revenue > 0 ? pct(total.spend / total.revenue) : "—"], ["ROAS", roas(total.spend, total.revenue)]].map(([label, value]) => <div key={label} className="ml-metric"><span>{label}</span><strong>{value}</strong></div>)}
      </div>
      {shown.map((detail) => (
        <div key={detail.sellerId} className="ml-ads-account-block">
          <h3><AccountTag name={detail.nickname} /> <span className="muted small">{detail.count} campañas · invertido {pesos(detail.spend)}</span></h3>
          <div className="table-scroll"><table className="sales-history-table ml-board-table">
            <thead><tr><th>Campaña</th><th>Estado</th><th>Inversión</th><th>Ventas</th><th>ACOS</th><th>ROAS</th><th>Objetivo ACOS</th><th>Contra el objetivo</th></tr></thead>
            <tbody>{detail.campaigns.map((campaign) => {
              const [text, tone] = acosVerdict(campaign);
              return (
                <tr key={campaign.id || campaign.name}>
                  <td><strong>{campaign.name}</strong></td>
                  <td data-label="Estado">{campaign.status === "active" ? "Activa" : campaign.status === "paused" ? "Pausada" : campaign.status || "—"}</td>
                  <td data-label="Inversión">{pesos(campaign.cost)}</td>
                  <td data-label="Ventas">{pesos(campaign.revenue)}</td>
                  <td data-label="ACOS">{pct(campaign.acos)}</td>
                  <td data-label="ROAS">{roas(campaign.cost, campaign.revenue)}</td>
                  <td data-label="Objetivo">{campaign.acosTarget == null ? "—" : `${campaign.acosTarget > 1 ? campaign.acosTarget : campaign.acosTarget * 100} %`}</td>
                  <td>{text ? <em className={`badge ${tone}`}>{text}</em> : "—"}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        </div>
      ))}
    </div>
  );
}
