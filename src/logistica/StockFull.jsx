// 02/12 (Felipe): Stock → «FULL»: stock en Full de Mercado Libre por SKU (stock en Full, ventas 30 días, días de cobertura,
// por cuenta). Solo lee. Lógica en stock-full.mjs. Si la base todavía no guarda qué publicaciones van por Full
// (ml_items.logistic_type), lo dice en vez de mostrar una lista vacía o en cero.
import { useEffect, useMemo, useState } from "react";
import { readPages } from "../read-pages.mjs";
import { DIAS_ALERTA, filasFull } from "./stock-full.mjs";
import { fullToRestock } from "../ml-full.mjs";

const n = (v) => Number(v || 0).toLocaleString("es-AR");
const ESTADO = { "sin-stock": ["Sin stock en Full", "danger"], poco: [`Menos de ${DIAS_ALERTA} días`, "warn"], ok: ["Bien", ""], "sin-ventas": ["Sin ventas 30 días", ""], "bajo-min": ["Bajo el mínimo", "warn"] };

async function cargar(supabase) {
  const names = await supabase.rpc("ml_account_names").then(({ data }) => data || []).catch(() => []);
  const cuentas = Object.fromEntries(names.map((r) => [String(r.seller_id), r.nickname]));
  let items = [];
  let falta = "";
  try {
    items = await readPages(() => supabase.from("ml_items").select("id,seller_id,sku,title,status,available_quantity,logistic_type").neq("status", "closed").order("id"));
  } catch (e) {
    if (/logistic_type/i.test(String(e?.message || e))) falta = "columna"; else throw e;
  }
  const economics = falta ? [] : await readPages(() => supabase.from("ml_item_economics").select("id,units_30d").order("id")).catch(() => []);
  // 03/12: mínimo en Full por SKU (si la columna todavía no existe, queda vacío y solo avisa por días).
  let minimos = {};
  let sinColumna = false;
  try {
    const { data, error } = await supabase.from("stock_sku_config").select("sku,full_minimo").not("full_minimo", "is", null);
    if (error) sinColumna = true; else minimos = Object.fromEntries((data || []).map((r) => [String(r.sku).toUpperCase(), Number(r.full_minimo)]));
  } catch { sinColumna = true; }
  const reponer = fullToRestock({ items, economics, nickname: cuentas, minimos });
  return { ...filasFull({ items, economics, cuentas }), falta, minimos, sinColumna, reponer };
}

