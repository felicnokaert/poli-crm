import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { sellerDirectory } from "./seller-directory.mjs";
import { withoutDrafts } from "./contabilium-draft.mjs";

// Datos → Contabilium → Vendedores (1/12, solo administradores). Los comprobantes traen IDVendedor (un número):
// «Buscar nombres en Contabilium» prueba la API (solo lee) y, si no trae nombres, se escriben a mano acá.
const DAYS = 90;

async function readPaged(query) {
  const rows = [];
  for (let from = 0; from < 50000; from += 1000) {
    const { data, error } = await query().range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

function SellerRow({ row, onSave, saving }) {
  const [name, setName] = useState(row.name);
  useEffect(() => { setName(row.name); }, [row.name]);
  const changed = name.trim() !== row.name;
  return (
    <tr>
      <td data-label="Número"><strong>{row.id === "0" ? "Sin vendedor (0)" : row.id}</strong></td>
      <td data-label="Comprobantes">{row.count}</td>
      <td data-label="Empresas" className="small">{row.companies.map((item) => `${item.key} (${item.count})`).join(" · ")}</td>
      <td data-label="Puntos de venta" className="small">{row.points.map((item) => `${item.key} (${item.count})`).join(" · ") || "—"}</td>
      <td data-label="Nombre">
        {row.id === "0" ? <span className="muted small">—</span> : (
          <form className="seller-name" onSubmit={(event) => { event.preventDefault(); onSave(row.id, name); }}>
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nombre" aria-label={`Nombre del vendedor ${row.id}`} maxLength={80} />
            <button type="submit" className="secondary" disabled={!changed || saving}>{saving ? "Guardando…" : "Guardar"}</button>
          </form>
        )}
      </td>
    </tr>
  );
}

export function SellersPanel({ session, supabase }) {
  const [rows, setRows] = useState(null);
  const [names, setNames] = useState({});
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    if (!supabase) return;
    try {
      const from = new Date(Date.now() - DAYS * 86400000).toISOString().slice(0, 10);
      const comps = await readPaged(() => withoutDrafts(supabase.from("contabilium_comprobantes").select("company,id,vendedor:raw->>IDVendedor,pv:raw->>PuntoVenta").gte("fecha", from)).order("id"));
      let saved = {};
      try {
        const { data } = await supabase.from("crm_system_status").select("detail").eq("key", "contabilium-vendedores").maybeSingle();
        saved = data?.detail?.names || {};
      } catch { /* sin nombres guardados */ }
      setNames(saved);
      setRows(comps);
    } catch (problem) { setError(problem.message || "No se pudieron leer los comprobantes."); }
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  async function call(body) {
    const response = await adminFetch({ action: "contabilium", ...body }, session?.access_token);
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "No se pudo hablar con Contabilium.");
    return result;
  }

  async function probe() {
    setBusy("probe"); setError(""); setNote("");
    try {
      const result = await call({ op: "sellers-probe" });
      setNames(result.names || {});
      const found = (result.probe || []).reduce((sum, item) => sum + (item.found || 0), 0);
      setNote(found ? `Contabilium devolvió ${found} nombre${found === 1 ? "" : "s"}.` : `Contabilium no devolvió nombres (${(result.probe || []).map((item) => `${item.company} ${item.path.split("?")[0]}: ${item.status || "error"}`).join(" · ") || "sin empresas"}). Escribilos a mano abajo.`);
    } catch (problem) { setError(problem.message); }
    setBusy("");
  }

  async function save(id, name) {
    setBusy(id); setError(""); setNote("");
    try {
      const result = await call({ op: "sellers-set", id, name });
      setNames(result.names || {});
      setNote(name.trim() ? `${id} = ${name.trim()}.` : `Se borró el nombre de ${id}.`);
    } catch (problem) { setError(problem.message); }
    setBusy("");
  }

  const list = rows ? sellerDirectory(rows, names) : [];
  return (
    <section className="panel sellers-panel">
      <div className="panel-head">
        <div>
          <h3>Vendedores</h3>
          <p className="muted small">Cada comprobante de Contabilium trae el número del vendedor, no su nombre. Poné el nombre a cada número: se usa en Ventas por vendedor. Comprobantes de los últimos {DAYS} días.</p>
        </div>
        <div className="panel-head-actions">
          <button type="button" className="secondary" disabled={Boolean(busy) || !session?.access_token} onClick={probe}>{busy === "probe" ? "Buscando…" : "Buscar nombres en Contabilium"}</button>
        </div>
      </div>
      {error && <div className="system-message error">{error}</div>}
      {note && <p className="muted small" role="status">{note}</p>}
      {!rows && !error && <p className="muted small">Leyendo comprobantes…</p>}
      {rows && list.length === 0 && <p className="muted small">No hay comprobantes en los últimos {DAYS} días.</p>}
      {list.length > 0 && (
        <div className="table-scroll"><table className="sales-history-table sellers-table">
          <thead><tr><th>Número</th><th>Comprobantes</th><th>Empresas</th><th>Puntos de venta</th><th>Nombre</th></tr></thead>
          <tbody>{list.map((row) => <SellerRow key={row.id} row={row} onSave={save} saving={busy === row.id} />)}</tbody>
        </table></div>
      )}
    </section>
  );
}
