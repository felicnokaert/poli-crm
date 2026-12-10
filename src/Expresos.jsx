import { useEffect, useMemo, useState } from "react";
import { Globe, Mail, MapPin, MessageCircle, Phone, Search } from "lucide-react";
import { createExpreso, loadDespachosExpresos, loadExpresos, loadMemoriaExpresos, pasarAEmpresa, saveExpresoFicha } from "./contact-memory-data.js";
import { armarExpresosClientes, armarExpresosEmpresa, conDestinos, fechaCorta, filtrarExpresos, filtrarExpresosClientes, mapaLink, resumenDespachos, telLink, webLink, whatsappDe, zonasDisponibles } from "./expresos.mjs";

// 06/12 (Felipe): la ficha de cada expreso a mano en Depósito → Stock → pestaña «Expresos». Misma fuente que Entregas
// (entregas_expresos + expreso_fichas): lo que se edita acá se ve en Entregas y al revés. La lista de expresos (alta,
// baja, orden) se sigue manejando en Entregas → Ajustes → Expresos. Quién escribe la ficha lo decide la base (la oficina:
// todo el equipo menos Expedición); si no deja, la tarjeta queda solo para mirar.
const CACHE = "poliplast-expresos-v2";
const GRUPOS = [["empresa", "Expresos de la empresa"], ["clientes", "Expresos de clientes"]];

