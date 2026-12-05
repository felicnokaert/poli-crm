// Tesorería → «Qué hacer con la plata» (07/12). Solo administradores y Gerencia (el servidor contesta 403 al resto y el
// bloque no se muestra). Foto del mercado del día, plata sin usar estimada, recomendaciones de Administración y finanzas
// (aprobar / descartar / responder, como en la Mesa) y «Compromisos que la app no ve» (los carga un administrador).
// Nada se invierte ni se mueve desde la app. Lógica en src/tesoreria-inversiones.mjs; servidor en lib/tesoreria-inversiones.mjs.
import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { AVISO_NO_ES_ASESORAMIENTO, COMPROMISO_TIPOS, cleanCompromisos, mercadoFilas, parseMonto, tipoLabel } from "./tesoreria-inversiones.mjs";
import { CATEGORIAS_BASE } from "./gastos.mjs";

const money = (n, moneda = "ARS") => `${moneda === "USD" ? "US$" : "$"} ${Math.round(Number(n) || 0).toLocaleString("es-AR")}`;
const ddmm = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : "");
const EMPTY = { concepto: "", tipo: "credito", monto: "", moneda: "ARS", fecha: "", repite: "", caja: "", categoria: "" };

function Recomendacion({ item, onResolve, busy }) {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState("");
  const enEstudio = item.estado === "en_estudio";
  return (
    <li className="tes-inv-reco">
      <div className="tes-inv-reco-head">
        <strong>{item.titulo}</strong>
        <span className="muted small">{enEstudio ? "En estudio (la ve el CEO a la noche)" : "Para decidir"} · {ddmm(String(item.creado || "").slice(0, 10))}</span>
      </div>
      {item.detalle ? <p className="small tes-inv-reco-det">{item.detalle}</p> : null}
      <div className="tes-inv-actions">
        {item.tipo === "propuesta" ? (
          <>
            <button type="button" className="secondary" disabled={busy} onClick={() => onResolve(item, "aprobado")}>Aprobar</button>
            <button type="button" className="ghost" disabled={busy} onClick={() => onResolve(item, "descartado")}>Descartar</button>
          </>
        ) : null}
        <button type="button" className="ghost" disabled={busy} onClick={() => setAbierto(!abierto)} aria-expanded={abierto}>Responder</button>
      </div>
      {abierto ? (
        <div className="tes-inv-answer">
          <label className="small" htmlFor={`resp-${item.id}`}>Tu respuesta (la mesa la usa en su próxima vuelta)</label>
          <textarea id={`resp-${item.id}`} rows={3} value={texto} onChange={(event) => setTexto(event.target.value)} />
          <button type="button" className="primary" disabled={busy || !texto.trim()} onClick={() => onResolve(item, "respondido", texto)}>Guardar respuesta</button>
        </div>
      ) : null}
    </li>
  );
}

