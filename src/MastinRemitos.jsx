// 7/12 (Felipe): Entregas → MAS TIN. Subimos los remitos «por cuenta y orden de MAS-TIN» (POLIOCHO 0002…) y Abigail
// (MAS TIN, otra empresa) marca desde su link, sin usuario ni acceso a la app, el estado y el día estimado de salida
// (public/mastin/, lib/mastin-remitos.mjs). Nicolás no ve nada. Al cliente le avisamos nosotros.
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { MASTIN_BUCKET, cambioNuevo, estadoDe, estadoTexto, fechaAR, linkMastin, linkNicolas, mensajeLink, mensajeLinkNicolas, ordenar, rutaArchivo, validarCarga } from "./mastin-remitos.mjs";

const MastinDocs = lazy(() => import("./MastinDocs.jsx"));
const Talonarios = lazy(() => import("./MastinDocs.jsx").then((m) => ({ default: m.Talonarios })));

const VACIO = { numero: "", fecha: "", cliente: "", localidad: "", transporte: "", sistemas: "" };
const COLUMNAS = "id,numero,fecha,cliente,localidad,transporte,sistemas,pdf_path,estado,fecha_estimada,nota_mastin,mastin_at,visto_at,archivado,created_at";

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

export default function MastinRemitos({ supabase, esAdmin = false, docs = {}, onDocs }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [filtro, setFiltro] = useState("abiertos");
  const cargar = useCallback(async () => {
    if (!supabase) return;
    const { data, error: dbError } = await supabase.from("mastin_remitos").select(COLUMNAS).order("created_at", { ascending: false }).limit(300);
    if (dbError) { setError(dbError.message); setRows([]); return; }
    setError(""); setRows(data || []);
  }, [supabase]);
  useEffect(() => { cargar(); }, [cargar]);
  const ver = useMemo(() => ordenar((rows || []).filter((row) => (
    filtro === "archivados" ? row.archivado : !row.archivado && (filtro === "salieron" ? row.estado === "salio" : row.estado !== "salio")
  ))), [rows, filtro]);
  const nuevos = (rows || []).filter((row) => !row.archivado && cambioNuevo(row)).length;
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
  const abrirPdf = async (row) => {
    const { data, error: signError } = await supabase.storage.from(MASTIN_BUCKET).createSignedUrl(row.pdf_path, 600);
    if (signError || !data?.signedUrl) { setError("No se pudo abrir el archivo."); return; }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };
  return (
    <section className="mastin" aria-label="Remitos MAS TIN">
      <p className="muted small">Remitos «por cuenta y orden de MAS-TIN». Abigail marca desde su link cómo está cada uno y el día de salida; al cliente le avisamos nosotros.</p>
      <Suspense fallback={null}><MastinDocs supabase={supabase} docs={docs} onCambio={onDocs} onRemitoGuardado={cargar} /><Talonarios docs={docs} esAdmin={esAdmin} onCambio={onDocs} /></Suspense>
      <LinkMastin esAdmin={esAdmin} quien="abigail" />
      <div className="mastin-toolbar">
        <div className="segmented" role="tablist" aria-label="Qué remitos ver">
          {[["abiertos", "Por salir"], ["salieron", "Salieron"], ["archivados", "Archivados"]].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={filtro === id} className={filtro === id ? "selected" : ""} onClick={() => setFiltro(id)}>{label}</button>
          ))}
        </div>
        <CargarRemito supabase={supabase} onSaved={cargar} />
      </div>
      {nuevos > 0 && <p className="form-notice small" role="status">Abigail actualizó {nuevos === 1 ? "1 remito" : `${nuevos} remitos`}: están arriba, marcados «Nuevo».</p>}
      {error && <p className="form-notice small" role="alert">{error}</p>}
      {rows === null ? <p className="muted">Cargando…</p> : !ver.length ? (
        <p className="muted">{filtro === "archivados" ? "No hay archivados." : filtro === "salieron" ? "Todavía no salió ninguno." : "No hay remitos por salir. Armalo arriba con «Armar remito»."}</p>
      ) : (
        <ul className="mastin-lista">
          {ver.map((row) => {
            const nuevo = cambioNuevo(row);
            return (
              <li key={row.id} className={`panel mastin-item${nuevo ? " is-new" : ""}`}>
                <div className="mastin-item-head">
                  <b>{row.cliente || "Sin cliente"}</b>
                  <span className="muted small">Remito {row.numero || "s/n"}{row.fecha ? ` · ${fechaAR(row.fecha)}` : ""}</span>
                  <span className={`mastin-chip tone-${estadoDe(row.estado).tono}`}>{estadoTexto(row)}</span>
                  {nuevo && <span className="mastin-chip tone-new">Nuevo</span>}
                </div>
                <p className="muted small">{[row.localidad && `Destino: ${row.localidad}`, row.transporte && `Transporte: ${row.transporte}`].filter(Boolean).join(" · ")}</p>
                {row.sistemas && <p className="mastin-sistemas small">{row.sistemas}</p>}
                {row.nota_mastin && <p className="small"><b>Nota de MAS TIN:</b> {row.nota_mastin}</p>}
                <div className="mastin-link-actions">
                  {row.pdf_path && <button type="button" className="secondary" onClick={() => abrirPdf(row)}>Ver remito</button>}
                  {nuevo && <button type="button" className="secondary" onClick={() => marcarVisto(row)}>Visto</button>}
                  <button type="button" className="ghost" onClick={() => archivar(row, !row.archivado)}>{row.archivado ? "Volver a la lista" : "Archivar"}</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
