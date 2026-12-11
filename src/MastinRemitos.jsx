// 7/12 (Felipe): Entregas → MAS TIN. Subimos los remitos «por cuenta y orden de MAS-TIN» (POLIOCHO 0002…) y Abigail
// (MAS TIN, otra empresa) marca desde su link, sin usuario ni acceso a la app, el estado y el día estimado de salida
// (public/mastin/, lib/mastin-remitos.mjs). Nicolás no ve nada. Al cliente le avisamos nosotros.
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { MASTIN_BUCKET, cambioNuevo, estadoDe, estadoTexto, fechaAR, linkMastin, linkNicolas, mensajeLink, mensajeLinkNicolas, ordenar, rutaArchivo, validarCarga } from "./mastin-remitos.mjs";
import { FILTROS_REMITOS, MOTIVOS_ANULACION, anuladoInfo, contarRemitos, esRemitoAnulado, filtrarRemitos, mesesRemitos, sistemasVisibles, textoAnulado, validarAnuladoAMano, validarMotivo } from "./mastin-anular.mjs";
import { anotarNumeroUsado, anularRemito, registrarAnuladoAMano } from "./mastin-anular-data.js";
import { numeroFueraDeRango, talonarioDe } from "./mastin-docs.mjs";
import { mandarDoc, useMailsMastin } from "./MastinMail.jsx";

const MastinDocs = lazy(() => import("./MastinDocs.jsx"));
const Talonarios = lazy(() => import("./MastinDocs.jsx").then((m) => ({ default: m.Talonarios })));

const VACIO = { numero: "", fecha: "", cliente: "", localidad: "", transporte: "", sistemas: "" };
const COLUMNAS = "id,numero,fecha,cliente,localidad,transporte,sistemas,pdf_path,estado,fecha_estimada,nota_mastin,mastin_at,visto_at,archivado,created_at";
// 11/12: columnas de la anulación (migración 20261211_mastin_remitos_anular.sql). Sin ellas la lista se lee igual.
const COLUMNAS_ANULADO = "anulado_at,anulado_por,anulado_motivo,pdf_original_path";

async function miMail(supabase) {
  try { const { data } = await supabase.auth.getSession(); return data?.session?.user?.email || ""; } catch { return ""; }
}

// 9/12: mismo componente para el link de Abigail (remitos) y el de Nicolás (pedidos para facturar, solo lectura).
const LINK_TEXTOS = {
  abigail: { titulo: "Link de Abigail (MAS TIN)", activo: "Abigail ve solo esta lista y marca el estado y el día de salida; no entra a la app.", nombre: "Abigail", armar: linkMastin, mensaje: mensajeLink, copiar: "Copiar mensaje para Abigail", copiado: "Mensaje copiado: pegalo en el WhatsApp de Abigail." },
  nicolas: { titulo: "Link de Nicolás (facturación 0003)", activo: "Nicolás ve los pedidos para facturar con cliente, CUIT, kilos, descuento, expreso y mail. Antes de facturar puede devolver el pedido o editarlo (expreso, mail, descuento, nota, tambores); no entra a la app.", nombre: "Nicolás", armar: linkNicolas, mensaje: mensajeLinkNicolas, copiar: "Copiar mensaje para Nicolás", copiado: "Mensaje copiado: pegalo en el WhatsApp de Nicolás." },
};

