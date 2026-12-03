// 03/12 (Yuliani, por audio; Felipe): tablero de reposición de Full, como Mercado Libre → Publicaciones → Full / Gestión
// de envíos. Por publicación en Full: stock, cuánto vende por semana, en cuántas semanas se acaba, cuánto mandar ahora y
// cada cuántas semanas, y alertas (sin stock, se acaba, vende menos, mucho stock, sin ventas hace X días).
// Lo ven Mercado Libre → Publicaciones → Full (Yuliani, administradores) y Stock → Full. Solo lee. Lógica: fullPlan.
import { useMemo, useState } from "react";
import { Download, ExternalLink, Search } from "lucide-react";
import { FULL_REGLAS, fullPlan, semanasTexto } from "./ml-full.mjs";

const REGLAS_KEY = "poliplast-full-reglas";
const n = (v) => (v == null ? "—" : Number(v).toLocaleString("es-AR"));
const dec = (v) => (v == null ? "—" : String(v).replace(".", ","));
const ALERTA = {
  "sin-stock": ["Sin stock", "danger"],
  "se-acaba": ["Se acaba", "warn"],
  "bajo-min": ["Bajo el mínimo", "warn"],
  "vende-menos": ["Vende menos", "warn"],
  mucho: ["Mucho stock", "info"],
  "sin-ventas": ["Sin ventas", ""],
};
const leerReglas = () => { try { return { ...FULL_REGLAS, ...JSON.parse(localStorage.getItem(REGLAS_KEY) || "{}") }; } catch { return { ...FULL_REGLAS }; } };