export function TesoreriaInversiones({ fetcher = adminFetch }) {
  const [data, setData] = useState(null);
  const [state, setState] = useState("loading");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [aviso, setAviso] = useState("");

  const call = useCallback(async (body) => {
    const response = await fetcher({ action: "tesoreria-inversiones", ...body });
    const json = await response.json().catch(() => ({}));
    return { status: response.status, json };
  }, [fetcher]);

  const load = useCallback(async () => {
    try {
      const { status, json } = await call({ op: "read" });
      if (status === 401 || status === 403) { setState("hidden"); return; }
      if (status !== 200) { setError(json.error || "No se pudo leer."); setState("error"); return; }
      setData(json); setState("ready");
    } catch (err) { setError(String(err?.message || err)); setState("error"); }
  }, [call]);
  useEffect(() => { load(); }, [load]);

  if (state === "hidden") return null;
  if (state === "loading") return <div className="tes-inv"><h3>Qué hacer con la plata</h3><p className="muted small">Cargando…</p></div>;
  if (state === "error") return <div className="tes-inv"><h3>Qué hacer con la plata</h3><p className="muted small">No se pudo leer: {error}</p></div>;

  const resolve = async (item, estado, respuesta = "") => {
    setBusy(true); setAviso("");
    try {
      const { status, json } = await call({ op: "resolve", id: item.id, estado, respuesta });
      if (status !== 200) { setAviso(json.error || "No se guardó."); return; }
      setAviso(estado === "aprobado" ? "Aprobada: queda anotada para la mesa." : estado === "descartado" ? "Descartada." : "Respuesta guardada.");
      await load();
    } finally { setBusy(false); }
  };
  const saveList = async (items) => {
    setBusy(true); setAviso("");
    try {
      const { status, json } = await call({ op: "save-compromisos", items });
      if (status !== 200) { setAviso(json.error || "No se guardó."); return false; }
      setAviso("Compromisos guardados.");
      await load();
      return true;
    } finally { setBusy(false); }
  };
  const add = async (event) => {
    event.preventDefault();
    if (!form.concepto.trim() || !parseMonto(form.monto)) { setAviso("Completá qué es y el monto."); return; }
    const next = cleanCompromisos([...(data.manuales || []), { ...form, id: `c-${Date.now().toString(36)}` }]);
    if (await saveList(next)) setForm(EMPTY);
  };
  const remove = (id) => saveList((data.manuales || []).filter((row) => row.id !== id));
  const refresh = async () => {
    setBusy(true); setAviso("");
    try {
      const { status, json } = await call({ op: "refresh" });
      setAviso(status === 200 ? `Mercado actualizado${json.errors?.length ? ` (no respondió: ${json.errors.map((e) => e.split(":")[0]).join(", ")})` : ""}.` : json.error || "No se pudo actualizar.");
      await load();
    } finally { setBusy(false); }
  };

  const filas = mercadoFilas(data.mercado);
  const sinUsar = data.sinUsar;
  const compromisos = data.compromisos || { lineas: [], total: { ARS: 0, USD: 0 }, avisos: [] };
  return (
    <div className="tes-inv" aria-label="Qué hacer con la plata">
      <h3>Qué hacer con la plata</h3>
      <p className="muted small">{AVISO_NO_ES_ASESORAMIENTO}</p>

      <div className="tes-inv-sinusar">
        <span className="tes-hoy-label">Plata sin usar estimada · próximos {compromisos.dias || 30} días</span>
        {sinUsar ? (
          <div className="tes-hoy-nums">
            <strong className={sinUsar.ARS < 0 ? "gerencia-down" : ""}>{money(sinUsar.ARS)}</strong>
            <strong className={sinUsar.USD < 0 ? "gerencia-down" : ""}>{money(sinUsar.USD, "USD")}</strong>
          </div>
        ) : <p className="muted small">No se pudo leer lo disponible (cajas de Cobros).</p>}
        <p className="muted small">
          Disponible {data.disponible ? `${money(data.disponible.ARS)} y ${money(data.disponible.USD, "USD")}` : "—"} menos compromisos {money(compromisos.total.ARS)} y {money(compromisos.total.USD, "USD")}. Pesos y dólares van separados. Negativo = falta plata.
        </p>
        {compromisos.lineas.length ? (
          <ul className="tes-inv-lineas small">{compromisos.lineas.map((row, index) => (
            <li key={`${row.origen}-${row.id || index}`}><span>{row.texto}{row.fecha ? ` · vence ${ddmm(row.fecha)}` : ""}</span><span className="num">{money(row.monto, row.moneda)}</span></li>
          ))}</ul>
        ) : <p className="muted small">La app no ve compromisos en los próximos 30 días.</p>}
        {compromisos.avisos?.map((text) => <p key={text} className="muted small">Ojo: {text}</p>)}
        {compromisos.aCobrar ? <p className="muted small">{compromisos.aCobrar.texto}: {money(compromisos.aCobrar.monto)}.</p> : null}
      </div>

      <div className="tes-inv-recos">
        <h4>Lo que recomienda Administración y finanzas</h4>
        {data.pregunta ? (
          <ul className="tes-inv-list"><Recomendacion item={data.pregunta} onResolve={resolve} busy={busy} /></ul>
        ) : null}
        {data.propuestas?.length ? (
          <ul className="tes-inv-list">{data.propuestas.map((item) => <Recomendacion key={item.id} item={item} onResolve={resolve} busy={busy} />)}</ul>
        ) : !data.pregunta ? <p className="muted small">Todavía no hay recomendaciones. La mesa las arma con el mercado del día y lo que está comprometido.</p> : null}
      </div>

      <div className="tes-inv-mercado">
        <h4>Mercado hoy {data.mercado?.dia ? <small className="muted">· foto del {ddmm(data.mercado.dia)}</small> : null}</h4>
        {filas.length ? (
          <div className="table-scroll"><table className="sales-history-table gerencia-table tes-table">
            <thead><tr><th scope="col">Fondo o tasa</th><th scope="col" className="num">Rendimiento</th><th scope="col" className="num">Fecha</th><th scope="col">Fuente</th></tr></thead>
            <tbody>{filas.map((row) => (
              <tr key={row.key}>
                <td data-label="Fondo o tasa"><strong>{row.nombre}</strong>{row.detalle ? <span className="muted small"> · {row.detalle}</span> : null}</td>
                <td data-label="Rendimiento" className="num">{row.valor}</td>
                <td data-label="Fecha" className="num">{ddmm(row.fecha)}{row.viejo ? <span className="muted small"> (viejo)</span> : null}</td>
                <td data-label="Fuente" className="small">{row.fuente}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <p className="muted small">Todavía no hay datos del mercado: se leen solos de lunes a viernes a las 10:33.</p>}
        {data.mercado?.sinFuente?.length ? <p className="muted small">Sin dato automático: {data.mercado.sinFuente.join("; ")}.</p> : null}
        {data.canEdit ? <button type="button" className="ghost" disabled={busy} onClick={refresh}>Actualizar el mercado ahora</button> : null}
      </div>

      <div className="tes-inv-manual">
        <h4>Compromisos que la app no ve</h4>
        <p className="muted small">Cuotas de créditos, impuestos, proveedores que no están en Compras. La mesa los descuenta antes de recomendar. Si elegís la caja, la proyección lo resta de esa caja; si elegís la categoría de gasto, esa categoría ya no se suma en «gastos habituales» (para no contarla dos veces). Los sueldos los calcula RRHH cuando tiene la escala cargada.{data.manualesAt ? ` Actualizado el ${ddmm(String(data.manualesAt).slice(0, 10))}.` : ""}</p>
        {data.manuales?.length ? (
          <ul className="tes-inv-lineas small">{data.manuales.map((row) => (
            <li key={row.id}>
              <span>{tipoLabel(row.tipo)}: {row.concepto}{row.fecha ? ` · ${row.repite === "mensual" ? "todos los meses, día" : "vence"} ${row.repite === "mensual" ? row.fecha.slice(8, 10) : ddmm(row.fecha)}` : ""}{row.caja ? ` · sale de ${(data.cajas || []).find((caja) => caja.id === row.caja)?.nombre || "una caja"}` : ""}</span>
              <span className="num">{money(row.monto, row.moneda)}</span>
              {data.canEdit ? <button type="button" className="link-button" disabled={busy} onClick={() => remove(row.id)} aria-label={`Quitar ${row.concepto}`}>Quitar</button> : null}
            </li>
          ))}</ul>
        ) : <p className="muted small">No hay ninguno cargado.</p>}
        {data.canEdit ? (
          <form className="tes-inv-form" onSubmit={add}>
            <label>Qué es<input value={form.concepto} onChange={(event) => setForm({ ...form, concepto: event.target.value })} placeholder="Ej.: cuota préstamo Galicia" /></label>
            <label>Tipo<select value={form.tipo} onChange={(event) => setForm({ ...form, tipo: event.target.value })}>{COMPROMISO_TIPOS.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}</select></label>
            <label>Monto<input inputMode="decimal" value={form.monto} onChange={(event) => setForm({ ...form, monto: event.target.value })} placeholder="1.250.000" /></label>
            <label>Moneda<select value={form.moneda} onChange={(event) => setForm({ ...form, moneda: event.target.value })}><option value="ARS">Pesos</option><option value="USD">Dólares</option></select></label>
            <label>Vence<input type="date" value={form.fecha} onChange={(event) => setForm({ ...form, fecha: event.target.value })} /></label>
            <label>Sale de la caja<select value={form.caja} onChange={(event) => setForm({ ...form, caja: event.target.value })}><option value="">Sin elegir</option>{(data.cajas || []).filter((caja) => caja.moneda === form.moneda).map((caja) => <option key={caja.id} value={caja.id}>{caja.nombre}</option>)}</select></label>
            <label>Es un gasto de<select value={form.categoria} onChange={(event) => setForm({ ...form, categoria: event.target.value })}><option value="">Ninguna categoría</option>{CATEGORIAS_BASE.map((cat) => <option key={cat.id} value={cat.id}>{cat.nombre}</option>)}</select></label>
            <label className="tes-inv-check"><input type="checkbox" checked={form.repite === "mensual"} onChange={(event) => setForm({ ...form, repite: event.target.checked ? "mensual" : "" })} /> Todos los meses</label>
            <button type="submit" className="primary" disabled={busy}>Sumar compromiso</button>
          </form>
        ) : <p className="muted small">Los carga un administrador.</p>}
      </div>
      {aviso ? <p className="small" role="status">{aviso}</p> : null}
      {data.errores?.length ? <p className="muted small">No se pudo leer: {data.errores.map((text) => text.split(":")[0]).join(", ")}.</p> : null}
    </div>
  );
}