export default function StockFull({ supabase, canEdit = false }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [cuenta, setCuenta] = useState("");
  const [texto, setTexto] = useState("");
  const [minimos, setMinimos] = useState({});
  const [guardando, setGuardando] = useState("");
  useEffect(() => {
    let vivo = true;
    cargar(supabase).then((d) => { if (vivo) { setDatos(d); setMinimos(d.minimos || {}); } }).catch((e) => { if (vivo) setError(String(e?.message || e)); });
    return () => { vivo = false; };
  }, [supabase]);
  const filas = useMemo(() => {
    const p = texto.trim().toLowerCase();
    return (datos?.filas || []).filter((f) => (!cuenta || f.cuenta === cuenta) && (!p || `${f.sku} ${f.titulo}`.toLowerCase().includes(p)));
  }, [datos, cuenta, texto]);

  // Guarda el mínimo en Full de un SKU (vacío = sin mínimo). Solo administradores (y Gerencia/depósito por la base).
  const guardarMinimo = async (sku, valor) => {
    const key = String(sku || "").toUpperCase();
    if (!key) return;
    const n = valor === "" ? null : Math.max(0, Math.round(Number(valor)));
    if (valor !== "" && !Number.isFinite(n)) return;
    if ((minimos[key] ?? null) === n) return;
    setGuardando(key);
    const { error: e } = await supabase.from("stock_sku_config").upsert({ sku: key, full_minimo: n }, { onConflict: "sku" });
    setGuardando("");
    if (e) { setError(`No se pudo guardar el mínimo de ${key}: ${e.message}`); return; }
    setMinimos((m) => { const next = { ...m }; if (n == null) delete next[key]; else next[key] = n; return next; });
  };
  if (error) return <p className="form-notice">No se pudo leer Full: {error}</p>;
  if (!datos) return <p className="muted">Cargando Full…</p>;
  if (datos.falta || !datos.hayDato) {
    return (
      <section className="panel stock-full">
        <h3>Stock en Full (Mercado Libre)</h3>
        <p className="form-notice small">Todavía no tenemos el dato de qué publicaciones van por <strong>Full</strong>: la copia de Mercado Libre guarda el stock de cada publicación pero no su tipo de envío. Cuando la actualización de Mercado Libre lo guarde, acá aparece por SKU y por cuenta el stock en Full, las ventas de 30 días y los días que alcanza.</p>
      </section>
    );
  }
  return (
    <section className="panel stock-full">
      <h3>Stock en Full (Mercado Libre)</h3>
      <div className="stock-full-cuentas">
        {datos.porCuenta.map((c) => (
          <button key={c.cuenta} type="button" className={`stock-full-kpi${cuenta === c.cuenta ? " selected" : ""}`} aria-pressed={cuenta === c.cuenta} onClick={() => setCuenta(cuenta === c.cuenta ? "" : c.cuenta)}>
            <strong>{c.cuenta}</strong>
            <span>{n(c.unidades)} u. en Full · {c.publicaciones} publ.</span>
            <span>{n(c.ventas30)} vendidas en 30 días</span>
            {c.sinStock || c.poco ? <span className="stock-full-alerta">{c.sinStock ? `${c.sinStock} sin stock` : ""}{c.sinStock && c.poco ? " · " : ""}{c.poco ? `${c.poco} con menos de ${DIAS_ALERTA} días` : ""}</span> : null}
          </button>
        ))}
      </div>
      {datos.reponer?.length ? (
        <div className="stock-full-reponer" role="status">
          <strong>⚠ {datos.reponer.length} para reponer en Full</strong>
          <ul>{datos.reponer.slice(0, 8).map((r) => <li key={r.id}><b>{r.sku || r.title.slice(0, 40)}</b> · {r.account} · {r.motivo}</li>)}</ul>
          {datos.reponer.length > 8 ? <span className="muted small">y {datos.reponer.length - 8} más (abajo, en rojo o naranja)</span> : null}
          <span className="muted small">También llega a la campanita («Reponer Full»), una vez por día.</span>
        </div>
      ) : <p className="muted small">Nada para reponer: todo en Full alcanza {DIAS_ALERTA} días o más y está sobre su mínimo.</p>}
      {datos.sinColumna && canEdit ? <p className="form-notice small">Falta aplicar la migración del mínimo en Full (20261203_full_minimo.sql): por ahora avisa solo por días.</p> : null}
      <input className="stock-full-buscar" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar SKU o producto" aria-label="Buscar SKU o producto" />
      {!filas.length ? <p className="muted">No hay publicaciones en Full con ese filtro.</p> : (
        <table className="stock-full-tabla">
          <thead><tr><th>SKU</th><th>Producto</th><th>Cuenta</th><th>Stock en Full</th><th>Ventas 30 días</th><th>Días que alcanza</th><th>Mínimo en Full</th><th>Estado</th></tr></thead>
          <tbody>
            {filas.map((f) => {
              const min = minimos[String(f.sku).toUpperCase()];
              const estado = min != null && f.stock < min && (f.estado === "ok" || f.estado === "sin-ventas") ? "bajo-min" : f.estado;
              const [label, tone] = ESTADO[estado];
              return (
                <tr key={f.id}>
                  <td data-label="SKU">{f.sku || <span className="muted">sin SKU</span>}</td>
                  <td data-label="Producto">{f.titulo}{!f.activa ? <span className="muted small"> (pausada)</span> : null}</td>
                  <td data-label="Cuenta">{f.cuenta}</td>
                  <td data-label="Stock en Full">{n(f.stock)}</td>
                  <td data-label="Ventas 30 días">{n(f.ventas30)}</td>
                  <td data-label="Días que alcanza">{f.dias == null ? "—" : n(f.dias)}</td>
                  <td data-label="Mínimo en Full">{canEdit && f.sku && !datos.sinColumna ? (
                    <input className="stock-full-min" type="number" min="0" inputMode="numeric" defaultValue={minimos[f.sku.toUpperCase()] ?? ""} placeholder="—" aria-label={`Mínimo en Full de ${f.sku}`} disabled={guardando === f.sku.toUpperCase()} onBlur={(e) => guardarMinimo(f.sku, e.target.value.trim())} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
                  ) : (minimos[String(f.sku).toUpperCase()] != null ? n(minimos[String(f.sku).toUpperCase()]) : "—")}</td>
                  <td data-label="Estado"><span className={`stock-full-estado ${tone}`}>{label}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
