// 9/12 (Felipe): Equipo y cuentas → «Uso de la app»: qué módulo usa cada persona en los últimos 30 días y qué módulos
// nadie abrió (candidatos a esconder). Se llena solo desde el 9/12 (antes la app no lo guardaba).
import { useEffect, useMemo, useState } from "react";
import { NAV_GROUPS } from "./AppSidebar.jsx";
import { resumenUso } from "./app-usage.mjs";

const MODULOS = NAV_GROUPS.flatMap(([, items]) => items.map(([id, label]) => ({ id, label })));
const fecha = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "");

export default function AppUsage({ supabase, users = [], abiertoDeEntrada = false }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [abierto, setAbierto] = useState(abiertoDeEntrada);
  useEffect(() => {
    if (!abierto || rows || !supabase?.from) return;
    const desde = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    supabase.from("app_uso").select("email,dia,modulo,veces").gte("dia", desde).limit(5000)
      .then(({ data, error: e }) => { if (e) setError("No se pudo leer el uso de la app."); setRows(data || []); });
  }, [abierto, rows, supabase]);
  const nombres = useMemo(() => Object.fromEntries((users || []).map((u) => [String(u.email || "").toLowerCase(), u.name || ""]).filter(([, n]) => n)), [users]);
  const r = useMemo(() => (rows ? resumenUso(rows, MODULOS, { nombres }) : null), [rows, nombres]);
  return (
    <details className="app-usage" open={abiertoDeEntrada || undefined} onToggle={(e) => setAbierto(e.currentTarget.open)}>
      <summary><strong>Uso de la app (últimos 30 días)</strong> <span className="muted small">qué abre cada persona y qué nadie usa</span></summary>
      {error && <p className="form-notice small">{error}</p>}
      {!r ? <p className="muted small">Cargando…</p> : (
        <div className="app-usage-body">
          <p className="muted small">Se registra desde el 9/12: una marca por persona, pantalla y día. Hasta que pasen unas semanas los números son chicos.</p>
          <p className="muted small">Para qué sirve: ver quién usa la app de verdad (para acompañar a quien no entra), qué pantallas nadie abre (para sacarlas del menú y simplificar) y a qué pantalla apuntar la capacitación de cada uno.</p>
          {r.masUsados.length > 0 && <p className="small"><strong>Lo más usado:</strong> {r.masUsados.map((m) => `${m.label} (${m.personas})`).join(" · ")}</p>}
          {r.sinUso.length > 0 && <p className="small"><strong>Nadie lo abrió:</strong> {r.sinUso.join(", ")}.</p>}
          {r.personas.length ? (
            <ul className="app-usage-list">
              {r.personas.map((p) => (
                <li key={p.email}>
                  <strong>{p.nombre}</strong> <span className="muted small">· {p.diasActivo} día{p.diasActivo === 1 ? "" : "s"} · último {fecha(p.ultima)}</span>
                  <span className="small">{p.modulos.slice(0, 8).map((m) => `${m.label} ${m.dias}`).join(" · ")}</span>
                </li>
              ))}
            </ul>
          ) : <p className="muted small">Todavía no hay registros.</p>}
        </div>
      )}
    </details>
  );
}
