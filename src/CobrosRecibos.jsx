import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { FileText, Mail, Upload } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { mailRecibo, validarMails, whatsappRecibo } from "./cobros-logic.mjs";
import { anularRecibo, catalogosCobros, chequesDeRecibo, corregirNumeroRecibo, detalleDeRecibos, linkPdf, listarRecibos, registrarEnvio, siguienteNumeroRecibo, subirPdfRecibo } from "./cobros-data.mjs";
import { buscarEnDiario, pagosParaBuscar, relacionDiario } from "./cobros-diario-link.mjs";
import { Pager, serverPaged } from "./Pager.jsx";
import { Aviso, Copiar, SinBase, dia, plata, useCobros, useLoad } from "./CobrosParts.jsx";

const CobrosHistorial = lazy(() => import("./CobrosHistorial.jsx").then((m) => ({ default: m.CobrosHistorial })));
const CobrosDiario = lazy(() => import("./CobrosConciliacion.jsx").then((m) => ({ default: m.CobrosDiario })));

// 11/12 (Felipe: «Recibos emitidos, Cruce con el diario e Historial de cobranzas son 3 pestañas que sirven para lo mismo»):
// UNA pestaña «Recibos». Cada recibo dice en qué empresa se hizo, el cliente, las facturas que cancela (tipo y Nº) y cada
// pago con su forma, su Nº y su relación con el DIARIO. Abajo, plegados, el cruce del diario por fechas y el historial.
// Cobros → Recibos (03/12): los recibos emitidos (se registran al marcar «recibo emitido» en Cobranzas), con su PDF
// (se sube el que baja de Contabilium) y el envío: por mail desde el Gmail conectado de quien lo manda, con el mail a la
// vista ANTES de mandarlo; por WhatsApp se copia el texto (el CRM no manda WhatsApp).

const PAGE = 20;

async function gmail(op) {
  const response = await adminFetch({ action: "gmail", op });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.ok === false) throw new Error(body.error || `el servidor respondió ${response.status}`);
  return body;
}

