import { useEffect, useMemo, useState } from "react";
import { Globe, Mail, MapPin, MessageCircle, Phone, Search } from "lucide-react";
import { loadDespachosExpresos, loadExpresos, saveExpresoFicha } from "./contact-memory-data.js";
import { armarExpresos, fechaCorta, filtrarExpresos, mapaLink, resumenDespachos, telLink, webLink, whatsappDe, zonasDisponibles } from "./expresos.mjs";

// 06/12 (Felipe): la ficha de cada expreso a mano en Depósito → Stock → pestaña «Expresos». Misma fuente que Entregas
// (entregas_expresos + expreso_fichas): lo que se edita acá se ve en Entregas y al revés. La lista de expresos (alta,
// baja, orden) se sigue manejando en Entregas → Ajustes → Expresos. Quién escribe la ficha lo decide la base (la oficina:
// todo el equipo menos Expedición); si no deja, la tarjeta queda solo para mirar.
const CACHE = "poliplast-expresos-v1";

export function Expresos({ supabase = null, canEdit = false }) {
  const [base, setBase] = useState(() => { try { return JSON.parse(sessionStorage.getItem(CACHE) || "null"); } catch { return null; } });
  const [error, setError] = useState("");
  const [texto, setTexto] = useState("");
  const [zona, setZona] = useState("");
  const [soloActivos, setSoloActivos] = useState(true);
  const [editando, setEditando] = useState("");
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let vivo = true;
    (async () => {
      const [lista, despachos] = await Promise.all([loadExpresos(supabase), loadDespachosExpresos(supabase)]);
      if (!vivo) return;
      if (lista.error && !lista.expresos.length) { setError(lista.error); return; }
      const datos = { expresos: lista.expresos, fichas: [...lista.fichas.values()], pedidos: despachos.rows, missing: lista.missing, avisoPedidos: despachos.error };
      setBase(datos);
      try { sessionStorage.setItem(CACHE, JSON.stringify(datos)); } catch { /* sin memoria */ }
    })();
    return () => { vivo = false; };
  }, [supabase]);
  const lista = useMemo(() => {
    if (!base) return [];
    const fichas = new Map((base.fichas || []).map((f) => [f.expreso_id, f]));
    return armarExpresos(base.expresos, fichas, resumenDespachos(base.pedidos));
  }, [base]);
  const zonas = useMemo(() => zonasDisponibles(lista), [lista]);
  const visibles = useMemo(() => filtrarExpresos(lista, { texto, zona, soloActivos }), [lista, texto, zona, soloActivos]);
  const guardada = (ficha) => setBase((b) => {
    const next = { ...b, fichas: [...(b.fichas || []).filter((f) => f.expreso_id !== ficha.expreso_id), ficha] };
    try { sessionStorage.setItem(CACHE, JSON.stringify(next)); } catch { /* sin memoria */ }
    return next;
  });

  if (!supabase) return <section className="panel"><p className="muted small">Necesita conexión con la base.</p></section>;
  if (error && !base) return <section className="panel"><p className="muted small">No se pudieron leer los expresos ({error}).</p></section>;
  if (!base) return <section className="panel"><p className="muted small">Leyendo expresos…</p></section>;
  if (!lista.length) return <section className="panel"><p className="muted small">No hay expresos cargados. Se dan de alta en Entregas → Ajustes → Expresos.</p></section>;
  const inactivos = lista.filter((e) => e.activo === false).length;
  return (
    <div className="tm-vista expresos-vista">
      <div className="tm-herramientas">
        <label className="tm-buscar"><Search size={16} aria-hidden="true" /><input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar expreso, sucursal, localidad o teléfono" aria-label="Buscar expreso" /></label>
        <select value={zona} onChange={(e) => setZona(e.target.value)} aria-label="Zona o provincia">
          <option value="">Todas las zonas</option>
          {zonas.map((z) => <option key={z} value={z}>{z}</option>)}
        </select>
        {inactivos ? <label className="tm-check"><input type="checkbox" checked={soloActivos} onChange={(e) => setSoloActivos(e.target.checked)} /> Solo activos</label> : null}
      </div>
      <p className="muted small">La misma ficha que usa Entregas. {canEdit ? "La podés editar acá." : "Solo para mirar: la edita la oficina."} Alta y baja de expresos: Entregas → Ajustes → Expresos.{zonas.length ? "" : " La zona sale de las direcciones de las sucursales: cargalas para poder filtrar."}</p>
      {base.missing ? <p className="muted small">Falta la tabla de fichas de expresos en la base: se ve solo la lista.</p> : null}
      {base.avisoPedidos ? <p className="muted small">No se pudo leer lo despachado ({base.avisoPedidos}).</p> : null}
      {!visibles.length ? <section className="panel"><p className="muted small">Nada coincide con la búsqueda o los filtros.</p></section> : (
        <div className="expresos-grid">
          {visibles.map((e) => editando === e.id
            ? <FichaEditor key={e.id} expreso={e} supabase={supabase} onCancel={() => setEditando("")} onSaved={(f) => { guardada(f); setEditando(""); }} />
            : <Tarjeta key={e.id} expreso={e} canEdit={canEdit && !base.missing} onEdit={() => setEditando(e.id)} />)}
        </div>
      )}
    </div>
  );
}

