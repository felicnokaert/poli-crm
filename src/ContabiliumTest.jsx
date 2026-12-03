import { useEffect, useRef, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { PlugZap } from "lucide-react";

// Configuración → Datos y conexiones → Contabilium (solo Felipe, 21/10). Prueba que las claves de las 3 empresas funcionan y trae
// sus comprobantes al CRM. Solo lee: no crea ni cambia nada en Contabilium. La copia tiene memoria: cada
// pasada sigue donde quedó la anterior (y el cron diario sigue solo), así que se puede cortar cuando sea.
const MAX_ROUNDS = 400; // tope de pasadas seguidas por empresa al traer el historial

async function callApi(session, body) {
  const response = await adminFetch({ action: "contabilium", ...body }, session?.access_token);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "No se pudo hablar con Contabilium.");
  return result;
}

const shortDate = (day) => (day ? day.split("-").reverse().join("/") : "—");
const when = (iso) => (iso ? new Date(iso).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" }) : "nunca");

export function ContabiliumTest({ session }) {
  const [companies, setCompanies] = useState(null);
  const [sync, setSync] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState("");
  const [createProbe, setCreateProbe] = useState(null);
  const [saldos, setSaldos] = useState(null);
  const [ccProbe, setCcProbe] = useState(null);
  const [draftTest, setDraftTest] = useState(null);
  const stop = useRef(false);

  useEffect(() => {
    if (!session?.access_token) return;
    callApi(session, { op: "status" }).then((result) => setSync(result.companies || []), () => {});
  }, [session]);

  // 1/12: ¿la API deja crear facturas? Solo lee: no crea ni emite nada.
  async function probeCreate() {
    setBusy("create"); setError("");
    try { setCreateProbe(await callApi(session, { op: "create-probe" })); } catch (problem) { setError(problem.message); }
    setBusy("");
  }

  // 3/12 (OK de Felipe): UNA factura de prueba como BORRADOR (sin CAE). El servidor no la repite ni llama a emitir.
  async function runDraftTest() {
    if (!window.confirm("Se va a crear UNA factura B de prueba en Contabilium (POLIPLAST, punto de venta 0011, Consumidor Final, 1 pincel, en pesos con el dólar BNA del día y cuenta «Ventas» si el producto no tiene), como BORRADOR. No se emite. ¿Seguimos?")) return;
    setBusy("draft"); setError("");
    try { setDraftTest(await callApi(session, { op: "draft-test", confirm: "PRUEBA BORRADOR NO EMITIR" })); } catch (problem) { setError(problem.message); }
    setBusy("");
  }

  // 2/12: saldos al día. Relee de Contabilium los comprobantes que la app tiene con saldo (solo lee) y prueba si hay una
  // ruta de cuenta corriente.
  async function refreshSaldos() {
    setBusy("saldos"); setError("");
    try { setSaldos(await callApi(session, { op: "saldos-refresh" })); } catch (problem) { setError(problem.message); }
    setBusy("");
  }
  async function probeCc() {
    setBusy("cc"); setError("");
    try { setCcProbe(await callApi(session, { op: "cc-probe" })); } catch (problem) { setError(problem.message); }
    setBusy("");
  }

  async function test() {
    setBusy("test"); setError("");
    try { setCompanies((await callApi(session, { op: "test" })).companies || []); } catch (testError) { setError(testError.message); }
    setBusy("");
  }

  async function bring() {
    setBusy("sync"); setError(""); stop.current = false;
    const problems = [];
    for (const company of sync || []) {
      let fails = 0;
      for (let round = 0; round < MAX_ROUNDS && !stop.current; round += 1) {
        let result;
        try { result = await callApi(session, { op: "sync", company: company.key }); } catch (syncError) {
          // Un corte suelto (el servidor tardó): reintenta hasta 3 veces seguidas antes de pasar a la siguiente.
          fails += 1;
          if (fails < 3) continue;
          problems.push(`${company.name}: ${syncError.message}`); break;
        }
        fails = 0;
        const state = result.company;
        setSync((current) => current.map((row) => (row.key === state.key ? { ...row, ...state } : row)));
        setProgress(`${company.name}: llegó al ${shortDate(state.cursor_date)} · ${state.total_saved} comprobantes`);
        if (state.last_error) { problems.push(`${company.name}: ${state.last_error}`); break; }
        if (state.done) break;
      }
      if (stop.current) break;
    }
    setProgress(stop.current ? "Pausado. La próxima vez sigue desde donde quedó." : "Listo.");
    if (problems.length) setError(problems.join(" · "));
    setBusy("");
  }

  // Fichas de clientes (22/10): CUIT, teléfono y mail, para emparejar con la cartera. Página a página.
  async function bringClients() {
    setBusy("clients"); setError(""); stop.current = false;
    const problems = [];
    for (const company of sync || []) {
      let fails = 0;
      for (let round = 0; round < MAX_ROUNDS && !stop.current; round += 1) {
        let result;
        try { result = await callApi(session, { op: "clients", company: company.key }); } catch (clientError) {
          fails += 1;
          if (fails < 3) continue;
          problems.push(`${company.name}: ${clientError.message}`); break;
        }
        fails = 0;
        const state = result.company;
        const left = state.missing_left ? ` · faltan ${state.missing_left} que facturaron` : "";
        setProgress(`Fichas de ${company.name}: ${state.total_saved || 0} clientes${state.history_done ? (left || " (completo)") : ` · página ${state.page}`}`);
        if (state.last_error) { problems.push(`${company.name}: ${state.last_error}`); break; }
        if (state.history_done && !state.missing_left) break;
      }
      if (stop.current) break;
    }
    setProgress(stop.current ? "Pausado. La próxima vez sigue desde donde quedó." : "Listo: fichas de clientes copiadas. Ahora la cartera se empareja también por CUIT y teléfono.");
    if (problems.length) setError(problems.join(" · "));
    setBusy("");
  }

  return (
    <section className="panel contabilium-test">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Conexión</span>
          <h2><PlugZap size={18} /> Contabilium</h2>
          <p>Prueba las claves de API de las empresas y trae sus comprobantes a la app. Solo lee: no crea, cambia ni borra nada en Contabilium.</p>
        </div>
        <div className="panel-head-actions">
          <button type="button" className="secondary" disabled={Boolean(busy)} onClick={test}>{busy === "test" ? "Probando…" : "Probar conexión"}</button>
        </div>
      </div>
      {error && <div className="system-message error">{error}</div>}
      <details className="contabilium-create-probe">
        <summary>Saldos al día (solo lee)</summary>
        <p className="muted small">Vuelve a leer de Contabilium los comprobantes que la app tiene con saldo, empezando por los que hace más que no se leen: si ya se cobraron, dejan de figurar como deuda. Corre solo cada 5 minutos en horario de trabajo; el botón hace una vuelta ahora (hasta 60).</p>
        <div className="panel-head-actions">
          <button type="button" className="secondary" disabled={Boolean(busy)} onClick={refreshSaldos}>{busy === "saldos" ? "Leyendo…" : "Actualizar saldos ahora"}</button>
          <button type="button" className="secondary" disabled={Boolean(busy)} onClick={probeCc}>{busy === "cc" ? "Probando…" : "Probar cuenta corriente"}</button>
        </div>
        {saldos && <p className="small">{saldos.sinSaldo && !saldos.leidos ? "Contabilium no devolvió el saldo en el detalle del comprobante: por este camino no se puede actualizar. Avisale a Claude." : `Se leyeron ${saldos.leidos} comprobantes: ${saldos.cambiaron} cambiaron de saldo y ${saldos.cobrados} ya están cobrados.${saldos.errores ? ` ${saldos.errores} con error${saldos.error ? ` (${saldos.error})` : ""}.` : ""}`}</p>}
        {ccProbe?.error && <p className="form-notice">{ccProbe.error}</p>}
        {ccProbe?.results && (
          <div className="table-scroll"><table className="sales-history-table">
            <thead><tr><th>Ruta</th><th>Respuesta</th><th>Campos</th></tr></thead>
            <tbody>{ccProbe.results.map((row) => <tr key={row.path}><td>{row.path}</td><td>{row.status === 200 ? "Responde" : row.status === 404 ? "No existe" : row.status ? `HTTP ${row.status}` : "Sin respuesta"}</td><td className="small">{row.status === 200 && row.shape && typeof row.shape === "object" ? Object.keys(Array.isArray(row.shape) ? row.shape[0] || {} : row.shape).slice(0, 14).join(", ") : "—"}</td></tr>)}</tbody>
          </table></div>
        )}
      </details>
      <details className="contabilium-create-probe">
        <summary>¿Se puede facturar desde la app? (prueba, solo lee)</summary>
        <p className="muted small">Mira si la API de Contabilium tiene rutas para crear facturas, borradores, notas de crédito o remitos. No crea ni emite nada: a cada ruta solo le pregunta si existe.</p>
        <button type="button" className="secondary" disabled={Boolean(busy)} onClick={probeCreate}>{busy === "create" ? "Probando…" : "Probar rutas de creación"}</button>
        {createProbe?.routes && (
          <div className="table-scroll"><table className="sales-history-table">
            <thead><tr><th>Ruta</th><th>Resultado</th><th>GET / OPTIONS</th></tr></thead>
            <tbody>{createProbe.routes.map((row) => <tr key={row.path}><td>{row.path}</td><td>{row.verdict}</td><td>{row.get} / {row.options}{row.allow ? ` (${row.allow})` : ""}</td></tr>)}</tbody>
          </table></div>
        )}
        <p className="muted small">Prueba única (3/12, OK de Felipe): crea UNA factura B de prueba como borrador (sin CAE) para ver si la API la deja guardada sin emitir. Se hace una sola vez.</p>
        <button type="button" className="secondary" disabled={Boolean(busy)} onClick={runDraftTest}>{busy === "draft" ? "Creando borrador…" : "Probar factura borrador (una vez)"}</button>
        {draftTest && <p className={draftTest.verdict?.estado === "EMITIDO" ? "form-notice" : "small"}>{draftTest.alreadyDone ? "Ya se probó antes. " : ""}{draftTest.verdict ? `Resultado: ${draftTest.verdict.estado}${draftTest.verdict.numero ? ` (${draftTest.verdict.numero})` : ""}${draftTest.id ? ` · id ${draftTest.id}` : ""}. ` : ""}{draftTest.moneda ? `Moneda ${draftTest.moneda === "USD" ? "dólares" : "pesos"} · tipo de cambio ${draftTest.tipoDeCambio} · cuenta ${draftTest.cuenta || "sin cuenta"}${draftTest.cuentaOrigen ? ` (${draftTest.cuentaOrigen})` : ""}. ` : ""}{(draftTest.avisos || []).join(" ")} {draftTest.aviso || ""}{draftTest.crear && !draftTest.id ? ` Contabilium respondió HTTP ${draftTest.crear.status}: ${typeof draftTest.crear.respuesta === "string" ? draftTest.crear.respuesta : JSON.stringify(draftTest.crear.respuesta)}` : ""}</p>}
        {createProbe?.template && <p className="muted small">Molde de un comprobante real: {createProbe.template.shape ? `${Object.keys(createProbe.template.shape).length} campos leídos` : `no se pudo leer (HTTP ${createProbe.template.status})`}. Entorno de prueba de Contabilium: {createProbe.qa?.status ? `responde (HTTP ${createProbe.qa.status})` : "no responde"}.</p>}
      </details>
      {companies && (
        <div className="table-scroll"><table className="sales-history-table">
          <thead><tr><th>Empresa</th><th>Estado</th><th>Clientes</th><th>Productos</th></tr></thead>
          <tbody>
            {companies.map((company) => (
              <tr key={company.key}>
                <td><strong>{company.name}</strong></td>
                <td>{company.ok ? <span className="badge ok">Conectada</span> : <span className="badge warn">{company.error || "No conecta"}</span>}</td>
                <td>{company.clientes ?? "—"}</td>
                <td>{company.productos ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      <div className="panel-head">
        <div>
          <h3>Comprobantes</h3>
          <p className="muted small">Facturas, notas de crédito y cotizaciones de las ventas directas de cada empresa, desde el principio. Las ventas de Mercado Libre no se guardan: están en su panel. Se traen de a tramos y se acuerda hasta dónde llegó: si cerrás la página, la próxima vez sigue desde ahí. Todos los días a las 7 se suma solo lo nuevo.</p>
        </div>
        <div className="panel-head-actions">
          {busy === "sync" || busy === "clients"
            ? <button type="button" className="secondary" onClick={() => { stop.current = true; }}>Pausar</button>
            : <>
              <button type="button" className="primary" disabled={Boolean(busy) || !sync} onClick={bring}>Traer comprobantes</button>
              <button type="button" className="secondary" disabled={Boolean(busy) || !sync} onClick={bringClients}>Traer fichas de clientes</button>
            </>}
        </div>
      </div>
      {progress && <p className="muted small" role="status">{progress}</p>}
      {sync && (
        <div className="table-scroll"><table className="sales-history-table">
          <thead><tr><th>Empresa</th><th>Historial</th><th>Llegó hasta</th><th>Guardados</th><th>Última vez</th></tr></thead>
          <tbody>
            {sync.map((row) => (
              <tr key={row.key}>
                <td><strong>{row.name}</strong>{row.last_error && <><br /><span className="badge warn">{row.last_error}</span></>}</td>
                <td>{row.history_done ? <span className="badge ok">Completo</span> : <span className="badge warn">{row.last_run_at ? "En curso" : "Sin empezar"}</span>}</td>
                <td>{row.last_run_at ? shortDate(row.cursor_date) : "—"}</td>
                <td>{row.total_saved || 0}</td>
                <td>{when(row.last_run_at)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </section>
  );
}
