import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Download, FileDown, GitBranch, Pencil, Plus, Printer, Shirt, UserPlus, Users, Wallet, X } from "lucide-react";
import { arToday } from "./ar-date.mjs";
import { useDialogFocus } from "./use-dialog-focus.js";
import { AREAS, DEPOSITOS, ESTADOS_LEGAJO, UNIDADES, arbol, areaTone, creaCirculo, enOrganigrama, grupos, organigramaSvg, roles } from "./rrhh-org.mjs";
import { ESTADOS, contarDias, corresponden, fechaCorta, hastaPara, obligatorios, revisarPedido, saldo, superposiciones, ventana } from "./rrhh-vacaciones.mjs";
import { RRHH_TABS, visibleTabs } from "./screen-tabs.mjs";
import { useFeriados, useRrhhData } from "./rrhh-data.js";

// RRHH (3/12, Felipe: «quiero ORDEN en RRHH»). Legajos, organigrama editable, vacaciones (CCT 797/22 + LCT), indumentaria
// y el plan de horas extras y sueldos. Lo ven solo Felipe y los lectores de RRHH (lo decide la base: puede_ver_rrhh).
// 03/12: pestañas y permisos en src/screen-tabs.mjs (RRHH_TABS); acá solo el ícono de cada una.
const ICONS = { personas: Users, organigrama: GitBranch, vacaciones: CalendarDays, indumentaria: Shirt, sueldos: Wallet };
const TAB_KEY = "poliplast-rrhh-tab";
const BASE_KEY = "poliplast-rrhh-base";
const PRENDAS = ["Remera", "Pantalón", "Camisa", "Buzo", "Campera", "Calzado de seguridad", "Guantes", "Anteojos", "Protector auditivo", "Mameluco"];
const TALLES = [["remera", "Remera / camisa"], ["pantalon", "Pantalón"], ["buzo", "Buzo / campera"], ["calzado", "Calzado"], ["guantes", "Guantes"]];

const readLocal = (key, fallback) => { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } };
const writeLocal = (key, value) => { try { localStorage.setItem(key, value); } catch { /* sin almacenamiento */ } };
const antiguedadTexto = (ingreso, hoy) => {
  if (!ingreso) return "sin fecha de ingreso";
  const [y1, m1] = ingreso.split("-").map(Number);
  const [y2, m2] = hoy.split("-").map(Number);
  const meses = (y2 - y1) * 12 + (m2 - m1);
  if (meses < 0) return "todavía no ingresó";
  if (meses < 12) return `${meses} ${meses === 1 ? "mes" : "meses"}`;
  const anios = Math.floor(meses / 12);
  return `${anios} ${anios === 1 ? "año" : "años"}${meses % 12 ? ` y ${meses % 12} m` : ""}`;
};

export function Rrhh({ supabase, email = "", demo = null, allowsTab = null }) {
  const live = useRrhhData(demo ? null : supabase, !demo);
  const [demoState, setDemoState] = useState(demo);
  const store = demo ? demoStore(demoState, setDemoState) : live;
  const [pickedTab, setTabState] = useState(() => readLocal(TAB_KEY, "personas"));
  const tabs = visibleTabs(RRHH_TABS, allowsTab);
  const tab = tabs.some((item) => item.id === pickedTab) ? pickedTab : tabs[0]?.id || "";
  const setTab = (value) => { setTabState(value); writeLocal(TAB_KEY, value); };
  const hoy = demo?.hoy || arToday();
  const year = Number(hoy.slice(0, 4));
  const feriadosLista = useFeriados([year - 1, year, year + 1]);
  const feriados = useMemo(() => obligatorios(feriadosLista), [feriadosLista]);
  const [editando, setEditando] = useState(null);
  const legajos = store.legajos || [];
  const activos = legajos.filter((item) => item.estado === "activo");
  const deVacaciones = (store.vacaciones || []).filter((item) => item.estado === "aprobada" && item.desde && item.desde <= hoy && (item.hasta || item.desde) >= hoy);
  const porAprobar = (store.vacaciones || []).filter((item) => item.estado === "pedida");
  const indumentariaVencida = (store.indumentaria || []).filter((item) => item.estado !== "anulada" && item.proxima && item.proxima <= hoy);

  if (store.status?.missing) {
    return (
      <section className="panel rrhh-vacio">
        <h2>RRHH</h2>
        <p>Falta aplicar la migración de RRHH en la base (<code>20261203_rrhh.sql</code>) y cargar la semilla con los legajos. Se hace con el OK de Felipe.</p>
        <p className="muted small">Hasta entonces esta pantalla la ve solo Felipe. Después la ven Felipe y quienes él marque como lectores de RRHH en la Mesa de agentes (Karen y Diego).</p>
      </section>
    );
  }
  if (store.status?.loading && !legajos.length) return <section className="panel"><p className="muted">Leyendo RRHH…</p></section>;

  return (
    <div className="rrhh">
      <section className="panel rrhh-head">
        <div className="rrhh-head-top">
          <div>
            <h2>RRHH</h2>
            <p className="muted small">Datos sensibles: solo los ven Felipe y RRHH (Karen y Diego).</p>
          </div>
          <button type="button" className="primary" onClick={() => setEditando({})}><UserPlus size={16} aria-hidden="true" /> Nueva persona</button>
        </div>
        {store.status?.error ? <p className="form-warning">{store.status.error}</p> : null}
        <div className="rrhh-kpis">
          <button type="button" onClick={() => setTab("personas")}><strong>{activos.length}</strong><span>personas activas</span></button>
          <button type="button" onClick={() => setTab("vacaciones")}><strong>{deVacaciones.length}</strong><span>de vacaciones hoy</span></button>
          <button type="button" className={porAprobar.length ? "is-alert" : ""} onClick={() => setTab("vacaciones")}><strong>{porAprobar.length}</strong><span>pedidos por aprobar</span></button>
          <button type="button" className={indumentariaVencida.length ? "is-alert" : ""} onClick={() => setTab("indumentaria")}><strong>{indumentariaVencida.length}</strong><span>ropa para entregar</span></button>
        </div>
      </section>
      <div className="rrhh-tabs" role="tablist" aria-label="RRHH">
        {tabs.map(({ id, label }) => {
          const Icon = ICONS[id];
          return <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "selected" : ""} onClick={() => setTab(id)}>{Icon ? <Icon size={16} aria-hidden="true" /> : null} {label}</button>;
        })}
      </div>
      {tab === "personas" && <Personas legajos={legajos} hoy={hoy} onEdit={setEditando} />}
      {tab === "organigrama" && <Organigrama legajos={legajos} onSave={store.saveLegajo} onEdit={setEditando} hoy={hoy} />}
      {tab === "vacaciones" && <Vacaciones store={store} hoy={hoy} feriados={feriados} feriadosLista={feriadosLista} />}
      {tab === "indumentaria" && <Indumentaria store={store} hoy={hoy} />}
      {tab === "sueldos" && <SueldosPlan />}
      {editando ? <LegajoEditor legajo={editando} legajos={legajos} onClose={() => setEditando(null)} onSave={async (row) => { const r = await store.saveLegajo(row); if (r.ok) setEditando(null); return r; }} /> : null}
    </div>
  );
}