function Contacto({ telefono, nombre = "" }) {
  const tel = telLink(telefono);
  const wa = whatsappDe(telefono);
  if (!telefono) return null;
  return (
    <span className="expresos-tel">
      {tel ? <a className="secondary" href={tel} aria-label={`Llamar a ${nombre || telefono}`}><Phone size={15} aria-hidden="true" /> {telefono}</a> : <span>{telefono}</span>}
      {wa ? <a className="secondary" href={wa} target="_blank" rel="noreferrer" aria-label={`WhatsApp a ${nombre || telefono}`}><MessageCircle size={15} aria-hidden="true" /> WhatsApp</a> : null}
    </span>
  );
}

function Tarjeta({ expreso, canEdit, onEdit }) {
  const f = expreso.ficha || {};
  const sucursales = Array.isArray(f.sucursales) ? f.sucursales : [];
  return (
    <section className={`panel expresos-card${expreso.activo === false ? " inactivo" : ""}`}>
      <div className="expresos-head">
        <div>
          <h3>{expreso.nombre}{expreso.activo === false ? <small className="muted"> · inactivo</small> : null}</h3>
          <p className="muted small">
            {expreso.ultimos30 ? `${expreso.ultimos30} ${expreso.ultimos30 === 1 ? "pedido salió" : "pedidos salieron"} en 30 días` : "Sin despachos en 30 días"}
            {expreso.ultimo ? ` · último despacho ${fechaCorta(expreso.ultimo)}` : ""}
            {expreso.dias_esperados ? ` · tarda ~${expreso.dias_esperados} días` : ""}
          </p>
        </div>
        {canEdit ? <button type="button" className="secondary" onClick={onEdit}>Editar ficha</button> : null}
      </div>
      {expreso.zonas.length ? <div className="expresos-zonas">{expreso.zonas.map((z) => <span key={z} className="expresos-zona">{z}</span>)}</div> : null}
      {!expreso.conDatos ? <p className="muted small">Sin ficha todavía{canEdit ? ": tocá «Editar ficha» para cargar teléfono, horario y sucursales." : "."}</p> : (
        <div className="expresos-datos">
          {f.contacto ? <p><b>Contacto:</b> {f.contacto}</p> : null}
          {f.telefono ? <p><Contacto telefono={f.telefono} nombre={expreso.nombre} /></p> : null}
          {f.horario ? <p><b>Horario:</b> {f.horario}</p> : null}
          {f.mail || f.web ? (
            <p className="expresos-links">
              {f.mail ? <a href={`mailto:${f.mail}`}><Mail size={15} aria-hidden="true" /> {f.mail}</a> : null}
              {f.web ? <a href={webLink(f.web)} target="_blank" rel="noreferrer"><Globe size={15} aria-hidden="true" /> {f.web.replace(/^https?:\/\//i, "")}</a> : null}
              {expreso.tracking_url ? <a href={webLink(expreso.tracking_url)} target="_blank" rel="noreferrer">Seguir un envío</a> : null}
            </p>
          ) : null}
          {sucursales.length ? (
            <div className="expresos-sucursales">
              <b>Sucursales ({sucursales.length})</b>
              <ul>
                {sucursales.map((s, i) => {
                  const mapa = mapaLink(s.direccion, expreso.nombre);
                  return (
                    <li key={`${s.nombre}-${i}`}>
                      <strong>{s.nombre || "Sucursal"}</strong>
                      {s.direccion ? <span>{mapa ? <a href={mapa} target="_blank" rel="noreferrer"><MapPin size={14} aria-hidden="true" /> {s.direccion}</a> : s.direccion}</span> : null}
                      {s.horario ? <span className="muted">{s.horario}</span> : null}
                      {s.telefono ? <Contacto telefono={s.telefono} nombre={s.nombre} /> : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          {f.notas ? <p className="expresos-notas">{f.notas}</p> : null}
        </div>
      )}
      {f.updated_at ? <p className="muted small">Actualizada {fechaCorta(String(f.updated_at))}{f.updated_by ? ` por ${String(f.updated_by).split("@")[0]}` : ""}</p> : null}
    </section>
  );
}

const VACIA = { telefono: "", contacto: "", mail: "", web: "", horario: "", notas: "", sucursales: [] };

function FichaEditor({ expreso, supabase, onCancel, onSaved }) {
  const [f, setF] = useState(() => ({ ...VACIA, ...(expreso.ficha || {}), expreso_id: expreso.id, sucursales: [...(expreso.ficha?.sucursales || [])] }));
  const [estado, setEstado] = useState("");
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const setSuc = (i, k) => (e) => setF((x) => ({ ...x, sucursales: x.sucursales.map((s, j) => (j === i ? { ...s, [k]: e.target.value } : s)) }));
  const guardar = async () => {
    setEstado("Guardando…");
    const r = await saveExpresoFicha(supabase, f);
    if (r.ok) { onSaved({ ...f, ...r.row }); return; }
    const sinPermiso = /row-level security|permission|42501/i.test(r.error || "");
    setEstado(sinPermiso ? "No tenés permiso para editar fichas de expresos (lo edita la oficina)." : `No se pudo guardar: ${r.error || "error desconocido"}`);
  };
  return (
    <section className="panel expresos-card expresos-editor" aria-label={`Editar ficha de ${expreso.nombre}`}>
      <h3>{expreso.nombre} · editar ficha</h3>
      <div className="expresos-form">
        <label>Contacto<input value={f.contacto} onChange={set("contacto")} placeholder="Nombre de quien atiende" /></label>
        <label>Teléfono<input value={f.telefono} onChange={set("telefono")} placeholder="+54 9 11 …" inputMode="tel" /></label>
        <label>Mail<input value={f.mail} onChange={set("mail")} type="email" /></label>
        <label>Web<input value={f.web} onChange={set("web")} placeholder="www…" /></label>
        <label className="ancho">Horario<input value={f.horario} onChange={set("horario")} placeholder="Lun a vie 8 a 17" /></label>
      </div>
      <b>Sucursales</b>
      {f.sucursales.map((s, i) => (
        <div key={i} className="expresos-form sucursal">
          <label>Nombre<input value={s.nombre || ""} onChange={setSuc(i, "nombre")} placeholder="Ej. Rosario" /></label>
          <label className="ancho">Dirección<input value={s.direccion || ""} onChange={setSuc(i, "direccion")} placeholder="Calle 123, Ciudad, Provincia" /></label>
          <label>Horario<input value={s.horario || ""} onChange={setSuc(i, "horario")} /></label>
          <label>Teléfono<input value={s.telefono || ""} onChange={setSuc(i, "telefono")} inputMode="tel" /></label>
          <button type="button" className="danger-link" onClick={() => setF((x) => ({ ...x, sucursales: x.sucursales.filter((_, j) => j !== i) }))}>Quitar sucursal</button>
        </div>
      ))}
      <div><button type="button" className="secondary" onClick={() => setF((x) => ({ ...x, sucursales: [...x.sucursales, { nombre: "", direccion: "", horario: "", telefono: "" }] }))}>+ Sumar sucursal</button></div>
      <label className="expresos-form-nota">Notas<textarea rows={3} value={f.notas} onChange={set("notas")} placeholder="Zonas que cubre, si retira en depósito, qué pide…" /></label>
      <div className="expresos-acciones">
        <button type="button" className="primary" onClick={guardar} disabled={estado === "Guardando…"}>Guardar</button>
        <button type="button" className="secondary" onClick={onCancel}>Cancelar</button>
        {estado && estado !== "Guardando…" ? <span className="muted small" role="status">{estado}</span> : null}
      </div>
    </section>
  );
}

export default Expresos;
