import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Download, GitBranch, HeartPulse, Move, Pencil, Plus, Printer, RotateCcw, Shirt, Undo2, UserPlus, Users, Wallet, X, Clock } from "lucide-react";
import { arToday } from "./ar-date.mjs";
import { useDialogFocus } from "./use-dialog-focus.js";
import { AREAS, DEPOSITOS, ESTADOS_LEGAJO, MODOS_EQUIPO, UNIDADES, arbol, areaTone, cambiosMover, cambiosOrden, cambiosParaVolver, creaCirculo, cuilValido, datosQueFaltan, enOrganigrama, foto, grupos, hermanos, inversos, jefesPosibles, layout, modoEquipo, organigramaSvg, puedeMover, raicesDe, roles, segmentoD } from "./rrhh-org.mjs";
import { ESTADOS, contarDias, corresponden, fechaCorta, hastaPara, obligatorios, periodoParaFecha, revisarPedido, saldo, superposiciones, ventana } from "./rrhh-vacaciones.mjs";
import { RRHH_TABS, visibleTabs } from "./screen-tabs.mjs";
import { useFeriados, useRrhhData } from "./rrhh-data.js";
import { printHtml } from "./print-inline.mjs";
import { conDiaManual, diaLibreCumple, textoDiaLibre } from "./rrhh-cumple.mjs";
import { MESES as MESES_CAL, PALETA, afueraPorDia, colorDe, diasDelMes, filasAusencias, moverMes, sectoresDe } from "./rrhh-calendario.mjs";
import { BORDADOS, CATEGORIAS, FRECUENCIAS, FRECUENCIA_DEFAULT, RAZONES_SOCIALES, catalogoActivo, constanciaHtml, csvPedido, equipoDe, proximosCumples, pedidoProveedor, prendaDe, proximaEntrega, tallesConEquipo, textoPedido, tiposDe } from "./rrhh-ropa.mjs";
import { Fichero } from "./Fichero.jsx";
import { RrhhSueldos } from "./RrhhSueldos.jsx";
import { ESTADOS_LICENCIA, TIPOS, TIPO_IDS, licenciaActual, revisarLicencia, sugerir, textoEstadoLicencia } from "./rrhh-licencias.mjs";

// RRHH (3/12, Felipe: «quiero ORDEN en RRHH»). Legajos, organigrama editable, vacaciones (CCT 797/22 + LCT), indumentaria
// y el plan de horas extras y sueldos. Lo ven solo Felipe y los lectores de RRHH (lo decide la base: puede_ver_rrhh).
// 03/12: pestañas y permisos en src/screen-tabs.mjs (RRHH_TABS); acá solo el ícono de cada una.
const ICONS = { personas: Users, organigrama: GitBranch, vacaciones: CalendarDays, licencias: HeartPulse, indumentaria: Shirt, sueldos: Wallet, fichero: Clock };
const TAB_KEY = "poliplast-rrhh-tab";
const BASE_KEY = "poliplast-rrhh-base";
const COLOR_MODO_KEY = "poliplast-rrhh-color-modo";
const PRENDAS = ["Remera", "Pantalón", "Camisa", "Buzo", "Campera", "Calzado de seguridad", "Guantes", "Anteojos", "Protector auditivo", "Mameluco"];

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

// 03/12 (Felipe): «Fichero» es una pestaña de RRHH que ven solo Felipe y a quien se la tilden (fichero). Quien tiene el
// tilde pero NO es lector de RRHH (soloFichero) ve solo esa pestaña: no se leen legajos, sueldos ni vacaciones.
export function Rrhh({ soloFichero = false, ...props }) {
  return soloFichero ? <RrhhSoloFichero {...props} /> : <RrhhCompleto {...props} />;
}

function FicheroPane({ supabase, online = true, owner = false, demo = null, esAdmin = false, onNavigate = null }) {
  if (demo) return <Fichero demo={demo} esFelipe={owner} esAdmin={esAdmin} onNavigate={onNavigate} />;
  return online && supabase ? <Fichero supabase={supabase} esFelipe={owner} esAdmin={esAdmin} onNavigate={onNavigate} /> : <section className="panel"><p className="muted">El Fichero necesita conexión con la base.</p></section>;
}

function RrhhSoloFichero({ supabase, fichero = false, ficheroOwner = false, ficheroOnline = true, demo = null, esAdmin = false, onNavigate = null }) {
  if (!fichero) return <section className="panel"><p className="muted">No tenés RRHH habilitado.</p></section>;
  return (
    <div className="rrhh">
      <section className="panel rrhh-head">
        <h2>RRHH · Fichero</h2>
        <p className="muted small">Entradas y salidas del equipo. Lo ven Felipe y a quien él se lo habilite.</p>
      </section>
      <FicheroPane supabase={supabase} online={ficheroOnline} owner={ficheroOwner} demo={demo?.fichero} esAdmin={esAdmin} onNavigate={onNavigate} />
    </div>
  );
}

function RrhhCompleto({ supabase, email = "", demo = null, allowsTab = null, fichero = false, ficheroOwner = false, ficheroOnline = true, esAdmin = false, onNavigate = null }) {
  const live = useRrhhData(demo ? null : supabase, !demo);
  const [demoState, setDemoState] = useState(demo);
  const store = demo ? demoStore(demoState, setDemoState) : live;
  const [pickedTab, setTabState] = useState(() => readLocal(TAB_KEY, "personas"));
  // El Fichero no sale de «Qué ve» de RRHH sino de su propio permiso (ni los administradores lo ven solos).
  const tabs = visibleTabs(RRHH_TABS, allowsTab).filter((item) => item.id !== "fichero" || fichero);
  const tab = tabs.some((item) => item.id === pickedTab) ? pickedTab : tabs[0]?.id || "";
  const setTab = (value) => { setTabState(value); writeLocal(TAB_KEY, value); };
  const hoy = demo?.hoy || arToday();
  const year = Number(hoy.slice(0, 4));
  const feriadosLista = useFeriados([year - 1, year, year + 1]);
  const feriados = useMemo(() => obligatorios(feriadosLista), [feriadosLista]);
  const [editando, setEditando] = useState(null);
  const legajos = store.legajos || [];
  const licencias = store.licencias || [];
  const activos = legajos.filter((item) => item.estado === "activo");
  const deVacaciones = (store.vacaciones || []).filter((item) => item.estado === "aprobada" && item.desde && item.desde <= hoy && (item.hasta || item.desde) >= hoy);
  const porAprobar = (store.vacaciones || []).filter((item) => item.estado === "pedida");
  const cumples = proximosCumples(store.legajos || [], hoy, 30);
  const indumentariaVencida = (store.indumentaria || []).filter((item) => item.estado !== "anulada" && item.proxima && item.proxima <= hoy);

  if (store.status?.missing) {
    return (
      <section className="panel rrhh-vacio">
        <h2>RRHH</h2>
        <p>Falta aplicar la migración de RRHH en la base (<code>20261203_rrhh.sql</code>) y cargar la semilla con los legajos. Se hace con el OK de Felipe.</p>
        <p className="muted small">Hasta entonces esta pantalla la ve solo Felipe. Después la ven Felipe y quienes él marque como lectores de RRHH en la Mesa de agentes (por ejemplo Karen).</p>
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
            <p className="muted small">Datos sensibles: solo los ven Felipe y quienes él habilite como lectores de RRHH (Tareas → Automatizaciones → Mesa de agentes).</p>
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
        {cumples.length ? <p className="rrhh-cumples small">🎂 {cumples.map((c) => `${c.nombre} ${c.faltan === 0 ? "¡hoy!" : c.fecha}`).join(" · ")}</p> : null}
      </section>
      <div className="rrhh-tabs" role="tablist" aria-label="RRHH">
        {tabs.map(({ id, label }) => {
          const Icon = ICONS[id];
          return <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "selected" : ""} onClick={() => setTab(id)}>{Icon ? <Icon size={16} aria-hidden="true" /> : null} {label}</button>;
        })}
      </div>
      {tab === "personas" && <Personas legajos={legajos} licencias={licencias} hoy={hoy} onEdit={setEditando} />}
      {tab === "organigrama" && <Organigrama legajos={legajos} onSave={store.saveLegajo} onEdit={setEditando} hoy={hoy} />}
      {tab === "vacaciones" && <Vacaciones store={store} hoy={hoy} feriados={feriados} feriadosLista={feriadosLista} />}
      {tab === "licencias" && <Licencias store={store} hoy={hoy} feriados={feriados} />}
      {tab === "indumentaria" && <Indumentaria store={store} hoy={hoy} />}
      {tab === "sueldos" && <RrhhSueldos supabase={demo ? null : supabase} legajos={legajos} hoy={hoy} feriadosLista={feriadosLista} />}
      {tab === "fichero" && <FicheroPane supabase={supabase} online={ficheroOnline} owner={ficheroOwner} demo={demo?.fichero} esAdmin={esAdmin} onNavigate={onNavigate} />}
      {editando ? <LegajoEditor legajo={editando} legajos={legajos} catalogo={store.prendas} licencias={licencias} hoy={hoy} feriados={feriados} onClose={() => setEditando(null)} onSave={async (row) => { const r = await store.saveLegajo(row); if (r.ok) setEditando(null); return r; }} /> : null}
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
    licencias: state.licencias || [],
    status: { loading: false, error: "", missing: false, licenciasMissing: Boolean(state.licenciasMissing) },
    saveLegajo: up("legajos"),
    saveVacacion: up("vacaciones"),
    resolverVacacion: async (id, estado) => { setState((c) => ({ ...c, vacaciones: c.vacaciones.map((v) => (v.id === id ? { ...v, estado } : v)) })); return { ok: true }; },
    saveSaldo: up("saldos", (item) => `${item.legajo_id}|${item.periodo}`),
    saveIndumentaria: up("indumentaria"),
    saveLicencia: up("licencias"),
    saveColor: async (clave, color) => { setState((c) => ({ ...c, colores: [...(c.colores || []).filter((x) => x.clave !== clave), { clave, color }] })); return { ok: true }; },
    resolverLicencia: async (id, estado) => { setState((c) => ({ ...c, licencias: (c.licencias || []).map((l) => (l.id === id ? { ...l, estado } : l)) })); return { ok: true }; },
  };
}

