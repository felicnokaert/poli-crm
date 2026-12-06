import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, RefreshCw, XCircle } from "lucide-react";
import { KPI_GROUPS, PRIVATE_GROUPS, kpiStatus } from "./metricas.mjs";
import { loadMetricas } from "./metricas-data.js";
import { adminFetch } from "./admin-api.mjs";

// Academia → «Métricas del negocio» (7/12, Felipe: «todos tienen que ser expertos en métricas y en público objetivo»).
// Tablero: por área, tarjetas con el número de hoy, el nombre corto y un estado de color (solo si ya hay un objetivo
// o umbral en metricas.mjs). Lo que no tiene dato va al final en una línea plegable. La explicación de cada métrica
// y el público objetivo se abren al tocar la tarjeta. Los valores salen de la foto diaria del servidor.
const usd = (n) => `US$ ${Math.round(Number(n) || 0).toLocaleString("es-AR")}`;
const GROUP_IDS = Object.keys(KPI_GROUPS);
const STATUS = {
  bien: { label: "Bien", Icon: CheckCircle2 },
  atencion: { label: "Atención", Icon: AlertTriangle },
  mal: { label: "Mal", Icon: XCircle },
};

/** Parte «texto» del valor en número grande + unidad corta ("US$ 1.000 (+5 %…)" → "US$ 1.000"). */
export function splitValue(texto) {
  const head = String(texto || "").split(/ \(| · /)[0].trim();
  const match = head.match(/^((?:US\$ |\$ )?[\d.,]+(?: %)?)\s*(.*)$/);
  if (match) return { big: match[1], unit: match[2].length <= 16 ? match[2] : "", long: false };
  return { big: head.length > 34 ? `${head.slice(0, 33)}…` : head, unit: "", long: true };
}
const isMissing = (value) => !value || (value.valor == null && /^sin dato/.test(value.texto || ""));

function Card({ id, name, big, unit, long, status, open, onToggle, children, missing = false }) {
  const st = status ? STATUS[status] : null;
  return (
    <div className={`mt-card${open ? " is-open" : ""}${st ? ` is-${status}` : ""}`}>
      <button type="button" className="mt-card-btn" aria-expanded={open} aria-controls={`mt-${id}`} onClick={onToggle}>
        <span className="mt-name">{name}</span>
        <span className={`mt-big${long ? " is-long" : ""}${missing ? " is-missing" : ""}`}>{big}{unit ? <small> {unit}</small> : null}</span>
        {st && <span className="mt-state"><st.Icon size={14} aria-hidden="true" /> {st.label}</span>}
        {open ? <ChevronUp size={14} className="mt-chev" aria-hidden="true" /> : <ChevronDown size={14} className="mt-chev" aria-hidden="true" />}
      </button>
      {open && <div className="mt-detail" id={`mt-${id}`}>{children}</div>}
    </div>
  );
}

export function AcademyMetrics({ supabase, isAdmin = false }) {
  const [state, setState] = useState({ status: "loading", metricas: null, publicos: null });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [openId, setOpenId] = useState("");
  const load = useCallback(async () => {
    const result = await loadMetricas(supabase);
    setState({ status: "ready", ...result });
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  async function refresh() {
    setBusy(true); setNote("");
    try {
      const response = await adminFetch({ action: "mesa-chica", op: "metricas" });
      const json = await response.json().catch(() => ({}));
      if (!response.ok || json.ok === false) throw new Error(json.error || `El servidor respondió ${response.status}.`);
      await load();
      setNote("Listo: valores recalculados.");
    } catch (error) { setNote(`No se pudo actualizar: ${error.message}`); }
    setBusy(false);
  }

  const values = state.metricas?.values || {};
  const lines = state.publicos?.lines || [];
  const { areas, missingList, privNames } = useMemo(() => {
    const areaList = []; const miss = []; const privNames = [];
    for (const group of GROUP_IDS) {
      const priv = PRIVATE_GROUPS.has(group);
      const cards = [];
      for (const kpi of KPI_GROUPS[group].kpis) {
        const value = values[group]?.[kpi.id];
        if (priv) continue; // RRHH: valores privados, no hay tarjetas (se ve en RRHH)
        if (isMissing(value)) { miss.push({ kpi, group, reason: String(value?.texto || "sin dato todavía").replace(/^sin dato:?\s*/, "") }); continue; }
        const { big, unit, long } = splitValue(value.texto);
        cards.push({ kpi, group, value, big, unit, long, status: kpiStatus(kpi.id, value), missing: false });
      }
      if (priv) privNames.push(KPI_GROUPS[group].name);
      if (cards.length) areaList.push({ id: group, name: KPI_GROUPS[group].name, cards, priv });
    }
    return { areas: areaList, missingList: miss, privNames };
  }, [values]);
  const toggle = (id) => setOpenId((current) => (current === id ? "" : id));
  const stamp = state.metricas?.at ? `Calculado el ${new Date(state.metricas.at).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}` : state.status === "ready" ? "Todavía no hay valores calculados" : "";

  return (
    <div className="content-stack mt-board">
      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Métricas del negocio</span>
            <h2>Cómo venimos hoy</h2>
            {stamp && <p className="muted small">{stamp}. Tocá una tarjeta para ver qué es y qué hacer si baja.</p>}
          </div>
          {isAdmin && <button type="button" className="secondary" onClick={refresh} disabled={busy}><RefreshCw size={15} /> {busy ? "Calculando…" : "Actualizar valores"}</button>}
        </div>
        {note && <p className="muted small" role="status">{note}</p>}
        {areas.map((area) => (
          <div className="mt-area" key={area.id}>
            <h3 className="mt-area-title">{area.name}</h3>
            <div className="mt-grid">
              {area.cards.map((card) => {
                const id = `${card.group}-${card.kpi.id}`;
                const open = openId === id;
                return (
                  <Card key={id} id={id} name={card.kpi.nombre} big={card.big} unit={card.unit} long={card.long} status={card.status} open={open} onToggle={() => toggle(id)}>
                    <KpiDetail kpi={card.kpi} value={card.value} />
                  </Card>
                );
              })}
            </div>
          </div>
        ))}
        {privNames.length > 0 && <p className="muted small">Los valores de {privNames.join(", ")} son privados: se ven en RRHH.</p>}
        {state.status === "ready" && !areas.length && <p className="muted">Todavía no hay valores calculados.</p>}
        {missingList.length > 0 && (
          <details className="mt-missing">
            <summary>{missingList.length} {missingList.length === 1 ? "métrica sin dato todavía" : "métricas sin dato todavía"}: ver cuáles</summary>
            <ul>
              {missingList.map(({ kpi, group, reason }) => (
                <li key={`${group}-${kpi.id}`}><strong>{kpi.nombre}</strong> <span className="muted">({KPI_GROUPS[group].name})</span>{reason ? <> · {reason}</> : null}<br /><span className="muted">Dónde se ve: {kpi.donde}</span></li>
              ))}
            </ul>
          </details>
        )}
      </section>
      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Público objetivo</span>
            <h2>Quién nos compra en cada línea</h2>
            <p className="muted small">Ventas directas de 12 meses, Mercado Libre y rubros de Prospección.</p>
          </div>
        </div>
        {!lines.length && <p className="muted">{state.status === "loading" ? "Cargando…" : "Todavía no se calculó."}</p>}
        <div className="mt-grid">
          {lines.map((line) => {
            const id = `linea-${line.id}`;
            return (
              <Card key={id} id={id} name={line.name} big={String(line.clientes || 0)} unit="clientes" long={false} status={null} open={openId === id} onToggle={() => toggle(id)}>
                <ul>
                  {line.clientes > 0 && <li><strong>12 meses:</strong> {usd(line.usd12m)}</li>}
                  {line.clientes > 0 && <li><strong>Ticket y frecuencia:</strong> {usd(line.ticket)} por compra · {line.frecuencia} compras por año{line.concentracion10 != null ? ` · el 10 % que más compra hace el ${line.concentracion10} %` : ""}</li>}
                  {line.zonas?.length > 0 && <li><strong>Zonas:</strong> {line.zonas.map((z) => `${z.name} (${z.n})`).join(", ")}</li>}
                  {line.tamanos?.length > 0 && <li><strong>Tamaño:</strong> {line.tamanos.map((s) => `${s.name} ${s.n}`).join(" · ")}</li>}
                  {line.empresas?.length > 0 && <li><strong>Factura:</strong> {line.empresas.map((e) => e.name).join(", ")}</li>}
                  {line.ml?.publicaciones > 0 && <li><strong>Mercado Libre:</strong> {line.ml.publicaciones} publicaciones · {line.ml.preguntas90} preguntas en 90 días{line.ml.temas?.length ? ` (${line.ml.temas.map((t) => t.name).join(", ")})` : ""}</li>}
                  {line.rubros?.length > 0 && <li><strong>Rubros a buscar:</strong> {line.rubros.join(", ")}</li>}
                  {line.overlap && <li className="muted">{line.overlap}</li>}
                </ul>
              </Card>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function KpiDetail({ kpi, value }) {
  return (
    <ul>
      {value?.texto && <li><strong>Hoy:</strong> {value.texto}{value.periodo ? ` · ${value.periodo}` : ""}{value.fuente ? ` · ${value.fuente}` : ""}</li>}
      <li><strong>Qué es:</strong> {kpi.que}</li>
      <li><strong>Cómo se calcula:</strong> {kpi.calculo}</li>
      <li><strong>Dónde verla:</strong> {kpi.donde}</li>
      <li><strong>Si baja:</strong> {kpi.siBaja}</li>
    </ul>
  );
}
