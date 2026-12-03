import { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { applyContabiliumValues, compareWithContabilium, contactsCsv, contactsForContabilium, ivaLabel } from "./contabilium-clients.mjs";
import { adminFetch } from "./admin-api.mjs";
import { today } from "./app-shared";

// Empresas → Directorio e importar → «Clientes de Contabilium» (3/12, Felipe): Empresas muestra en vivo los clientes de
// Contabilium (src/hooks/useClientesCompras.js + contabiliumView). Acá se ve cuándo corrió, las DIFERENCIAS de lo fiscal entre la app y
// Contabilium (nada se pisa sin elegirlo) y los teléfonos/mails que la app tiene y Contabilium no («Para cargar en
// Contabilium»: copiar o CSV; cargarlos directo está apagado hasta el OK de Felipe).
const SHOW = 40;
const when = (iso) => (iso ? new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
const shown = (field, value) => (field === "ivaCondition" ? `${value} · ${ivaLabel(value)}` : value);

export function ContabiliumClientsPanel({ data, setData, source, viewClients = [], isAdmin = false }) {
  const rows = source?.at ? source.rows : null;
  const error = source?.error || "";
  const [message, setMessage] = useState("");
  const [showAllDiffs, setShowAllDiffs] = useState(false);
  const [showAllContacts, setShowAllContacts] = useState(false);
  const [pushing, setPushing] = useState("");
  const diffs = useMemo(() => (rows ? compareWithContabilium(viewClients, rows, data.contabiliumKept || {}) : []), [viewClients, rows, data.contabiliumKept]);
  const toLoad = useMemo(() => (rows ? contactsForContabilium(viewClients, rows) : []), [viewClients, rows]);
  const linked = useMemo(() => viewClients.filter((client) => !client.virtual && client.contabilium?.fichas?.length).length, [viewClients]);
  const onlyThere = useMemo(() => viewClients.filter((client) => client.virtual).length, [viewClients]);

  function applyFromContabilium(list) {
    setData((current) => ({ ...current, clients: applyContabiliumValues(current.clients || [], list) }));
    setMessage(list.length === 1 ? `Listo: ${list[0].label} de «${list[0].company}» quedó como en Contabilium.` : `Listo: ${list.length} datos quedaron como en Contabilium.`);
  }
  function keepApp(diff) {
    setData((current) => ({ ...current, contabiliumKept: { ...(current.contabiliumKept || {}), [diff.clientId]: { ...(current.contabiliumKept?.[diff.clientId] || {}), [diff.field]: diff.contabilium } } }));
  }
  async function copyList() {
    const text = toLoad.map((row) => `${row.empresa} · ${row.razonSocial || row.company} (id ${row.clienteId}) · ${row.dato}: ${row.valor}`).join("\n");
    try { await navigator.clipboard.writeText(text); setMessage("Lista copiada."); } catch { setMessage("No se pudo copiar: descargá el CSV."); }
  }
  function downloadCsv() {
    const url = URL.createObjectURL(new Blob([contactsCsv(toLoad)], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `para-cargar-en-contabilium-${today()}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }
  async function push(row) {
    if (!window.confirm(`¿Cargar en Contabilium (${row.empresa}) el ${row.dato.toLowerCase()} «${row.valor}» de ${row.razonSocial || row.company}? Solo se completa si allá está vacío.`)) return;
    setPushing(`${row.empresa}:${row.clienteId}:${row.dato}`);
    try {
      const response = await adminFetch({ action: "contabilium", op: "client-contact-push", company: row.empresa, clienteId: row.clienteId, ...(row.dato === "Mail" ? { email: row.valor } : { telefono: row.valor }) });
      const body = await response.json().catch(() => ({}));
      setMessage(response.ok ? (body.note || "Cargado en Contabilium.") : (body.error || `No se pudo (HTTP ${response.status}).`));
    } catch (failure) {
      setMessage(failure?.message || "No se pudo.");
    } finally {
      setPushing("");
    }
  }

  return (
    <section className="panel ctb-clients">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Automático · en vivo</span>
          <h2>Clientes de Contabilium</h2>
          <p>Los clientes que compraron en las 4 empresas aparecen solos en Empresas, marcados «de Contabilium». Pasan a tu cartera recién cuando anotás algo (nota, etapa, tarea, contacto). Lo fiscal viene de Contabilium; tus notas, etapa y contactos no se tocan. Nada se borra.</p>
        </div>
        <button type="button" className="secondary" disabled={source?.loading} onClick={() => source?.refresh?.({ force: true })}>
          <RefreshCw size={15} /> {source?.loading ? "Actualizando…" : "Actualizar ahora"}
        </button>
      </div>
      <div className="ctb-clients-stats">
        <div><strong>{linked}</strong><span>de tu cartera vinculadas</span></div>
        <div><strong>{onlyThere}</strong><span>solo en Contabilium</span></div>
        <div><strong>{diffs.length}</strong><span>diferencias para revisar</span></div>
        <div><strong>{toLoad.length}</strong><span>datos para Contabilium</span></div>
      </div>
      <p className="muted small">
        {source?.at ? `Leído: ${when(source.at)} · ${source.rows.length} fichas con compras.` : source?.loading ? "Leyendo…" : "Todavía no se leyó."}
        {error ? ` No se pudo leer Contabilium: ${error}` : ""}
      </p>

      <h3>Diferencias: app vs. Contabilium</h3>
      {!rows && !error ? <p className="muted">Leyendo…</p> : diffs.length === 0 ? <p className="muted">Sin diferencias: lo fiscal de tu cartera coincide con Contabilium.</p> : (
        <>
          <p className="small">Contabilium manda en lo fiscal, pero nada se cambia sin que lo elijas.</p>
          <div className="ctb-diff-list">
            {(showAllDiffs ? diffs : diffs.slice(0, SHOW)).map((diff) => (
              <article key={`${diff.clientId}:${diff.field}`} className="ctb-diff">
                <div className="ctb-diff-head"><strong>{diff.company}</strong><span className="muted small">{diff.label}</span></div>
                <div className="ctb-diff-values">
                  <span><small>En la app</small>{shown(diff.field, diff.app)}</span>
                  <span><small>En Contabilium</small>{shown(diff.field, diff.contabilium)}</span>
                </div>
                <div className="ctb-diff-actions">
                  <button type="button" className="primary" onClick={() => applyFromContabilium([diff])}>Usar el de Contabilium</button>
                  <button type="button" className="secondary" onClick={() => keepApp(diff)}>Dejar el de la app</button>
                </div>
              </article>
            ))}
          </div>
          <div className="modal-actions">
            {diffs.length > SHOW ? <button type="button" className="secondary" onClick={() => setShowAllDiffs(!showAllDiffs)}>{showAllDiffs ? "Ver menos" : `Ver las ${diffs.length}`}</button> : null}
            <button type="button" className="secondary" onClick={() => { if (window.confirm(`¿Usar lo de Contabilium en las ${diffs.length} diferencias?`)) applyFromContabilium(diffs); }}>Usar Contabilium en todas</button>
          </div>
        </>
      )}

      <h3>Para cargar en Contabilium</h3>
      {toLoad.length === 0 ? <p className="muted">Nada: Contabilium ya tiene los teléfonos y mails de tu cartera.</p> : (
        <>
          <p className="small">Teléfonos o mails que tenés en la app y la ficha de Contabilium no. Cargalos allá (Clientes → editar) o descargá la lista.</p>
          <div className="table-scroll"><table className="billing-table ctb-load-table">
            <thead><tr><th scope="col">Cliente</th><th scope="col">Empresa</th><th scope="col">Dato</th><th scope="col">Valor</th>{isAdmin ? <th scope="col"><span className="visually-hidden">Cargar</span></th> : null}</tr></thead>
            <tbody>
              {(showAllContacts ? toLoad : toLoad.slice(0, SHOW)).map((row) => (
                <tr key={`${row.empresa}:${row.clienteId}:${row.dato}`}>
                  <td data-label="Cliente">{row.razonSocial || row.company}</td>
                  <td data-label="Empresa" className="small">{row.empresa}</td>
                  <td data-label="Dato">{row.dato}</td>
                  <td data-label="Valor">{row.valor}</td>
                  {isAdmin ? <td data-label=""><button type="button" className="ghost" disabled={Boolean(pushing)} onClick={() => push(row)} title="Apagado hasta el OK de Felipe: por ahora avisa y no cambia nada">{pushing === `${row.empresa}:${row.clienteId}:${row.dato}` ? "…" : "Cargar en Contabilium"}</button></td> : null}
                </tr>
              ))}
            </tbody>
          </table></div>
          <div className="modal-actions">
            {toLoad.length > SHOW ? <button type="button" className="secondary" onClick={() => setShowAllContacts(!showAllContacts)}>{showAllContacts ? "Ver menos" : `Ver los ${toLoad.length}`}</button> : null}
            <button type="button" className="secondary" onClick={copyList}>Copiar lista</button>
            <button type="button" className="primary" onClick={downloadCsv}>Descargar CSV</button>
          </div>
        </>
      )}
      {message ? <div className="system-message">{message}</div> : null}
    </section>
  );
}
