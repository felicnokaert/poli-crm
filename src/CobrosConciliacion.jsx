import { PagedTable } from "./Pager.jsx";
import { useMemo, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { conciliar, cruzarDiario, filasATexto, leerDiario, leerExtracto } from "./cobros-conciliacion.mjs";
import { arToday, sumarDias } from "./cobros-logic.mjs";
import { catalogosCobros, pagosParaDiario, sistemaDeCuenta } from "./cobros-data.mjs";
import { adminFetch } from "./admin-api.mjs";
import { Aviso, SinBase, ars, bajarCsv, dia, leerArchivoPlanilla, useCobros, useLoad } from "./CobrosParts.jsx";

// Cobros → Conciliación y Cruce con el diario (03/12), como /conciliacion y /diario de PoliRecibos.
// Conciliación: se sube el extracto del banco (Excel .xlsx/.xls, CSV o texto pegado) y, si se quiere, el libro mayor; se
// cruza por importe (±1 centavo), signo y fecha (±3 días) contra los cobros confirmados de esa cuenta y las cajas-banco
// vinculadas. Lo que queda sin pareja se marca «ignorar» (comisiones) o se carga. Se trabaja en pantalla: no se guarda.
// Diario: se sube una COPIA de la hoja «Recibos» del DIARIO (el real es solo lectura) y se cruza con los pagos de la app.

async function leerTexto(file, opciones) {
  const r = await leerArchivoPlanilla(file, opciones);
  return r.filas ? filasATexto(r.filas) : r.texto;
}

export function CobrosConciliacion({ client }) {
  const { db } = useCobros(client);
  const cat = useLoad(() => catalogosCobros(db), "cat", !!db);
  const [cuentaId, setCuentaId] = useState("");
  const [extracto, setExtracto] = useState(null);
  const [libro, setLibro] = useState(null);
  const [pegado, setPegado] = useState("");
  const [sistema, setSistema] = useState(null);
  const [ignoradas, setIgnoradas] = useState(() => new Set());
  const [aviso, setAviso] = useState(null);
  const [busy, setBusy] = useState(false);
  const extractoRef = useRef(null);
  const libroRef = useRef(null);
  const cuentas = (cat.data?.cuentas || []).filter((c) => c.activa !== false);
  const unidades = new Map((cat.data?.unidades || []).map((u) => [u.id, u.codigo]));
  const cuenta = cuentas.find((c) => c.id === cuentaId);
  const resultado = useMemo(() => {
    if (!extracto?.filas?.length || !sistema) return null;
    const filasLibro = (libro?.filas || []).map((f, i) => ({ clave: `libro:${i}`, fecha: f.fecha, importe: f.importe, descripcion: `Libro mayor · ${f.descripcion}` }));
    return conciliar(extracto.filas.map((f) => ({ ...f, id: String(f.orden) })), [...sistema, ...filasLibro], { ignoradas });
  }, [extracto, libro, sistema, ignoradas]);
  if (!db) return <SinBase />;

  const cruzarCon = async (lectura) => {
    if (!cuenta) { setAviso({ texto: "Elegí primero la cuenta del banco.", error: true }); return; }
    if (!lectura.filas.length) { setExtracto(lectura); setSistema(null); setAviso({ texto: lectura.avisos.join(" "), error: true }); return; }
    setBusy(true); setAviso(null);
    try {
      const fechas = lectura.filas.map((f) => f.fecha).sort();
      setExtracto({ ...lectura, desde: fechas[0], hasta: fechas[fechas.length - 1] });
      setIgnoradas(new Set());
      setSistema(await sistemaDeCuenta(db, cuenta, fechas[0], fechas[fechas.length - 1]));
    } catch (error) { setAviso({ texto: `No se pudo cruzar: ${error?.message || error}`, error: true }); } finally { setBusy(false); }
  };
  const subirExtracto = async (event) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    try { await cruzarCon(leerExtracto(await leerTexto(file))); } catch (error) { setAviso({ texto: `No se pudo leer el archivo: ${error?.message || error}`, error: true }); }
  };
  const subirLibro = async (event) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    try { const l = leerExtracto(await leerTexto(file), { libro: true }); setLibro(l); setAviso({ texto: `Libro mayor: ${l.filas.length} movimientos.${l.avisos.length ? ` ${l.avisos.join(" ")}` : ""}` }); } catch (error) { setAviso({ texto: `No se pudo leer el libro: ${error?.message || error}`, error: true }); }
  };
  const toggle = (id) => setIgnoradas((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const csv = () => resultado && bajarCsv(`conciliacion-${cuenta?.banco || "cuenta"}-${arToday()}.csv`, [
    ["Resultado", "Fecha", "Descripción", "Importe", "En el sistema"],
    ...resultado.coinciden.map((x) => ["Coincide", x.fila.fecha, x.fila.descripcion, String(x.fila.importe).replace(".", ","), x.sistema?.descripcion]),
    ...resultado.soloBanco.map((x) => ["Solo en el banco", x.fecha, x.descripcion, String(x.importe).replace(".", ","), ""]),
    ...resultado.soloSistema.map((x) => ["Solo en el sistema", x.fecha, x.descripcion, String(x.importe).replace(".", ","), ""]),
    ...resultado.ignoradas.map((x) => ["Ignorada", x.fecha, x.descripcion, String(x.importe).replace(".", ","), ""]),
  ]);
  return (
    <div className="recibos-bandeja">
      <input ref={extractoRef} type="file" accept=".xlsx,.xls,.csv,.txt" hidden onChange={subirExtracto} />
      <input ref={libroRef} type="file" accept=".xlsx,.xls,.csv,.txt" hidden onChange={subirLibro} />
      <div className="recibos-campos">
        <label className="recibos-ancho">Cuenta del banco<select value={cuentaId} onChange={(e) => { setCuentaId(e.target.value); setSistema(null); setExtracto(null); }}><option value="">Elegí</option>{cuentas.map((c) => <option key={c.id} value={c.id}>{unidades.get(c.unidad_id) || "?"} · {c.banco} {c.moneda}{c.alias ? ` · ${c.alias}` : ""}</option>)}</select></label>
      </div>
      <div className="recibos-botones">
        <button type="button" className="primary" disabled={!cuentaId || busy} onClick={() => extractoRef.current?.click()}><Upload size={15} aria-hidden="true" /> {busy ? "Cruzando…" : "Subir extracto (Excel o CSV)"}</button>
        <button type="button" className="secondary" disabled={!cuentaId} onClick={() => libroRef.current?.click()}>Sumar libro mayor (opcional)</button>
        {resultado && <button type="button" className="secondary" onClick={csv}>Descargar CSV</button>}
      </div>
      <details className="cobros-borrador">
        <summary>O pegá el extracto copiado del home banking</summary>
        <textarea rows={5} aria-label="Extracto pegado del home banking" value={pegado} onChange={(e) => setPegado(e.target.value)} placeholder="Fecha; Descripción; Débito; Crédito; Saldo" />
        <div className="recibos-botones"><button type="button" className="secondary" disabled={!cuentaId || !pegado.trim()} onClick={() => cruzarCon(leerExtracto(pegado))}>Cruzar lo pegado</button></div>
      </details>
      <Aviso aviso={aviso} />
      {extracto?.avisos?.length > 0 && <p className="small muted">{extracto.avisos.join(" ")}</p>}
      {resultado && <>
        <p className="small">Extracto del {dia(extracto.desde)} al {dia(extracto.hasta)}: {extracto.filas.length} movimientos.</p>
        <div className="metric-grid">
          <article className="metric-card"><span>Coinciden</span><strong>{resultado.coinciden.length}</strong><small>banco = sistema</small></article>
          <article className="metric-card"><span>Solo en el banco</span><strong>{resultado.soloBanco.length}</strong><small>falta cargar o ignorar</small></article>
          <article className="metric-card"><span>Solo en el sistema</span><strong>{resultado.soloSistema.length}</strong><small>no entró al banco</small></article>
        </div>
        {[["Solo en el banco (cargalos o ignoralos si son comisiones)", resultado.soloBanco, true], ["Ignoradas", resultado.ignoradas, true]].map(([titulo, filas, conBoton]) => filas.length > 0 && (
          <details key={titulo} open={titulo.startsWith("Solo")} className="cobros-borrador">
            <summary>{titulo} ({filas.length})</summary>
            <PagedTable rows={filas} label="movimientos" head={<><tr><th scope="col">Fecha</th><th scope="col">Descripción</th><th scope="col" className="num">Importe</th><th scope="col"><span className="visually-hidden">Acciones</span></th></tr></>} renderRow={(f) => <tr key={f.id}><td data-label="Fecha">{dia(f.fecha)}</td><td data-label="Descripción" className="small">{f.descripcion}</td><td data-label="Importe" className={`num${f.importe < 0 ? " recibos-error" : ""}`}>{ars(f.importe)}</td><td data-label="">{conBoton && <button type="button" className="secondary small" onClick={() => toggle(f.id)}>{ignoradas.has(f.id) ? "Volver" : "Ignorar"}</button>}</td></tr>} />
          </details>
        ))}
        {resultado.soloSistema.length > 0 && <details className="cobros-borrador" open><summary>Solo en el sistema ({resultado.soloSistema.length})</summary>
          <PagedTable rows={resultado.soloSistema} label="movimientos" head={<><tr><th scope="col">Fecha</th><th scope="col">Qué</th><th scope="col" className="num">Importe</th></tr></>} renderRow={(s) => <tr key={s.clave}><td data-label="Fecha">{dia(s.fecha)}</td><td data-label="Qué" className="small">{s.descripcion}</td><td data-label="Importe" className="num">{ars(s.importe)}</td></tr>} />
        </details>}
        {resultado.coinciden.length > 0 && <details className="cobros-borrador"><summary>Coinciden ({resultado.coinciden.length})</summary>
          <PagedTable rows={resultado.coinciden} label="movimientos" head={<><tr><th scope="col">Fecha</th><th scope="col">Banco</th><th scope="col">Sistema</th><th scope="col" className="num">Importe</th></tr></>} renderRow={(x) => <tr key={x.fila.id}><td data-label="Fecha">{dia(x.fila.fecha)}</td><td data-label="Banco" className="small">{x.fila.descripcion}</td><td data-label="Sistema" className="small">{x.sistema?.descripcion}</td><td data-label="Importe" className="num">{ars(x.fila.importe)}</td></tr>} />
        </details>}
      </>}
      {!resultado && !extracto && <p className="small muted">Elegí la cuenta, bajá el extracto del home banking en Excel o CSV y subilo. PDF todavía no.</p>}
    </div>
  );
}

// 11/12: el tipo de comprobante (transferencia, cheque, e-cheq…) con su Nº, de los dos lados.
export const comprobanteApp = (p) => [p.medio || p.tipo || "", p.nro && !String(p.medio || "").includes(p.nro) ? `Nº ${p.nro}` : ""].filter(Boolean).join(" ") || "—";
export const comprobanteDiario = (f) => [f.tipo || "", f.ref ? `Nº ${f.ref}` : ""].filter(Boolean).join(" ") || "—";

export function CobrosDiario({ client }) {
  const { db } = useCobros(client);
  const [diario, setDiario] = useState(null);
  const [rango, setRango] = useState({ desde: sumarDias(arToday(), -30), hasta: arToday() });
  const [cruce, setCruce] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  if (!db) return <SinBase />;
  const cruzarAhora = async (lectura = diario) => {
    if (!lectura?.filas?.length) return;
    setBusy(true); setAviso(null);
    try { setCruce(cruzarDiario(lectura.filas, await pagosParaDiario(db, rango.desde, rango.hasta), rango.desde, rango.hasta)); } catch (error) { setAviso({ texto: `No se pudo cruzar: ${error?.message || error}`, error: true }); } finally { setBusy(false); }
  };
  const subir = async (event) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    try {
      const r = await leerArchivoPlanilla(file, { hoja: "Recibos" });
      const l = leerDiario(r.filas || r.texto);
      setDiario(l);
      if (!l.filas.length) { setAviso({ texto: l.avisos.join(" "), error: true }); return; }
      setAviso({ texto: `Diario leído: ${l.filas.length} filas.${l.avisos.length ? ` ${l.avisos.join(" ")}` : ""}` });
      await cruzarAhora(l);
    } catch (error) { setAviso({ texto: `No se pudo leer: ${error?.message || error}`, error: true }); }
  };
  // 10/12 (Felipe): traer el diario directo de Google (lo lee info@): el de prueba, o el real SOLO para leer.
  const traer = async (fuente) => {
    setBusy(true); setAviso(null);
    try {
      const response = await adminFetch({ action: "recibos", op: "diario", modo: "filas", fuentes: [fuente], desde: rango.desde, hasta: rango.hasta, refrescar: true });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `el servidor respondió ${response.status}`);
      const f = (body.fuentes || [])[0] || {};
      if (f.error) { setAviso({ texto: f.error, error: true }); return; }
      const l = { filas: body.filas || [], avisos: [] };
      setDiario(l);
      setAviso({ texto: `${f.nombre}: ${l.filas.length} filas entre ${dia(rango.desde)} y ${dia(rango.hasta)} (de ${f.total} en total).` });
      setBusy(false);
      await cruzarAhora(l);
    } catch (error) { setAviso({ texto: `No se pudo traer el diario: ${error?.message || error}`, error: true }); } finally { setBusy(false); }
  };
  return (
    <div className="recibos-bandeja">
      <input ref={ref} type="file" accept=".xlsx,.xls,.csv,.txt" hidden onChange={subir} />
      <p className="small muted">Traé el diario directo de Google (el de prueba, o el real solo para mirar: nunca se escribe) o subí una copia de la hoja «Recibos». Se cruza por importe y fecha (±3 días) con los pagos confirmados de la app. En «Por revisar» cada comprobante ya avisa si su Nº está en el diario.</p>
      <div className="billing-filters">
        <label className="small">Desde <input type="date" value={rango.desde} onChange={(e) => e.target.value && setRango((r) => ({ ...r, desde: e.target.value }))} /></label>
        <label className="small">Hasta <input type="date" value={rango.hasta} onChange={(e) => e.target.value && setRango((r) => ({ ...r, hasta: e.target.value }))} /></label>
        <button type="button" className="primary" disabled={busy} onClick={() => traer("prueba")}>Traer el diario de prueba</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => traer("real")}>Traer el DIARIO real (solo lectura)</button>
        <button type="button" className="secondary" onClick={() => ref.current?.click()}><Upload size={15} aria-hidden="true" /> Subir copia</button>
        {diario?.filas?.length > 0 && <button type="button" className="secondary" disabled={busy} onClick={() => cruzarAhora()}>{busy ? "Cruzando…" : "Volver a cruzar"}</button>}
      </div>
      <Aviso aviso={aviso} />
      {cruce && <>
        <div className="metric-grid">
          <article className="metric-card"><span>Coinciden</span><strong>{cruce.coinciden.length}</strong><small>de {cruce.totalDiario} del diario</small></article>
          <article className="metric-card"><span>En la app y no en el diario</span><strong>{cruce.faltaEnDiario.length}</strong><small>¿se les pasó cargarlo?</small></article>
          <article className="metric-card"><span>En el diario y no en la app</span><strong>{cruce.faltaEnApp.length}</strong><small>no llegó el comprobante</small></article>
        </div>
        {cruce.faltaEnDiario.length > 0 && <details className="cobros-borrador" open><summary>En la app y no en el diario ({cruce.faltaEnDiario.length})</summary>
          <PagedTable rows={cruce.faltaEnDiario} label="pagos" head={<><tr><th scope="col">Fecha</th><th scope="col">Cliente</th><th scope="col">Comprobante y Nº</th><th scope="col" className="num">Importe</th></tr></>} renderRow={(p) => <tr key={p.id}><td data-label="Fecha">{dia(p.fecha)}</td><td data-label="Cliente">{p.cliente}</td><td data-label="Comprobante" className="small">{comprobanteApp(p)}</td><td data-label="Importe" className="num">{ars(p.importe)}</td></tr>} />
        </details>}
        {cruce.faltaEnApp.length > 0 && <details className="cobros-borrador" open><summary>En el diario y no en la app ({cruce.faltaEnApp.length})</summary>
          <PagedTable rows={cruce.faltaEnApp} label="filas" head={<><tr><th scope="col">Fila</th><th scope="col">Fecha</th><th scope="col">Cliente</th><th scope="col">Comprobante y Nº</th><th scope="col">Recibo</th><th scope="col">Cuenta</th><th scope="col" className="num">Importe</th></tr></>} renderRow={(f) => <tr key={f.fila}><td data-label="Fila">{f.fila}</td><td data-label="Fecha">{dia(f.fecha)}</td><td data-label="Cliente">{f.cliente}</td><td data-label="Comprobante" className="small">{comprobanteDiario(f)}</td><td data-label="Recibo" className="small">{f.recibo || "—"}</td><td data-label="Cuenta" className="small">{f.cuenta}</td><td data-label="Importe" className="num">{ars(f.importe)}</td></tr>} />
        </details>}
        {cruce.coinciden.length > 0 && <details className="cobros-borrador"><summary>Coinciden ({cruce.coinciden.length})</summary>
          <PagedTable rows={cruce.coinciden} label="pagos" head={<><tr><th scope="col">Fecha</th><th scope="col">Cliente</th><th scope="col">En la app</th><th scope="col">En el diario</th><th scope="col">Recibo</th><th scope="col" className="num">Importe</th></tr></>} renderRow={(x) => <tr key={`${x.diario?.fila}-${x.app?.id}`}><td data-label="Fecha">{dia(x.app?.fecha || x.diario?.fecha)}</td><td data-label="Cliente">{x.app?.cliente || x.diario?.cliente}</td><td data-label="En la app" className="small">{comprobanteApp(x.app || {})}</td><td data-label="En el diario" className="small">{comprobanteDiario(x.diario || {})} · fila {x.diario?.fila}</td><td data-label="Recibo" className="small">{x.diario?.recibo || "—"}</td><td data-label="Importe" className="num">{ars(x.app?.importe ?? x.diario?.importe)}</td></tr>} />
        </details>}
        <div className="recibos-botones"><button type="button" className="secondary" onClick={() => bajarCsv(`cruce-diario-${rango.desde}-${rango.hasta}.csv`, [["Resultado", "Fecha", "Cliente", "Comprobante y Nº", "Recibo", "Importe", "Fila del diario"], ...cruce.coinciden.map((x) => ["Coincide", x.diario.fecha, x.diario.cliente, comprobanteDiario(x.diario), x.diario.recibo || "", String(x.diario.importe).replace(".", ","), x.diario.fila]), ...cruce.faltaEnDiario.map((p) => ["Falta en el diario", p.fecha, p.cliente, comprobanteApp(p), "", String(p.importe).replace(".", ","), ""]), ...cruce.faltaEnApp.map((f) => ["Falta en la app", f.fecha, f.cliente, comprobanteDiario(f), f.recibo || "", String(f.importe).replace(".", ","), f.fila])])}>Descargar CSV</button></div>
      </>}
    </div>
  );
}