export function Expresos({ supabase = null, canEdit = false }) {
  const [base, setBase] = useState(() => { try { return JSON.parse(sessionStorage.getItem(CACHE) || "null"); } catch { return null; } });
  const [error, setError] = useState("");
  const [grupo, setGrupo] = useState("empresa");
  const [texto, setTexto] = useState("");
  const [zona, setZona] = useState("");
  const [soloActivos, setSoloActivos] = useState(true);
  const [editando, setEditando] = useState("");
  const [alta, setAlta] = useState(false);
  const [aviso, setAviso] = useState("");
  const guardarCache = (datos) => { try { sessionStorage.setItem(CACHE, JSON.stringify(datos)); } catch { /* sin memoria */ } };
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let vivo = true;
    (async () => {
      const [lista, despachos, memoria] = await Promise.all([loadExpresos(supabase), loadDespachosExpresos(supabase), loadMemoriaExpresos(supabase)]);
      if (!vivo) return;
      if (lista.error && !lista.expresos.length) { setError(lista.error); return; }
      const datos = { expresos: lista.expresos, fichas: [...lista.fichas.values()], pedidos: despachos.rows, missing: lista.missing, hasColumn: lista.hasColumn, memoria: memoria.rows, avisoPedidos: despachos.error, avisoMemoria: memoria.error };
      setBase(datos);
      guardarCache(datos);
    })();
    return () => { vivo = false; };
  }, [supabase]);
  const fichas = useMemo(() => new Map((base?.fichas || []).map((f) => [f.expreso_id, f])), [base]);
  const empresa = useMemo(() => (base ? conDestinos(armarExpresosEmpresa(base.expresos, fichas, resumenDespachos(base.pedidos)), base.pedidos) : []), [base, fichas]);
  const clientes = useMemo(() => (base ? conDestinos(armarExpresosClientes({ expresos: base.expresos, fichas, memoria: base.memoria }), base.pedidos) : []), [base, fichas]);
  const lista = grupo === "empresa" ? empresa : clientes;
  const zonas = useMemo(() => zonasDisponibles(lista), [lista]);
  const visibles = useMemo(() => (grupo === "empresa" ? filtrarExpresos(empresa, { texto, zona, soloActivos }) : filtrarExpresosClientes(clientes, { texto, zona })), [grupo, empresa, clientes, texto, zona, soloActivos]);
  const actualizar = (fn) => setBase((b) => { const next = fn(b); guardarCache(next); return next; });
  const guardada = (ficha) => actualizar((b) => ({ ...b, fichas: [...(b.fichas || []).filter((f) => f.expreso_id !== ficha.expreso_id), ficha] }));
  const sumarFila = (row) => actualizar((b) => ({ ...b, expresos: [...b.expresos.filter((x) => x.id !== row.id), row] }));
  const cambiarGrupo = (id) => { setGrupo(id); setZona(""); setEditando(""); setAlta(false); setAviso(""); };

  async function editar(e) {
    setAviso("");
    if (!e.virtual) { setEditando(e.id); return; }
    // Expreso que solo figura en la memoria de clientes: se crea su registro (único) antes de cargarle la ficha.
    const r = await createExpreso(supabase, { nombre: e.nombre, grupo: "clientes", hasColumn: base.hasColumn });
    if (!r.ok) { setAviso(r.error || "No se pudo crear el expreso."); return; }
    sumarFila(r.row);
    setEditando(r.row.id);
  }
  async function pasar(e) {
    const r = await pasarAEmpresa(supabase, e.id);
    if (!r.ok) { setAviso(r.error || "No se pudo pasar a la empresa."); return; }
    actualizar((b) => ({ ...b, expresos: b.expresos.map((x) => (x.id === e.id ? { ...x, es_empresa: true, activo: true } : x)) }));
    setAviso(`${e.nombre} pasó a «Expresos de la empresa» y ya se ofrece en Entregas.`);
  }

  if (!supabase) return <section className="panel"><p className="muted small">Necesita conexión con la base.</p></section>;
  if (error && !base) return <section className="panel"><p className="muted small">No se pudieron leer los expresos ({error}).</p></section>;
  if (!base) return <section className="panel"><p className="muted small">Leyendo expresos…</p></section>;
  const inactivos = empresa.filter((e) => e.activo === false).length;
  return (
    <div className="tm-vista expresos-vista">
      <div className="segmented expresos-grupos" role="tablist" aria-label="Expresos">
        {GRUPOS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={grupo === id} className={grupo === id ? "selected" : ""} onClick={() => cambiarGrupo(id)}>
            {label} <small>({id === "empresa" ? empresa.length : clientes.length})</small>
          </button>
        ))}
      </div>
      <div className="tm-herramientas">
        <label className="tm-buscar"><Search size={16} aria-hidden="true" /><input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={grupo === "empresa" ? "Buscar expreso, sucursal, localidad o teléfono" : "Buscar expreso o cliente"} aria-label="Buscar expreso" /></label>
        <select value={zona} onChange={(e) => setZona(e.target.value)} aria-label="Zona o provincia">
          <option value="">Todas las zonas</option>
          {zonas.map((z) => <option key={z} value={z}>{z}</option>)}
        </select>
        {grupo === "empresa" && inactivos ? <label className="tm-check"><input type="checkbox" checked={soloActivos} onChange={(e) => setSoloActivos(e.target.checked)} /> Solo activos</label> : null}
        {canEdit && !alta ? <button type="button" className="secondary" onClick={() => { setAlta(true); setAviso(""); }}>+ Agregar expreso</button> : null}
      </div>
      {alta ? <AltaExpreso grupo={grupo} supabase={supabase} hasColumn={base.hasColumn} onCancel={() => setAlta(false)} onSaved={(row) => { sumarFila(row); setAlta(false); setAviso(`${row.nombre} agregado${grupo === "clientes" ? ": tocá «Editar ficha» para cargarle los datos." : "."}`); }} /> : null}
      {aviso ? <p className="small" role="status">{aviso}</p> : null}
      {grupo === "empresa"
        ? <p className="muted small">Los que usamos nosotros para despachar: la misma ficha que usa Entregas. {canEdit ? "La podés editar acá." : "Solo para mirar: la edita la oficina."}{zonas.length ? "" : " La zona sale de las direcciones de las sucursales: cargalas para poder filtrar."}</p>
        : <p className="muted small">Los que usan nuestros clientes: cada expreso figura una sola vez (Brecia, Brecia S.A. y «Expreso Brecia» son el mismo), con su ficha completa y los clientes que lo usan. De cada cliente solo se guarda lo particular (sucursal, horario, teléfono, nota); se carga desde la ficha del cliente → Memoria.</p>}
      {base.missing ? <p className="muted small">Falta la tabla de fichas de expresos en la base: se ve solo la lista.</p> : null}
      {base.hasColumn === false ? <p className="muted small">Falta aplicar la migración que separa expresos de la empresa y de clientes: mientras tanto, todos los de Entregas figuran como de la empresa y los de clientes salen de su memoria (sin poder cargarles ficha).</p> : null}
      {base.avisoPedidos && grupo === "empresa" ? <p className="muted small">No se pudo leer lo despachado ({base.avisoPedidos}).</p> : null}
      {base.avisoMemoria && grupo === "clientes" ? <p className="muted small">No se pudo leer lo que usan los clientes ({base.avisoMemoria}).</p> : null}
      {!lista.length ? <section className="panel"><p className="muted small">{grupo === "empresa" ? "No hay expresos de la empresa cargados. Podés sumar uno con «+ Agregar expreso»." : "Todavía ningún cliente tiene un expreso en su memoria."}</p></section>
        : !visibles.length ? <section className="panel"><p className="muted small">Nada coincide con la búsqueda o los filtros.</p></section> : (
          <div className="expresos-grid">
            {visibles.map((e) => editando === e.id
              ? <FichaEditor key={e.id} expreso={e} supabase={supabase} onCancel={() => setEditando("")} onSaved={(f) => { guardada(f); setEditando(""); }} />
              : <Tarjeta key={e.id} expreso={e} grupo={grupo} canEdit={canEdit && !base.missing && (!e.virtual || base.hasColumn !== false)} onEdit={() => editar(e)} onPasar={canEdit && grupo === "clientes" && e.expreso && !e.tambienEmpresa ? () => pasar(e) : null} />)}
          </div>
        )}
    </div>
  );
}

