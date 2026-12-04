// Ficha del cliente → «Vendedor» (04/12, Felipe: «POLIOCHO 0003 lo factura una persona pero son ventas de cada
// vendedor»). Se define el vendedor del cliente y, con «+ vendedor», un segundo (o tercero) con el % de cada uno (por
// defecto partes iguales). Se guarda en la base (tabla cliente_vendedores, migración 20261204_gerencia_acotada.sql):
// la lee la oficina, la escriben administradores y el Jefe de ventas. Gerencia → Ventas → Por vendedor reparte con esto
// lo facturado por quien no es vendedor (o sin vendedor). Sin la tabla, avisa y no guarda nada.
import { useEffect, useMemo, useState } from "react";
import { NO_COMERCIALES } from "./commissions.mjs";
import { clientKeysOfAppClient, evenSplit } from "./gerencia-vendedores.mjs";
import { forget } from "./read-pages.mjs";

const MISSING = /42P01|PGRST205|does not exist|could not find the table/i;
const clean = (rows) => rows.filter((row) => row.vendedor);

export function sellerOptions(names = {}) {
  return Object.entries(names || {})
    .filter(([id]) => /^\d+$/.test(id) && id !== "0" && !NO_COMERCIALES.has(id))
    .map(([id, name]) => [id, String(name || `Vendedor ${id}`)])
    .sort((a, b) => a[1].localeCompare(b[1], "es"));
}

/** Filas para guardar (una por clave del cliente y vendedor). pct vacío o 0 → partes iguales. */
export function sellerRowsToSave(keys = [], list = [], { cliente = "", who = "" } = {}) {
  const picked = clean(list).filter((row, index, all) => all.findIndex((other) => other.vendedor === row.vendedor) === index);
  const typed = picked.map((row) => Number(String(row.pct ?? "").replace(",", ".")));
  const even = evenSplit(picked.length);
  const pcts = typed.every((value) => value > 0) ? typed : even;
  return keys.flatMap((key) => picked.map((row, index) => ({ cliente_key: key, vendedor: row.vendedor, pct: pcts[index], cliente: String(cliente).slice(0, 200), updated_by: who, updated_at: new Date().toISOString() })));
}

export function ClientSellers({ supabase = null, client, canEdit = false, who = "" }) {
  const keys = useMemo(() => clientKeysOfAppClient(client || {}), [client?.cuit, client?.contabilium?.fichas?.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const [names, setNames] = useState({});
  const [state, setState] = useState({ loading: true, rows: [], missing: false, error: "" });
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!supabase?.from || !keys.length) { setState({ loading: false, rows: [], missing: false, error: "" }); return undefined; }
    let alive = true;
    (async () => {
      try {
        const [vend, own] = await Promise.all([
          supabase.from("crm_system_status").select("detail").eq("key", "contabilium-vendedores").maybeSingle(),
          supabase.from("cliente_vendedores").select("vendedor,pct").in("cliente_key", keys),
        ]);
        if (!alive) return;
        setNames(vend?.data?.detail?.names || {});
        if (own.error) throw own.error;
        const seen = new Map();
        for (const row of own.data || []) if (!seen.has(row.vendedor)) seen.set(row.vendedor, { vendedor: String(row.vendedor), pct: String(row.pct) });
        setState({ loading: false, rows: [...seen.values()], missing: false, error: "" });
      } catch (error) {
        if (alive) setState({ loading: false, rows: [], missing: MISSING.test(`${error?.code || ""} ${error?.message || error}`), error: error?.message || String(error) });
      }
    })();
    return () => { alive = false; };
  }, [supabase, keys]);
  if (!client) return null;
  const options = sellerOptions(names);
  const nameOf = (id) => names[id] || `Vendedor ${id}`;
  const list = draft || state.rows;
  const setRow = (index, patch) => setDraft(list.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const add = () => { const next = [...list, { vendedor: "", pct: "" }]; const even = evenSplit(next.length); setDraft(next.map((row, i) => ({ ...row, pct: String(even[i]).replace(".", ",") }))); };
  const remove = (index) => { const next = list.filter((_, i) => i !== index); const even = evenSplit(next.length); setDraft(next.map((row, i) => ({ ...row, pct: String(even[i]).replace(".", ",") }))); };
  async function save() {
    const rows = sellerRowsToSave(keys, list, { cliente: client.legalName || client.company || "", who });
    const total = clean(list).length ? rows.filter((row) => row.cliente_key === keys[0]).reduce((sum, row) => sum + row.pct, 0) : 100;
    if (Math.abs(total - 100) > 0.05) { setStatus(`Los % suman ${total.toLocaleString("es-AR")}: tienen que sumar 100.`); return; }
    try {
      const { error: delError } = await supabase.from("cliente_vendedores").delete().in("cliente_key", keys);
      if (delError) throw delError;
      if (rows.length) {
        const { error } = await supabase.from("cliente_vendedores").insert(rows);
        if (error) throw error;
      }
      forget("gerencia:");
      setState((current) => ({ ...current, rows: clean(list).map((row, i) => ({ vendedor: row.vendedor, pct: String(rows[i]?.pct ?? row.pct) })) }));
      setDraft(null);
      setStatus(rows.length ? "Guardado: Gerencia reparte sus ventas con esto." : "Sin vendedor asignado.");
    } catch (error) {
      setStatus(/row-level|permission|policy|42501/i.test(`${error?.code || ""} ${error?.message || ""}`) ? "No se guardó: solo administradores y el Jefe de ventas asignan vendedores." : `No se pudo guardar: ${error?.message || error}`);
    }
  }
  return (
    <section className="client-sellers" aria-label="Vendedor del cliente">
      <div className="client-sellers-head"><strong>Vendedor</strong>{!keys.length ? <small className="muted">Cargale el CUIT para asignarle vendedor.</small> : null}</div>
      {state.loading ? <p className="muted small">Cargando…</p> : state.missing ? <p className="muted small">Falta aplicar la tabla de vendedores por cliente en la base (lo aprueba Felipe).</p> : !keys.length ? null : (
        <>
          {!list.length && !canEdit ? <p className="muted small">Sin vendedor asignado.</p> : null}
          {!canEdit ? (
            list.length ? <p className="small">{list.map((row) => `${nameOf(row.vendedor)}${list.length > 1 ? ` (${String(row.pct).replace(".", ",")} %)` : ""}`).join(" · ")}</p> : null
          ) : (
            <div className="client-sellers-list">
              {list.map((row, index) => (
                <div key={index} className="client-sellers-row">
                  <select aria-label={`Vendedor ${index + 1}`} value={row.vendedor} onChange={(event) => setRow(index, { vendedor: event.target.value })}>
                    <option value="">Elegí…</option>
                    {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                  </select>
                  {list.length > 1 ? <label className="client-sellers-pct"><input inputMode="decimal" aria-label={`% de ${row.vendedor ? nameOf(row.vendedor) : `vendedor ${index + 1}`}`} value={row.pct} onChange={(event) => setRow(index, { pct: event.target.value })} /> %</label> : null}
                  <button type="button" className="danger-link" onClick={() => remove(index)}>Quitar</button>
                </div>
              ))}
              <div className="client-sellers-actions">
                <button type="button" className="secondary" onClick={add}>{list.length ? "+ vendedor" : "Asignar vendedor"}</button>
                {draft ? <button type="button" className="primary" onClick={save}>Guardar</button> : null}
              </div>
            </div>
          )}
          {state.error && !state.missing ? <p className="muted small">No se pudo leer: {state.error}</p> : null}
          {status ? <p className="form-notice">{status}</p> : null}
        </>
      )}
    </section>
  );
}