export function LinkMastin({ esAdmin, quien = "abigail" }) {
  const t = LINK_TEXTOS[quien] || LINK_TEXTOS.abigail;
  const [link, setLink] = useState(null);
  const [nuevo, setNuevo] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const llamar = useCallback(async (op) => {
    const response = await adminFetch({ action: "mastin", op, quien });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || "No se pudo.");
    return body;
  }, [quien]);
  useEffect(() => { llamar("link-estado").then((body) => setLink(body.link)).catch(() => setLink(null)); }, [llamar]);
  const crear = async () => {
    if (link?.activo && !window.confirm("Ya hay un link. Si creás uno nuevo, el anterior deja de andar. ¿Seguimos?")) return;
    setBusy(true); setMsg("");
    try {
      const body = await llamar("link-nuevo");
      setLink(body.link);
      setNuevo(t.armar(window.location.origin, body.clave));
    } catch (error) { setMsg(error.message); } finally { setBusy(false); }
  };
  const cortar = async () => {
    if (!window.confirm(`¿Cortar el link de ${t.nombre}? Deja de andar al instante.`)) return;
    setBusy(true); setMsg("");
    try { const body = await llamar("link-cortar"); setLink(body.link); setNuevo(""); setMsg("Link cortado."); } catch (error) { setMsg(error.message); } finally { setBusy(false); }
  };
  const copiar = async (texto, aviso) => {
    try { await navigator.clipboard.writeText(texto); setMsg(aviso); } catch { setMsg("No se pudo copiar: seleccioná el texto y copialo a mano."); }
  };
  return (
    <div className="panel mastin-link">
      <div>
        <b>{t.titulo}</b>
        <p className="muted small">
          {link?.activo ? `Activo desde el ${fechaAR(link.creado_at)}. ${t.activo}` : "Todavía no hay link activo."}
        </p>
      </div>
      {esAdmin ? (
        <div className="mastin-link-actions">
          <button type="button" className="secondary" onClick={crear} disabled={busy}>{link?.activo ? "Crear link nuevo" : "Crear link"}</button>
          {link?.activo && <button type="button" className="danger-link" onClick={cortar} disabled={busy}>Cortar link</button>}
        </div>
      ) : <p className="muted small">El link lo crea o lo corta un administrador.</p>}
      {nuevo && (
        <div className="mastin-link-nuevo">
          <p className="form-notice small"><b>Copialo ahora:</b> por seguridad no se vuelve a mostrar. Si se pierde, se crea otro.</p>
          <input readOnly value={nuevo} aria-label={`Link para ${t.nombre}`} onFocus={(event) => event.target.select()} />
          <div className="mastin-link-actions">
            <button type="button" className="primary" onClick={() => copiar(t.mensaje(nuevo), t.copiado)}>{t.copiar}</button>
            <button type="button" className="secondary" onClick={() => copiar(nuevo, "Link copiado.")}>Copiar solo el link</button>
          </div>
        </div>
      )}
      {msg && <p className="muted small" role="status">{msg}</p>}
    </div>
  );
}

function CargarRemito({ supabase, onSaved }) {
  const [abierto, setAbierto] = useState(false);
  const [form, setForm] = useState(VACIO);
  const [file, setFile] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const guardar = async (event) => {
    event.preventDefault();
    const { row, error } = validarCarga(form, file);
    if (error) { setMsg(error); return; }
    setBusy(true); setMsg("");
    try {
      let pdf_path = null;
      if (file) {
        pdf_path = rutaArchivo(file.name);
        const { error: upError } = await supabase.storage.from(MASTIN_BUCKET).upload(pdf_path, file, { contentType: file.type, upsert: false });
        if (upError) throw new Error(`No se pudo subir el archivo: ${upError.message}`);
      }
      const { error: dbError } = await supabase.from("mastin_remitos").insert({ ...row, pdf_path });
      if (dbError) throw new Error(dbError.message);
      setForm(VACIO); setFile(null); setAbierto(false); setMsg("");
      onSaved?.();
    } catch (err) { setMsg(err.message || "No se pudo guardar."); } finally { setBusy(false); }
  };
  if (!abierto) return <button type="button" className="secondary" onClick={() => setAbierto(true)}>Subir un remito hecho a mano</button>;
  return (
    <form className="panel mastin-form" onSubmit={guardar}>
      <label className="mastin-full">Remito (PDF o foto)
        <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => setFile(event.target.files?.[0] || null)} />
      </label>
      <label>Número<input value={form.numero} onChange={set("numero")} placeholder="0002-00001458" maxLength={30} /></label>
      <label>Fecha<input type="date" value={form.fecha} onChange={set("fecha")} /></label>
      <label className="mastin-full">Cliente<input value={form.cliente} onChange={set("cliente")} placeholder="Razón social" maxLength={120} required /></label>
      <label>Destino<input value={form.localidad} onChange={set("localidad")} placeholder="Concordia, Entre Ríos" maxLength={120} /></label>
      <label>Transporte<input value={form.transporte} onChange={set("transporte")} placeholder="TNG" maxLength={80} /></label>
      <label className="mastin-full">Sistemas
        <textarea value={form.sistemas} onChange={set("sistemas")} rows={2} maxLength={600} placeholder={"250 ISO PM\n220 SP-618"} />
      </label>
      {msg && <p className="form-notice small mastin-full" role="alert">{msg}</p>}
      <div className="mastin-link-actions mastin-full">
        <button type="submit" className="primary" disabled={busy}>{busy ? "Guardando…" : "Guardar remito"}</button>
        <button type="button" className="secondary" onClick={() => { setAbierto(false); setMsg(""); }} disabled={busy}>Cancelar</button>
      </div>
    </form>
  );
}