// Para la maqueta y las pruebas: mismo contrato que useRrhhData, en memoria.
function demoStore(state, setState) {
  const up = (name, keyOf = (item) => item.id) => async (row) => {
    const full = { id: row.id || `n${Math.random().toString(36).slice(2, 8)}`, ...row };
    setState((current) => {
      const list = [...(current[name] || [])];
      const i = list.findIndex((item) => keyOf(item) === keyOf(full));
      if (i >= 0) list[i] = { ...list[i], ...full }; else list.push(full);
      return { ...current, [name]: list };
    });
    return { ok: true };
  };
  return {
    ...state,
    status: { loading: false, error: "", missing: false },
    saveLegajo: up("legajos"),
    saveVacacion: up("vacaciones"),
    resolverVacacion: async (id, estado) => { setState((c) => ({ ...c, vacaciones: c.vacaciones.map((v) => (v.id === id ? { ...v, estado } : v)) })); return { ok: true }; },
    saveSaldo: up("saldos", (item) => `${item.legajo_id}|${item.periodo}`),
    saveIndumentaria: up("indumentaria"),
  };
}

function Personas({ legajos, hoy, onEdit }) {
  const [filtro, setFiltro] = useState("activo");
  const [buscar, setBuscar] = useState("");
  const [sector, setSector] = useState("");
  const counts = Object.fromEntries(Object.keys(ESTADOS_LEGAJO).map((key) => [key, legajos.filter((item) => item.estado === key).length]));
  const q = buscar.trim().toLowerCase();
  const lista = legajos
    .filter((item) => item.estado === filtro && (!sector || item.sector === sector))
    .filter((item) => !q || `${item.nombre} ${item.nombre_completo || ""} ${item.puesto || ""} ${(item.unidades || []).join(" ")}`.toLowerCase().includes(q))
    .sort((a, b) => AREAS.indexOf(a.sector) - AREAS.indexOf(b.sector) || String(a.nombre).localeCompare(String(b.nombre), "es"));
  const sectores = [...new Set(legajos.map((item) => item.sector).filter(Boolean))].sort((a, b) => AREAS.indexOf(a) - AREAS.indexOf(b));
  return (
    <section className="panel">
      <div className="rrhh-toolbar">
        <div className="rrhh-seg" role="group" aria-label="Estado">
          {Object.entries(ESTADOS_LEGAJO).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={filtro === key} className={filtro === key ? "selected" : ""} onClick={() => setFiltro(key)}>{label} · {counts[key] || 0}</button>
          ))}
        </div>
        <input type="search" placeholder="Buscar persona, puesto o unidad" value={buscar} onChange={(e) => setBuscar(e.target.value)} aria-label="Buscar persona" />
        <select value={sector} onChange={(e) => setSector(e.target.value)} aria-label="Sector">
          <option value="">Todos los sectores</option>
          {sectores.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </div>
      {filtro === "revisar" && lista.length ? <p className="form-warning">Están en la planilla de vacaciones pero no en el organigrama del 3/12. Confirmá si siguen (pasalos a Activo) o si son bajas.</p> : null}
      {!lista.length ? <p className="muted">No hay personas con este filtro.</p> : (
        <ul className="rrhh-people">
          {lista.map((item) => {
            const r = roles(item);
            return (
              <li key={item.id}>
                <button type="button" className={`rrhh-person tone-${areaTone(item.sector)}`} onClick={() => onEdit(item)}>
                  <span className="rrhh-person-main">
                    <strong>{item.nombre}</strong>
                    <span>{r[0]?.titulo || "Sin puesto"}{r.length > 1 ? ` · también ${r.slice(1).map((x) => x.titulo).join(", ")}` : ""}</span>
                  </span>
                  <span className="rrhh-person-meta">
                    {item.sector ? <span className="rrhh-chip">{item.sector}</span> : null}
                    <span>{item.estado === "baja" ? `Baja${item.baja_fecha ? ` ${fechaCorta(item.baja_fecha)}` : ""}` : antiguedadTexto(item.ingreso_real || item.ingreso_recibo, hoy)}</span>
                  </span>
                  <Pencil size={15} aria-hidden="true" className="rrhh-person-edit" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const BLANK = { nombre: "", nombre_completo: "", cuil: "", sector: "", puesto: "", puestos_extra: [], deposito: "", unidades: [], ingreso_real: "", ingreso_recibo: "", convenio: "CCT 797/22", reporta_a: "", email: "", estado: "activo", baja_fecha: "", baja_motivo: "", talles: {}, notas: "" };
const COLUMNS = Object.keys(BLANK).concat(["id", "orden"]);

function LegajoEditor({ legajo, legajos, onClose, onSave }) {
  const [form, setForm] = useState(() => ({ ...BLANK, ...legajo, puestos_extra: legajo.puestos_extra || [], unidades: legajo.unidades || [], talles: legajo.talles || {} }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const ref = useDialogFocus(true, onClose);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const jefes = legajos.filter((item) => enOrganigrama(item) && item.id !== form.id && !creaCirculo(legajos, form.id, item.id)).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es"));
  const submit = async (event) => {
    event.preventDefault();
    if (!form.nombre.trim()) { setError("Falta el nombre."); return; }
    if (form.estado === "baja" && !form.baja_fecha) { setError("Para dar de baja falta la fecha."); return; }
    if (form.cuil && !/^\d{2}-?\d{8}-?\d$/.test(form.cuil.trim())) { setError("El CUIL tiene 11 números (ej. 20-12345678-3)."); return; }
    setSaving(true);
    const row = Object.fromEntries(COLUMNS.filter((key) => key in form).map((key) => [key, typeof form[key] === "string" ? form[key].trim() || null : form[key]]));
    row.nombre = form.nombre.trim();
    row.puestos_extra = form.puestos_extra.filter((item) => item.titulo?.trim());
    if (!row.id) delete row.id;
    const result = await onSave(row);
    setSaving(false);
    if (!result?.ok) setError(`No se pudo guardar: ${result?.error || "error"}`);
  };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rrhh-legajo-title">
      <form className="modal rrhh-modal" ref={ref} onSubmit={submit}>
        <div className="modal-head">
          <div><h2 id="rrhh-legajo-title">{legajo.id ? legajo.nombre : "Nueva persona"}</h2><p>Legajo. Todo se puede cambiar después.</p></div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div className="form-grid">
          <label>Cómo se lo llama<input value={form.nombre} onChange={(e) => set("nombre", e.target.value)} required /></label>
          <label>Apellido y nombre (recibo)<input value={form.nombre_completo || ""} onChange={(e) => set("nombre_completo", e.target.value)} /></label>
          <label>Sector<select value={form.sector || ""} onChange={(e) => set("sector", e.target.value)}><option value="">Sin sector</option>{AREAS.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label>Puesto principal<input value={form.puesto || ""} onChange={(e) => set("puesto", e.target.value)} /></label>
          <div className="span-2 rrhh-roles">
            <span className="rrhh-label">Otros roles (si ocupa más de uno)</span>
            {form.puestos_extra.map((item, index) => (
              <div className="rrhh-role-row" key={index}>
                <input aria-label="Rol" value={item.titulo || ""} onChange={(e) => set("puestos_extra", form.puestos_extra.map((x, i) => (i === index ? { ...x, titulo: e.target.value } : x)))} placeholder="Ej. Compras" />
                <select aria-label="Área del rol" value={item.area || ""} onChange={(e) => set("puestos_extra", form.puestos_extra.map((x, i) => (i === index ? { ...x, area: e.target.value } : x)))}><option value="">Área</option>{AREAS.map((a) => <option key={a}>{a}</option>)}</select>
                <button type="button" className="icon-button" aria-label="Quitar rol" onClick={() => set("puestos_extra", form.puestos_extra.filter((_, i) => i !== index))}><X size={16} /></button>
              </div>
            ))}
            <button type="button" className="secondary" onClick={() => set("puestos_extra", [...form.puestos_extra, { titulo: "", area: "" }])}><Plus size={15} aria-hidden="true" /> Sumar rol</button>
          </div>
          <label>Reporta a<select value={form.reporta_a || ""} onChange={(e) => set("reporta_a", e.target.value)}><option value="">Nadie (arriba de todo)</option>{jefes.map((item) => <option key={item.id} value={item.id}>{item.nombre}{item.puesto ? ` · ${item.puesto}` : ""}</option>)}</select></label>
          <label>Depósito<select value={form.deposito || ""} onChange={(e) => set("deposito", e.target.value)}><option value="">—</option>{DEPOSITOS.map((item) => <option key={item}>{item}</option>)}</select></label>
          <fieldset className="span-2 rrhh-units">
            <legend>Unidades de negocio</legend>
            {UNIDADES.map((item) => (
              <label key={item}><input type="checkbox" checked={form.unidades.includes(item)} onChange={(e) => set("unidades", e.target.checked ? [...form.unidades, item] : form.unidades.filter((x) => x !== item))} /> {item}</label>
            ))}
          </fieldset>
          <label>Ingreso real<input type="date" value={form.ingreso_real || ""} onChange={(e) => set("ingreso_real", e.target.value)} /></label>
          <label>Ingreso en el recibo<input type="date" value={form.ingreso_recibo || ""} onChange={(e) => set("ingreso_recibo", e.target.value)} /></label>
          <label>Convenio<input value={form.convenio || ""} onChange={(e) => set("convenio", e.target.value)} placeholder="CCT 797/22" /></label>
          <label>CUIL (opcional)<input inputMode="numeric" value={form.cuil || ""} onChange={(e) => set("cuil", e.target.value)} placeholder="20-12345678-3" /></label>
          <label className="span-2">Mail de la app (si tiene)<input type="email" value={form.email || ""} onChange={(e) => set("email", e.target.value)} placeholder="nombre@grupopoliplast.com.ar" /></label>
          <fieldset className="span-2 rrhh-talles">
            <legend>Talles para la ropa</legend>
            {TALLES.map(([key, label]) => (
              <label key={key}>{label}<input value={form.talles?.[key] || ""} onChange={(e) => set("talles", { ...form.talles, [key]: e.target.value })} /></label>
            ))}
          </fieldset>
          <label>Estado<select value={form.estado} onChange={(e) => set("estado", e.target.value)}>{Object.entries(ESTADOS_LEGAJO).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          {form.estado === "baja" ? <label>Fecha de baja<input type="date" value={form.baja_fecha || ""} onChange={(e) => set("baja_fecha", e.target.value)} /></label> : <span />}
          {form.estado === "baja" ? <label className="span-2">Motivo de la baja<input value={form.baja_motivo || ""} onChange={(e) => set("baja_motivo", e.target.value)} /></label> : null}
          <label className="span-2">Notas<textarea value={form.notas || ""} onChange={(e) => set("notas", e.target.value)} /></label>
        </div>
        {error ? <p className="form-warning" role="alert">{error}</p> : null}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
          <button type="submit" className="primary" disabled={saving}>{saving ? "Guardando…" : "Guardar"}</button>
        </div>
      </form>
    </div>
  );
}

function Organigrama({ legajos, onSave, onEdit, hoy }) {
  const [editar, setEditar] = useState(false);
  const [drag, setDrag] = useState(null);
  const [msg, setMsg] = useState("");
  const { raices, huerfanos } = useMemo(() => arbol(legajos), [legajos]);
  const vivos = legajos.filter(enOrganigrama);
  const mover = async (id, jefe) => {
    const persona = legajos.find((item) => item.id === id);
    if (!persona || (persona.reporta_a || "") === (jefe || "")) return;
    if (creaCirculo(legajos, id, jefe)) { setMsg("No se puede: esa persona le reporta (directa o indirectamente) a quien querés mover."); return; }
    const result = await onSave({ id, reporta_a: jefe || null });
    const nombreJefe = legajos.find((item) => item.id === jefe)?.nombre;
    setMsg(result.ok ? `${persona.nombre} ahora reporta a ${nombreJefe || "nadie (arriba de todo)"}.` : `No se pudo guardar: ${result.error}`);
  };
  const exportar = (formato) => {
    const { svg, width, height } = organigramaSvg(legajos, { fecha: fechaCorta(hoy) });
    if (formato === "pdf") {
      const w = window.open("", "_blank");
      if (!w) { setMsg("El navegador bloqueó la ventana: permití ventanas emergentes para imprimir."); return; }
      w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Organigrama Poliplast</title><style>@page{size:A4 landscape;margin:10mm}html,body{margin:0}svg{width:100%;height:auto}</style></head><body>${svg}<script>window.onload=function(){setTimeout(function(){window.print()},200)}<\/script></body></html>`);
      w.document.close();
      return;
    }
    const blob = new Blob([svg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement("canvas");
      canvas.width = width * scale; canvas.height = height * scale;
      const ctx = canvas.getContext("2d");
      ctx.scale(scale, scale); ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob((png) => {
        if (!png) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(png); a.download = `organigrama-poliplast-${hoy}.png`; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }, "image/png");
    };
    img.onerror = () => { const a = document.createElement("a"); a.href = url; a.download = `organigrama-poliplast-${hoy}.svg`; a.click(); };
    img.src = url;
  };
  const card = (persona) => {
    const r = roles(persona);
    const props = editar ? {
      draggable: true,
      onDragStart: (e) => { setDrag(persona.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", persona.id); },
      onDragEnd: () => setDrag(null),
      onDragOver: (e) => { if (drag && drag !== persona.id) { e.preventDefault(); e.currentTarget.classList.add("is-target"); } },
      onDragLeave: (e) => e.currentTarget.classList.remove("is-target"),
      onDrop: (e) => { e.preventDefault(); e.currentTarget.classList.remove("is-target"); const id = e.dataTransfer.getData("text/plain") || drag; setDrag(null); if (id && id !== persona.id) mover(id, persona.id); },
    } : {};
    return (
      <div className={`org-card tone-${areaTone(persona.sector)}${drag === persona.id ? " is-dragging" : ""}`} {...props}>
        <button type="button" className="org-card-main" onClick={() => onEdit(persona)} aria-label={`Abrir legajo de ${persona.nombre}`}>
          <strong>{persona.nombre}</strong>
          <span>{r[0]?.titulo || "Sin puesto"}</span>
          {r.length > 1 ? <span className="org-also">También: {r.slice(1).map((item) => item.titulo).join(", ")}</span> : null}
          {(persona.unidades || []).length ? <small>{persona.unidades.join(" · ")}</small> : null}
        </button>
        {editar ? (
          <select className="org-boss" aria-label={`${persona.nombre} reporta a`} value={persona.reporta_a || ""} onChange={(e) => mover(persona.id, e.target.value)}>
            <option value="">Arriba de todo</option>
            {vivos.filter((item) => item.id !== persona.id && !creaCirculo(legajos, persona.id, item.id)).map((item) => <option key={item.id} value={item.id}>Reporta a {item.nombre}</option>)}
          </select>
        ) : null}
      </div>
    );
  };
  const rama = (nodo) => (
    <li className="org-node" key={nodo.persona.id}>
      {card(nodo.persona)}
      {nodo.hijos.length ? (
        <ul className="org-kids">
          {grupos(nodo).map((g) => (g.tipo === "rama" ? rama(g.nodo) : (
            <li className="org-node org-stack" key={`pila-${g.nodos[0].persona.id}`}>
              <ul>{g.nodos.map((hijo) => <li key={hijo.persona.id}>{card(hijo.persona)}</li>)}</ul>
            </li>
          )))}
        </ul>
      ) : null}
    </li>
  );
  return (
    <section className="panel rrhh-org">
      <div className="rrhh-toolbar">
        <button type="button" className={editar ? "primary" : "secondary"} aria-pressed={editar} onClick={() => { setEditar(!editar); setMsg(""); }}><Pencil size={15} aria-hidden="true" /> {editar ? "Listo" : "Editar"}</button>
        <button type="button" className="secondary" onClick={() => exportar("png")}><Download size={15} aria-hidden="true" /> Imagen</button>
        <button type="button" className="secondary" onClick={() => exportar("pdf")}><Printer size={15} aria-hidden="true" /> PDF</button>
      </div>
      <p className="muted small">{editar ? "Arrastrá una tarjeta sobre su nuevo jefe, o elegí «Reporta a» en cada tarjeta. Se guarda solo." : "Se arma solo desde los legajos («Reporta a»). Tocá una persona para abrir su legajo."}</p>
      {msg ? <p className="form-notice" role="status">{msg}</p> : null}
      {huerfanos.length ? <p className="form-warning">Sin jefe válido (quedaron arriba): {huerfanos.map((item) => item.nombre).join(", ")}.</p> : null}
      {editar ? (
        <div className={`org-root-drop${drag ? " is-on" : ""}`} onDragOver={(e) => { if (drag) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain") || drag; setDrag(null); if (id) mover(id, null); }}>Soltá acá para dejar a alguien arriba de todo</div>
      ) : null}
      {!raices.length ? <p className="muted">Todavía no hay personas activas.</p> : (
        <div className="org-scroll">
          <ul className="org-tree">{raices.map((nodo) => rama(nodo))}</ul>
        </div>
      )}
      <div className="org-legend" aria-label="Colores por área">
        {[["dir", "Dirección y gerencia"], ["ventas", "Ventas"], ["mkt", "Marketing"], ["adm", "Administración y RRHH"], ["vd", "Villa Domínico"], ["mdp", "Mar del Plata"]].map(([tone, label]) => <span key={tone} className={`tone-${tone}`}><i aria-hidden="true" />{label}</span>)}
      </div>
    </section>
  );
}

function Vacaciones({ store, hoy, feriados, feriadosLista }) {
  const year = Number(hoy.slice(0, 4));
  // Antes de octubre se siguen gozando las del período anterior; desde octubre, las del año.
  const [periodo, setPeriodo] = useState(() => (Number(hoy.slice(5, 7)) >= 10 ? year : year - 1));
  const [base, setBaseState] = useState(() => readLocal(BASE_KEY, "real"));
  const setBase = (value) => { setBaseState(value); writeLocal(BASE_KEY, value); };
  const [pedido, setPedido] = useState(null);
  const [ajuste, setAjuste] = useState(null);
  const [vista, setVista] = useState("saldos");
  const legajos = (store.legajos || []).filter((item) => item.estado === "activo");
  const items = store.vacaciones || [];
  const filas = legajos.map((legajo) => ({
    legajo,
    s: saldo({ legajo, periodo, items, ajuste: (store.saldos || []).find((item) => item.legajo_id === legajo.id && Number(item.periodo) === periodo), feriados, hoy, base }),
  })).sort((a, b) => AREAS.indexOf(a.legajo.sector) - AREAS.indexOf(b.legajo.sector) || String(a.legajo.nombre).localeCompare(String(b.legajo.nombre), "es"));
  const porAprobar = items.filter((item) => item.estado === "pedida");
  const choques = superposiciones(items.filter((item) => (item.hasta || "") >= hoy), store.legajos || []);
  const nombre = (id) => (store.legajos || []).find((item) => item.id === id)?.nombre || "—";
  const win = ventana(periodo);
  return (
    <section className="panel rrhh-vac">
      <div className="rrhh-toolbar">
        <label className="rrhh-inline">Período
          <select value={periodo} onChange={(e) => setPeriodo(Number(e.target.value))}>{[year + 1, year, year - 1, year - 2].map((item) => <option key={item} value={item}>{item}</option>)}</select>
        </label>
        <label className="rrhh-inline">Antigüedad desde
          <select value={base} onChange={(e) => setBase(e.target.value)}><option value="real">Ingreso real</option><option value="recibo">Ingreso en el recibo</option></select>
        </label>
        <button type="button" className="primary" onClick={() => setPedido({ periodo })}><Plus size={15} aria-hidden="true" /> Cargar pedido</button>
      </div>
      <p className="muted small">Período {periodo}: se toman del {fechaCorta(win.desde)} al {fechaCorta(win.hasta)}. Antigüedad al 31/12/{periodo}. Lo valida el contador.</p>
      <div className="rrhh-seg" role="tablist" aria-label="Vacaciones">
        {[["saldos", "Saldos"], ["pedidos", `Pedidos por aprobar · ${porAprobar.length}`], ["calendario", "Calendario"], ["reglas", "Reglas"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={vista === id} className={vista === id ? "selected" : ""} onClick={() => setVista(id)}>{label}</button>
        ))}
      </div>
      {choques.length ? <p className="form-warning">Se superponen en el mismo sector: {choques.slice(0, 4).map((c) => `${nombre(c.a.legajo_id)} y ${nombre(c.b.legajo_id)} (${c.sector})`).join(" · ")}</p> : null}
      {vista === "saldos" ? (
        <div className="rrhh-saldos">
          <div className="rrhh-saldo rrhh-saldo-head" aria-hidden="true"><span>Persona</span><span>Corresponden</span><span>Tomadas</span><span>Próximas</span><span>Quedan</span><span /></div>
          {filas.map(({ legajo, s }) => (
            <div className="rrhh-saldo" key={legajo.id}>
              <span className="rrhh-saldo-who"><strong>{legajo.nombre}</strong><small>{s.calc.dias === null ? "Falta la fecha de ingreso" : s.manual !== null ? `A mano (cálculo: ${s.calc.dias})` : s.calc.regla}</small></span>
              <span data-label="Corresponden">{s.calc.dias === null && s.manual === null ? <b>—</b> : <><b>{s.total}</b> <small>{s.tipo === "corridos" ? "corridos" : "hábiles"}</small></>}</span>
              <span data-label="Tomadas"><b>{s.tomadas}</b></span>
              <span data-label="Próximas"><b>{s.enProximas}</b>{s.proximas[0] ? <small> desde {fechaCorta(s.proximas[0].desde)}</small> : null}</span>
              <span data-label="Quedan" className={s.pendientes < 0 ? "is-neg" : ""}><b>{s.calc.dias === null && s.manual === null ? "—" : s.pendientes}</b>{s.pedidas ? <small> ({s.pedidas} pedidas)</small> : null}</span>
              <span className="rrhh-saldo-actions">
                <button type="button" className="ghost" onClick={() => setPedido({ periodo, legajo_id: legajo.id })}>Pedido</button>
                <button type="button" className="ghost" onClick={() => setAjuste({ legajo, s })}>Ajustar</button>
              </span>
              {s.avisos.length ? <span className="rrhh-saldo-avisos">{s.avisos.map((a) => <em key={a.texto} className={`nivel-${a.nivel}`}>{a.texto}</em>)}</span> : null}
            </div>
          ))}
        </div>
      ) : null}
      {vista === "pedidos" ? (
        !porAprobar.length ? <p className="muted">No hay pedidos esperando aprobación.</p> : (
          <ul className="rrhh-list">
            {porAprobar.map((item) => {
              const persona = (store.legajos || []).find((l) => l.id === item.legajo_id);
              const r = revisarPedido({ legajo: persona, desde: item.desde, hasta: item.hasta, items: items.filter((x) => x.id !== item.id), legajos: store.legajos || [], feriados });
              return (
                <li key={item.id}>
                  <div><strong>{persona?.nombre || "—"}</strong><span>{fechaCorta(item.desde)} al {fechaCorta(item.hasta)} · {item.dias} días · período {item.periodo}</span>{r.avisos.map((a) => <em key={a}>{a}</em>)}</div>
                  <div className="rrhh-list-actions">
                    <button type="button" className="secondary" onClick={() => store.resolverVacacion(item.id, "rechazada")}>Rechazar</button>
                    <button type="button" className="primary" onClick={() => store.resolverVacacion(item.id, "aprobada")}>Aprobar</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : null}
      {vista === "calendario" ? <Calendario items={items} legajos={store.legajos || []} hoy={hoy} feriadosLista={feriadosLista} /> : null}
      {vista === "reglas" ? <Reglas /> : null}
      {pedido ? <PedidoEditor inicial={pedido} legajos={legajos} items={items} todos={store.legajos || []} feriados={feriados} hoy={hoy} onClose={() => setPedido(null)} onSave={async (row) => { const r = await store.saveVacacion(row); if (r.ok) setPedido(null); return r; }} /> : null}
      {ajuste ? <AjusteEditor ajuste={ajuste} periodo={periodo} actual={(store.saldos || []).find((item) => item.legajo_id === ajuste.legajo.id && Number(item.periodo) === periodo)} onClose={() => setAjuste(null)} onSave={async (row) => { const r = await store.saveSaldo(row); if (r.ok) setAjuste(null); return r; }} /> : null}
    </section>
  );
}

function PedidoEditor({ inicial, legajos, items, todos, feriados, hoy, onClose, onSave }) {
  const ref = useDialogFocus(true, onClose);
  const [form, setForm] = useState({ legajo_id: inicial.legajo_id || "", periodo: inicial.periodo, desde: "", dias: "", hasta: "", estado: "pedida", nota: "" });
  const [error, setError] = useState("");
  const legajo = legajos.find((item) => item.id === form.legajo_id);
  const tipo = legajo ? corresponden({ ingreso: legajo.ingreso_real || legajo.ingreso_recibo, periodo: form.periodo, convenio: legajo.convenio, feriados }).tipo : "habiles";
  const hasta = form.hasta || (form.desde && form.dias ? hastaPara(form.desde, form.dias, tipo, feriados) : "");
  const rev = revisarPedido({ legajo, desde: form.desde, hasta, items, legajos: todos, feriados, tipo });
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value, ...(key === "dias" || key === "desde" ? { hasta: "" } : {}) }));
  const submit = async (event) => {
    event.preventDefault();
    if (!legajo) { setError("Elegí la persona."); return; }
    if (!form.desde || !hasta) { setError("Faltan las fechas."); return; }
    const result = await onSave({ legajo_id: legajo.id, periodo: Number(form.periodo), desde: form.desde, hasta, dias: rev.dias, estado: form.estado, nota: form.nota || null, origen: "app" });
    if (!result?.ok) setError(`No se pudo guardar: ${result?.error}`);
  };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rrhh-pedido-title">
      <form className="modal rrhh-modal" ref={ref} onSubmit={submit}>
        <div className="modal-head">
          <div><h2 id="rrhh-pedido-title">Pedido de vacaciones</h2><p>RRHH lo aprueba. Se avisa si se pisa con alguien del mismo sector.</p></div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div className="form-grid">
          <label>Persona<select value={form.legajo_id} onChange={(e) => set("legajo_id", e.target.value)} required><option value="">Elegir…</option>{legajos.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}</select></label>
          <label>Período<input type="number" value={form.periodo} onChange={(e) => set("periodo", e.target.value)} min="2020" max="2100" /></label>
          <label>Desde (lunes)<input type="date" value={form.desde} min={`${Number(hoy.slice(0, 4)) - 1}-01-01`} onChange={(e) => set("desde", e.target.value)} required /></label>
          <label>Días ({tipo === "corridos" ? "corridos" : "hábiles"})<input type="number" min="1" max="35" value={form.dias} onChange={(e) => set("dias", e.target.value)} /></label>
          <label>Hasta<input type="date" value={hasta} onChange={(e) => setForm((c) => ({ ...c, hasta: e.target.value }))} /></label>
          <label>Estado<select value={form.estado} onChange={(e) => set("estado", e.target.value)}><option value="pedida">Pedida (para aprobar)</option><option value="aprobada">Aprobada</option></select></label>
          <label className="span-2">Nota<input value={form.nota} onChange={(e) => set("nota", e.target.value)} /></label>
        </div>
        {form.desde && hasta ? <p className="form-notice">{rev.dias} días {tipo === "corridos" ? "corridos" : "hábiles"}: del {fechaCorta(form.desde)} al {fechaCorta(hasta)}{contarDias(form.desde, hasta, "corridos") !== rev.dias ? ` (${contarDias(form.desde, hasta, "corridos")} corridos)` : ""}.</p> : null}
        {rev.avisos.length ? <ul className="rrhh-avisos">{rev.avisos.map((a) => <li key={a}>{a}</li>)}</ul> : null}
        {error ? <p className="form-warning" role="alert">{error}</p> : null}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
          <button type="submit" className="primary">Guardar</button>
        </div>
      </form>
    </div>
  );
}

function AjusteEditor({ ajuste, periodo, actual, onClose, onSave }) {
  const ref = useDialogFocus(true, onClose);
  const [form, setForm] = useState({ corresponden: actual?.corresponden ?? "", arrastre: actual?.arrastre ?? 0, nota: actual?.nota || "" });
  const [error, setError] = useState("");
  const planilla = actual?.planilla || {};
  const submit = async (event) => {
    event.preventDefault();
    const result = await onSave({ legajo_id: ajuste.legajo.id, periodo, corresponden: form.corresponden === "" ? null : Number(form.corresponden), arrastre: Number(form.arrastre) || 0, nota: form.nota || null });
    if (!result?.ok) setError(`No se pudo guardar: ${result?.error}`);
  };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rrhh-ajuste-title">
      <form className="modal rrhh-modal" ref={ref} onSubmit={submit}>
        <div className="modal-head">
          <div><h2 id="rrhh-ajuste-title">{ajuste.legajo.nombre} · {periodo}</h2><p>{ajuste.s.calc.regla}. Ingreso usado: {fechaCorta(ajuste.s.ingresoUsado) || "sin fecha"}.</p></div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </div>
        {Object.keys(planilla).length ? <p className="form-notice">Planilla ({planilla.hoja || "vieja"}): {planilla.dias ?? "—"} días, {planilla.tomadas ?? "—"} tomadas, {planilla.pendientes ?? "—"} pendientes.</p> : null}
        <div className="form-grid">
          <label>Días que corresponden (vacío = cálculo: {ajuste.s.calc.dias ?? "—"})<input type="number" min="0" max="35" value={form.corresponden} onChange={(e) => setForm({ ...form, corresponden: e.target.value })} /></label>
          <label>Arrastre de otros períodos (+ o −)<input type="number" min="-35" max="70" value={form.arrastre} onChange={(e) => setForm({ ...form, arrastre: e.target.value })} /></label>
          <label className="span-2">Por qué (lo ve el contador)<input value={form.nota} onChange={(e) => setForm({ ...form, nota: e.target.value })} /></label>
        </div>
        {error ? <p className="form-warning" role="alert">{error}</p> : null}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
          <button type="submit" className="primary">Guardar</button>
        </div>
      </form>
    </div>
  );
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
function Calendario({ items, legajos, hoy, feriadosLista }) {
  const [mes, setMes] = useState(hoy.slice(0, 7));
  const [y, m] = mes.split("-").map(Number);
  const dias = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const desdeMes = `${mes}-01`;
  const hastaMes = `${mes}-${String(dias).padStart(2, "0")}`;
  const mover = (delta) => { const d = new Date(Date.UTC(y, m - 1 + delta, 1)); setMes(d.toISOString().slice(0, 7)); };
  const vivos = items.filter((item) => (item.estado === "aprobada" || item.estado === "pedida") && item.desde && item.hasta && item.desde <= hastaMes && item.hasta >= desdeMes);
  const porSector = new Map();
  for (const item of vivos) {
    const persona = legajos.find((l) => l.id === item.legajo_id);
    const sector = persona?.sector || "Sin sector";
    if (!porSector.has(sector)) porSector.set(sector, []);
    porSector.get(sector).push({ item, persona });
  }
  const choques = new Set(superposiciones(vivos, legajos).flatMap((c) => [c.a.id, c.b.id]));
  const pct = (iso) => ((Number(iso.slice(8, 10)) - 1) / dias) * 100;
  const feriadosMes = feriadosLista.filter((f) => f.fecha >= desdeMes && f.fecha <= hastaMes && !/puente|empresa/.test(f.tipo || ""));
  return (
    <div className="rrhh-cal">
      <div className="rrhh-cal-nav">
        <button type="button" className="secondary" onClick={() => mover(-1)} aria-label="Mes anterior">‹</button>
        <strong>{MESES[m - 1]} {y}</strong>
        <button type="button" className="secondary" onClick={() => mover(1)} aria-label="Mes siguiente">›</button>
      </div>
      {feriadosMes.length ? <p className="muted small">Feriados: {feriadosMes.map((f) => `${f.fecha.slice(8)} ${f.nombre}`).join(" · ")}</p> : null}
      {!vivos.length ? <p className="muted">Nadie de vacaciones en {MESES[m - 1]}.</p> : [...porSector.entries()].sort((a, b) => AREAS.indexOf(a[0]) - AREAS.indexOf(b[0])).map(([sector, filas]) => (
        <div className="rrhh-cal-sector" key={sector}>
          <h3>{sector}</h3>
          {filas.map(({ item, persona }) => {
            const ini = item.desde < desdeMes ? desdeMes : item.desde;
            const fin = item.hasta > hastaMes ? hastaMes : item.hasta;
            const left = pct(ini);
            const width = pct(fin) - left + 100 / dias;
            return (
              <div className="rrhh-cal-row" key={item.id}>
                <span>{persona?.nombre || "—"}</span>
                <div className="rrhh-cal-track">
                  {hoy >= desdeMes && hoy <= hastaMes ? <i className="rrhh-cal-today" style={{ left: `${pct(hoy) + 50 / dias}%` }} aria-hidden="true" /> : null}
                  <b className={`rrhh-cal-bar ${item.estado}${choques.has(item.id) ? " choque" : ""}`} style={{ left: `${left}%`, width: `${width}%` }} title={`${fechaCorta(item.desde)} al ${fechaCorta(item.hasta)} · ${ESTADOS[item.estado]}`}>{fechaCorta(item.desde).slice(0, 5)}–{fechaCorta(item.hasta).slice(0, 5)}</b>
                </div>
              </div>
            );
          })}
        </div>
      ))}
      <p className="rrhh-cal-legend muted small"><b className="rrhh-cal-bar aprobada" /> aprobada <b className="rrhh-cal-bar pedida" /> pedida <b className="rrhh-cal-bar choque" /> se pisa en el sector</p>
    </div>
  );
}

function Reglas() {
  return (
    <div className="rrhh-reglas">
      <details open>
        <summary>Cuántos días corresponden</summary>
        <ul>
          <li>Se mira la antigüedad al <b>31 de diciembre</b> del período (LCT art. 150).</li>
          <li>Menos de 6 meses: <b>1 día cada 20</b> trabajados (LCT art. 153).</li>
          <li>Hasta 5 años: <b>14</b>. Convenio del plástico: desde 2 años, <b>17</b> como mínimo (CCT 797/22 art. 11 a).</li>
          <li>Más de 5 a 10 años: <b>21</b>. Más de 10 a 20: <b>28</b>. Más de 20: <b>35</b>.</li>
        </ul>
      </details>
      <details>
        <summary>Cómo se cuentan y cuándo se toman</summary>
        <ul>
          <li>Hasta 21 días se cuentan <b>hábiles</b>: no cuentan domingos ni feriados (el sábado sí). 28 y 35, <b>corridos</b>.</li>
          <li>Empiezan un <b>lunes</b>, o el siguiente hábil si el lunes es feriado (LCT art. 151).</li>
          <li>Se toman del <b>1/10 al 30/4</b> del año siguiente (LCT art. 154). Después del 30/4 la app avisa.</li>
          <li>Fraccionadas: al menos el <b>40 %</b> y nunca menos de <b>6 días</b> entre diciembre y febrero.</li>
          <li>Días entre <b>mayo y septiembre</b>: 15 % más en el jornal (CCT 797/22 art. 11 b).</li>
          <li>Procedimiento de la empresa: pedir con 2 meses de anticipación y en tramos de 6 días hábiles o más.</li>
        </ul>
      </details>
      <details>
        <summary>Para el contador</summary>
        <ul>
          <li>¿La antigüedad se cuenta desde el ingreso real o el del recibo? Hoy, el real (se cambia arriba).</li>
          <li>¿El mínimo de 17 aplica a todos o solo al personal del convenio del plástico?</li>
          <li>¿Los días no laborables «puente» cuentan como hábiles? Hoy sí (solo se descuentan los feriados obligatorios).</li>
        </ul>
      </details>
    </div>
  );
}

function Indumentaria({ store, hoy }) {
  const [nuevo, setNuevo] = useState(null);
  const [persona, setPersona] = useState("");
  const legajos = (store.legajos || []).filter((item) => item.estado === "activo");
  const lista = (store.indumentaria || []).filter((item) => item.estado !== "anulada" && (!persona || item.legajo_id === persona)).sort((a, b) => String(b.entregada || "").localeCompare(String(a.entregada || "")));
  const vencidas = lista.filter((item) => item.proxima && item.proxima <= hoy);
  const nombre = (id) => (store.legajos || []).find((l) => l.id === id)?.nombre || "—";
  return (
    <section className="panel">
      <div className="rrhh-toolbar">
        <select value={persona} onChange={(e) => setPersona(e.target.value)} aria-label="Persona"><option value="">Todas las personas</option>{legajos.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}</select>
        <button type="button" className="primary" onClick={() => setNuevo({ legajo_id: persona })}><Plus size={15} aria-hidden="true" /> Registrar entrega</button>
      </div>
      {vencidas.length ? <p className="form-warning">Toca entregar de nuevo: {vencidas.map((item) => `${nombre(item.legajo_id)} (${item.prenda})`).join(", ")}.</p> : null}
      {!lista.length ? <p className="muted">Todavía no hay entregas registradas.</p> : (
        <ul className="rrhh-list">
          {lista.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{nombre(item.legajo_id)} · {item.prenda}{item.talle ? ` (${item.talle})` : ""}{item.cantidad > 1 ? ` ×${item.cantidad}` : ""}</strong>
                <span>Entregada {fechaCorta(item.entregada) || "—"}{item.recibio ? ` · recibió ${item.recibio}` : ""}{item.firma ? " · firmó" : ""}</span>
                {item.proxima ? <em className={item.proxima <= hoy ? "nivel-media" : ""}>Próxima: {fechaCorta(item.proxima)}</em> : null}
              </div>
              {item.firma ? <img className="rrhh-firma-mini" src={item.firma} alt={`Firma de ${item.recibio || "quien recibió"}`} /> : null}
            </li>
          ))}
        </ul>
      )}
      {nuevo ? <EntregaEditor inicial={nuevo} legajos={legajos} hoy={hoy} onClose={() => setNuevo(null)} onSave={async (row) => { const r = await store.saveIndumentaria(row); if (r.ok) setNuevo(null); return r; }} /> : null}
    </section>
  );
}

const sumarMeses = (iso, meses) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + meses, d)).toISOString().slice(0, 10); };
function EntregaEditor({ inicial, legajos, hoy, onClose, onSave }) {
  const ref = useDialogFocus(true, onClose);
  const [form, setForm] = useState({ legajo_id: inicial.legajo_id || "", prenda: "Remera", talle: "", cantidad: 1, entregada: hoy, proxima: sumarMeses(hoy, 6), recibio: "", firma: "", nota: "" });
  const [error, setError] = useState("");
  const persona = legajos.find((item) => item.id === form.legajo_id);
  const talleSugerido = (prenda, p = persona) => {
    const t = p?.talles || {};
    if (/remera|camisa/i.test(prenda)) return t.remera || "";
    if (/pantal|mameluco/i.test(prenda)) return t.pantalon || "";
    if (/buzo|campera/i.test(prenda)) return t.buzo || "";
    if (/calzado/i.test(prenda)) return t.calzado || "";
    if (/guante/i.test(prenda)) return t.guantes || "";
    return "";
  };
  const set = (key, value) => setForm((current) => {
    const next = { ...current, [key]: value };
    if (key === "legajo_id") { const p = legajos.find((item) => item.id === value); next.talle = talleSugerido(next.prenda, p); next.recibio = p?.nombre_completo || p?.nombre || ""; }
    if (key === "prenda") next.talle = talleSugerido(value);
    return next;
  });
  const submit = async (event) => {
    event.preventDefault();
    if (!form.legajo_id || !form.prenda) { setError("Elegí la persona y la prenda."); return; }
    const result = await onSave({ legajo_id: form.legajo_id, prenda: form.prenda, talle: form.talle || null, cantidad: Number(form.cantidad) || 1, entregada: form.entregada || null, proxima: form.proxima || null, recibio: form.recibio || null, firma: form.firma || null, estado: "entregada", nota: form.nota || null });
    if (!result?.ok) setError(`No se pudo guardar: ${result?.error}`);
  };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rrhh-ropa-title">
      <form className="modal rrhh-modal" ref={ref} onSubmit={submit}>
        <div className="modal-head">
          <div><h2 id="rrhh-ropa-title">Entrega de ropa</h2><p>El talle sale del legajo. La firma es opcional.</p></div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div className="form-grid">
          <label>Persona<select value={form.legajo_id} onChange={(e) => set("legajo_id", e.target.value)} required><option value="">Elegir…</option>{legajos.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}</select></label>
          <label>Prenda<input list="rrhh-prendas" value={form.prenda} onChange={(e) => set("prenda", e.target.value)} required /><datalist id="rrhh-prendas">{PRENDAS.map((item) => <option key={item} value={item} />)}</datalist></label>
          <label>Talle<input value={form.talle} onChange={(e) => set("talle", e.target.value)} /></label>
          <label>Cantidad<input type="number" min="1" max="20" value={form.cantidad} onChange={(e) => set("cantidad", e.target.value)} /></label>
          <label>Entregada<input type="date" value={form.entregada} onChange={(e) => set("entregada", e.target.value)} /></label>
          <label>Próxima entrega<input type="date" value={form.proxima} onChange={(e) => set("proxima", e.target.value)} /></label>
          <label className="span-2">Recibió (aclaración)<input value={form.recibio} onChange={(e) => set("recibio", e.target.value)} /></label>
          <div className="span-2"><span className="rrhh-label">Firma (con el dedo)</span><Firma value={form.firma} onChange={(value) => set("firma", value)} /></div>
        </div>
        {error ? <p className="form-warning" role="alert">{error}</p> : null}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
          <button type="submit" className="primary">Guardar</button>
        </div>
      </form>
    </div>
  );
}

// Firma con el dedo: se guarda como PNG chico (data URL) en la misma fila.
function Firma({ value, onChange }) {
  const canvas = useRef(null);
  const drawing = useRef(false);
  const [vacia, setVacia] = useState(!value);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.strokeStyle = "#111";
  }, []);
  const pos = (e) => { const r = canvas.current.getBoundingClientRect(); return [(e.clientX - r.left) * (canvas.current.width / r.width), (e.clientY - r.top) * (canvas.current.height / r.height)]; };
  const start = (e) => { const ctx = canvas.current?.getContext("2d"); if (!ctx) return; drawing.current = true; canvas.current.setPointerCapture?.(e.pointerId); const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y); };
  const move = (e) => { if (!drawing.current) return; const ctx = canvas.current.getContext("2d"); const [x, y] = pos(e); ctx.lineTo(x, y); ctx.stroke(); setVacia(false); };
  const end = () => { if (!drawing.current) return; drawing.current = false; try { onChange(canvas.current.toDataURL("image/png")); } catch { /* sin canvas */ } };
  const limpiar = () => { const ctx = canvas.current?.getContext("2d"); if (ctx) ctx.clearRect(0, 0, canvas.current.width, canvas.current.height); setVacia(true); onChange(""); };
  return (
    <div className="rrhh-firma">
      <canvas ref={canvas} width="480" height="160" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerLeave={end} aria-label="Espacio para firmar" role="img" />
      <button type="button" className="ghost" onClick={limpiar} disabled={vacia}>Borrar firma</button>
    </div>
  );
}

function SueldosPlan() {
  return (
    <section className="panel rrhh-plan">
      <h3>Horas extras y sueldos: qué viene</h3>
      <p className="muted small">La estructura ya está en la base (vacía). Lo carga el agente de RRHH con los PDF de los recibos.</p>
      <ol>
        <li><b>Recibos de sueldo.</b> Se suben los PDF; el agente lee período, bruto, neto y conceptos, y los guarda por persona. RRHH revisa antes de confirmar.</li>
        <li><b>Horas extras.</b> Del recibo (50 % y 100 %) y, cuando esté el Fichero, de las entradas y salidas. Se comparan las dos y se marca la diferencia.</li>
        <li><b>Vacaciones en el recibo.</b> Se cruzan los días pagados con los aprobados acá, incluido el 15 % de mayo a septiembre.</li>
        <li><b>Tablero por mes.</b> Costo total por sector y unidad de negocio, horas extras por persona y alertas (picos, faltantes).</li>
      </ol>
      <p className="muted small"><FileDown size={14} aria-hidden="true" /> Falta: crear el lugar privado para los PDF y decidir quién los sube.</p>
    </section>
  );
}