function Personas({ legajos, licencias = [], hoy, onEdit }) {
  const [filtro, setFiltro] = useState("activo");
  const [buscar, setBuscar] = useState("");
  const [sector, setSector] = useState("");
  // 05/12: «Datos que faltan» junta a todos (de cualquier estado) a los que les falta algo del legajo.
  const counts = { ...Object.fromEntries(Object.keys(ESTADOS_LEGAJO).map((key) => [key, legajos.filter((item) => item.estado === key).length])), faltan: legajos.filter((item) => datosQueFaltan(item).length).length };
  const q = buscar.trim().toLowerCase();
  const lista = legajos
    .filter((item) => (filtro === "faltan" ? datosQueFaltan(item).length > 0 : item.estado === filtro) && (!sector || item.sector === sector))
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
          <button type="button" aria-pressed={filtro === "faltan"} className={filtro === "faltan" ? "selected" : ""} onClick={() => setFiltro("faltan")}>Datos que faltan · {counts.faltan || 0}</button>
        </div>
        <input type="search" placeholder="Buscar persona, puesto o unidad" value={buscar} onChange={(e) => setBuscar(e.target.value)} aria-label="Buscar persona" />
        <select value={sector} onChange={(e) => setSector(e.target.value)} aria-label="Sector">
          <option value="">Todos los sectores</option>
          {sectores.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </div>
      {filtro === "faltan" && lista.length ? <p className="muted small">Legajos con CUIL vacío o mal escrito, sin fecha de ingreso, sin fecha de nacimiento, o dados de baja sin fecha de baja. Tocá a la persona para completarlo.</p> : null}
      {filtro === "revisar" && lista.length ? <p className="form-warning">Están en la planilla de vacaciones pero no en el organigrama del 3/12. Confirmá si siguen (pasalos a Activo) o si son bajas.</p> : null}
      {!lista.length ? <p className="muted">No hay personas con este filtro.</p> : (
        <ul className="rrhh-people">
          {lista.map((item) => {
            const r = roles(item);
            const lic = item.estado === "activo" ? licenciaActual(item.id, licencias, hoy) : null;
            const faltan = datosQueFaltan(item);
            return (
              <li key={item.id}>
                <button type="button" className={`rrhh-person tone-${areaTone(item.sector)}`} onClick={() => onEdit(item)}>
                  <span className="rrhh-person-main">
                    <strong>{item.nombre}</strong>
                    <span>{r[0]?.titulo || "Sin puesto"}{r.length > 1 ? ` · también ${r.slice(1).map((x) => x.titulo).join(", ")}` : ""}</span>
                  </span>
                  <span className="rrhh-person-meta">
                    {item.sector ? <span className="rrhh-chip">{item.sector}</span> : null}
                    {lic ? <span className="rrhh-chip rrhh-chip-licencia" title={TIPOS[lic.tipo]?.label}>{textoEstadoLicencia(lic)}</span> : null}
                    {faltan.length ? <span className="rrhh-chip rrhh-chip-falta" title={`Falta: ${faltan.join(", ")}`}>{faltan.length === 1 ? faltan[0] : `Faltan ${faltan.length} datos`}</span> : null}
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

const BLANK = { nombre: "", nombre_completo: "", cuil: "", sector: "", puesto: "", puestos_extra: [], deposito: "", unidades: [], ingreso_real: "", ingreso_recibo: "", convenio: "CCT 797/22", reporta_a: "", email: "", estado: "activo", baja_fecha: "", baja_motivo: "", talles: {}, notas: "", razon_social: "", domicilio: "", localidad: "", fecha_nacimiento: "" };
const COLUMNS = Object.keys(BLANK).concat(["id", "orden"]);

function LegajoEditor({ legajo, legajos, catalogo = [], licencias = [], hoy = "", feriados = new Set(), onClose, onSave }) {
  const [form, setForm] = useState(() => ({ ...BLANK, ...legajo, puestos_extra: legajo.puestos_extra || [], unidades: legajo.unidades || [], talles: legajo.talles || {} }));
  const [equipo, setEquipo] = useState(() => equipoDe(legajo, catalogo));
  const [bajaAbierta, setBajaAbierta] = useState(false);
  const [baja, setBaja] = useState({ fecha: hoy, motivo: "" });
  // 5/12 (Felipe: «no me diste la opción de dar de baja»): botón visible arriba del legajo. Guarda en el momento.
  const darDeBaja = async () => {
    if (!baja.fecha) { setError("Para dar de baja falta la fecha."); return; }
    setSaving(true);
    const result = await onSave({ id: legajo.id, estado: "baja", baja_fecha: baja.fecha, baja_motivo: baja.motivo.trim() || null });
    setSaving(false);
    if (!result?.ok) setError(`No se pudo dar de baja: ${result?.error || "error"}`);
  };
  const reincorporar = async () => {
    setSaving(true);
    const result = await onSave({ id: legajo.id, estado: "activo", baja_fecha: null, baja_motivo: null });
    setSaving(false);
    if (!result?.ok) setError(`No se pudo: ${result?.error || "error"}`);
  };
  const setPieza = (key, campo, value) => setEquipo((e) => { const next = { ...e[key], [campo]: value }; if (campo === "tipo" && prendaDe(value, catalogo)?.lleva_bordado === false) next.bordado = "Sin bordado"; return { ...e, [key]: next }; });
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
    if (form.cuil && !cuilValido(form.cuil)) { setError("El CUIL no da: revisá los números (el último es el dígito verificador)."); return; }
    // Arriba de todo queda una sola persona (4/12): quien entra al organigrama sin jefe tiene que tener a quién reportar.
    const otraRaiz = raicesDe(legajos).find((item) => item.id !== form.id);
    if (enOrganigrama(form) && !form.reporta_a && otraRaiz) { setError(`Elegí a quién reporta: arriba de todo ya está ${otraRaiz.nombre}.`); return; }
    setSaving(true);
    const row = Object.fromEntries(COLUMNS.filter((key) => key in form).map((key) => [key, typeof form[key] === "string" ? form[key].trim() || null : form[key]]));
    row.nombre = form.nombre.trim();
    row.talles = tallesConEquipo(form.talles || {}, equipo);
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
        {legajo.id && datosQueFaltan(legajo).length ? <p className="form-warning small" role="note">Falta completar: {datosQueFaltan(legajo).join(", ")}.</p> : null}
        {legajo.id ? (
          legajo.estado === "baja" ? (
            <div className="rrhh-baja-box is-baja">
              <span>Dado de baja{legajo.baja_fecha ? ` el ${fechaCorta(legajo.baja_fecha)}` : ""}{legajo.baja_motivo ? ` · ${legajo.baja_motivo}` : ""}. No aparece en el organigrama ni en la ropa de trabajo; su historial queda guardado.</span>
              <button type="button" className="secondary" onClick={reincorporar} disabled={saving}>Reincorporar</button>
            </div>
          ) : bajaAbierta ? (
            <div className="rrhh-baja-box">
              <label>Fecha de baja<input type="date" value={baja.fecha} onChange={(e) => setBaja({ ...baja, fecha: e.target.value })} /></label>
              <label>Motivo (opcional)<input value={baja.motivo} onChange={(e) => setBaja({ ...baja, motivo: e.target.value })} placeholder="Renuncia, despido, fin de contrato…" /></label>
              <div className="rrhh-baja-acciones"><button type="button" className="secondary" onClick={() => setBajaAbierta(false)}>Cancelar</button><button type="button" className="danger-link" onClick={darDeBaja} disabled={saving}>Confirmar baja</button></div>
            </div>
          ) : (
            <div className="rrhh-baja-box rrhh-baja-cerrada"><button type="button" className="danger-link" onClick={() => setBajaAbierta(true)}>Dar de baja</button><span className="muted small">Ya no trabaja en la empresa. Queda guardado en «Dados de baja», no se borra.</span></div>
          )
        ) : null}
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
          <label className="span-2">Razón social (empleador)<select value={form.razon_social || ""} onChange={(e) => set("razon_social", e.target.value)}><option value="">Sin elegir</option>{RAZONES_SOCIALES.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label>Fecha de nacimiento<input type="date" value={form.fecha_nacimiento || ""} onChange={(e) => set("fecha_nacimiento", e.target.value)} /></label>
          <span />
          <CumpleLibre form={form} hoy={hoy} feriados={feriados} onTalles={(talles) => set("talles", talles)} />
          <label className="span-2">Domicilio real<input value={form.domicilio || ""} onChange={(e) => set("domicilio", e.target.value)} placeholder="Calle y número" /></label>
          <label className="span-2">Localidad<input value={form.localidad || ""} onChange={(e) => set("localidad", e.target.value)} /></label>
          <label className="span-2">Mail de la app (si tiene)<input type="email" value={form.email || ""} onChange={(e) => set("email", e.target.value)} placeholder="nombre@grupopoliplast.com.ar" /></label>
          <fieldset className="span-2 rrhh-equipo">
            <legend>Ropa de trabajo</legend>
            {CATEGORIAS.map((c) => {
              const lleva = prendaDe(equipo[c.key].tipo, catalogo)?.lleva_bordado ?? c.bordado;
              return (
                <div className="rrhh-pieza" key={c.key}>
                  <span className="rrhh-label">{c.label}</span>
                  <select aria-label={`${c.label}: prenda`} value={equipo[c.key].tipo} onChange={(e) => setPieza(c.key, "tipo", e.target.value)}><option value="">No lleva</option>{tiposDe(c.key, catalogo).map((t) => <option key={t}>{t}</option>)}</select>
                  <input aria-label={`${c.label}: talle`} placeholder="Talle" value={equipo[c.key].talle} onChange={(e) => setPieza(c.key, "talle", e.target.value)} disabled={!equipo[c.key].tipo} />
                  {lleva ? <select aria-label={`${c.label}: bordado`} value={equipo[c.key].bordado} onChange={(e) => setPieza(c.key, "bordado", e.target.value)} disabled={!equipo[c.key].tipo}>{BORDADOS.map((b) => <option key={b}>{b}</option>)}</select> : <span className="muted small">Sin bordado</span>}
                </div>
              );
            })}
            <div className="rrhh-pieza">
              <span className="rrhh-label">Guantes</span>
              <input aria-label="Talle de guantes" placeholder="Talle" value={form.talles?.guantes || ""} onChange={(e) => set("talles", { ...form.talles, guantes: e.target.value })} />
            </div>
            <p className="muted small">¿Falta una prenda? Sumala en RRHH → Indumentaria → Prendas.</p>
          </fieldset>
          <label>Estado<select value={form.estado} onChange={(e) => set("estado", e.target.value)}>{Object.entries(ESTADOS_LEGAJO).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          {form.estado === "baja" ? <label>Fecha de baja<input type="date" value={form.baja_fecha || ""} onChange={(e) => set("baja_fecha", e.target.value)} /></label> : <span />}
          {form.estado === "baja" ? <label className="span-2">Motivo de la baja<input value={form.baja_motivo || ""} onChange={(e) => set("baja_motivo", e.target.value)} /></label> : null}
          <label className="span-2">Notas<textarea value={form.notas || ""} onChange={(e) => set("notas", e.target.value)} /></label>
          {legajo.id ? <LicenciasDeLaPersona licencias={licencias.filter((item) => item.legajo_id === legajo.id)} hoy={hoy} /> : null}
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

// Organigrama (4/12, Felipe: «que se puedan mover las cajitas… pero que tenga sentido, no como un PowerPoint»).
// Mover = cambiar a quién reporta (con confirmación), nunca en círculo ni dejando a alguien suelto arriba; correr antes o
// después entre compañeros (se guarda en «orden»); vertical u horizontal; equipo en fila o en columna; deshacer.
const ORIENT_KEY = "poliplast-rrhh-org-orientacion";
const EQUIPOS_KEY = "poliplast-rrhh-org-equipos";
const SIN_COLUMNA_EQUIPO = /org_equipo|PGRST204|42703/i;
const readEquipos = () => { try { const value = JSON.parse(localStorage.getItem(EQUIPOS_KEY) || "{}"); return value && typeof value === "object" ? value : {}; } catch { return {}; } };
const writeEquipos = (value) => { try { localStorage.setItem(EQUIPOS_KEY, JSON.stringify(value)); } catch { /* sin almacenamiento */ } };

function useNarrow(query = "(max-width: 760px)") {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && Boolean(window.matchMedia?.(query).matches));
  useEffect(() => {
    const media = typeof window !== "undefined" ? window.matchMedia?.(query) : null;
    if (!media) return undefined;
    const onChange = () => setNarrow(media.matches);
    onChange();
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, [query]);
  return narrow;
}

function Organigrama({ legajos, onSave, onEdit, hoy }) {
  const narrow = useNarrow();
  const [editar, setEditar] = useState(false);
  const [drag, setDrag] = useState(null);
  const [msg, setMsg] = useState("");
  const [orient, setOrientState] = useState(() => (readLocal(ORIENT_KEY, "v") === "h" ? "h" : "v"));
  const [equiposLocal, setEquiposLocal] = useState(readEquipos);
  const [sinColumna, setSinColumna] = useState(false);
  const [pendiente, setPendiente] = useState(null);
  const [historial, setHistorial] = useState([]);
  const [inicio, setInicio] = useState(null);
  const [moverId, setMoverId] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const { raices, huerfanos } = useMemo(() => arbol(legajos), [legajos]);
  const vivos = legajos.filter(enOrganigrama);
  const nombre = (id) => legajos.find((item) => item.id === id)?.nombre || "";
  const modoDe = (persona) => modoEquipo(persona, equiposLocal);
  const setOrient = (value) => { setOrientState(value); writeLocal(ORIENT_KEY, value); };

  const aplicar = async (cambios) => {
    for (const patch of cambios) {
      const result = await onSave(patch);
      if (!result?.ok) return result || { ok: false, error: "error" };
    }
    return { ok: true };
  };
  const guardarModo = async (id, modo) => {
    const value = modo === "auto" ? null : modo;
    const local = (next) => { setEquiposLocal(next); writeEquipos(next); };
    const sinLocal = { ...equiposLocal }; delete sinLocal[id];
    if (!sinColumna) {
      const result = await onSave({ id, org_equipo: value });
      if (result?.ok) { local(sinLocal); return { ok: true }; }
      if (!SIN_COLUMNA_EQUIPO.test(result?.error || "")) return result;
      setSinColumna(true);
    }
    local(value ? { ...equiposLocal, [id]: value } : sinLocal);
    return { ok: true, local: true };
  };

  const empezar = () => {
    setEditar(true); setMsg(""); setHistorial([]);
    setInicio({ filas: foto(legajos), modos: Object.fromEntries(vivos.map((item) => [item.id, modoDe(item)])) });
  };
  const terminar = () => { setEditar(false); setMoverId(null); setPendiente(null); setMsg(""); };
  const pedirMover = (id, jefe) => {
    const result = cambiosMover(legajos, id, jefe);
    if (!result.ok) { setMsg(result.motivo); return; }
    setMoverId(null);
    setPendiente({ tipo: "mover", texto: `${nombre(id)} pasa a reportar a ${nombre(jefe)}`.replace(/\.?$/, "."), detalle: `Hoy reporta a ${nombre(legajos.find((item) => item.id === id)?.reporta_a) || "nadie"}`.replace(/\.?$/, "."), cambios: result.cambios });
  };
  const correr = async (id, paso) => {
    const result = cambiosOrden(legajos, id, paso);
    if (!result.ok) { setMsg(result.motivo); return; }
    const inv = inversos(legajos, result.cambios);
    setGuardando(true);
    const saved = await aplicar(result.cambios);
    setGuardando(false);
    if (!saved.ok) { setMsg(`No se pudo guardar: ${saved.error}`); return; }
    const texto = `${nombre(id)} pasó ${paso < 0 ? "antes" : "después"} entre sus compañeros.`;
    setHistorial((list) => [...list, { texto, inversos: inv }]);
    setMsg(texto);
  };
  const cambiarModo = async (id, modo) => {
    const persona = legajos.find((item) => item.id === id);
    const antes = modoDe(persona);
    if (antes === modo) return;
    setGuardando(true);
    const saved = await guardarModo(id, modo);
    setGuardando(false);
    if (!saved.ok) { setMsg(`No se pudo guardar: ${saved.error}`); return; }
    const texto = `El equipo de ${persona?.nombre} se ve ${MODOS_EQUIPO[modo].toLowerCase()}.`;
    setHistorial((list) => [...list, { texto, modo: { id, antes } }]);
    setMsg(saved.local ? `${texto} (Guardado en este equipo: falta un cambio en la base para compartirlo.)` : texto);
  };
  const confirmar = async () => {
    const accion = pendiente;
    if (!accion) return;
    setGuardando(true);
    const inv = inversos(legajos, accion.cambios);
    const saved = await aplicar(accion.cambios);
    let okModos = true;
    if (saved.ok && accion.modos) {
      for (const item of vivos) {
        const quiero = accion.modos[item.id] || "auto";
        if (modoDe(item) !== quiero) { const r = await guardarModo(item.id, quiero); if (!r.ok) okModos = false; }
      }
    }
    setGuardando(false);
    setPendiente(null);
    if (!saved.ok) { setMsg(`No se pudo guardar: ${saved.error}`); return; }
    if (accion.tipo === "volver") { setHistorial([]); setMsg(okModos ? "Listo: el organigrama volvió a como estaba." : "Volvió a como estaba, salvo alguna forma de ver los equipos."); return; }
    setHistorial((list) => [...list, { texto: accion.texto, inversos: inv }]);
    setMsg(`${accion.texto} Guardado.`);
  };
  const deshacer = async () => {
    const ultimo = historial[historial.length - 1];
    if (!ultimo) return;
    setGuardando(true);
    const saved = ultimo.modo ? await guardarModo(ultimo.modo.id, ultimo.modo.antes) : await aplicar(ultimo.inversos);
    setGuardando(false);
    if (!saved.ok) { setMsg(`No se pudo deshacer: ${saved.error}`); return; }
    setHistorial((list) => list.slice(0, -1));
    setMsg(`Deshecho: ${ultimo.texto}`);
  };
  const cambiosVolver = inicio ? cambiosParaVolver(legajos, inicio.filas) : [];
  const modosVolver = inicio ? vivos.filter((item) => modoDe(item) !== (inicio.modos[item.id] || "auto")).length : 0;
  const pedirVolver = () => {
    const total = cambiosVolver.length + modosVolver;
    if (!total) { setMsg("No hay cambios para deshacer desde que empezaste a editar."); return; }
    setPendiente({ tipo: "volver", texto: "Volver todo a como estaba al empezar a editar.", detalle: total === 1 ? "Se deshace 1 cambio." : `Se deshacen ${total} cambios.`, cambios: cambiosVolver, modos: inicio.modos });
  };

  const exportar = (formato) => {
    const { svg, width, height } = organigramaSvg(legajos, { fecha: fechaCorta(hoy), orientacion: orient, modos: equiposLocal });
    if (formato === "pdf") {
      const hoja = width >= height ? "landscape" : "portrait";
      printHtml(`<!doctype html><html><head><meta charset="utf-8"><title>Organigrama Poliplast</title><style>@page{size:A4 ${hoja};margin:10mm}html,body{margin:0}svg{width:100%;height:auto;max-height:100vh}</style></head><body>${svg}</body></html>`);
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

  // Hacia dónde se ven los compañeros de alguien (para las flechas de «antes / después»).
  const enColumna = (persona) => {
    if (narrow || orient === "h") return true;
    const jefe = legajos.find((item) => item.id === persona.reporta_a);
    if (!jefe) return false;
    const modo = modoDe(jefe);
    // En «automático» los que no tienen gente a cargo van en pila (uno debajo del otro).
    return modo === "columna" || (modo === "auto" && !vivos.some((item) => item.reporta_a === persona.id));
  };
  const card = (persona) => {
    const r = roles(persona);
    const lista = editar ? hermanos(legajos, persona.id) : [];
    const pos = lista.findIndex((item) => item.id === persona.id);
    const vertical = enColumna(persona);
    const Antes = vertical ? ChevronUp : ChevronLeft;
    const Despues = vertical ? ChevronDown : ChevronRight;
    const props = editar && !narrow ? {
      draggable: true,
      onDragStart: (e) => { setDrag(persona.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", persona.id); },
      onDragEnd: () => setDrag(null),
      onDragOver: (e) => { if (drag && drag !== persona.id && puedeMover(legajos, drag, persona.id).ok) { e.preventDefault(); e.currentTarget.classList.add("is-target"); } },
      onDragLeave: (e) => e.currentTarget.classList.remove("is-target"),
      onDrop: (e) => { e.preventDefault(); e.currentTarget.classList.remove("is-target"); const id = e.dataTransfer.getData("text/plain") || drag; setDrag(null); if (id && id !== persona.id) pedirMover(id, persona.id); },
    } : {};
    const bloqueado = drag && drag !== persona.id && !puedeMover(legajos, drag, persona.id).ok;
    return (
      <div className={`org-card tone-${areaTone(persona.sector)}${drag === persona.id ? " is-dragging" : ""}${bloqueado ? " is-blocked" : ""}${editar ? " is-editing" : ""}`} {...props}>
        <button type="button" className="org-card-main" onClick={() => onEdit(persona)} aria-label={`Abrir legajo de ${persona.nombre}`}>
          <strong>{persona.nombre}</strong>
          <span>{r[0]?.titulo || "Sin puesto"}</span>
          {r.length > 1 ? <span className="org-also">También: {r.slice(1).map((item) => item.titulo).join(", ")}</span> : null}
          {(persona.unidades || []).length ? <small>{persona.unidades.join(" · ")}</small> : null}
        </button>
        {editar ? (
          <div className="org-card-actions">
            <button type="button" className="icon-button" disabled={guardando || pos <= 0} onClick={() => correr(persona.id, -1)} aria-label={`Correr a ${persona.nombre} antes que su compañero`} title="Antes"><Antes size={16} aria-hidden="true" /></button>
            <button type="button" className="icon-button" disabled={guardando || pos < 0 || pos >= lista.length - 1} onClick={() => correr(persona.id, 1)} aria-label={`Correr a ${persona.nombre} después que su compañero`} title="Después"><Despues size={16} aria-hidden="true" /></button>
            <button type="button" className="secondary org-move" disabled={guardando} onClick={() => setMoverId(persona.id)}><Move size={14} aria-hidden="true" /> Mover a…</button>
          </div>
        ) : null}
      </div>
    );
  };
  // Celular: lista con sangría (las mismas reglas, se mueve con «Mover a…»).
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
  const lienzo = narrow ? null : layout(raices, { ancho: 200, alto: editar ? 124 : 84, sepX: 24, sepY: 44, sepPila: 12, orientacion: orient, modos: equiposLocal });
  const moviendo = moverId ? legajos.find((item) => item.id === moverId) : null;
  return (
    <section className="panel rrhh-org">
      <div className="rrhh-toolbar">
        <button type="button" className={editar ? "primary" : "secondary"} aria-pressed={editar} onClick={() => (editar ? terminar() : empezar())}><Pencil size={15} aria-hidden="true" /> {editar ? "Listo" : "Editar"}</button>
        <div className="org-orient" role="group" aria-label="Orientación del organigrama">
          <button type="button" className={orient === "v" ? "selected" : ""} aria-pressed={orient === "v"} onClick={() => setOrient("v")}>Vertical</button>
          <button type="button" className={orient === "h" ? "selected" : ""} aria-pressed={orient === "h"} onClick={() => setOrient("h")}>Horizontal</button>
        </div>
        <button type="button" className="secondary" onClick={() => exportar("png")}><Download size={15} aria-hidden="true" /> Imagen</button>
        <button type="button" className="secondary" onClick={() => exportar("pdf")}><Printer size={15} aria-hidden="true" /> PDF</button>
      </div>
      {editar ? (
        <div className="rrhh-toolbar org-undo">
          <button type="button" className="secondary" disabled={!historial.length || guardando} onClick={deshacer}><Undo2 size={15} aria-hidden="true" /> Deshacer{historial.length ? ` (${historial.length})` : ""}</button>
          <button type="button" className="secondary" disabled={!(cambiosVolver.length + modosVolver) || guardando} onClick={pedirVolver}><RotateCcw size={15} aria-hidden="true" /> Volver a como estaba</button>
        </div>
      ) : null}
      <p className="muted small">
        {editar
          ? (narrow ? "Tocá «Mover a…» para cambiar a quién reporta alguien, o las flechas para cambiar el orden entre compañeros." : "Arrastrá una tarjeta sobre su nuevo jefe (o tocá «Mover a…»). Las flechas cambian el orden entre compañeros. Antes de guardar te pregunta.")
          : "Se arma solo desde los legajos («Reporta a»). Tocá una persona para abrir su legajo."}
        {narrow && orient === "h" ? " En el celular se ve como lista; la imagen y el PDF salen horizontales." : ""}
      </p>
      {msg ? <p className="form-notice" role="status">{msg}</p> : null}
      {huerfanos.length ? <p className="form-warning">Sin jefe válido (quedaron arriba): {huerfanos.map((item) => item.nombre).join(", ")}. {editar ? "Usá «Mover a…» para asignarles jefe." : "Tocá «Editar» y asignales jefe."}</p> : null}
      {!raices.length ? <p className="muted">Todavía no hay personas activas.</p> : narrow ? (
        <div className="org-scroll">
          <ul className="org-tree">{raices.map((nodo) => rama(nodo))}</ul>
        </div>
      ) : (
        <div className="org-scroll">
          <div className={`org-canvas is-${orient}`} style={{ width: lienzo.width, height: lienzo.height }}>
            <svg className="org-lines" width={lienzo.width} height={lienzo.height} aria-hidden="true">
              {lienzo.segmentos.map((segmento, i) => <path key={i} d={segmentoD(segmento)} />)}
            </svg>
            {lienzo.nodos.map((nodo) => (
              <div key={nodo.persona.id} className="org-slot" style={{ left: nodo.x, top: nodo.y, width: lienzo.ancho, height: lienzo.alto }}>{card(nodo.persona)}</div>
            ))}
          </div>
        </div>
      )}
      <div className="org-legend" aria-label="Colores por área">
        {[["dir", "Dirección y gerencia"], ["ventas", "Ventas"], ["mkt", "Marketing"], ["adm", "Administración y RRHH"], ["vd", "Villa Domínico"], ["mdp", "Mar del Plata"]].map(([tone, label]) => <span key={tone} className={`tone-${tone}`}><i aria-hidden="true" />{label}</span>)}
      </div>
      {moviendo ? (
        <MoverDialog
          persona={moviendo}
          legajos={legajos}
          modo={modoDe(moviendo)}
          tieneEquipo={vivos.some((item) => item.reporta_a === moviendo.id)}
          orient={orient}
          guardando={guardando}
          onPick={(jefe) => pedirMover(moviendo.id, jefe)}
          onCorrer={(paso) => correr(moviendo.id, paso)}
          onModo={(modo) => cambiarModo(moviendo.id, modo)}
          onClose={() => setMoverId(null)}
        />
      ) : null}
      {pendiente ? <ConfirmarMovimiento accion={pendiente} guardando={guardando} onOk={confirmar} onCancel={() => setPendiente(null)} /> : null}
    </section>
  );
}

function MoverDialog({ persona, legajos, modo, tieneEquipo, orient, guardando, onPick, onCorrer, onModo, onClose }) {
  const ref = useDialogFocus(true, onClose);
  const [buscar, setBuscar] = useState("");
  const jefes = jefesPosibles(legajos, persona.id);
  const actual = legajos.find((item) => item.id === persona.reporta_a);
  const texto = buscar.trim().toLowerCase();
  const filtrados = jefes.filter((item) => !texto || `${item.nombre} ${item.puesto || ""}`.toLowerCase().includes(texto));
  const lista = hermanos(legajos, persona.id);
  const pos = lista.findIndex((item) => item.id === persona.id);
  const esRaiz = !persona.reporta_a || !actual || !enOrganigrama(actual);
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="org-mover-title">
      <div className="modal rrhh-modal org-mover" ref={ref}>
        <div className="modal-head">
          <div><h2 id="org-mover-title">Mover a {persona.nombre}</h2><p>{actual && enOrganigrama(actual) ? `Hoy reporta a ${actual.nombre}`.replace(/\.?$/, ".") : "Hoy está arriba de todo."}</p></div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <h3 className="rrhh-label">Pasa a reportar a…</h3>
        <input type="search" className="org-mover-search" placeholder="Buscar persona" value={buscar} onChange={(e) => setBuscar(e.target.value)} aria-label="Buscar a quién reporta" />
        <ul className="org-mover-list">
          {filtrados.map((item) => (
            <li key={item.id}>
              <button type="button" disabled={guardando || item.id === persona.reporta_a} onClick={() => onPick(item.id)}>
                <strong>{item.nombre}</strong><span>{item.id === persona.reporta_a ? "Es su jefe hoy" : item.puesto || item.sector || ""}</span>
              </button>
            </li>
          ))}
          {!filtrados.length ? <li className="muted small">Nadie con ese nombre.</li> : null}
        </ul>
        <p className="muted small">No aparece su propio equipo: nadie puede reportar a alguien que tiene a cargo.{esRaiz ? " Arriba de todo queda una sola persona." : ""}</p>
        <h3 className="rrhh-label">Lugar entre sus compañeros</h3>
        <div className="rrhh-toolbar">
          <button type="button" className="secondary" disabled={guardando || pos <= 0} onClick={() => onCorrer(-1)}><ChevronUp size={15} aria-hidden="true" /> Antes</button>
          <button type="button" className="secondary" disabled={guardando || pos < 0 || pos >= lista.length - 1} onClick={() => onCorrer(1)}><ChevronDown size={15} aria-hidden="true" /> Después</button>
          <span className="muted small">{pos >= 0 ? `Lugar ${pos + 1} de ${lista.length}` : ""}</span>
        </div>
        {tieneEquipo ? (
          <>
            <h3 className="rrhh-label">Su equipo se ve</h3>
            <div className="org-orient" role="group" aria-label={`Cómo se ve el equipo de ${persona.nombre}`}>
              {Object.entries(MODOS_EQUIPO).map(([key, label]) => <button key={key} type="button" className={modo === key ? "selected" : ""} aria-pressed={modo === key} disabled={guardando} onClick={() => onModo(key)}>{label}</button>)}
            </div>
            <p className="muted small">{orient === "h" ? "Se nota en el organigrama vertical (en el horizontal todos los equipos van en columna)." : "En columna: uno debajo del otro, para que un equipo grande no quede todo a lo ancho."}</p>
          </>
        ) : null}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}

function ConfirmarMovimiento({ accion, guardando, onOk, onCancel }) {
  const ref = useDialogFocus(true, onCancel);
  return (
    <div className="modal-backdrop" role="alertdialog" aria-modal="true" aria-labelledby="org-confirm-title" aria-describedby="org-confirm-detail">
      <div className="modal org-confirm" ref={ref}>
        <h2 id="org-confirm-title">{accion.texto}</h2>
        {accion.detalle ? <p id="org-confirm-detail" className="muted">{accion.detalle}{accion.tipo === "mover" ? " Después se puede deshacer." : ""}</p> : null}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onCancel}>Cancelar</button>
          <button type="button" className="primary" disabled={guardando} onClick={onOk}>{guardando ? "Guardando…" : "Confirmar"}</button>
        </div>
      </div>
    </div>
  );
}

function Vacaciones({ store, hoy, feriados, feriadosLista }) {
  const year = Number(hoy.slice(0, 4));
  // Antes de octubre se siguen gozando las del período anterior; desde octubre, las del año.
  const [periodo, setPeriodo] = useState(() => year - 1); // 5/12: en el año se toman las del año anterior
  const [base, setBaseState] = useState(() => readLocal(BASE_KEY, "real"));
  const setBase = (value) => { setBaseState(value); writeLocal(BASE_KEY, value); };
  const [pedido, setPedido] = useState(null);
  const [ajuste, setAjuste] = useState(null);
  const [vista, setVista] = useState("calendario"); // 5/12: lo primero es el calendario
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
      <p className="muted small">Vacaciones del {periodo}: se toman en {periodo + 1} (del {fechaCorta(win.desde)} al {fechaCorta(win.hasta)}). Antigüedad al 31/12/{periodo}. Lo valida el contador.</p>
      <div className="rrhh-seg" role="tablist" aria-label="Vacaciones">
        {[["calendario", "Calendario"], ["saldos", "Saldos"], ["pedidos", `Pedidos por aprobar · ${porAprobar.length}`], ["reglas", "Reglas"]].map(([id, label]) => (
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
      {vista === "calendario" ? <Calendario items={items} licencias={store.licencias || []} legajos={store.legajos || []} hoy={hoy} feriadosLista={feriadosLista} colores={store.colores || []} onColor={store.saveColor || null} /> : null}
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
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value, ...(key === "dias" || key === "desde" ? { hasta: "" } : {}), ...(key === "desde" && periodoParaFecha(value) ? { periodo: periodoParaFecha(value) } : {}) }));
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

// 9/12 (Felipe): el cumpleaños es día libre. Si cae de lunes a viernes que se trabaja queda solo (vacaciones o puente: pasa al siguiente);
// si cae sábado, domingo o feriado, ese año no hay. RRHH puede cambiar el día de un año (se guarda con «Guardar» del legajo).
function CumpleLibre({ form, hoy = "", feriados, onTalles }) {
  const anioHoy = Number(String(hoy).slice(0, 4)) || new Date().getFullYear();
  const [anio, setAnio] = useState(anioHoy);
  const [editando, setEditando] = useState(false);
  const info = diaLibreCumple(form, anio, feriados);
  const [dia, setDia] = useState("");
  if (!form.fecha_nacimiento && !info.manual) return <p className="span-2 muted small">Día libre de cumpleaños: cargá la fecha de nacimiento y la app lo marca sola.</p>;
  const abrir = () => { setDia(info.dia || info.cumple || ""); setEditando(true); };
  const usar = () => { if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || Number(dia.slice(0, 4)) !== anio) return; onTalles(conDiaManual(form.talles || {}, anio, dia)); setEditando(false); };
  const automatico = () => { onTalles(conDiaManual(form.talles || {}, anio, "")); setEditando(false); };
  return (
    <div className="span-2 rrhh-cumple-libre">
      <div className="rrhh-cumple-libre-top">
        <span className="rrhh-label">🎂 Día libre de cumpleaños</span>
        <select aria-label="Año del día libre" value={anio} onChange={(e) => { setAnio(Number(e.target.value)); setEditando(false); }}>
          {[anioHoy, anioHoy + 1].map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>
      <p className={info.dia ? "" : "muted"}><b>{textoDiaLibre(info)}</b>{info.dia && !info.manual ? <span className="muted small"> · lo marca la app sola</span> : null}</p>
      {info.manual && info.cumple && info.dia !== info.cumple ? <p className="muted small">El cumpleaños es el {fechaCorta(info.cumple)}{info.habil ? "" : " (no era día hábil)"}.</p> : null}
      {editando ? (
        <div className="rrhh-cumple-libre-edit">
          <label>Se lo toma el<input type="date" min={`${anio}-01-01`} max={`${anio}-12-31`} value={dia} onChange={(e) => setDia(e.target.value)} /></label>
          <button type="button" className="primary" onClick={usar} disabled={!dia || Number(dia.slice(0, 4)) !== anio}>Usar este día</button>
          <button type="button" className="secondary" onClick={() => setEditando(false)}>Cancelar</button>
        </div>
      ) : (
        <div className="rrhh-cumple-libre-edit">
          <button type="button" className="secondary" onClick={abrir}>Cambiar el día</button>
          {info.manual ? <button type="button" className="ghost" onClick={automatico}>Volver al día del cumpleaños</button> : null}
        </div>
      )}
      <p className="muted small">Si cae de lunes a sábado (sin feriado) es ese día; si cae domingo o feriado, ese año no hay. El cambio se guarda con «Guardar».</p>
    </div>
  );
}

// 5/12 (Felipe): calendario claro: una fila por persona, un casillero por día; domingos y feriados marcados; vacaciones
// y licencias pintadas con el color que elija RRHH (por sector o por persona).
function Calendario({ items, licencias = [], legajos, hoy, feriadosLista, colores = [], onColor = null }) {
  const [mes, setMes] = useState(hoy.slice(0, 7));
  const [modo, setModoState] = useState(() => readLocal(COLOR_MODO_KEY, "sector"));
  const setModo = (v) => { setModoState(v); writeLocal(COLOR_MODO_KEY, v); };
  const [todos, setTodos] = useState(false);
  const [editarColores, setEditarColores] = useState(false);
  const [elegido, setElegido] = useState(null);
  const [y, m] = mes.split("-").map(Number);
  const dias = useMemo(() => diasDelMes(mes, { feriadosLista, hoy }), [mes, feriadosLista, hoy]);
  const filas = useMemo(() => filasAusencias({ mes, legajos, vacaciones: items, licencias, soloConAusencias: !todos, feriados: feriadosLista }), [mes, legajos, items, licencias, todos, feriadosLista]);
  const afuera = afueraPorDia(filasAusencias({ mes, legajos, vacaciones: items, licencias, feriados: feriadosLista }));
  const choques = new Set(superposiciones(items.filter((item) => item.estado === "aprobada" || item.estado === "pedida"), legajos).flatMap((c) => [c.a.id, c.b.id]));
  const feriadosMes = dias.filter((d) => d.feriado);
  const total = filasAusencias({ mes, legajos, vacaciones: items, licencias, soloConAusencias: true, feriados: feriadosLista }).length;
  return (
    <div className="rrhh-cal2">
      <div className="rrhh-cal-nav">
        <button type="button" className="secondary" onClick={() => setMes(moverMes(mes, -1))} aria-label="Mes anterior">‹</button>
        <strong>{MESES_CAL[m - 1]} {y}</strong>
        <button type="button" className="secondary" onClick={() => setMes(moverMes(mes, 1))} aria-label="Mes siguiente">›</button>
        {mes !== hoy.slice(0, 7) ? <button type="button" className="ghost small" onClick={() => setMes(hoy.slice(0, 7))}>Hoy</button> : null}
        <span className="rrhh-cal-tools">
          <label className="rrhh-inline">Color por <select value={modo} onChange={(e) => setModo(e.target.value)}><option value="sector">Sector</option><option value="persona">Persona</option></select></label>
          <label className="rrhh-check"><input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Ver a todos</label>
          {onColor ? <button type="button" className="secondary small" onClick={() => setEditarColores(!editarColores)}>Colores</button> : null}
        </span>
      </div>
      {editarColores && onColor ? <ColoresEditor legajos={legajos} colores={colores} modo={modo} onColor={onColor} /> : null}
      {!filas.length ? <p className="muted">Nadie de vacaciones, de licencia ni con día de cumpleaños en {MESES_CAL[m - 1]}.{todos ? "" : " Tildá «Ver a todos» para ver el mes completo del equipo."}</p> : (
        <div className="rrhh-grid-wrap">
          <table className="rrhh-grid">
            <thead>
              <tr>
                <th className="rrhh-grid-nombre" scope="col">{total} con ausencias</th>
                {dias.map((d) => <th key={d.iso} scope="col" className={`${d.domingo ? "dom" : ""}${d.feriado ? " fer" : ""}${d.hoy ? " hoy" : ""}`} title={d.feriado || undefined}><span>{d.letra}</span><b>{d.dia}</b></th>)}
              </tr>
            </thead>
            <tbody>
              {filas.map(({ persona, celdas, dias: n }) => {
                const color = colorDe(persona, colores, modo);
                return (
                  <tr key={persona.id}>
                    <th scope="row" className="rrhh-grid-nombre"><i style={{ background: color }} aria-hidden="true" /><span>{persona.nombre}</span>{n ? <small>{n} d</small> : null}</th>
                    {celdas.map((c, i) => {
                      const d = dias[i];
                      const cls = `${d.domingo ? "dom" : ""}${d.feriado ? " fer" : ""}${d.hoy ? " hoy" : ""}${c ? ` on ${c.tipo} ${c.estado}` : ""}${c && choques.has(c.item.id) ? " choque" : ""}`;
                      const titulo = c?.tipo === "cumple" ? `${persona.nombre} · Día de cumpleaños ${fechaCorta(c.item.desde)}${c.item.manual && c.item.cumple !== c.item.desde ? " (cambiado por RRHH)" : ""}` : c ? `${persona.nombre} · ${c.tipo === "lic" ? (TIPOS[c.item.tipo]?.label || "Licencia") : "Vacaciones"} ${fechaCorta(c.item.desde)} al ${c.item.hasta ? fechaCorta(c.item.hasta) : "sin fecha"} · ${c.tipo === "lic" ? ESTADOS_LICENCIA[c.item.estado] : ESTADOS[c.item.estado]}` : d.feriado || undefined;
                      return <td key={d.iso} className={cls} style={c ? { "--c": color } : undefined} title={titulo} onClick={c ? () => setElegido({ persona, c }) : undefined}>{c?.tipo === "lic" ? "L" : c?.tipo === "cumple" ? "🎂" : ""}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" className="rrhh-grid-nombre">Afuera por día</th>
                {afuera.map((n, i) => <td key={dias[i].iso} className={`${dias[i].domingo ? "dom" : ""}${dias[i].feriado ? " fer" : ""}${n >= 3 ? " mucho" : ""}`}>{n || ""}</td>)}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {elegido ? (
        <p className="rrhh-cal-detalle small" role="status"><i style={{ background: colorDe(elegido.persona, colores, modo) }} aria-hidden="true" /><b>{elegido.persona.nombre}</b> · {elegido.c.tipo === "cumple" ? <>Día libre de cumpleaños: {fechaCorta(elegido.c.item.desde)}{elegido.c.item.manual && elegido.c.item.cumple !== elegido.c.item.desde ? ` (cambiado por RRHH; el cumpleaños es el ${fechaCorta(elegido.c.item.cumple)})` : ""}. Se cambia desde su legajo.</> : <>{elegido.c.tipo === "lic" ? (TIPOS[elegido.c.item.tipo]?.label || "Licencia") : "Vacaciones"} del {fechaCorta(elegido.c.item.desde)} al {elegido.c.item.hasta ? fechaCorta(elegido.c.item.hasta) : "sin fecha"} · {elegido.c.tipo === "lic" ? ESTADOS_LICENCIA[elegido.c.item.estado] : ESTADOS[elegido.c.item.estado]}{choques.has(elegido.c.item.id) ? " · se pisa con otro del sector" : ""}</>} <button type="button" className="ghost small" onClick={() => setElegido(null)}>Cerrar</button></p>
      ) : null}
      <p className="rrhh-cal-legend muted small">
        <span className="ley on vac aprobada" style={{ "--c": "#6b7280" }} /> vacaciones aprobadas (color del sector o la persona)
        <span className="ley on vac pedida" style={{ "--c": "#6b7280" }} /> pedidas (sin aprobar)
        <span className="ley on lic aprobada" style={{ "--c": "#6b7280" }}>L</span> licencia
        <span className="ley on cumple aprobada" style={{ "--c": "#6b7280" }}>🎂</span> día libre de cumpleaños
        <span className="ley choque" /> se pisa en el sector
        <span className="ley dom" /> domingo
        <span className="ley fer" /> feriado
      </p>
      {feriadosMes.length ? <p className="muted small">Feriados: {feriadosMes.map((d) => `${d.dia} ${d.feriado}`).join(" · ")}</p> : null}
    </div>
  );
}

function ColoresEditor({ legajos, colores, modo, onColor }) {
  const [aviso, setAviso] = useState("");
  const guardar = async (clave, color) => { const r = await onColor(clave, color); setAviso(r?.ok === false ? `No se pudo guardar: ${r.error}` : ""); };
  const lista = modo === "persona"
    ? legajos.filter((l) => l.estado !== "baja").sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es")).map((l) => ({ clave: `persona:${l.id}`, nombre: l.nombre, color: colorDe(l, colores, "persona") }))
    : sectoresDe(legajos).map((sector) => ({ clave: `sector:${sector}`, nombre: sector, color: colorDe({ sector }, colores, "sector") }));
  return (
    <div className="rrhh-colores">
      <p className="muted small">Elegí el color de cada {modo === "persona" ? "persona (si no tiene, usa el de su sector)" : "sector"}. Lo ve todo RRHH.</p>
      <div className="rrhh-colores-lista">
        {lista.map((x) => (
          <label key={x.clave} className="rrhh-color">
            <input type="color" value={x.color} onChange={(e) => guardar(x.clave, e.target.value)} aria-label={`Color de ${x.nombre}`} />
            <span>{x.nombre}</span>
          </label>
        ))}
      </div>
      <div className="rrhh-paleta" aria-hidden="true">{PALETA.map((c) => <i key={c} style={{ background: c }} />)}</div>
      {aviso ? <p className="form-warning small">{aviso}</p> : null}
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
          <li>Todo el personal está en el convenio del plástico (CCT 797/22): el mínimo de 17 aplica a todos.</li>
          <li>¿Los días no laborables «puente» cuentan como hábiles? Hoy sí (solo se descuentan los feriados obligatorios).</li>
        </ul>
      </details>
    </div>
  );
}

// Licencias (3/12): maternidad, nacimiento, matrimonio, fallecimiento, examen, enfermedad, ART, excedencia, sin goce.
// Días sugeridos de la LCT (src/rrhh-licencias.mjs), editables; avisa si se pisa con vacaciones pero no frena.
const LIC_FILTROS = [["vigentes", "Vigentes y próximas"], ["pedida", "Por aprobar"], ["todas", "Todas"]];
function Licencias({ store, hoy, feriados }) {
  const [filtro, setFiltro] = useState("vigentes");
  const [persona, setPersona] = useState("");
  const [editor, setEditor] = useState(null);
  const legajos = store.legajos || [];
  const licencias = store.licencias || [];
  const vacaciones = store.vacaciones || [];
  if (store.status?.licenciasMissing) {
    return (
      <section className="panel rrhh-vacio">
        <h3>Falta activar licencias</h3>
        <p>Hay que aplicar en la base la migración <code>20261203_rrhh_licencias.sql</code> (con el OK de Felipe). El resto de RRHH sigue andando.</p>
        <p className="muted small">Después se cargan acá maternidad, nacimiento, matrimonio, fallecimiento, exámenes, enfermedad, ART, excedencia y licencias sin goce, y se ven en el calendario de Vacaciones.</p>
      </section>
    );
  }
  const nombre = (id) => legajos.find((item) => item.id === id)?.nombre || "—";
  const counts = {
    vigentes: licencias.filter((item) => (item.estado === "aprobada" || item.estado === "pedida") && (item.hasta || "9999-12-31") >= hoy).length,
    pedida: licencias.filter((item) => item.estado === "pedida").length,
    todas: licencias.length,
  };
  const lista = licencias
    .filter((item) => !persona || item.legajo_id === persona)
    .filter((item) => (filtro === "todas" ? true : filtro === "pedida" ? item.estado === "pedida" : (item.estado === "aprobada" || item.estado === "pedida") && (item.hasta || "9999-12-31") >= hoy))
    .sort((a, b) => (filtro === "todas" ? String(b.desde).localeCompare(String(a.desde)) : String(a.desde).localeCompare(String(b.desde))));
  const activos = legajos.filter((item) => item.estado === "activo").sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es"));
  return (
    <section className="panel rrhh-lic">
      <div className="rrhh-toolbar">
        <div className="rrhh-seg" role="group" aria-label="Qué licencias ver">
          {LIC_FILTROS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filtro === id} className={filtro === id ? "selected" : ""} onClick={() => setFiltro(id)}>{label} · {counts[id]}</button>
          ))}
        </div>
        <select value={persona} onChange={(e) => setPersona(e.target.value)} aria-label="Persona"><option value="">Todas las personas</option>{activos.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}</select>
        <button type="button" className="primary" onClick={() => setEditor({ legajo_id: persona })}><Plus size={15} aria-hidden="true" /> Cargar licencia</button>
      </div>
      <p className="muted small">Los días que sugiere la app salen de la Ley de Contrato de Trabajo y se pueden cambiar. Es un borrador: lo valida el contador.</p>
      {!lista.length ? <p className="muted">No hay licencias con este filtro.</p> : (
        <ul className="rrhh-list">
          {lista.map((item) => {
            const avisos = item.estado === "aprobada" || item.estado === "pedida" ? revisarLicencia(item, { vacaciones, licencias }) : [];
            const t = TIPOS[item.tipo] || TIPOS.otra;
            return (
              <li key={item.id}>
                <div>
                  <strong>{nombre(item.legajo_id)} · {t.label}</strong>
                  <span>{fechaCorta(item.desde)} al {item.hasta ? fechaCorta(item.hasta) : "sin fecha de fin"}{item.dias ? ` · ${item.dias} días corridos` : ""} · {item.con_goce === false ? "sin goce" : t.paga ? `paga ${t.paga}` : "con goce"} · {ESTADOS_LICENCIA[item.estado] || item.estado}</span>
                  {item.nota ? <span className="muted small">{item.nota}</span> : null}
                  {item.certificado ? <span className="muted small">Certificado: {item.certificado}</span> : null}
                  {avisos.map((a) => <em key={a} className="nivel-media">{a}</em>)}
                </div>
                <div className="rrhh-list-actions">
                  <button type="button" className="ghost" onClick={() => setEditor(item)}>Editar</button>
                  {item.estado === "pedida" ? <>
                    <button type="button" className="secondary" onClick={() => store.resolverLicencia(item.id, "rechazada")}>Rechazar</button>
                    <button type="button" className="primary" onClick={() => store.resolverLicencia(item.id, "aprobada")}>Aprobar</button>
                  </> : null}
                  {item.estado === "aprobada" && (item.hasta || "9999-12-31") >= hoy ? <button type="button" className="secondary" onClick={() => store.resolverLicencia(item.id, "cancelada")}>Cancelar</button> : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <TiposLicencia />
      {editor ? <LicenciaEditor inicial={editor} legajos={activos} vacaciones={vacaciones} licencias={licencias} feriados={feriados} onClose={() => setEditor(null)} onSave={async (row) => { const r = await store.saveLicencia(row); if (r.ok) setEditor(null); return r; }} /> : null}
    </section>
  );
}

function LicenciaEditor({ inicial, legajos, vacaciones, licencias, feriados, onClose, onSave }) {
  const ref = useDialogFocus(true, onClose);
  const det = inicial.detalle || {};
  const [form, setForm] = useState(() => ({
    id: inicial.id || null, legajo_id: inicial.legajo_id || "", tipo: inicial.tipo || "", desde: inicial.desde || "", hasta: inicial.hasta || "",
    dias: inicial.dias ?? "", con_goce: inicial.con_goce ?? (TIPOS[inicial.tipo]?.conGoce ?? true), estado: inicial.estado || "pedida",
    nota: inicial.nota || "", certificado: inicial.certificado || "", fpp: det.fpp || "", dias_pre: det.dias_pre ?? 45, cargas: Boolean(det.cargas), meses: det.meses ?? 3,
  }));
  // Mientras no se toquen a mano, desde/hasta/días siguen la sugerencia.
  const [manual, setManual] = useState(() => Boolean(inicial.id));
  const [error, setError] = useState("");
  const legajo = legajos.find((item) => item.id === form.legajo_id);
  const sug = sugerir(form.tipo, { desde: form.desde, ingreso: legajo?.ingreso_real || legajo?.ingreso_recibo, cargas: form.cargas, fpp: form.fpp, diasPre: Number(form.dias_pre), meses: Number(form.meses) }, feriados);
  const desde = manual ? form.desde : sug.desde || form.desde;
  const hasta = manual ? form.hasta : sug.hasta;
  const dias = manual ? form.dias : sug.dias ?? "";
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value, ...(key === "tipo" ? { con_goce: TIPOS[value]?.conGoce ?? true } : {}) }));
  const fijar = (key, value) => { setManual(true); setForm((current) => ({ ...current, desde, hasta, dias, [key]: value })); };
  const actual = { id: form.id, legajo_id: form.legajo_id, tipo: form.tipo, desde, hasta: hasta || null, dias: dias === "" ? null : Number(dias) };
  const avisos = form.legajo_id && desde ? revisarLicencia(actual, { vacaciones, licencias }) : [];
  const submit = async (event) => {
    event.preventDefault();
    if (!legajo && !form.id) { setError("Elegí la persona."); return; }
    if (!form.tipo) { setError("Elegí el tipo de licencia."); return; }
    if (!desde) { setError(form.tipo === "maternidad" ? "Falta la fecha probable de parto o el inicio." : "Falta la fecha de inicio."); return; }
    if (hasta && hasta < desde) { setError("La fecha de fin es anterior al inicio."); return; }
    const detalle = form.tipo === "maternidad" ? { fpp: form.fpp || null, dias_pre: Number(form.dias_pre) || 45 }
      : form.tipo === "enfermedad" ? { cargas: form.cargas } : form.tipo === "excedencia" ? { meses: Number(form.meses) || 3 } : {};
    const row = { legajo_id: form.legajo_id, tipo: form.tipo, desde, hasta: hasta || null, dias: dias === "" ? null : Number(dias), con_goce: Boolean(form.con_goce), estado: form.estado, nota: form.nota.trim() || null, certificado: form.certificado.trim() || null, detalle };
    if (form.id) row.id = form.id;
    const result = await onSave(row);
    if (!result?.ok) setError(`No se pudo guardar: ${result?.error}`);
  };
  const t = TIPOS[form.tipo] || TIPOS.otra;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rrhh-lic-title">
      <form className="modal rrhh-modal" ref={ref} onSubmit={submit}>
        <div className="modal-head">
          <div><h2 id="rrhh-lic-title">{form.id ? "Licencia" : "Cargar licencia"}</h2><p>La app sugiere los días según la ley; podés cambiarlos.</p></div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div className="form-grid">
          <label>Persona<select value={form.legajo_id} onChange={(e) => set("legajo_id", e.target.value)} required disabled={Boolean(form.id)}><option value="">Elegir…</option>{legajos.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}{form.id && !legajo ? <option value={form.legajo_id}>{form.legajo_id}</option> : null}</select></label>
          <label>Tipo<select value={form.tipo} required onChange={(e) => { setManual(false); set("tipo", e.target.value); }}><option value="">Elegir…</option>{TIPO_IDS.map((id) => <option key={id} value={id}>{TIPOS[id].label}</option>)}</select></label>
          {form.tipo === "maternidad" ? <>
            <label>Fecha probable de parto<input type="date" value={form.fpp} onChange={(e) => { setManual(false); set("fpp", e.target.value); }} /></label>
            <label>Días antes del parto (30 a 45)<input type="number" min="30" max="45" value={form.dias_pre} onChange={(e) => { setManual(false); set("dias_pre", e.target.value); }} /></label>
          </> : null}
          {form.tipo === "enfermedad" ? <label className="rrhh-check"><input type="checkbox" checked={form.cargas} onChange={(e) => { setManual(false); set("cargas", e.target.checked); }} /> Tiene cargas de familia</label> : null}
          {form.tipo === "excedencia" ? <label>Meses (3 a 6)<input type="number" min="3" max="6" value={form.meses} onChange={(e) => { setManual(false); set("meses", e.target.value); }} /></label> : null}
          <label>Desde<input type="date" value={desde} onChange={(e) => (manual || (form.tipo === "maternidad" && form.fpp) ? fijar("desde", e.target.value) : set("desde", e.target.value))} required /></label>
          <label>Hasta{t.unidad === "abierta" ? " (si se sabe)" : ""}<input type="date" value={hasta || ""} onChange={(e) => fijar("hasta", e.target.value)} /></label>
          <label>Días corridos<input type="number" min="0" max="400" value={dias} onChange={(e) => fijar("dias", e.target.value)} /></label>
          <label>Estado<select value={form.estado} onChange={(e) => set("estado", e.target.value)}>{Object.entries(ESTADOS_LICENCIA).filter(([id]) => form.id || id === "pedida" || id === "aprobada").map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          <label className="rrhh-check"><input type="checkbox" checked={Boolean(form.con_goce)} onChange={(e) => set("con_goce", e.target.checked)} /> Con goce de sueldo{t.paga ? ` (paga ${t.paga})` : ""}</label>
          <label>Certificado (dónde está)<input value={form.certificado} onChange={(e) => set("certificado", e.target.value)} placeholder="Ej. carpeta de RRHH, link de Drive" /></label>
          <label className="span-2">Nota<input value={form.nota} onChange={(e) => set("nota", e.target.value)} /></label>
        </div>
        {form.tipo ? <p className="form-notice">{sug.regla}.{t.nota ? ` ${t.nota}` : ""}</p> : <p className="muted small">Elegí el tipo de licencia y la app sugiere los días según la ley.</p>}
        {manual && sug.hasta && (desde !== sug.desde || hasta !== sug.hasta) ? <p className="muted small">Sugerido: {fechaCorta(sug.desde)} al {fechaCorta(sug.hasta)} ({sug.dias} días). <button type="button" className="ghost" onClick={() => setManual(false)}>Usar lo sugerido</button></p> : null}
        {[...sug.avisos, ...avisos].length ? <ul className="rrhh-avisos">{[...sug.avisos, ...avisos].map((a) => <li key={a}>{a}</li>)}</ul> : null}
        {error ? <p className="form-warning" role="alert">{error}</p> : null}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
          <button type="submit" className="primary">Guardar</button>
        </div>
      </form>
    </div>
  );
}

// En la ficha de la persona: sus licencias (solo lectura; se cargan en la pestaña Licencias).
function LicenciasDeLaPersona({ licencias, hoy }) {
  const lista = [...licencias].filter((item) => item.estado !== "cancelada" && item.estado !== "rechazada").sort((a, b) => String(b.desde).localeCompare(String(a.desde)));
  const ahora = licencias.length ? licenciaActual(licencias[0].legajo_id, licencias, hoy) : null;
  return (
    <div className="span-2 rrhh-lic-ficha">
      <span className="rrhh-label">Licencias{ahora ? ` · ${textoEstadoLicencia(ahora)}` : ""}</span>
      {!lista.length ? <p className="muted small">Sin licencias cargadas. Se cargan en RRHH → Licencias.</p> : (
        <ul>
          {lista.slice(0, 8).map((item) => (
            <li key={item.id}><b>{TIPOS[item.tipo]?.label || item.tipo}</b> {fechaCorta(item.desde)} al {item.hasta ? fechaCorta(item.hasta) : "sin fecha"}{item.dias ? ` · ${item.dias} días` : ""} · {ESTADOS_LICENCIA[item.estado] || item.estado}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TiposLicencia() {
  return (
    <div className="rrhh-reglas rrhh-lic-tipos">
    <details>
      <summary>Tipos y días sugeridos (borrador para el contador)</summary>
      <ul>
        {TIPO_IDS.map((id) => {
          const t = TIPOS[id];
          return <li key={id}><b>{t.label}</b>: {id === "enfermedad" ? "3, 6 o 12 meses pagos" : t.dias ? `${t.dias} días corridos` : "sin días fijos"}{t.conGoce ? "" : ", sin goce"}{t.ley ? ` (${t.ley})` : ""}.{t.nota ? ` ${t.nota}` : ""}{t.revisar ? ` ${t.revisar}` : ""}</li>;
        })}
        <li>Si una licencia se pisa con vacaciones, la app avisa. Con maternidad, las vacaciones se corren al terminar la licencia.</li>
        <li>El convenio del plástico (CCT 797/22) puede dar más días que la ley: el contador lo confirma.</li>
      </ul>
    </details>
    </div>
  );
}

function Indumentaria({ store, hoy }) {
  const [vista, setVista] = useState("entregas");
  if (vista === "pedido") return <><VistaRopa vista={vista} setVista={setVista} /><PedidoRopa legajos={store.legajos || []} catalogo={store.prendas} /></>;
  if (vista === "prendas") return <><VistaRopa vista={vista} setVista={setVista} /><CatalogoPrendas store={store} /></>;
  return <><VistaRopa vista={vista} setVista={setVista} /><Entregas store={store} hoy={hoy} /></>;
}

function VistaRopa({ vista, setVista }) {
  return (
    <div className="tm-filtro" role="tablist" aria-label="Ropa de trabajo">
      {[["entregas", "Entregas"], ["pedido", "Pedido al proveedor"], ["prendas", "Prendas"]].map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={vista === id} className={vista === id ? "selected" : ""} onClick={() => setVista(id)}>{label}</button>)}
    </div>
  );
}

function PedidoRopa({ legajos, catalogo }) {
  const [piezas, setPiezas] = useState(CATEGORIAS.map((c) => c.key));
  const [bordado, setBordado] = useState("");
  const [copiado, setCopiado] = useState("");
  const activos = legajos.filter((item) => item.estado === "activo");
  const pedido = useMemo(() => {
    const p = pedidoProveedor(activos, { piezas, catalogo });
    if (!bordado) return p;
    const filas = p.filas.filter((f) => f.bordado === bordado);
    return { ...p, filas, total: filas.reduce((n, f) => n + f.cantidad, 0) };
  }, [activos, piezas, bordado, catalogo]);
  const copiar = async () => { try { await navigator.clipboard.writeText(textoPedido(pedido)); setCopiado("Copiado: pegalo en WhatsApp o en el mail al proveedor."); } catch { setCopiado("No se pudo copiar."); } };
  const bajar = () => { const blob = new Blob(["\ufeff" + csvPedido(pedido)], { type: "text/csv;charset=utf-8" }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `pedido-ropa-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(a.href); };
  return (
    <section className="panel">
      <p className="muted small">Una prenda de cada tipo por persona activa, con el talle y el bordado de su legajo (Personas → editar → Ropa de trabajo).</p>
      <div className="rrhh-toolbar">
        {CATEGORIAS.map((c) => <label key={c.key} className="rrhh-check"><input type="checkbox" checked={piezas.includes(c.key)} onChange={(e) => setPiezas(e.target.checked ? [...piezas, c.key] : piezas.filter((k) => k !== c.key))} /> {c.label}</label>)}
        <select value={bordado} onChange={(e) => setBordado(e.target.value)} aria-label="Bordado"><option value="">Todos los bordados</option>{BORDADOS.map((b) => <option key={b}>{b}</option>)}</select>
        <button type="button" className="primary" onClick={copiar} disabled={!pedido.filas.length}>Copiar pedido</button>
        <button type="button" className="secondary" onClick={bajar} disabled={!pedido.filas.length}><Download size={15} aria-hidden="true" /> Planilla</button>
      </div>
      {copiado ? <p className="muted small" role="status">{copiado}</p> : null}
      {!pedido.filas.length ? <p className="muted">Todavía no hay talles cargados para armar el pedido.</p> : (
        <table className="rrhh-pedido">
          <thead><tr><th scope="col">Prenda</th><th scope="col">Bordado</th><th scope="col">Talle</th><th scope="col">Cant.</th><th scope="col">Quiénes</th></tr></thead>
          <tbody>{pedido.filas.map((f) => <tr key={`${f.prenda}-${f.bordado}-${f.talle}`}><td>{f.prenda}{f.descripcion ? <small className="muted"><br />{[f.codigo, f.descripcion].filter(Boolean).join(" · ")}</small> : null}</td><td>{f.bordado}</td><td>{f.talle}</td><td>{f.cantidad}</td><td className="muted small">{f.personas.join(", ")}</td></tr>)}</tbody>
          <tfoot><tr><td colSpan={3}>Total</td><td>{pedido.total}</td><td /></tr></tfoot>
        </table>
      )}
      {pedido.sinTalle.length ? <p className="form-warning small">Falta el talle de: {pedido.sinTalle.map((x) => `${x.nombre} (${x.pieza})`).join(", ")}. No entran en el pedido.</p> : null}
    </section>
  );
}

const PIEZA_LABEL = { ...Object.fromEntries(CATEGORIAS.map((c) => [c.key, c.label])), otro: "Otro" };
function CatalogoPrendas({ store }) {
  const [form, setForm] = useState(null);
  const [aviso, setAviso] = useState("");
  const propias = store.prendas || [];
  const lista = propias.length ? propias : catalogoActivo([]);
  const guardar = async (event) => {
    event.preventDefault();
    if (!form.nombre.trim()) { setAviso("Falta el nombre de la prenda."); return; }
    const row = { pieza: form.pieza, nombre: form.nombre.trim(), descripcion_proveedor: form.descripcion_proveedor.trim() || null, codigo_proveedor: form.codigo_proveedor.trim() || null, lleva_bordado: Boolean(form.lleva_bordado) };
    if (form.id) row.id = form.id; else row.orden = (propias.length || 0) + 10;
    const r = await store.savePrenda(row);
    if (r.ok) { setForm(null); setAviso("Guardada."); } else setAviso(/rrhh_prendas|does not exist|schema cache/i.test(r.error) ? "Falta aplicar la migración del catálogo de prendas." : `No se pudo guardar: ${r.error}`);
  };
  const desactivar = async (p) => { const r = await store.savePrenda({ id: p.id, activa: !(p.activa !== false) }); setAviso(r.ok ? "" : `No se pudo: ${r.error}`); };
  return (
    <section className="panel">
      <div className="rrhh-toolbar">
        <p className="muted small">Las prendas que se eligen en cada legajo y que van al pedido. La descripción y el código son los del proveedor, así el pedido sale con sus nombres.</p>
        <button type="button" className="primary" onClick={() => setForm({ pieza: "arriba", nombre: "", descripcion_proveedor: "", codigo_proveedor: "", lleva_bordado: true })}><Plus size={15} aria-hidden="true" /> Sumar prenda</button>
      </div>
      {aviso ? <p className="muted small" role="status">{aviso}</p> : null}
      {form ? (
        <form className="form-grid rrhh-prenda-form" onSubmit={guardar}>
          <label>Tipo<select value={form.pieza} onChange={(e) => setForm({ ...form, pieza: e.target.value })}>{Object.entries(PIEZA_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Nombre<input value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} placeholder="Ej. Zapato de seguridad" required /></label>
          <label>Descripción del proveedor<input value={form.descripcion_proveedor} onChange={(e) => setForm({ ...form, descripcion_proveedor: e.target.value })} /></label>
          <label>Código del proveedor<input value={form.codigo_proveedor} onChange={(e) => setForm({ ...form, codigo_proveedor: e.target.value })} /></label>
          <label className="rrhh-check span-2"><input type="checkbox" checked={form.lleva_bordado} onChange={(e) => setForm({ ...form, lleva_bordado: e.target.checked })} /> Lleva bordado</label>
          <div className="span-2 modal-actions"><button type="button" className="secondary" onClick={() => setForm(null)}>Cancelar</button><button type="submit" className="primary">Guardar</button></div>
        </form>
      ) : null}
      <ul className="rrhh-list">
        {lista.map((p) => (
          <li key={p.id || p.nombre} className={p.activa === false ? "muted" : ""}>
            <div>
              <strong>{p.nombre}</strong>
              <span>{PIEZA_LABEL[p.pieza] || p.pieza}{p.lleva_bordado ? " · con bordado" : " · sin bordado"}{p.activa === false ? " · no se usa" : ""}</span>
              {p.descripcion_proveedor || p.codigo_proveedor ? <em>{[p.codigo_proveedor, p.descripcion_proveedor].filter(Boolean).join(" · ")}</em> : null}
            </div>
            {p.id ? <div className="rrhh-acciones"><button type="button" className="secondary" onClick={() => setForm({ id: p.id, pieza: p.pieza, nombre: p.nombre, descripcion_proveedor: p.descripcion_proveedor || "", codigo_proveedor: p.codigo_proveedor || "", lleva_bordado: p.lleva_bordado !== false })}><Pencil size={14} aria-hidden="true" /> Editar</button><button type="button" className="secondary" onClick={() => desactivar(p)}>{p.activa === false ? "Volver a usar" : "No usar más"}</button></div> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

// Constancia de entrega: se ve DENTRO de la app (5/12: sin pestaña nueva) y desde ahí se imprime o se guarda como PDF.
const htmlConstancia = (datos) => constanciaHtml({ ...datos, logo: `${window.location.origin}/poliplast-logo.png` });
function ConstanciaVista({ datos, onClose }) {
  const ref = useDialogFocus(true, onClose);
  const html = useMemo(() => htmlConstancia(datos), [datos]);
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rrhh-const-title">
      <div className="modal rrhh-modal rrhh-constancia" ref={ref}>
        <div className="modal-head">
          <div><h2 id="rrhh-const-title">Constancia de entrega</h2><p>{datos.legajo?.nombre_completo || datos.legajo?.nombre || ""} · lista para imprimir o guardar como PDF.</p></div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div className="rrhh-hoja"><iframe title="Constancia" srcDoc={html} /></div>
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>Cerrar</button>
          <button type="button" className="primary" onClick={() => printHtml(html)}>Imprimir o guardar PDF</button>
        </div>
      </div>
    </div>
  );
}

function Entregas({ store, hoy }) {
  const [nuevo, setNuevo] = useState(null);
  const [vista, setVista] = useState(null);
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
                <span>{fechaCorta(item.entregada) ? `Entregada el ${fechaCorta(item.entregada)}` : "Entregada (sin fecha)"}{item.recibio ? ` · recibió ${item.recibio}` : ""}{item.firma ? " · firmó" : ""}</span>
                {item.proxima ? <em className={item.proxima <= hoy ? "nivel-media" : ""}>Próxima: {fechaCorta(item.proxima)}</em> : null}
              </div>
              {item.firma ? <img className="rrhh-firma-mini" src={item.firma} alt={`Firma de ${item.recibio || "quien recibió"}`} /> : null}
              <button type="button" className="secondary small" onClick={() => { const legajo = (store.legajos || []).find((l) => l.id === item.legajo_id) || {}; const juntos = (store.indumentaria || []).filter((x) => x.legajo_id === item.legajo_id && x.entregada === item.entregada && x.estado !== "anulada"); setVista({ legajo, items: juntos, fecha: item.entregada || hoy, firma: item.firma || "" }); }}>Constancia</button>
            </li>
          ))}
        </ul>
      )}
      {nuevo ? <EntregaEditor inicial={nuevo} legajos={legajos} catalogo={store.prendas} hoy={hoy} onClose={() => setNuevo(null)} onSave={(row) => store.saveIndumentaria(row)} onDone={(datos) => { setNuevo(null); if (datos) setVista(datos); }} /> : null}
      {vista ? <ConstanciaVista datos={vista} onClose={() => setVista(null)} /> : null}
    </section>
  );
}

function EntregaEditor({ inicial, legajos, catalogo = [], hoy, onClose, onSave, onDone }) {
  const ref = useDialogFocus(true, onClose);
  const [form, setForm] = useState({ legajo_id: inicial.legajo_id || "", prenda: "Remera", talle: "", bordado: "", cantidad: 1, entregada: hoy, cada: FRECUENCIA_DEFAULT, proxima: proximaEntrega(hoy, FRECUENCIA_DEFAULT), recibio: "", firma: "", nota: "", completo: true, constancia: true });
  const [error, setError] = useState("");
  const persona = legajos.find((item) => item.id === form.legajo_id);
  const talleSugerido = (prenda, p = persona) => {
    const t = p?.talles || {};
    if (p) { const eq = equipoDe(p, catalogo); const pieza = CATEGORIAS.find((x) => eq[x.key].tipo === prenda); if (pieza && eq[pieza.key].talle) return eq[pieza.key].talle; }
    if (/remera|camisa|chomba/i.test(prenda)) return t.remera || "";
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
    if (key === "entregada" || key === "cada") next.proxima = proximaEntrega(next.entregada, next.cada);
    return next;
  });
  const submit = async (event) => {
    event.preventDefault();
    if (!form.legajo_id || (!form.completo && !form.prenda)) { setError("Elegí la persona y la prenda."); return; }
    const base = { legajo_id: form.legajo_id, cantidad: Number(form.cantidad) || 1, entregada: form.entregada || null, proxima: form.proxima || null, recibio: form.recibio || null, firma: form.firma || null, estado: "entregada" };
    const nota = (bordado) => [bordado && bordado !== "Sin bordado" ? `Bordado ${bordado}` : "", `Cada ${form.cada} meses`, form.nota].filter(Boolean).join(" · ") || null;
    const filas = form.completo && persona
      ? CATEGORIAS.map((c) => equipoDe(persona, catalogo)[c.key]).filter((e) => e.tipo).map((e) => ({ ...base, prenda: e.tipo, talle: e.talle || null, nota: nota(e.bordado) }))
      : [{ ...base, prenda: form.prenda, talle: form.talle || null, nota: nota(form.bordado) }];
    for (const fila of filas) {
      const result = await onSave(fila, { keepOpen: true });
      if (!result?.ok) { setError(`No se pudo guardar: ${result?.error}`); return; }
    }
    onDone?.(form.constancia ? { legajo: persona || {}, items: filas, fecha: form.entregada || hoy, firma: form.firma } : null);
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
          <label className="span-2 rrhh-check"><input type="checkbox" checked={form.completo} onChange={(e) => set("completo", e.target.checked)} /> Equipo completo de su legajo{persona ? ` (${CATEGORIAS.map((c) => equipoDe(persona, catalogo)[c.key]).filter((e) => e.tipo).map((e) => `${e.tipo}${e.talle ? ` ${e.talle}` : " sin talle"}`).join(", ")})` : ""}</label>
          {!form.completo ? <>
            <label>Prenda<input list="rrhh-prendas" value={form.prenda} onChange={(e) => set("prenda", e.target.value)} required /><datalist id="rrhh-prendas">{[...new Set([...catalogoActivo(catalogo).map((x) => x.nombre), ...PRENDAS])].map((item) => <option key={item} value={item} />)}</datalist></label>
            <label>Talle<input value={form.talle} onChange={(e) => set("talle", e.target.value)} /></label>
            <label>Bordado<select value={form.bordado} onChange={(e) => set("bordado", e.target.value)}><option value="">—</option>{BORDADOS.map((b) => <option key={b}>{b}</option>)}</select></label>
          </> : null}
          <label>Cantidad (de cada una)<input type="number" min="1" max="20" value={form.cantidad} onChange={(e) => set("cantidad", e.target.value)} /></label>
          <label>Entregada<input type="date" value={form.entregada} onChange={(e) => set("entregada", e.target.value)} /></label>
          <label>Se entrega cada<select value={form.cada} onChange={(e) => set("cada", Number(e.target.value))}>{FRECUENCIAS.map((m) => <option key={m} value={m}>{m} meses</option>)}</select></label>
          <label>Próxima entrega<input type="date" value={form.proxima} onChange={(e) => set("proxima", e.target.value)} /></label>
          <label className="span-2">Recibió (aclaración)<input value={form.recibio} onChange={(e) => set("recibio", e.target.value)} /></label>
          <label className="span-2 rrhh-check"><input type="checkbox" checked={form.constancia} onChange={(e) => set("constancia", e.target.checked)} /> Ver la constancia para imprimir o guardar como PDF (logo, empresa con CUIT, nombre, DNI y lo entregado)</label>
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