function descargar(filas) {
  const head = ["SKU", "Publicación", "Cuenta", "En Full", "Vende por semana", "Reponer ahora", "Cada (semanas)", "Unidades por envío"];
  const linea = (f) => [f.sku, f.title, f.account, f.stock, dec(f.porSemana), f.reponer, f.cada, f.porEnvio].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";");
  const blob = new Blob([`﻿${[head.join(";"), ...filas.map(linea)].join("\n")}`], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `reponer-full-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function FullTablero({ items = [], economics = [], nickname = {}, seller = "", minimos = {}, history = [] }) {
  const [reglas, setReglas] = useState(leerReglas);
  const [filtro, setFiltro] = useState("todas");
  const [texto, setTexto] = useState("");
  const [todos, setTodos] = useState(false);
  const plan = useMemo(() => fullPlan({ items, economics, nickname, seller, minimos, history, reglas }), [items, economics, nickname, seller, minimos, history, reglas]);
  const cambiar = (k, v) => setReglas((r) => { const next = { ...r, [k]: Math.max(1, Number(v) || FULL_REGLAS[k]) }; try { localStorage.setItem(REGLAS_KEY, JSON.stringify(next)); } catch { /* sin almacenamiento */ } return next; });
  const r = plan.resumen;
  const chips = [
    ["todas", `Todas (${r.total})`],
    ["reponer", `Reponer ahora (${r.reponer})`],
    ["vende-menos", `Vende menos (${r.venderMenos})`],
    ["mucho", `Mucho stock (${r.mucho})`],
    ["sin-ventas", `Sin ventas ${reglas.sinVentas}+ días (${r.sinVentas})`],
  ];
  const filas = useMemo(() => {
    const p = texto.trim().toLowerCase();
    return plan.filas.filter((f) => (filtro === "todas" || (filtro === "reponer" ? f.reponer > 0 : f.alertas.includes(filtro))) && (!p || `${f.sku} ${f.title} ${f.account}`.toLowerCase().includes(p)));
  }, [plan, filtro, texto]);
  const visibles = todos ? filas : filas.slice(0, 30);
  const paraReponer = plan.filas.filter((f) => f.reponer > 0);
  return (
    <section className="panel full-tablero">
      <div className="panel-head">
        <div>
          <h2>Reposición de Full</h2>
          <p className="muted small">Al ritmo de venta de los últimos 30 días. Se repone cuando queda para {reglas.punto} semanas y cada envío cubre {reglas.envio} semanas.</p>
        </div>
        {paraReponer.length ? <button type="button" className="secondary" onClick={() => descargar(paraReponer)}><Download size={15} aria-hidden="true" /> Lista para mandar</button> : null}
      </div>
      <div className="full-kpis">
        <div className={r.reponer ? "alerta" : ""}><strong>{n(r.reponer)}</strong><span>para reponer · {n(r.unidadesReponer)} u.</span></div>
        <div className={r.sinStock ? "alerta" : ""}><strong>{n(r.sinStock)}</strong><span>sin stock y venden</span></div>
        <div><strong>{n(r.venderMenos)}</strong><span>venden menos que lo habitual</span></div>
        <div><strong>{n(r.mucho)}</strong><span>con mucho stock (más de {reglas.mucho} sem.)</span></div>
        <div><strong>{n(r.sinVentas)}</strong><span>sin ventas hace {reglas.sinVentas}+ días</span></div>
      </div>
      <div className="tm-filtro" role="group" aria-label="Filtrar">
        {chips.map(([id, label]) => <button key={id} type="button" className={filtro === id ? "selected" : ""} aria-pressed={filtro === id} onClick={() => { setFiltro(id); setTodos(false); }}>{label}</button>)}
      </div>
      <div className="tm-herramientas">
        <label className="tm-buscar"><Search size={16} aria-hidden="true" /><input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar SKU, producto o cuenta" aria-label="Buscar SKU, producto o cuenta" /></label>
      </div>
      {!filas.length ? <p className="muted">No hay publicaciones en Full con ese filtro.</p> : (
        <table className="stock-full-tabla full-plan-tabla">
          <thead><tr><th>Publicación</th><th>En Full</th><th>Vende por semana</th><th>Se acaba en</th><th>Reponer ahora</th><th>Plan</th><th>Alertas</th></tr></thead>
          <tbody>
            {visibles.map((f) => (
              <tr key={f.id} className={f.alertas.includes("sin-stock") ? "fila-alta" : f.reponer > 0 ? "fila-media" : ""}>
                <td data-label="Publicación">
                  {f.permalink ? <a href={f.permalink} target="_blank" rel="noreferrer">{f.title.slice(0, 60)} <ExternalLink size={11} aria-hidden="true" /></a> : f.title.slice(0, 60)}
                  <small className="muted full-plan-sub">{f.sku || "sin SKU"} · {f.account}{f.status !== "active" ? " · pausada" : ""}</small>
                </td>
                <td data-label="En Full">{n(f.stock)}{f.minimo ? <small className="muted"> (mín. {n(f.minimo)})</small> : null}</td>
                <td data-label="Vende por semana">{f.porSemana ? dec(f.porSemana) : "0"}{f.v7 != null ? <small className="muted"> · últ. 7 días {n(f.v7)}</small> : null}</td>
                <td data-label="Se acaba en">{semanasTexto(f)}</td>
                <td data-label="Reponer ahora">{f.reponer > 0 ? <strong>{n(f.reponer)} u.</strong> : f.enSemanas != null ? <span className="muted">en ~{dec(f.enSemanas)} sem.</span> : "—"}</td>
                <td data-label="Plan">{f.porEnvio ? `cada ${f.cada} sem. · ~${n(f.porEnvio)} u.` : "—"}</td>
                <td data-label="Alertas">{f.alertas.length ? f.alertas.map((a) => <span key={a} className={`stock-full-estado ${ALERTA[a][1]}`}>{a === "sin-ventas" ? `Sin ventas ${f.diasSin}${f.diasSinDesdeRegistro ? "+" : ""} días` : ALERTA[a][0]}</span>) : <span className="muted">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {filas.length > 30 ? <button type="button" className="ghost" onClick={() => setTodos(!todos)}>{todos ? "Ver menos" : `Ver todas (${filas.length})`}</button> : null}
      <details className="full-reglas">
        <summary>Cómo calcula y ajustes</summary>
        <p className="muted small">Vende por semana = vendidas en 30 días ÷ 30 × 7. Se acaba en = stock en Full ÷ venta por semana. Reponer ahora = lo que falta para cubrir {reglas.punto} + {reglas.envio} semanas (o el mínimo del SKU, si es mayor). «Vende menos» = la última semana vendió menos de la mitad de lo habitual. {plan.conHistoria ? "" : "«Vende menos» y «sin ventas hace más de 30 días» se completan con la foto diaria que se guarda desde el 03/12."} Se guarda en este navegador.</p>
        <div className="full-reglas-campos">
          <label>Reponer cuando quede para (semanas) <input type="number" min="1" max="12" value={reglas.punto} onChange={(e) => cambiar("punto", e.target.value)} /></label>
          <label>Cada envío cubre (semanas) <input type="number" min="1" max="12" value={reglas.envio} onChange={(e) => cambiar("envio", e.target.value)} /></label>
          <label>Mucho stock: más de (semanas) <input type="number" min="4" max="52" value={reglas.mucho} onChange={(e) => cambiar("mucho", e.target.value)} /></label>
          <label>Sin ventas hace (días)
            <select value={reglas.sinVentas} onChange={(e) => cambiar("sinVentas", e.target.value)}>{[30, 60, 90].map((d) => <option key={d} value={d}>{d}</option>)}</select>
          </label>
        </div>
      </details>
    </section>
  );
}