/**
 * 11/12 (Felipe): «Anular remito» con motivo obligatorio y confirmación. Sella el PDF con «ANULADO» en grande, el número
 * queda usado y el pedido / factura vuelve a «sin remito». Si el remito se mandó por mail, ofrece mandar el aviso.
 */
function AnularRemito({ supabase, row, mails, onListo, onCancelar }) {
  const [motivo, setMotivo] = useState("");
  const [avisar, setAvisar] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const envio = (mails?.envios || []).find((e) => e.tipo === "remito" && e.numero === row.numero && !e.anulado);
  const anular = async (event) => {
    event.preventDefault();
    const v = validarMotivo(motivo);
    if (v.error) { setMsg(v.error); return; }
    const aviso = avisar && envio ? `\n\nTambién se manda el aviso de anulación por mail a ${envio.a.join(", ")}.` : "";
    if (!window.confirm(`¿Anular el remito ${row.numero || "s/n"} de ${row.cliente || "sin cliente"}?\n\nMotivo: ${v.motivo}\n\nEl número queda usado (no se vuelve a usar), el PDF queda con la leyenda ANULADO y el pedido / factura vuelve a quedar sin remito para hacer uno nuevo.${aviso}`)) return;
    setBusy(true); setMsg("");
    try {
      const por = await miMail(supabase);
      const r = await anularRemito(supabase, row, { motivo: v.motivo, por });
      let extra = r.modo === "respaldo" ? " (la base todavía no tiene la actualización de anulados: quedó marcado en el texto del remito)." : ".";
      if (r.hoja) extra += " El archivo original no se pudo sellar: se guardó una hoja «ANULADO» aparte y el original sigue guardado.";
      if (avisar && envio) {
        try {
          const bytes = r.bytes || await (await import("./mastin-docs-pdf.mjs")).hojaAnulado({ numero: row.numero, cliente: row.cliente, leyenda: textoAnulado({ motivo: v.motivo, por, at: new Date().toISOString() }) });
          const m = await mandarDoc({ tipo: "remito", numero: row.numero, bytes, anulado: { motivo: v.motivo } });
          extra += ` Aviso mandado a ${m.a.join(", ")}.`;
        } catch (failure) { extra += ` No se pudo mandar el aviso por mail: ${failure.message}`; }
      }
      onListo?.(`Remito ${row.numero || "s/n"} anulado${extra}`);
    } catch (failure) { setMsg(failure.message || "No se pudo anular."); } finally { setBusy(false); }
  };
  return (
    <form className="mastin-anular" onSubmit={anular}>
      <p className="small"><b>Anular el remito {row.numero || "s/n"}</b> · el número queda usado y el pedido / factura vuelve a «sin remito».</p>
      <div className="mastin-anular-motivos" role="group" aria-label="Motivos frecuentes">
        {MOTIVOS_ANULACION.map((m) => <button key={m} type="button" className={motivo === m ? "mastin-motivo selected" : "mastin-motivo"} aria-pressed={motivo === m} onClick={() => setMotivo(m)}>{m}</button>)}
      </div>
      <label>¿Por qué se anula? (obligatorio)<input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={160} placeholder="Ej.: se cargó mal la cantidad" required /></label>
      {envio && (
        <label className="mtp-check"><input type="checkbox" checked={avisar} onChange={(e) => setAvisar(e.target.checked)} /> Mandar el aviso de anulación por mail a {envio.a.join(", ")} (a quien se le mandó el remito)</label>
      )}
      {msg && <p className="form-notice small" role="alert">{msg}</p>}
      <div className="mastin-link-actions">
        <button type="submit" className="primary" disabled={busy}>{busy ? "Anulando…" : "Anular remito"}</button>
        <button type="button" className="secondary" onClick={onCancelar} disabled={busy}>Cancelar</button>
      </div>
    </form>
  );
}

