import { useEffect, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { bcraDebt, bcraHeadline, bcraPeriod, bcraTone, cuitDigits, isCuit11 } from "./bcra-view.mjs";

// «Estado crediticio» en la ficha del cliente (3/12, Felipe): Central de Deudores del BCRA por CUIT. Lee la caché
// (bcra_deudores, 7 días) y, si no hay o se pide, consulta por el servidor (action 'bcra'). Solo informa.
export function BcraStatus({ cuit, supabase }) {
  const digits = cuitDigits(cuit);
  const [row, setRow] = useState(null);
  const [state, setState] = useState({ loading: false, error: "" });
  useEffect(() => {
    let alive = true;
    setRow(null);
    if (!supabase?.from || !isCuit11(digits)) return undefined;
    (async () => {
      try {
        const { data, error } = await supabase.from("bcra_deudores").select("*").eq("cuit", digits).maybeSingle();
        if (alive && !error) setRow(data || null);
      } catch { /* sin tabla todavía */ }
    })();
    return () => { alive = false; };
  }, [supabase, digits]);
  if (!isCuit11(digits)) return null;

  async function consult(force = false) {
    setState({ loading: true, error: "" });
    try {
      const response = await adminFetch({ action: "bcra", op: "consulta", cuit: digits, force });
      const body = await response.json().catch(() => ({}));
      if (body.row) setRow(body.row);
      setState({ loading: false, error: response.ok ? body.error || "" : body.error || `No se pudo (HTTP ${response.status}).` });
    } catch (failure) {
      setState({ loading: false, error: failure?.message || "No se pudo consultar." });
    }
  }

  const tone = bcraTone(row);
  const debt = bcraDebt(row);
  return (
    <section className={`bcra-status tone-${tone}`} aria-label="Estado crediticio según el BCRA">
      <div className="bcra-head">
        <span className="bcra-light" aria-hidden="true" />
        <div>
          <span className="eyebrow">Estado crediticio · BCRA</span>
          <strong>{bcraHeadline(row)}</strong>
        </div>
        <button type="button" className="secondary" disabled={state.loading} onClick={() => consult(Boolean(row))}>
          {state.loading ? "Consultando…" : row ? "Volver a consultar" : "Consultar"}
        </button>
      </div>
      {row && row.estado !== "error" ? (
        <ul className="bcra-facts">
          <li><small>Deuda total</small>{debt || "$ 0"}</li>
          <li><small>Bancos / entidades</small>{row.entidades ?? 0}</li>
          <li><small>Cheques rechazados</small>{row.cheques_rechazados ?? "—"}{row.cheques_sin_pagar ? ` (${row.cheques_sin_pagar} sin pagar)` : ""}</li>
          <li><small>Informe</small>{bcraPeriod(row.periodo) || "—"} · consultado {new Date(row.consultado_at).toLocaleDateString("es-AR")}</li>
        </ul>
      ) : null}
      {row?.estado === "error" && row.error ? <p className="muted small">{row.error}</p> : null}
      {state.error ? <p className="form-error small" role="alert">{state.error}</p> : null}
      <p className="muted small">Situación 1 = normal; 2 = seguimiento; 3 a 5 = problemas hasta irrecuperable. Es lo que informan bancos y financieras, no lo que nos debe a nosotros.</p>
    </section>
  );
}
