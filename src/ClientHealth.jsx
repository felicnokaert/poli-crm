// Salud del cliente (05/12): el semáforo con su puntaje, el porqué y qué hacer. La lógica está en src/client-health.mjs.
import { HeartPulse } from "lucide-react";
import { HEALTH_TONES } from "./client-health.mjs";

const ACTION_LABEL = { cobrar: "Cobrar", llamar: "Llamar", ofrecer: "Ofrecer" };

/** Chip chico para listas: punto de color + puntaje. Sin datos no muestra nada. */
export function HealthChip({ health, compact = false }) {
  if (!health) return null;
  const why = health.reasons.filter((reason) => reason.points < 0).map((reason) => reason.text).join(" · ") || "Sin señales en contra.";
  return (
    <small className={`health-chip tone-${health.tone}`} title={`Salud del cliente ${health.score}/100 · ${health.label}. ${why}`}>
      <i aria-hidden="true" />{compact ? health.score : `${health.score} · ${health.label}`}{health.risk && !compact ? " · baja" : ""}
    </small>
  );
}

/** Tarjeta de arriba de la ficha: semáforo, por qué y qué hacer. status/index vienen de useClientHealth (App.jsx). */
export function ClientHealthCard({ client, status = "off", index = null }) {
  if (!client || !index || status === "off" || status === "error") return null;
  if (status === "loading") return <section className="client-health is-loading" aria-label="Salud del cliente"><span><HeartPulse size={16} aria-hidden="true" /> Calculando la salud del cliente…</span></section>;
  const health = index.get(client.id);
  if (!health) {
    return (
      <section className="client-health tone-sin" aria-label="Salud del cliente">
        <span><HeartPulse size={16} aria-hidden="true" /> <strong>Salud del cliente: sin datos</strong></span>
        <small className="muted">No hay compras ni deuda de este cliente en Contabilium (o no coincide el nombre ni el CUIT).</small>
      </section>
    );
  }
  const against = health.reasons.filter((reason) => reason.points < 0);
  const inFavor = health.reasons.filter((reason) => reason.points >= 0);
  return (
    <section className={`client-health tone-${health.tone}`} aria-label="Salud del cliente">
      <div className="client-health-head">
        <span className="client-health-score" aria-label={`Puntaje ${health.score} de 100`}><strong>{health.score}</strong><small>/100</small></span>
        <div>
          <strong>Salud del cliente · {HEALTH_TONES[health.tone]}</strong>
          <small className="muted">{health.risk ? "Cliente que importa y está bajando. " : ""}{health.lineName ? `Línea: ${health.lineName}.` : ""}</small>
        </div>
      </div>
      <div className="client-health-cols">
        <div>
          <span className="eyebrow">Por qué</span>
          <ul>
            {against.map((reason) => <li key={reason.text}><b className="neg">{reason.points}</b> {reason.text}</li>)}
            {inFavor.map((reason) => <li key={reason.text}><b className="pos">✓</b> {reason.text}</li>)}
            {!health.reasons.length ? <li>Sin señales en contra.</li> : null}
          </ul>
        </div>
        <div>
          <span className="eyebrow">Qué hacer</span>
          <ul>
            {health.actions.map((action) => <li key={action.kind}><b className={`act act-${action.kind}`}>{ACTION_LABEL[action.kind]}</b> {action.text}</li>)}
          </ul>
        </div>
      </div>
      <small className="muted">Sale de Contabilium (ventas, saldos y cobros), sin inventar: si falta un dato, ese punto no cuenta.</small>
    </section>
  );
}