/** «Anular un remito hecho a mano»: un número que se hizo en papel (como el 1450) queda registrado como gastado. */
function AnuladoAMano({ supabase, usados, docs, onListo }) {
  const [abierto, setAbierto] = useState(false);
  const [form, setForm] = useState({ numero: "", fecha: "", cliente: "", motivo: "Hecho a mano y anulado" });
  const [file, setFile] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const guardar = async (event) => {
    event.preventDefault();
    const { fila, motivo, error } = validarAnuladoAMano(form, { usados });
    if (error) { setMsg(error); return; }
    if (file && !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(String(file.type).toLowerCase())) { setMsg("El archivo tiene que ser PDF o foto (JPG, PNG o WEBP)."); return; }
    if (file && file.size > 15 * 1024 * 1024) { setMsg("El archivo pasa los 15 MB."); return; }
    const rango = numeroFueraDeRango(fila.numero, talonarioDe(docs, "remito"));
    if (!window.confirm(`¿Registrar el remito ${fila.numero} como ANULADO?${rango ? `\n\nOjo: ${rango}` : ""}\n\nQueda en la lista como anulado y el talonario lo cuenta como usado.`)) return;
    setBusy(true); setMsg("");
    try {
      const por = await miMail(supabase);
      const r = await registrarAnuladoAMano(supabase, { fila, motivo, file, por });
      let docsNuevos = null;
      try { docsNuevos = await anotarNumeroUsado(fila.numero); } catch { /* la lista ya lo cuenta como usado */ }
      setForm({ numero: "", fecha: "", cliente: "", motivo: "Hecho a mano y anulado" }); setFile(null); setAbierto(false);
      onListo?.(`Remito ${fila.numero} registrado como anulado${r.modo === "respaldo" ? " (la base todavía no tiene la actualización de anulados: quedó marcado en el texto)" : ""}.`, docsNuevos);
    } catch (failure) { setMsg(failure.message || "No se pudo registrar."); } finally { setBusy(false); }
  };
  if (!abierto) return <button type="button" className="secondary" onClick={() => setAbierto(true)}>Anular un remito hecho a mano</button>;
  return (
    <form className="panel mastin-form" onSubmit={guardar}>
      <p className="small mastin-full"><b>Anular un remito hecho a mano</b> · para un número del talonario que se hizo en papel y se anuló (así la app no lo vuelve a usar).</p>
      <label>Número<input value={form.numero} onChange={set("numero")} placeholder="0002-00001450" inputMode="numeric" maxLength={13} required /></label>
      <label>Fecha<input type="date" value={form.fecha} onChange={set("fecha")} /></label>
      <label className="mastin-full">Cliente (opcional)<input value={form.cliente} onChange={set("cliente")} placeholder="Razón social" maxLength={120} /></label>
      <label className="mastin-full">Motivo<input value={form.motivo} onChange={set("motivo")} maxLength={160} required /></label>
      <label className="mastin-full">Foto o PDF del remito anulado (opcional)
        <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] || null)} />
      </label>
      {msg && <p className="form-notice small mastin-full" role="alert">{msg}</p>}
      <div className="mastin-link-actions mastin-full">
        <button type="submit" className="primary" disabled={busy}>{busy ? "Guardando…" : "Registrar como anulado"}</button>
        <button type="button" className="secondary" onClick={() => { setAbierto(false); setMsg(""); }} disabled={busy}>Cancelar</button>
      </div>
    </form>
  );
}

