// 12/12 (Felipe: «que cada pantalla traiga todo en menos de 1 o 2 segundos»): cuánto tarda de verdad cada pantalla
// para el equipo, medido en el navegador de cada persona (src/speed-monitor.mjs → tabla app_velocidad).
import { useEffect, useMemo, useState } from "react";
import { NAV_GROUPS } from "./AppSidebar.jsx";
import { META_MS, resumenVelocidad, segundos } from "./app-speed.mjs";

const MODULOS = NAV_GROUPS.flatMap(([, items]) => items.map(([id, label]) => ({ id, label })));
const DIAS = [1, 7, 30];

export default function AppSpeed({ supabase, users = [], abiertoDeEntrada = false }) {
  const [dias, setDias] = useState(7);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [abierto, setAbierto] = useState(abiertoDeEntrada);
  useEffect(() => {
    if (!abierto || !supabase?.from) return;
    let vivo = true;
    setRows(null);
    const desde = new Date(Date.now() - (dias - 1) * 86400000 - 3 * 3600000).toISOString().slice(0, 10);
    (async () => {
      try {
        const { data, error: e } = await supabase.from("app_velocidad").select("email,dia,pantalla,veces,suma_ms,max_ms,lentas,pedido_lento").gte("dia", desde).limit(5000);
        if (!vivo) return;
        setError(e ? "Todavía no se puede leer: falta activar el medidor en la base." : "");
        setRows(data || []);
      } catch {
        if (vivo) { setError("No se pudo leer la velocidad."); setRows([]); }
      }
    })();
    return () => { vivo = false; };
  }, [abierto, dias, supabase]);
  const nombres = useMemo(() => Object.fromEntries((users || []).map((u) => [String(u.email || "").toLowerCase(), u.name || ""]).filter(([, n]) => n)), [users]);
  const r = useMemo(() => (rows ? resumenVelocidad(rows, MODULOS, { nombres }) : null), [rows, nombres]);
  return (
    <details className="app-usage app-speed" open={abiertoDeEntrada || undefined} onToggle={(e) => setAbierto(e.currentTarget.open)}>
      <summary><strong>Velocidad de la app</strong> <span className="muted small">cuánto tarda cada pantalla para el equipo (meta: 2 segundos)</span></summary>
      <div className="app-usage-body">
        <div className="segmented app-speed-dias" role="tablist" aria-label="Período">
          {DIAS.map((d) => <button key={d} type="button" role="tab" aria-selected={dias === d} className={dias === d ? "selected" : ""} onClick={() => setDias(d)}>{d === 1 ? "Hoy" : `${d} días`}</button>)}
        </div>
        {error && <p className="form-notice small">{error}</p>}
        {!r ? <p className="muted small">Cargando…</p> : !r.veces ? <p className="muted small">Todavía no hay mediciones en este período.</p> : (
          <>
            <p className="small"><strong>{r.pctRapidas} %</strong> de las veces la pantalla terminó de cargar en 2 segundos o menos ({r.veces} aperturas medidas).</p>
            {r.lentas.length > 0 && <p className="small"><strong>Pasan de 2 s en promedio:</strong> {r.lentas.map((p) => `${p.label} (${segundos(p.promedio)})`).join(" · ")}</p>}
            <div className="table-scroll">
              <table className="app-speed-table">
                <thead><tr><th scope="col">Pantalla</th><th scope="col">Promedio</th><th scope="col">La peor vez</th><th scope="col">Más de 2 s</th><th scope="col">Veces</th></tr></thead>
                <tbody>
                  {r.pantallas.map((p) => (
                    <tr key={p.id} className={p.promedio > META_MS ? "is-slow" : ""}>
                      <td data-label="Pantalla">{p.label}</td>
                      <td data-label="Promedio"><strong>{segundos(p.promedio)}</strong></td>
                      <td data-label="La peor vez" title={p.pedido ? `Lo más lento: ${p.pedido}` : undefined}>{segundos(p.max)}{p.maxDe ? <span className="muted small"> · {p.maxDe}</span> : null}</td>
                      <td data-label="Más de 2 s">{p.pctLentas} %</td>
                      <td data-label="Veces">{p.veces}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small">Se mide en el navegador de cada persona, desde que abre la pantalla hasta que llegan todos sus datos (incluye su conexión a internet). «Guardar cambios» es cuánto tarda en guardarse lo que se edita.</p>
          </>
        )}
      </div>
    </details>
  );
}