/** Casilla de la empresa (info@): desde ahí salen los recibos y el estado de cuenta. Solo un administrador la conecta. */
export function CasillaEmpresa() {
  const estado = useLoad(() => gmail("empresa-status"), "empresa");
  const [aviso, setAviso] = useState(null);
  const e = estado.data;
  const conectar = async () => {
    try { const r = await gmail("empresa-authUrl"); window.open(r.url, "_blank", "noopener"); setAviso({ texto: `Se abrió Google: entrá con ${r.email} (la clave de esa casilla), aceptá y volvé acá a tocar «Actualizar».` }); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  if (estado.loading && !e) return null;
  if (estado.error || !e) return <p className="small muted">No se pudo ver la casilla de la empresa: {estado.error || "sin datos"}.</p>;
  if (e.enabled === false) return <p className="small muted">El envío por Gmail no está configurado en el servidor.</p>;
  // 5/12 (Felipe): «que sea automático»: si info@ anda, no se muestra nada (Conexiones avisa si algo falla).
  if (e.connected && !e.paused && !e.lastError && !aviso) return null;
  return (
    <div className={`cobros-casilla${e.connected && !e.paused ? "" : " is-alerta"}`}>
      <span className="small">{e.connected && !e.paused ? <>Todos los mails de la app (recibos, cuenta corriente, avisos, fichero, Shopify, devoluciones) salen desde <b>{e.email}</b>.</> : <>{e.paused ? <>El envío desde <b>{e.email}</b> está en pausa</> : <>Todavía no se puede mandar desde <b>{e.email}</b></>}: hasta conectarla no sale ningún mail de la app.</>}{e.lastError ? ` (${e.lastError})` : ""}</span>
      {e.canConnect && <button type="button" className="secondary small" onClick={conectar}>{e.connected ? `Volver a conectar ${e.email}` : `Conectar ${e.email}`}</button>}
      {e.canConnect && <button type="button" className="secondary small" onClick={estado.reload}>Actualizar</button>}
      <Aviso aviso={aviso} />
    </div>
  );
}
const ESTADOS = { pendiente: "Pendiente", emitido: "Emitido", error: "Con error", anulado: "Anulado" };

function Envio({ db, storage, recibo, user, onDone }) {
  const cliente = recibo.cliente?.razon_social || "cliente";
  const empresa = recibo.unidad?.nombre || recibo.unidad?.codigo || "Grupo Poliplast";
  const base = mailRecibo({ cliente, empresa, nro: recibo.nro_recibo || "", conCuentaCorriente: !!recibo.cuenta_corriente_pdf_path });
  const [para, setPara] = useState((recibo.cliente?.emails || []).join(", "));
  const [asunto, setAsunto] = useState(base.asunto);
  const [cuerpo, setCuerpo] = useState(base.cuerpo);
  const [aviso, setAviso] = useState(null);
  const [busy, setBusy] = useState(false);
  const mails = validarMails(para);
  const mandar = async () => {
    setBusy(true); setAviso(null);
    try {
      const paths = [recibo.recibo_pdf_path, recibo.cuenta_corriente_pdf_path].filter(Boolean);
      const nombres = { [recibo.recibo_pdf_path]: `Recibo ${recibo.nro_recibo || ""}.pdf`.replace(/\s+/g, " "), ...(recibo.cuenta_corriente_pdf_path ? { [recibo.cuenta_corriente_pdf_path]: "Cuenta corriente.pdf" } : {}) };
      const response = await adminFetch({ action: "recibos", op: "enviar-recibo", to: mails, subject: asunto, body: cuerpo, paths, nombres });
      const body = await response.json().catch(() => ({}));
      const ok = response.ok && body.ok;
      await registrarEnvio(db, { recibo, canal: "email", destino: mails.join(", "), ok, error: ok ? "" : body.error, proveedorId: body.gmailId, user });
      if (!ok) setAviso({ texto: body.error || `No se mandó (${response.status}).`, error: true });
      else if (body.queued) onDone(`Recibo para ${mails.join(", ")} en espera. ${body.aviso || ""}`);
      else onDone(`Recibo mandado a ${mails.join(", ")} desde ${body.from || "Gmail"}.${body.aviso ? ` Ojo: ${body.aviso}` : ""}`);
    } catch (error) {
      setAviso({ texto: `No se mandó: ${error?.message || error}`, error: true });
    } finally { setBusy(false); }
  };
  const valores = useLoad(() => chequesDeRecibo(db, recibo), recibo.id, !!db);
  const wa = whatsappRecibo({ cliente, empresa, nro: recibo.nro_recibo || "", importe: recibo.importe, fecha: recibo.emitido_at?.slice(0, 10), cheques: valores.data || [] });
  const gmailWeb = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(mails.join(","))}&su=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`;
  return (
    <div className="recibos-editor">
      <p className="small muted">Revisá el mail: sale así, desde la casilla de la empresa (info@) con el PDF adjunto.</p>
      <div className="recibos-campos">
        <label className="recibos-ancho">Para (mails del cliente, separados por coma)<input value={para} onChange={(e) => setPara(e.target.value)} placeholder="cliente@empresa.com" /></label>
        <label className="recibos-ancho">Asunto<input value={asunto} onChange={(e) => setAsunto(e.target.value)} /></label>
        <label className="recibos-ancho">Texto<textarea rows={6} value={cuerpo} onChange={(e) => setCuerpo(e.target.value)} /></label>
      </div>
      {!recibo.recibo_pdf_path && <p className="quote-warn small">Primero subí el PDF del recibo.</p>}
      {!(recibo.cliente?.emails || []).length && <p className="small muted">El cliente no tiene mail guardado: escribilo arriba y queda guardado para la próxima vez.</p>}
      <div className="recibos-botones">
        <button type="button" className="primary" disabled={busy || !mails.length || !recibo.recibo_pdf_path} onClick={mandar}><Mail size={15} aria-hidden="true" /> {busy ? "Mandando…" : "Mandar por mail"}</button>
        <a className="secondary cobros-link" href={gmailWeb} target="_blank" rel="noreferrer">Abrir en Gmail (adjuntás el PDF vos)</a>
        <Copiar texto={wa} label="Copiar para WhatsApp" />
      </div>
      <Aviso aviso={aviso} />
    </div>
  );
}

const ESTADOS_FILTRO = [["", "Todos"], ["emitido", "Emitidos"], ["sin-pdf", "Sin PDF"], ["anulado", "Anulados"]];
const VACIO = { q: "", cliente: "", unidadId: "", desde: "", hasta: "", estado: "" };
const textoFactura = (c) => (c.tipo ? `${c.tipo} ${c.numero || ""}`.trim() : `comprobante ${c.contabilium_id} de Contabilium`);

/** Lo que hay adentro del recibo: facturas que cancela y cada pago con su relación con el diario. */
function Adentro({ det, diario, recibo }) {
  if (!det) return <p className="small muted">Buscando las facturas y los pagos…</p>;
  const facturas = det.comprobantes || [];
  return (
    <div className="cobros-recibo-adentro small">
      <p><b>Cancela:</b> {facturas.length ? facturas.map(textoFactura).join(" · ") : <span className="muted">sin facturas anotadas (a cuenta, o se hizo antes del 11/12)</span>}</p>
      {(det.pagos || []).length > 0 && <ul className="cobros-recibo-pagos">
        {det.pagos.map((p) => {
          const rel = relacionDiario(p, diario.hits?.[p.id], { nroRecibo: recibo.nro_recibo, leido: diario.leido });
          return (
            <li key={p.id}>
              <span>{p.medio || p.tipo || "Pago"}{p.referencia && !String(p.medio || "").includes(p.referencia) ? ` Nº ${p.referencia}` : ""} · {plata(p.importe, p.moneda)}{p.fecha_operacion ? ` · ${dia(p.fecha_operacion)}` : ""}{p.cuenta?.banco ? ` · ${p.cuenta.banco}` : ""}</span>
              <span className={`cobros-diario-chip is-${rel.estado}`}>{rel.texto}</span>
            </li>
          );
        })}
      </ul>}
    </div>
  );
}

export default function CobrosRecibos({ client }) {
  const { db, storage, user } = useCobros(client);
  const [page, setPage] = useState(1);
  const [filtro, setFiltro] = useState(VACIO);
  const [abierto, setAbierto] = useState("");
  const [aviso, setAviso] = useState(null);
  const [extra, setExtra] = useState({ diario: false, historial: false });
  const clave = JSON.stringify(filtro);
  const lista = useLoad(() => listarRecibos(db, { page, pageSize: PAGE, ...filtro }), `${page}|${clave}`, !!db);
  const cat = useLoad(() => catalogosCobros(db), "cat-recibos", !!db);
  const recibos = lista.data?.recibos || [];
  const ids = recibos.map((r) => r.id).join(",");
  const detalle = useLoad(() => detalleDeRecibos(db, recibos), `det|${ids}`, !!db && recibos.length > 0);
  const [diario, setDiario] = useState({ hits: {}, leido: false, error: "" });
  const pagosDeLaPagina = useMemo(() => Object.values(detalle.data || {}).flatMap((d) => d.pagos || []), [detalle.data]);
  useEffect(() => {
    if (!pagosDeLaPagina.length) return undefined;
    let alive = true;
    setDiario((d) => ({ ...d, leido: false }));
    buscarEnDiario(pagosParaBuscar(pagosDeLaPagina))
      .then((body) => { if (alive) setDiario({ hits: body.hits || {}, leido: true, error: (body.fuentes || []).filter((f) => f.error).map((f) => `${f.nombre}: ${f.error}`).join(" ") }); })
      .catch((error) => { if (alive) setDiario({ hits: {}, leido: false, error: String(error?.message || error) }); });
    return () => { alive = false; };
  }, [pagosDeLaPagina]);
  const inputRef = useRef(null);
  const subiendo = useRef({ recibo: null, tipo: "recibo" });
  if (!db) return <SinBase />;
  const total = lista.data?.total || 0;
  const unidades = (cat.data?.unidades || []).filter((u) => u.activa !== false && u.tipo !== "tercero");
  const cambiar = (k) => (e) => { const v = e.target.value; setFiltro((f) => ({ ...f, [k]: v })); setPage(1); };
  const hayFiltro = Object.values(filtro).some(Boolean);
  const elegir = (recibo, tipo) => { subiendo.current = { recibo, tipo }; inputRef.current?.click(); };
  const subir = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    const { recibo, tipo } = subiendo.current;
    if (!file || !recibo) return;
    setAviso(null);
    try {
      const r = await subirPdfRecibo({ db, storage, recibo, file, tipo });
      setAviso(r.ok ? { texto: "PDF guardado." } : { texto: r.aviso, error: true });
      lista.reload();
    } catch (error) { setAviso({ texto: `No se pudo subir: ${error?.message || error}`, error: true }); }
  };
  const ver = async (path) => {
    try { const url = await linkPdf(storage, path); if (url) window.open(url, "_blank", "noopener"); } catch (error) { setAviso({ texto: `No se pudo abrir: ${error?.message || error}`, error: true }); }
  };
  const anular = async (recibo) => {
    if (!window.confirm(`¿Anular el recibo ${recibo.nro_recibo || ""} en la app?\n\nLos pagos vuelven a «Cobranzas» para editarlos, armar la cobranza de nuevo o borrarlos. El número ${recibo.nro_recibo || ""} queda guardado como ANULADO (no se borra ni se vuelve a usar). En Contabilium el recibo se anula aparte.`)) return;
    try { await anularRecibo(db, recibo, user); setAviso({ texto: "Recibo anulado en la app: los pagos volvieron a «Cobranzas». Acordate de anularlo también en Contabilium." }); lista.reload(); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  // 09/12: si se tipeó mal el número, se corrige (queda el anterior en auditoría). 11/12: también si se hizo uno a mano;
  // se propone el que sigue en esa empresa y se avisa si choca con otro.
  const corregir = async (recibo) => {
    let sigue = "";
    try { sigue = await siguienteNumeroRecibo(db, recibo.unidad_id); } catch { /* sin sugerencia */ }
    const nuevo = window.prompt(`Número del recibo ${recibo.unidad?.codigo ? `de ${recibo.unidad.codigo} ` : ""}(como figura en Contabilium o en el recibo hecho a mano). Ahora dice: ${recibo.nro_recibo || "sin número"}${sigue ? `\nEl que sigue en esta empresa sería: ${sigue}` : ""}`, recibo.nro_recibo || sigue || "");
    if (nuevo == null) return;
    try { const r = await corregirNumeroRecibo(db, recibo, nuevo, user); setAviso(r.ok ? { texto: "Número corregido. El próximo recibo sigue desde el mayor número usado." } : { texto: r.aviso, error: true }); if (r.ok) lista.reload(); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  return (
    <div className="recibos-bandeja">
      <input ref={inputRef} type="file" accept="application/pdf,.pdf" hidden onChange={subir} />
      <CasillaEmpresa />
      <p className="small muted">Cada recibo con su empresa, el cliente, las facturas que cancela y cada pago con su lugar en el diario. Para mirar un cliente entero, «Historial de cobros» abajo.</p>
      <div className="billing-filters">
        <input type="search" value={filtro.cliente} onChange={cambiar("cliente")} placeholder="Cliente o CUIT" aria-label="Buscar por cliente" />
        <input type="search" value={filtro.q} onChange={cambiar("q")} placeholder="Nº de recibo" aria-label="Buscar por número de recibo" />
        <select value={filtro.unidadId} onChange={cambiar("unidadId")} aria-label="Empresa"><option value="">Todas las empresas</option>{unidades.map((u) => <option key={u.id} value={u.id}>{u.nombre || u.codigo}</option>)}</select>
        <select value={filtro.estado} onChange={cambiar("estado")} aria-label="Estado">{ESTADOS_FILTRO.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <label className="small">Desde <input type="date" value={filtro.desde} onChange={cambiar("desde")} /></label>
        <label className="small">Hasta <input type="date" value={filtro.hasta} onChange={cambiar("hasta")} /></label>
        {hayFiltro && <button type="button" className="secondary" onClick={() => { setFiltro(VACIO); setPage(1); }}>Limpiar</button>}
        <button type="button" className="secondary" onClick={lista.reload}>Actualizar</button>
      </div>
      <Aviso aviso={aviso} />
      {diario.error && <p className="small muted">El diario no se pudo leer: {diario.error}</p>}
      {lista.loading && !lista.data ? <p className="muted">Cargando…</p>
        : lista.error ? <p className="recibos-error">No se pudo leer: {lista.error}</p>
          : !recibos.length ? <p className="muted">{hayFiltro ? "No hay recibos con esos filtros." : "Todavía no hay recibos. Se registran en «Cobranzas» al marcar «recibo emitido»."}</p>
            : <div className="recibos-pagos">
              {recibos.map((r) => {
                const enviados = r.envios.filter((e) => e.estado === "enviado");
                const open = abierto === r.id;
                return (
                  <article key={r.id} className={`recibos-pago${open ? " is-open" : ""}`}>
                    <header className="recibos-pago-head">
                      <div><span className="recibos-importe">{plata(r.importe, r.moneda)}</span><span className="muted small"> · Recibo {r.nro_recibo || "sin número"} · {dia(r.emitido_at || r.created_at)}</span></div>
                      <div className="recibos-pago-chips">
                        {(r.unidad?.nombre || r.unidad?.codigo) && <span className="purchasing-chip" title="Empresa que hizo el recibo">{r.unidad.nombre || r.unidad.codigo}</span>}
                        <span className={`purchasing-chip${r.estado === "anulado" ? " is-sin-stock" : ""}`}>{ESTADOS[r.estado] || r.estado}</span>
                        {enviados.length ? <span className="purchasing-chip is-ok">Enviado {dia(enviados[0].created_at)}</span> : r.estado !== "anulado" ? <span className="purchasing-chip is-bajo">Sin enviar</span> : null}
                      </div>
                    </header>
                    <p className="recibos-pago-quien"><b>{r.cliente?.razon_social || "—"}</b>{r.cliente?.cuit && <span className="muted small"> · CUIT {r.cliente.cuit}</span>}</p>
                    <Adentro det={detalle.data?.[r.id]} diario={diario} recibo={r} />
                    {r.estado !== "anulado" && <div className="recibos-botones">
                      {r.recibo_pdf_path ? <button type="button" className="secondary" onClick={() => ver(r.recibo_pdf_path)}><FileText size={15} aria-hidden="true" /> Ver PDF</button>
                        : <button type="button" className="primary" onClick={() => elegir(r, "recibo")}><Upload size={15} aria-hidden="true" /> Subir PDF del recibo</button>}
                      {r.cuenta_corriente_pdf_path ? <button type="button" className="secondary" onClick={() => ver(r.cuenta_corriente_pdf_path)}>Ver cuenta corriente</button>
                        : <button type="button" className="secondary" onClick={() => elegir(r, "cuenta")}>Subir cuenta corriente (opcional)</button>}
                      {r.recibo_pdf_path && <button type="button" className="secondary" onClick={() => elegir(r, "recibo")}>Reemplazar PDF</button>}
                      <button type="button" className={open ? "secondary" : "primary"} onClick={() => setAbierto(open ? "" : r.id)}>{open ? "Cerrar envío" : "Enviar al cliente"}</button>
                      <button type="button" className="secondary" onClick={() => corregir(r)}>Editar número</button>
                      <button type="button" className="danger-link" onClick={() => anular(r)}>Anular (volver atrás)</button>
                    </div>}
                    {r.envios.length > 0 && <ul className="small muted cobros-envios">{r.envios.map((e) => <li key={e.id}>{dia(e.created_at)} · {e.canal === "email" ? "Mail" : "WhatsApp"} a {e.destino} · {e.estado === "enviado" ? "enviado" : `error: ${e.error_detalle || ""}`}</li>)}</ul>}
                    {open && <Envio db={db} storage={storage} recibo={r} user={user} onDone={(texto) => { setAbierto(""); setAviso({ texto }); lista.reload(); }} />}
                  </article>
                );
              })}
            </div>}
      <Pager paged={serverPaged(page, total, PAGE, setPage)} label="recibos" />
      {/* Antes eran pestañas aparte: ahora se abren acá abajo (se cargan solo al abrirlas). */}
      <details className="cobros-borrador" onToggle={(e) => { const open = e.currentTarget.open; setExtra((x) => (open && !x.historial ? { ...x, historial: true } : x)); }}>
        <summary>Historial de cobros y puntaje de cada cliente (como el diario)</summary>
        {extra.historial && <Suspense fallback={<p className="muted">Cargando…</p>}><CobrosHistorial client={client} /></Suspense>}
      </details>
      <details className="cobros-borrador" onToggle={(e) => { const open = e.currentTarget.open; setExtra((x) => (open && !x.diario ? { ...x, diario: true } : x)); }}>
        <summary>Diario contra la app por fechas: qué está en un lado y no en el otro</summary>
        {extra.diario && <Suspense fallback={<p className="muted">Cargando…</p>}><CobrosDiario client={client} /></Suspense>}
      </details>
    </div>
  );
}