function AltaExpreso({ grupo, supabase, hasColumn, onCancel, onSaved }) {
  const [nombre, setNombre] = useState("");
  const [estado, setEstado] = useState("");
  async function guardar(event) {
    event.preventDefault();
    setEstado("Guardando…");
    const r = await createExpreso(supabase, { nombre, grupo, hasColumn });
    if (r.ok) onSaved(r.row); else setEstado(r.error || "No se pudo agregar.");
  }
  return (
    <form className="panel expresos-alta" onSubmit={guardar}>
      <label className="field">{grupo === "empresa" ? "Nuevo expreso de la empresa (ej. Diagonal, Lancioni)" : "Nuevo expreso de clientes (ej. Brecia)"}
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus />
      </label>
      <div className="expresos-acciones">
        <button type="submit" className="primary" disabled={!nombre.trim() || estado === "Guardando…"}>Agregar</button>
        <button type="button" className="secondary" onClick={onCancel}>Cancelar</button>
        {estado && estado !== "Guardando…" ? <span className="muted small" role="alert">{estado}</span> : null}
      </div>
    </form>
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

function Tarjeta({ expreso, grupo = "empresa", canEdit, onEdit, onPasar = null }) {
  const f = expreso.ficha || {};
  const sucursales = Array.isArray(f.sucursales) ? f.sucursales : [];
  return (
    <section className={`panel expresos-card${expreso.activo === false ? " inactivo" : ""}`}>
      <div className="expresos-head">
        <div>
          <h3>{expreso.nombre}{expreso.activo === false ? <small className="muted"> · inactivo</small> : null}</h3>
          {grupo === "clientes" ? (
            <p className="muted small">
              {expreso.clientes.length ? `${expreso.clientes.length} ${expreso.clientes.length === 1 ? "cliente lo usa" : "clientes lo usan"}` : "Ningún cliente lo usa todavía"}
              {expreso.tambienEmpresa ? " · también lo usamos nosotros" : ""}
              {expreso.virtual ? " · sin ficha todavía" : ""}
            </p>
          ) : (
            <p className="muted small">
              {expreso.ultimos30 ? `${expreso.ultimos30} ${expreso.ultimos30 === 1 ? "pedido salió" : "pedidos salieron"} en 30 días` : "Sin despachos en 30 días"}
              {expreso.ultimo ? ` · último despacho ${fechaCorta(expreso.ultimo)}` : ""}
              {expreso.dias_esperados ? ` · tarda ~${expreso.dias_esperados} días` : ""}
            </p>
          )}
        </div>
        <div className="expresos-acciones">
          {onPasar ? <button type="button" className="secondary" onClick={onPasar}>Pasar a la empresa</button> : null}
          {canEdit ? <button type="button" className="secondary" onClick={onEdit}>Editar ficha</button> : null}
        </div>
      </div>
      {expreso.zonas.length ? <div className="expresos-zonas">{expreso.zonas.map((z) => <span key={z} className="expresos-zona">{z}</span>)}</div> : null}
      {expreso.destinos?.length ? (
        <p className="expresos-destinos small"><b>Suele ir a:</b> {expreso.destinos.slice(0, 4).map((d) => `${d.zona} (${d.n})`).join(" · ")}{expreso.destinos.length > 4 ? ` · y ${expreso.destinos.length - 4} más` : ""}</p>
      ) : null}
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
      <ClientesDesplegable
        titulo={grupo === "clientes" ? "Clientes que lo usan" : "Clientes a los que salió"}
        filas={grupo === "clientes"
          ? expreso.clientes.map((c) => ({ key: c.entity_key, nombre: c.nombre, localidad: c.localidad, extra: [c.particular.sucursal ? `Sucursal: ${c.particular.sucursal}` : "", c.particular.horario ? `Horario: ${c.particular.horario}` : "", c.particular.telefono ? `Tel.: ${c.particular.telefono}` : "", c.particular.nota].filter(Boolean).join(" · ") }))
          : (expreso.clientesDespacho || []).map((c) => ({ key: c.nombre, nombre: c.nombre, localidad: c.localidad, extra: c.n > 1 ? `${c.n} envíos` : "" }))}
      />
      {f.updated_at ? <p className="muted small">Actualizada {fechaCorta(String(f.updated_at))}{f.updated_by ? ` por ${String(f.updated_by).split("@")[0]}` : ""}</p> : null}
    </section>
  );
}

// 10/12 (Felipe): «no quiero que me llenes de la lista de clientes: que sea un desplegable; cliente, localidad».
function ClientesDesplegable({ titulo, filas = [] }) {
  if (!filas.length) return null;
  return (
    <details className="expresos-clientes">
      <summary>{titulo} ({filas.length})</summary>
      <ul>
        {filas.map((c) => (
          <li key={c.key}>
            <span><strong>{c.nombre}</strong>{c.localidad ? <span className="muted"> · {c.localidad}</span> : null}</span>
            {c.extra ? <span className="muted small">{c.extra}</span> : null}
          </li>
        ))}
      </ul>
    </details>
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
