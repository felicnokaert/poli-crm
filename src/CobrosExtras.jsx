import { useState } from "react";
import { AlertTriangle, KeyRound, Link2, MessageSquarePlus } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import {
  cambiarEnlace, crearEnlace, cuentasDeHoy, datosEntrenamiento, enlaceVencido, entrenamientoLector,
  enviarComentario, itemsDeHoy, listarEnlaces, marcarComentario, marcarCopias, resumenEntrenamiento, urlCarga,
} from "./cobros-extra.mjs";
import { Aviso, Copiar, SinBase, ars, dia, useCobros, useLoad } from "./CobrosParts.jsx";

// Cobros → Hoy, Entrenamiento, Enlaces de carga, Diagnóstico y Claves de API (03/12): lo que faltaba de PoliRecibos,
// dentro de la app. La lógica y las consultas están en src/cobros-extra.mjs.

const fecha = (iso) => (iso ? new Date(iso).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short", timeStyle: "short" }) : "");

function Estado({ load, children, vacio }) {
  if (load.loading && !load.data) return <p className="muted">Cargando…</p>;
  if (load.error) return <p className="recibos-error">No se pudo leer: {load.error}</p>;
  if (vacio) return vacio;
  return children;
}

// ─────────────────────────── Hoy ───────────────────────────

export function CobrosHoy({ client, irA, tiene = null }) {
  const { db } = useCobros(client);
  const datos = useLoad(() => cuentasDeHoy(db), "hoy", !!db);
  if (!db) return <SinBase />;
  const { pendientes, alDia, sinDato } = itemsDeHoy(datos.data || {});
  return (
    <div className="recibos-bandeja">
      <div className="billing-filters">
        <p className="small muted cobros-crece">Lo que hay que hacer en Cobros, de lo más urgente a lo menos. Lo que está en cero ya está al día.</p>
        <button type="button" className="secondary" onClick={datos.reload}>Actualizar</button>
      </div>
      <Estado load={datos}>
        {pendientes.length === 0 ? <p className="form-notice"><span className="purchasing-chip is-ok">Todo al día</span> No hay nada urgente para hacer hoy.</p> : (
          <ul className="cobros-hoy">
            {pendientes.map((i) => (
              <li key={i.clave} className={`cobros-hoy-item${i.urgente ? " is-urgente" : ""}`}>
                <div className="cobros-hoy-cabeza">
                  <strong>{i.titulo}</strong>
                  <span className={`purchasing-chip ${i.urgente ? "is-sin-stock" : "is-bajo"}`}>{i.urgente ? <AlertTriangle size={12} aria-hidden="true" /> : null} {i.cantidad}</span>
                </div>
                <p className="small muted">{i.detalle}</p>
                {irA && (!tiene || tiene(i.tab)) && <button type="button" className="secondary small" onClick={() => irA(i.tab)}>{i.accion} →</button>}
              </li>
            ))}
          </ul>
        )}
        {alDia.length > 0 && (
          <details className="cobros-borrador">
            <summary>Al día ({alDia.length})</summary>
            <ul className="cobros-al-dia small muted">{alDia.map((i) => <li key={i.clave}><span className="purchasing-chip is-ok">0</span> {i.titulo}</li>)}</ul>
          </details>
        )}
        {sinDato.length > 0 && <p className="small muted">No se pudo calcular: {sinDato.map((i) => i.titulo.toLowerCase()).join("; ")}.</p>}
      </Estado>
    </div>
  );
}

// ─────────────────────────── Entrenamiento ───────────────────────────

function MedidorCampos({ campos, vacio }) {
  if (!campos.length) return <p className="small muted">{vacio}</p>;
  return (
    <ul className="cobros-lista">
      {campos.map((c) => (
        <li key={c.campo} className="cobros-medidor-fila">
          <b>{c.nombre}</b>
          <span className="cobros-medidor" aria-hidden="true"><span style={{ width: `${c.pct}%` }} /></span>
          <span className="small muted">{c.veces} {c.veces === 1 ? "vez" : "veces"} · {c.pct} % de los pagos</span>
        </li>
      ))}
    </ul>
  );
}

// 5/12: lo que aprendió el lector en el entrenamiento intensivo (reglas de los expertos y prueba contra pagos confirmados).
// Solo se ve; se maneja en Configuración → Asistente → Entrenamiento intensivo → Recibos (administradores).
function LectorEntrenado({ datos }) {
  if (!datos) return null;
  const prueba = datos.prueba;
  return (
    <>
      <h3 className="cobros-h3">Entrenamiento del lector</h3>
      <p className="small muted">{datos.reglas} reglas de lectura aprobadas por los expertos (e-cheq, cheques, transferencias de cada banco, órdenes de pago con retenciones, lo que no es un pago). Cada lectura nueva usa las que le corresponden.</p>
      {prueba?.porCampo?.length > 0 && (
        <>
          <p className="small muted">Prueba contra {prueba.leidos} pagos ya confirmados (sin tocarlos){prueba.perfectos != null ? `: ${prueba.perfectos} % sin ningún error` : ""}.</p>
          <ul className="cobros-lista">
            {prueba.porCampo.map((c) => (
              <li key={c.campo} className="cobros-medidor-fila">
                <b>{c.nombre}</b>
                <span className="cobros-medidor" aria-hidden="true"><span style={{ width: `${c.pct || 0}%` }} /></span>
                <span className="small muted">{c.pct} % acertado · {c.ok} de {c.total}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

export function CobrosEntrenamiento({ client }) {
  const { db } = useCobros(client);
  const datos = useLoad(() => datosEntrenamiento(db), "entrenamiento", !!db);
  const lector = useLoad(() => entrenamientoLector(client), "entrenamiento-lector", !!client?.from);
  const [verResueltos, setVerResueltos] = useState(false);
  const [aviso, setAviso] = useState(null);
  if (!db) return <SinBase />;
  const d = datos.data || { correcciones: [], comentarios: [] };
  const resumen = resumenEntrenamiento(d.correcciones, d.revisados);
  const pagosCorregidos = new Set(d.correcciones.map((f) => f.pago_id)).size;
  const comentarios = (d.comentarios || []).filter((c) => verResueltos || !c.resuelto);
  const marcar = async (c) => {
    try { await marcarComentario(db, c.id, !c.resuelto); datos.reload(); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  return (
    <div className="recibos-bandeja">
      <p className="small muted">Qué corrige la gente sobre lo que la app leyó o sugirió y lo que el equipo escribió en «¿Falta algo?». Cada corrección de importe, fecha, forma de pago, moneda o Nº de operación se usa como ejemplo la próxima vez que la IA lee un comprobante (hasta 12 por lectura, los más parecidos primero).</p>
      <Aviso aviso={aviso} />
      <Estado load={datos}>
        <div className="metric-grid">
          <article className="metric-card"><span>Pagos en la app</span><strong>{d.total ?? "—"}</strong></article>
          <article className="metric-card"><span>Pagos corregidos</span><strong>{pagosCorregidos}</strong><small>con al menos un dato cambiado</small></article>
          <article className="metric-card"><span>Confirmados</span><strong>{d.revisados ?? "—"}</strong></article>
          <article className="metric-card"><span>Ejemplos para la IA</span><strong>{resumen.ejemplos}</strong><small>correcciones de lectura</small></article>
          {d.ia && <article className="metric-card"><span>Lecturas con IA este mes</span><strong>{d.ia.lecturas}</strong><small>US$ {d.ia.usd.toLocaleString("es-AR", { minimumFractionDigits: 2 })}</small></article>}
        </div>

        <LectorEntrenado datos={lector.data} />

        <h3 className="cobros-h3">Lo que dice el equipo</h3>
        {d.comentarios === null ? <p className="small muted">No se pudieron leer los comentarios.</p> : (
          <>
            <label className="cobros-inline small"><input type="checkbox" checked={verResueltos} onChange={(e) => setVerResueltos(e.target.checked)} /> Ver también los resueltos</label>
            {!comentarios.length ? <p className="small muted">No hay comentarios {verResueltos ? "" : "pendientes "}todavía.</p> : (
              <ul className="cobros-lista">
                {comentarios.map((c) => (
                  <li key={c.id} className={c.resuelto ? "is-inactiva" : ""}>
                    <span className="cobros-texto">{c.texto}</span>
                    <span className="small muted">{c.por || "—"} · {c.pagina || ""} · {dia(c.created_at)}</span>
                    <button type="button" className="secondary small" onClick={() => marcar(c)}>{c.resuelto ? "Volver a pendiente" : "Marcar resuelto"}</button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        <h3 className="cobros-h3">Qué corrige la gente de lo que leyó la IA</h3>
        <MedidorCampos campos={resumen.lectura} vacio="Todavía no hay correcciones de lectura. Aparecen cuando alguien cambia el importe, la fecha, la forma de pago, la moneda o el Nº de operación al revisar un pago." />
        <h3 className="cobros-h3">Qué asigna la persona (cliente, empresa, cuenta)</h3>
        <MedidorCampos campos={resumen.asignacion} vacio="Todavía no hay cambios de cliente, empresa o cuenta." />

      </Estado>
    </div>
  );
}

// ─────────────────────────── Enlaces de carga ───────────────────────────
// 11/12 (Felipe: «el cliente no lo va a usar nunca, sacalo»): ya no es una pestaña y la carga pública está apagada
// (lib/cobros-carga.mjs, COBROS_CARGA_PUBLICA). El componente queda por si se vuelve a usar; la tabla no se borró.

export function CobrosEnlaces({ client }) {
  const { db, user } = useCobros(client);
  const lista = useLoad(() => listarEnlaces(db), "enlaces", !!db);
  const [form, setForm] = useState({ nombre: "", dias: "" });
  const [aviso, setAviso] = useState(null);
  const [nuevo, setNuevo] = useState("");
  const [busy, setBusy] = useState(false);
  if (!db) return <SinBase />;
  const origin = typeof window !== "undefined" ? window.location.origin : "https://app.grupopoliplast.com.ar";
  const crear = async (event) => {
    event.preventDefault();
    setBusy(true); setAviso(null); setNuevo("");
    try {
      const r = await crearEnlace(db, { ...form, user });
      if (!r.ok) setAviso({ texto: r.aviso, error: true });
      else { setNuevo(urlCarga(origin, r.token)); setForm({ nombre: "", dias: "" }); lista.reload(); }
    } catch (error) { setAviso({ texto: `No se pudo crear: ${error?.message || error}`, error: true }); } finally { setBusy(false); }
  };
  const cambiar = async (e) => {
    try { await cambiarEnlace(db, e.id, !e.activo); lista.reload(); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  const enlaces = lista.data || [];
  return (
    <div className="recibos-bandeja">
      <p className="small muted">Un enlace deja que un cliente o un vendedor mande comprobantes de pago sin tener usuario: abre una página de la app para subir la foto o el PDF, y el comprobante entra a «Por revisar». Desactivarlo corta el acceso al instante.</p>
      <form className="recibos-editor" onSubmit={crear}>
        <div className="recibos-campos">
          <label className="recibos-ancho">¿Para quién es?<input value={form.nombre} maxLength={80} onChange={(e) => setForm((f) => ({ ...f, nombre: e.target.value }))} placeholder="Ej. Metalúrgica Sur · Vendedor Juan" /></label>
          <label>Vence en (días)<input type="number" min={0} max={365} inputMode="numeric" value={form.dias} onChange={(e) => setForm((f) => ({ ...f, dias: e.target.value }))} placeholder="sin vencer" /></label>
        </div>
        <div className="recibos-botones"><button type="submit" className="primary" disabled={busy || !form.nombre.trim()}><Link2 size={15} aria-hidden="true" /> {busy ? "Creando…" : "Crear enlace"}</button></div>
      </form>
      {nuevo && <div className="cobros-casilla"><span className="small">Enlace listo. Mandáselo por WhatsApp o mail:</span><code className="cobros-corta">{nuevo}</code><Copiar texto={nuevo} label="Copiar enlace" className="primary" /></div>}
      <Aviso aviso={aviso} />
      <Estado load={lista} vacio={lista.data && !enlaces.length ? <p className="muted">Todavía no hay enlaces.</p> : null}>
        <div className="recibos-pagos">
          {enlaces.map((e) => {
            const vencido = enlaceVencido(e);
            const deTrabajo = e.tipo === "admin";
            const sirve = e.activo && !vencido && !deTrabajo;
            return (
              <article key={e.id} className={`recibos-pago${sirve ? "" : " is-inactiva"}`}>
                <header className="recibos-pago-head">
                  <div><strong>{e.nombre}</strong><span className="muted small"> · {e.cargados} {e.cargados === 1 ? "comprobante" : "comprobantes"}{e.vence_at ? ` · vence ${fecha(e.vence_at)}` : " · no vence"}{e.ultimo_uso ? ` · último uso ${fecha(e.ultimo_uso)}` : ""}</span></div>
                  <div className="recibos-pago-chips">
                    {deTrabajo ? <span className="purchasing-chip">De trabajo (ya no se usa)</span> : <span className="purchasing-chip">Carga</span>}
                    {!e.activo ? <span className="purchasing-chip is-sin-stock">Desactivado</span> : vencido ? <span className="purchasing-chip is-bajo">Vencido</span> : null}
                  </div>
                </header>
                <div className="recibos-botones">
                  {sirve && <Copiar texto={urlCarga(origin, e.token)} label="Copiar enlace" />}
                  <button type="button" className={e.activo ? "danger-link" : "secondary"} onClick={() => cambiar(e)}>{e.activo ? "Desactivar" : "Reactivar"}</button>
                </div>
              </article>
            );
          })}
        </div>
      </Estado>
    </div>
  );
}

// ─────────────────────────── Diagnóstico ───────────────────────────

export function CobrosDiagnostico({ client }) {
  const { db } = useCobros(client);
  const unidades = useLoad(async () => {
    const { data, error } = await db.from("unidades_negocio").select("id,codigo,nombre,tipo").order("codigo");
    if (error) throw new Error(error.message);
    return data || [];
  }, "unidades", !!db);
  const sync = useLoad(async () => {
    const { data } = await db.from("sincronizaciones").select("unidad_id,tipo,ultima_at");
    return data || [];
  }, "sync", !!db);
  const [f, setF] = useState({ empresa: "POLIPLAST", q: "", desde: "" });
  const [res, setRes] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!db) return <SinBase />;
  const emisoras = (unidades.data || []).filter((u) => ["POLIPLAST", "POLIOCHO", "BENOSILIO", "FOAMFACTORY"].includes(u.codigo));
  const consultar = async (event) => {
    event.preventDefault();
    setBusy(true); setAviso(null); setRes(null);
    try {
      const response = await adminFetch({ action: "recibos", op: "diagnostico", empresa: f.empresa, q: f.q, desde: f.desde || undefined });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || body.ok === false) { setAviso({ texto: body.error || `El servidor respondió ${response.status}.`, error: true }); return; }
      const unidad = emisoras.find((u) => u.codigo === f.empresa);
      const comprobantes = await marcarCopias(db, client, { empresa: f.empresa, unidadId: unidad?.id, comprobantes: body.comprobantes || [] });
      setRes({ ...body, comprobantes });
    } catch (error) { setAviso({ texto: `No se pudo consultar: ${error?.message || error}`, error: true }); } finally { setBusy(false); }
  };
  const ultima = (unidadId) => (sync.data || []).find((s) => s.unidad_id === unidadId && s.tipo === "facturas")?.ultima_at;
  return (
    <div className="recibos-bandeja">
      <p className="small muted">Consulta Contabilium en vivo (solo lectura) por un cliente y muestra sus comprobantes recientes, marcando si ya están en la copia de Cobros y en la del CRM. Sirve para saber si algo que falta no existe en Contabilium o solo no se copió.</p>
      {emisoras.length > 0 && (
        <div className="metric-grid">
          {emisoras.map((u) => {
            const at = ultima(u.id);
            const viejo = !at || Date.now() - Date.parse(at) > 2 * 86400000;
            return <article key={u.id} className="metric-card"><span>{u.codigo}</span><strong className={viejo ? "recibos-error" : ""}>{at ? dia(at) : "nunca"}</strong><small>copia de facturas de Cobros{viejo ? " · vieja" : ""}</small></article>;
          })}
        </div>
      )}
      <form className="recibos-editor" onSubmit={consultar}>
        <div className="recibos-campos">
          <label>Empresa<select value={f.empresa} onChange={(e) => setF((x) => ({ ...x, empresa: e.target.value }))}>{(emisoras.length ? emisoras.map((u) => u.codigo) : ["POLIPLAST", "POLIOCHO", "BENOSILIO", "FOAMFACTORY"]).map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
          <label className="recibos-ancho">Cliente (nombre o CUIT)<input value={f.q} onChange={(e) => setF((x) => ({ ...x, q: e.target.value }))} autoComplete="off" /></label>
          <label>Desde (opcional, hasta 92 días)<input type="date" value={f.desde} onChange={(e) => setF((x) => ({ ...x, desde: e.target.value }))} /></label>
        </div>
        <div className="recibos-botones"><button type="submit" className="primary" disabled={busy || f.q.trim().length < 3}>{busy ? "Consultando Contabilium…" : "Consultar Contabilium"}</button></div>
      </form>
      <Aviso aviso={aviso} />
      {res && (!res.clientes.length ? <p className="muted">Contabilium no encontró ese cliente en {res.empresa}.</p> : (
        <>
          <p className="small muted">Comprobantes de {res.empresa} desde {dia(res.desde)} ({res.total} revisados{res.cortado ? "; se cortó antes de terminar: acotá la fecha" : ""}). Clientes: {res.clientes.map((c) => `${c.razon_social}${c.cuit ? ` (CUIT ${c.cuit})` : ""}`).join(" · ")}.</p>
          {!res.comprobantes.length ? <p className="muted">Sin comprobantes de ese cliente en esas fechas.</p> : (
            <div className="table-scroll"><table className="billing-table">
              <thead><tr><th scope="col">Comprobante</th><th scope="col">Fecha</th><th scope="col" className="num">Total</th><th scope="col" className="num">Saldo</th><th scope="col">Copia de Cobros</th><th scope="col">Copia del CRM</th></tr></thead>
              <tbody>{res.comprobantes.map((c) => (
                <tr key={c.id}>
                  <td data-label="Comprobante"><b>{c.tipo}</b> {c.numero}</td>
                  <td data-label="Fecha">{dia(c.fecha)}</td>
                  <td data-label="Total" className="num">{c.total == null ? "—" : ars(c.total)}</td>
                  <td data-label="Saldo" className="num">{c.saldo == null ? "—" : ars(c.saldo)}</td>
                  <td data-label="Copia de Cobros"><span className={`purchasing-chip ${c.enCobros ? "is-ok" : "is-sin-stock"}`}>{c.enCobros ? "Está" : "NO está"}</span></td>
                  <td data-label="Copia del CRM"><span className={`purchasing-chip ${c.enCrm ? "is-ok" : "is-bajo"}`}>{c.enCrm ? "Está" : "No está"}</span></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </>
      ))}
    </div>
  );
}

// ─────────────────────────── ¿Falta algo? ───────────────────────────

export function FaltaAlgo({ client, pagina }) {
  const { db, por } = useCobros(client);
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState("");
  const [aviso, setAviso] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!db) return null;
  const mandar = async () => {
    setBusy(true);
    try {
      const r = await enviarComentario(db, { texto, pagina, por });
      setAviso({ texto: r.aviso, error: !r.ok });
      if (r.ok) { setTexto(""); setAbierto(false); }
    } finally { setBusy(false); }
  };
  return (
    <div className="cobros-falta">
      {!abierto ? <button type="button" className="secondary small" onClick={() => { setAbierto(true); setAviso(null); }}><MessageSquarePlus size={14} aria-hidden="true" /> ¿Falta algo? Mandanos una idea</button> : (
        <div className="recibos-editor">
          <label className="recibos-ancho small">¿Qué te falta, qué te confunde o qué harías distinto en esta pantalla? Lo lee Felipe.<textarea rows={3} value={texto} maxLength={2000} onChange={(e) => setTexto(e.target.value)} /></label>
          <div className="recibos-botones">
            <button type="button" className="primary small" disabled={busy || texto.trim().length < 3} onClick={mandar}>{busy ? "Mandando…" : "Mandar"}</button>
            <button type="button" className="secondary small" onClick={() => setAbierto(false)}>Cancelar</button>
          </div>
        </div>
      )}
      <Aviso aviso={aviso} />
    </div>
  );
}