export default function MastinRemitos({ supabase, esAdmin = false, docs = {}, onDocs }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [filtro, setFiltro] = useState("abiertos");
  const [mes, setMes] = useState("");
  const [texto, setTexto] = useState("");
  const [anulando, setAnulando] = useState(null);
  const [recarga, setRecarga] = useState(0);
  const [mails, , recargarMails] = useMailsMastin();
  const cargar = useCallback(async () => {
    if (!supabase) return;
    const leer = (cols) => supabase.from("mastin_remitos").select(cols).order("created_at", { ascending: false }).limit(500);
    let res = await leer(`${COLUMNAS},${COLUMNAS_ANULADO}`);
    if (res.error) res = await leer(COLUMNAS);
    if (res.error) { setError(res.error.message); setRows([]); return; }
    setError(""); setRows(res.data || []);
  }, [supabase]);
  useEffect(() => { cargar(); }, [cargar]);
  const cuenta = useMemo(() => contarRemitos(rows || []), [rows]);
  const meses = useMemo(() => mesesRemitos(rows || []), [rows]);
  const usados = useMemo(() => [...new Set((rows || []).map((r) => r.numero).filter(Boolean))], [rows]);
  const ver = useMemo(() => {
    const lista = filtrarRemitos(rows || [], { filtro, mes, texto });
    // Por salir: los que Abigail cambió arriba y por fecha estimada; el resto, del más reciente al más viejo.
    return filtro === "abiertos" ? ordenar(lista) : [...lista].sort((a, b) => String(b.fecha || b.created_at || "").localeCompare(String(a.fecha || a.created_at || "")) || String(b.numero).localeCompare(String(a.numero)));
  }, [rows, filtro, mes, texto]);
  const nuevos = (rows || []).filter((row) => !row.archivado && !esRemitoAnulado(row) && cambioNuevo(row)).length;
  const marcarVisto = async (row) => {
    const visto_at = new Date().toISOString();
    setRows((current) => current.map((item) => (item.id === row.id ? { ...item, visto_at } : item)));
    await supabase.from("mastin_remitos").update({ visto_at }).eq("id", row.id);
  };
  const archivar = async (row, archivado) => {
    const { error: dbError } = await supabase.from("mastin_remitos").update({ archivado, updated_at: new Date().toISOString() }).eq("id", row.id);
    if (dbError) { setError(dbError.message); return; }
    setRows((current) => current.map((item) => (item.id === row.id ? { ...item, archivado } : item)));
  };
  const abrirPdf = async (path) => {
    const { data, error: signError } = await supabase.storage.from(MASTIN_BUCKET).createSignedUrl(path, 600);
    if (signError || !data?.signedUrl) { setError("No se pudo abrir el archivo."); return; }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };
  const listo = (texto, docsNuevos = null) => {
    setAviso(texto); setAnulando(null); setRecarga((n) => n + 1);
    if (docsNuevos) onDocs?.(docsNuevos);
    recargarMails(); cargar();
  };
  const vacio = texto || mes ? "No hay remitos con ese filtro." : filtro === "archivados" ? "No hay archivados." : filtro === "salieron" ? "Todavía no salió ninguno." : filtro === "anulados" ? "No hay remitos anulados." : filtro === "todos" ? "Todavía no hay remitos." : "No hay remitos por salir. Armalo arriba con «Armar remito».";
  return (
    <section className="mastin" aria-label="Remitos MAS TIN">
      <p className="muted small">Remitos «por cuenta y orden de MAS-TIN». Abigail marca desde su link cómo está cada uno y el día de salida; al cliente le avisamos nosotros.</p>
      <Suspense fallback={null}><MastinDocs supabase={supabase} docs={docs} onCambio={onDocs} onRemitoGuardado={cargar} recarga={recarga} /><Talonarios docs={docs} esAdmin={esAdmin} onCambio={onDocs} /></Suspense>
      <LinkMastin esAdmin={esAdmin} quien="abigail" />
      <h3 className="mastin-titulo">Remitos hechos</h3>
      <div className="mastin-toolbar">
        <div className="segmented mastin-filtros" role="tablist" aria-label="Qué remitos ver">
          {FILTROS_REMITOS.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={filtro === id} className={filtro === id ? "selected" : ""} onClick={() => setFiltro(id)}>{label}{cuenta[id] ? ` (${cuenta[id]})` : ""}</button>
          ))}
        </div>
      </div>
      <div className="mastin-busqueda">
        <label>Mes
          <select value={mes} onChange={(e) => setMes(e.target.value)}>
            <option value="">Todos los meses</option>
            {meses.map((m) => <option key={m.clave} value={m.clave}>{m.titulo} ({m.cantidad})</option>)}
          </select>
        </label>
        <label>Cliente o número<input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Ej.: Match Point o 1450" /></label>
      </div>
      <div className="mastin-link-actions">
        <CargarRemito supabase={supabase} onSaved={cargar} />
        <AnuladoAMano supabase={supabase} usados={usados} docs={docs} onListo={listo} />
      </div>
      {nuevos > 0 && <p className="form-notice small" role="status">Abigail actualizó {nuevos === 1 ? "1 remito" : `${nuevos} remitos`}: están arriba, marcados «Nuevo».</p>}
      {aviso && <p className="muted small" role="status">{aviso}</p>}
      {error && <p className="form-notice small" role="alert">{error}</p>}
      {rows === null ? <p className="muted">Cargando…</p> : !ver.length ? (
        <p className="muted">{vacio}</p>
      ) : (
        <ul className="mastin-lista">
          {ver.map((row) => {
            const anulado = anuladoInfo(row);
            const nuevo = !anulado && cambioNuevo(row);
            const sistemas = sistemasVisibles(row);
            return (
              <li key={row.id} className={`panel mastin-item${nuevo ? " is-new" : ""}${anulado ? " is-anulado" : ""}`}>
                <div className="mastin-item-head">
                  <b className="mastin-cliente">{row.cliente || "Sin cliente"}</b>
                  <span className="muted small">Remito {row.numero || "s/n"}{row.fecha ? ` · ${fechaAR(row.fecha)}` : ""}</span>
                  {anulado ? <span className="mastin-chip tone-anulado">Anulado</span> : <span className={`mastin-chip tone-${estadoDe(row.estado).tono}`}>{estadoTexto(row)}</span>}
                  {nuevo && <span className="mastin-chip tone-new">Nuevo</span>}
                </div>
                {anulado && <p className="mastin-sello" aria-hidden="true">ANULADO</p>}
                {anulado && <p className="small mastin-anulado-texto">{textoAnulado(anulado)}. El número queda usado.</p>}
                <p className="muted small">{[row.localidad && `Destino: ${row.localidad}`, row.transporte && `Transporte: ${row.transporte}`].filter(Boolean).join(" · ")}</p>
                {sistemas && <p className="mastin-sistemas small">{sistemas}</p>}
                {!anulado && row.nota_mastin && <p className="small"><b>Nota de MAS TIN:</b> {row.nota_mastin}</p>}
                {anulando === row.id ? (
                  <AnularRemito supabase={supabase} row={row} mails={mails} onListo={listo} onCancelar={() => setAnulando(null)} />
                ) : (
                  <div className="mastin-link-actions">
                    {row.pdf_path && <button type="button" className="secondary" onClick={() => abrirPdf(row.pdf_path)}>{anulado ? "Ver remito anulado" : "Ver remito"}</button>}
                    {anulado?.original && <button type="button" className="ghost" onClick={() => abrirPdf(anulado.original)}>Ver el original</button>}
                    {nuevo && <button type="button" className="secondary" onClick={() => marcarVisto(row)}>Visto</button>}
                    {!anulado && <button type="button" className="ghost" onClick={() => archivar(row, !row.archivado)}>{row.archivado ? "Volver a la lista" : "Archivar"}</button>}
                    {!anulado && <button type="button" className="danger-link" onClick={() => { setAnulando(row.id); setAviso(""); }}>Anular remito</button>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
