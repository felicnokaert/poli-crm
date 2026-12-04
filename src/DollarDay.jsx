import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { arToday } from "./ar-date.mjs";
import { DOLLAR_FIRST_DAY, describeDollarDay, dollarDayUrl } from "./local-info.mjs";

// Dólar de cualquier día (4/12, Felipe): se abre al tocar la píldora «Dólar BNA». Un calendario chico (el del
// dispositivo) y el dólar BNA billete vendedor de esa fecha, leído del historial guardado. Si no hay dato, lo dice.
export function DollarDay({ fetcher, onClose }) {
  const today = arToday();
  const [fecha, setFecha] = useState(today);
  const [state, setState] = useState({ loading: true, result: null });
  const box = useRef(null);
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;

  useEffect(() => {
    let alive = true;
    setState({ loading: true, result: null });
    (async () => {
      try {
        const response = await fetchRef.current(dollarDayUrl(fecha));
        const json = await response.json();
        if (alive) setState({ loading: false, result: describeDollarDay(response.ok === false && !json?.error ? { error: `Error ${response.status}` } : json, fecha) });
      } catch {
        if (alive) setState({ loading: false, result: describeDollarDay({ error: "No se pudo consultar. Probá de nuevo en un rato." }, fecha) });
      }
    })();
    return () => { alive = false; };
  }, [fecha]);

  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onClose = () => closeRef.current();
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    const onDown = (event) => { if (box.current && !box.current.contains(event.target) && !event.target.closest?.(".local-dollar")) onClose(); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown); };
  }, []);

  const result = state.result;
  return createPortal(
    <div className="dollar-day" role="dialog" aria-modal="false" aria-label="Dólar de un día" ref={box}>
      <div className="dollar-day-head">
        <strong>Dólar BNA de un día</strong>
        <button type="button" className="link-button" aria-label="Cerrar" onClick={onClose}><X size={16} /></button>
      </div>
      <label className="dollar-day-field">
        <span>Fecha</span>
        <input type="date" value={fecha} min={DOLLAR_FIRST_DAY} max={today} onChange={(event) => event.target.value && setFecha(event.target.value)} />
      </label>
      <div className="dollar-day-result" aria-live="polite">
        {state.loading ? <p className="muted small">Buscando…</p> : result ? (
          <>
            <p className={result.ok ? "dollar-day-rate" : "dollar-day-missing"}>{result.title}</p>
            {result.note ? <p className="muted small">{result.note}</p> : null}
          </>
        ) : null}
      </div>
      <p className="muted small dollar-day-foot">Banco Nación, billete vendedor. Historial guardado por Cobros desde el {DOLLAR_FIRST_DAY.split("-").reverse().join("/")}.</p>
    </div>,
    document.body,
  );
}
