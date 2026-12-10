import { Fragment, useEffect, useMemo, useState } from "react";
import { EyeOff } from "lucide-react";
import { OfflineNotice } from "./StateNotice.jsx";
import { useUbicaciones } from "./hooks/useUbicaciones.js";
import { useConfirm } from "./ConfirmDialog.jsx";
import { compararPlanilla, excelPlanilla, filasPlanilla, gruposUbicacion, leerCsv, leerExcel } from "./clasificar-planilla.mjs";
import { cargarZipnova } from "./zipnova.mjs";
import { ubicacionSku } from "./logistica/ubicaciones-sku.mjs";
import { listaPreparadores } from "./logistica/preparar.mjs";
import { useZonasDeposito } from "./hooks/useZonasDeposito.js";
import { ZonasDeposito } from "./logistica/ZonasDeposito.jsx";
import { DEPOSITOS_ZONAS, opcionesZonas, zonasEnUso } from "./logistica/zonas-deposito.mjs";
import { Pager, usePaged } from "./Pager.jsx";
import { SKU_INTERRUPTOR } from "./tambores.mjs";
import { forgetNonProductMarks } from "./non-product-data.js";
import { NON_PRODUCT_LABEL, nonProductList } from "./non-product.mjs";
import { CAMPOS_CAJA, TIPOS, completarPaquete, paqueteCompleto, revisarPaquete, UNIDADES, aplicarCambio, clasificado, desglose, filaParaGuardar, filtrarClasificar, filtrarMas, normSku, opcionesPresentacion, sugerirUnidad, tipoDe } from "./stock-clasificar.mjs";

// 02/12 (Diego, OK de Felipe): Stock → «Clasificar». Por cada SKU de la hoja (con los mismos filtros de arriba):
// unidad de medida, presentación (cuánto trae cada una) y los tildes Tambores/Máquinas, Conteo y Dosificado.
// Se guarda solo en stock_sku_config (la escriben los administradores; la base lo controla). Se puede marcar varios
// y aplicar lo mismo a todos.
async function leerConfig(supabase) {
  const out = new Map();
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await supabase.from("stock_sku_config").select("*").range(from, from + 999);
    if (error) throw error;
    for (const fila of data || []) out.set(normSku(fila.sku), fila);
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** La clasificación de cada SKU (la usan la Hoja, para la familia propia, y la pestaña Clasificar). */
export function useSkuConfig(supabase) {
  const [config, setConfig] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let vivo = true;
    leerConfig(supabase).then((mapa) => { if (vivo) setConfig(mapa); }).catch((e) => { if (vivo) { setError(e?.message || "No se pudo leer la clasificación."); setConfig(new Map()); } });
    return () => { vivo = false; };
  }, [supabase]);
  return { config, setConfig, error };
}

function Tilde({ value, onChange, label }) {
  return (
    <label className={`clasif-tilde${value == null ? " sin-decidir" : ""}`} title={value == null ? "Sin decidir" : value ? "Sí" : "No"}>
      <input type="checkbox" checked={value === true} aria-label={label} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

export function StockClasificar({ rows: rowsIn = [], supabase = null, who = "", skuConfig = null, kits = new Map(), familias = [], subfamilias = () => [], editor = null, getFirma = null, persona = "", onOcultar = null, vistaCompleta = false }) {
  // 10/12 (Diego: «es un módulo para depósito; si otros piden más cosas, otra vista, pero yo no la quiero ver»): la vista
  // «Depósito» (de fábrica) muestra solo unidad, si se cuenta, si se dosifica, preparador, zona y pasillo. La «Completa»
  // (familia, tipo, presentación, medidas, tambores, mínimo…) solo la pueden abrir los administradores.
  const [vista, setVista] = useState("deposito");
  const dep = vista === "deposito" || !vistaCompleta;
  const propio = useSkuConfig(skuConfig ? null : supabase);
  const { config, setConfig, error } = skuConfig || propio;
  const [abierto, setAbierto] = useState("");
  const [cajaAbierta, setCajaAbierta] = useState(""); // 02/12: medidas de la caja (Depósito 3D)
  const [estado, setEstado] = useState("sin");
  const [marcados, setMarcados] = useState(() => new Set());
  const [masivo, setMasivo] = useState({ um: "", presentacion: "", es_tambor: "", es_maquina: "", es_repuesto: "", stock_minimo: "", demora_dias: "", conteo: "", dosificado: "", prep: "", zona: "", pasillo: "", caja_alto_cm: "", caja_ancho_cm: "", caja_largo_cm: "", unidades_por_caja: "" });
  const [guardando, setGuardando] = useState("");
  const [aviso, setAviso] = useState("");
  const [borradores, setBorradores] = useState({}); // presentación que se está escribiendo (se guarda al salir del campo)
  // 02/12 (Felipe): zona y pasillo por SKU (la misma ubicación que Etiquetas y el 3D) + filtros por tipo, ubicación, unidad y tildes
  const ubic = useUbicaciones(getFirma, persona);
  const FILTROS_VACIOS = { tipo: "", prep: "", zona: "", pasillo: "", um: "", es_tambor: "", es_maquina: "", es_repuesto: "", conteo: "", dosificado: "", medidas: "" };
  const [filtros, setFiltros] = useState(FILTROS_VACIOS);
  const [ubicBorrador, setUbicBorrador] = useState({});
  // 03/12 (Diego): la zona y el pasillo se eligen de «Zonas del depósito» (más las que ya se usan, para no perder nada)
  const zonasDep = useZonasDeposito(supabase);
  // 03/12 (Felipe: «que cada depósito tenga sus zonas»): la zona y el pasillo de cada producto son POR DEPÓSITO
  const [depUbic, setDepUbic] = useState("vd");
  const opcionesUbic = useMemo(() => {
    const uso = zonasEnUso(ubic.valor || {}, depUbic);
    const zonas = opcionesZonas(zonasDep.config || {}, uso.zonas, depUbic);
    const pasillos = Object.fromEntries(zonas.map((z) => [z.codigo, [...new Set([...z.pasillos, ...(uso.pasillos[z.codigo] || [])])].sort((a, b) => a.localeCompare(b, "es", { numeric: true }))]));
    return { zonas, pasillos };
  }, [ubic.valor, zonasDep.config, depUbic]);
  // 6/12: preparadores para elegir = los de la lista fija + los que ya figuran en la ubicación de este depósito
  const preparadores = useMemo(() => {
    const v = depUbic === "mdq" ? (ubic.valor?.depositos?.mdq || {}) : (ubic.valor || {});
    return listaPreparadores([...Object.values(v.skus || {}), ...(Array.isArray(v.familias) ? v.familias : [])].map((u) => u?.prep));
  }, [ubic.valor, depUbic]);
  const ubicDe = useMemo(() => { const cache = new Map(); return (sku) => { const k = normSku(sku); if (!cache.has(k)) cache.set(k, ubicacionSku(k, ubic.valor || {}, depUbic)); return cache.get(k); }; }, [ubic.valor, depUbic]);
  const guardarUbic = async (skus, cambio) => {
    setGuardando("Guardando ubicación…");
    const msg = await ubic.guardar(skus, cambio, depUbic);
    setGuardando("");
    setAviso(msg || (skus.length > 1 ? `Listo: ubicación de ${skus.length} productos.` : ""));
    return !msg;
  };

  const rows = useMemo(() => rowsIn.map((row) => ({ ...row, tipo: tipoDe(config?.get(normSku(row.sku)), kits.has(normSku(row.sku))) })), [rowsIn, config, kits]);

  const lista = useMemo(() => filtrarMas(filtrarClasificar(rows, config || new Map(), estado, { soloUnidad: dep }), config || new Map(), filtros, ubicDe), [rows, config, estado, filtros, ubicDe, dep]);
  const sinZona = useMemo(() => (ubic.valor && filtros.zona !== "-" ? lista.filter((row) => !ubicDe(row.sku).zona).length : 0), [lista, ubicDe, ubic.valor, filtros.zona]);
  const paged = usePaged(lista, 50, `${estado}|${rows.length}|${JSON.stringify(filtros)}`);
  const total = rows.length;
  const hechos = useMemo(() => (config ? rows.filter((row) => clasificado(config.get(normSku(row.sku)), { soloUnidad: dep })).length : 0), [rows, config, dep]);

  async function guardar(cambios) {
    // cambios: [{ sku, fila }] — se aplica al instante y vuelve atrás si la base lo rechaza
    const antes = new Map(config);
    const nuevo = new Map(config);
    for (const { sku, fila } of cambios) nuevo.set(normSku(sku), fila);
    setConfig(nuevo);
    setGuardando(cambios.length > 1 ? `Guardando ${cambios.length}…` : "Guardando…");
    const { error: e } = await supabase.from("stock_sku_config").upsert(cambios.map(({ sku, fila }) => filaParaGuardar(sku, fila, who)), { onConflict: "sku" });
    setGuardando("");
    if (e) { setConfig(antes); setAviso(/tipo_check/i.test(e.message || "") ? "No se guardó: «No es producto» necesita un cambio en la base que todavía no se aplicó (lo aprueba Felipe)." : /row-level|permission|policy/i.test(e.message || "") ? "No se guardó: solo un administrador puede clasificar." : /caja_|paquete_|unidades_por_caja|es_tambor|es_maquina|es_repuesto|stock_minimo|demora_dias|subfamilia|oculto/.test(e.message || "") ? "No se guardó: falta crear en la base las columnas nuevas (lo aprueba Felipe)." : `No se guardó: ${e.message}`); return false; }
    setAviso(cambios.length > 1 ? `Listo: ${cambios.length} productos clasificados.` : "");
    if (cambios.some(({ fila }) => "tipo" in (fila || {}))) forgetNonProductMarks();
    return true;
  }
  const cambiar = (row, cambio) => {
    const sku = normSku(row.sku);
    const fila = aplicarCambio(config.get(sku) || {}, cambio, row.name || "");
    return guardar([{ sku, fila }]);
  };
  const aplicarMasivo = () => {
    const cambio = {};
    if (masivo.um) cambio.um = masivo.um;
    if (masivo.presentacion.trim()) cambio.presentacion = masivo.presentacion.trim();
    for (const k of ["es_tambor", "es_maquina", "es_repuesto", "conteo", "dosificado"]) if (masivo[k]) cambio[k] = masivo[k] === "si";
    for (const k of ["stock_minimo", "demora_dias"]) if (String(masivo[k]).trim()) cambio[k] = String(masivo[k]).trim();
    for (const k of CAMPOS_CAJA) if (String(masivo[k]).trim()) cambio[k] = String(masivo[k]).trim();
    const ubicCambio = {};
    if (masivo.prep) ubicCambio.prep = masivo.prep;
    if (masivo.zona.trim()) ubicCambio.zona = masivo.zona.trim();
    if (masivo.pasillo.trim()) ubicCambio.pasillo = masivo.pasillo.trim();
    if (Object.keys(ubicCambio).length && marcados.size) guardarUbic([...marcados], ubicCambio).then((ok) => { if (ok && !Object.keys(cambio).length) setMarcados(new Set()); });
    if (!Object.keys(cambio).length || !marcados.size) return;
    const porSku = new Map(rows.map((row) => [normSku(row.sku), row]));
    guardar([...marcados].map((sku) => ({ sku, fila: aplicarCambio(config.get(sku) || {}, cambio, porSku.get(sku)?.name || "") }))).then((ok) => { if (ok) setMarcados(new Set()); });
  };
  // 02/12 (Felipe): «Completar medidas del paquete (Zipnova)»: SOLO las medidas y el peso del PAQUETE de envío, para
  // todos los SKU del CSV (no solo los de 1 unidad), sin pisar lo ya cargado. No toca la caja de N ni nada más.
  const confirmar = useConfirm();
  const completarPaqueteAuto = async () => {
    const zip = await cargarZipnova();
    // Lo que la base no acepta (cm < 1 o > 300, peso ≤ 0 o > 2000) se saltea y se cuenta, sin frenar el resto
    const skus = rows.map((row) => normSku(row.sku)).filter((sku, i, all) => all.indexOf(sku) === i);
    let salteadas = 0; let conSalteadas = 0;
    const lista = skus.filter((sku) => { const r = revisarPaquete(config.get(sku) || {}, zip.get(sku)); if (r.salteados) { salteadas += r.salteados; conSalteadas += 1; } return Object.keys(r.cambio).length > 0; });
    const nota = salteadas ? ` Se saltean ${salteadas} ${salteadas === 1 ? "medida" : "medidas"} fuera de rango (en ${conSalteadas} ${conSalteadas === 1 ? "producto" : "productos"}): cm entre 1 y 300, peso hasta 2000 kg.` : "";
    if (!lista.length) { setAviso(`No hay medidas del paquete por completar solas (con los filtros de arriba).${nota}`); return; }
    const ok = await confirmar({ title: "Cargar medidas del paquete", message: `Se cargan alto, ancho, largo y peso del paquete de envío a ${lista.length} productos, solo donde están vacíos. No se pisa nada ya cargado ni se tocan las medidas de la caja.${nota}`, confirmLabel: "Completar" });
    if (!ok) return;
    for (let i = 0; i < lista.length; i += 200) {
      const tanda = lista.slice(i, i + 200).map((sku) => { const antes = config.get(sku) || {}; return { sku, fila: { ...antes, ...completarPaquete(antes, zip.get(sku)) } }; });
      if (!(await guardar(tanda))) return;
    }
    setAviso(`Listo: medidas del paquete en ${lista.length} productos.${nota}`);
  };
  const faltanMedidas = useMemo(() => (config ? rows.filter((row) => row.tipo !== "no_producto" && !paqueteCompleto(config.get(normSku(row.sku)) || {})).length : 0), [rows, config]);
  const marcar = (sku, on) => setMarcados((actual) => { const n = new Set(actual); if (on) n.add(sku); else n.delete(sku); return n; });
  const visibles = paged.rows.map((row) => normSku(row.sku));
  const todosMarcados = visibles.length > 0 && visibles.every((sku) => marcados.has(sku));

  if (!supabase?.from) return <OfflineNotice what="Clasificar" />;
  if (!config) return <p className="muted">Leyendo la clasificación…</p>;
  return (
    <div className="clasif">
      {vistaCompleta ? (
        <div className="segmented clasif-vista" role="group" aria-label="Vista">
          {[["deposito", "Depósito"], ["completa", "Completa (ventas y compras)"]].map(([id, label]) => <button key={id} type="button" aria-pressed={vista === id} className={vista === id ? "selected" : ""} onClick={() => setVista(id)}>{label}</button>)}
        </div>
      ) : null}
      <p className="muted small">{dep ? "Por producto: en qué unidad se cuenta, si se cuenta, si se dosifica, quién lo prepara y dónde está." : "Unidad de medida, cuánto trae cada una y dónde aparece. Lo que se carga acá lo ven: Tambores y máquinas → Gerencia y Expedición; Conteo y Dosificado → Expedición y Diego. Sin tildar = sin decidir (todo sigue como hoy)."}</p>
      {/* 03/12 (Diego): las zonas de cada depósito, editables (administradores y Jefe de depósito) */}
      <details className="clasif-zonas-dep">
        <summary>🗺️ Zonas del depósito <span className="muted small">({opcionesUbic.zonas.filter((z) => z.activa).map((z) => z.codigo).join(", ") || "sin zonas"})</span></summary>
        {zonasDep.config ? <ZonasDeposito zonas={zonasDep} ubic={ubic} puedeEditar quien={who} depInicial={depUbic} onDep={(d) => { setDepUbic(d); setFiltros((f) => ({ ...f, zona: "", pasillo: "" })); }} /> : <p className="muted small">Leyendo las zonas…</p>}
      </details>
      <div className="clasif-dep-ubic" role="group" aria-label="Zona y pasillo de qué depósito">
        <span className="small">Zona y pasillo de:</span>
        <div className="segmented">
          {DEPOSITOS_ZONAS.map(([id, nombre]) => <button key={id} type="button" aria-pressed={depUbic === id} className={depUbic === id ? "selected" : ""} onClick={() => { setDepUbic(id); setFiltros((f) => ({ ...f, zona: "", pasillo: "" })); setMasivo((m) => ({ ...m, zona: "", pasillo: "" })); }}>{nombre}</button>)}
        </div>
        {zonasDep.config && !opcionesUbic.zonas.some((z) => z.activa) ? <span className="muted small">Todavía sin zonas: cargalas arriba, en «Zonas del depósito».</span> : null}
      </div>
      {error ? <p className="form-notice">{error.includes("stock_sku_config") ? "Falta la tabla de clasificación en la base." : error}</p> : null}
      <div className="clasif-barra">
        <div className="segmented" role="group" aria-label="Qué mostrar">
          {[["sin", `Sin clasificar (${total - hechos})`], ["con", `Clasificados (${hechos})`], ...(dep ? [] : [["tambores", "Tambores y máquinas"], ["combos", "Combos / kits"]]), ["", `Todos (${total})`]].map(([id, label]) => (
            <button key={id || "todos"} type="button" aria-pressed={estado === id} className={estado === id ? "selected" : ""} onClick={() => { setEstado(id); setMarcados(new Set()); }}>{label}</button>
          ))}
        </div>
        {guardando ? <span className="muted small" role="status">{guardando}</span> : null}
        {/* 6/12 (Felipe): UN solo lugar para las medidas del paquete: este botón filtra los que faltan; en cada fila queda solo un indicador */}
        {dep ? null : <button type="button" className={`ghost${filtros.medidas === "faltan" ? " selected" : ""}`} aria-pressed={filtros.medidas === "faltan"} onClick={() => setFiltros({ ...filtros, medidas: filtros.medidas === "faltan" ? "" : "faltan" })} title="Alto, ancho, largo y peso del paquete de envío: muestra los productos a los que les faltan">📦 Medidas del paquete ({faltanMedidas === 0 ? "completas" : `faltan ${faltanMedidas}`})</button>}
        {!dep && filtros.medidas === "faltan" && faltanMedidas ? <button type="button" className="secondary" onClick={completarPaqueteAuto} title="Carga solas las medidas que ya tenemos de cada producto, solo donde están vacías">Completar las que se puedan solas</button> : null}
      </div>
      {dep ? null : <NoProductoPanel config={config} onAdd={(sku) => guardar([{ sku, fila: { ...(config.get(normSku(sku)) || {}), tipo: "no_producto" } }])} onRemove={(sku) => guardar([{ sku, fila: { ...(config.get(normSku(sku)) || {}), tipo: null } }])} />}
      {/* 02/12: «solo lo tildado» se prende cuando Diego termina de tildar (apagado, un tilde no esconde el resto) */}
      <div className="clasif-interruptores" role="group" aria-label="Usar solo lo tildado">
        {[["conteo", "Se cuenta"], ["dosificado", "Se dosifica"]].map(([campo, label]) => {
          const actual = config.get(SKU_INTERRUPTOR) || {};
          return (
            <label key={campo} className="clasif-interruptor">
              <input type="checkbox" checked={actual[campo] === true} onChange={(e) => guardar([{ sku: SKU_INTERRUPTOR, fila: { ...actual, [campo]: e.target.checked } }])} />
              {label}: mostrar solo lo tildado
            </label>
          );
        })}
        <span className="muted small">Apagado: lo destildado no aparece y el resto sigue igual. Prendelo cuando termines de tildar.</span>
      </div>
      <div className="clasif-filtros" role="group" aria-label="Filtrar">
        {dep ? null : <select value={filtros.tipo} onChange={(e) => setFiltros({ ...filtros, tipo: e.target.value })} aria-label="Tipo"><option value="">Tipo: todos</option><option value="producto">Producto</option><option value="combo">Combo / kit</option><option value="no_producto">No es producto</option></select>}
        <select value={filtros.prep} onChange={(e) => setFiltros({ ...filtros, prep: e.target.value })} aria-label="Preparador"><option value="">Preparador: todos</option><option value="-">Sin preparador</option>{preparadores.map((p) => <option key={p} value={p}>{p}</option>)}</select>
        <select value={filtros.zona} onChange={(e) => setFiltros({ ...filtros, zona: e.target.value, pasillo: "" })} aria-label="Zona"><option value="">Zona: todas</option><option value="-">Sin zona</option>{opcionesUbic.zonas.map((z) => <option key={z.codigo} value={z.codigo}>{z.nombre && z.nombre !== `Zona ${z.codigo}` ? `${z.codigo} · ${z.nombre}` : `Zona ${z.codigo}`}</option>)}</select>
        {filtros.zona && filtros.zona !== "-" ? <select value={filtros.pasillo} onChange={(e) => setFiltros({ ...filtros, pasillo: e.target.value })} aria-label="Pasillo"><option value="">Pasillo: todos</option>{(opcionesUbic.pasillos[filtros.zona] || []).map((p) => <option key={p} value={p}>Pasillo {p}</option>)}</select> : null}
        <select value={filtros.um} onChange={(e) => setFiltros({ ...filtros, um: e.target.value })} aria-label="Unidad"><option value="">Unidad: todas</option><option value="-">Sin unidad</option>{UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}</select>
        {[...(dep ? [] : [["es_tambor", "Tambor"], ["es_maquina", "Máquina"], ["es_repuesto", "Repuesto"]]), ["conteo", "Se cuenta"], ["dosificado", "Se dosifica"]].map(([k, t]) => (
          <select key={k} value={filtros[k]} onChange={(e) => setFiltros({ ...filtros, [k]: e.target.value })} aria-label={t}><option value="">{t}: todos</option><option value="si">{t}: sí</option><option value="no">{t}: no</option><option value="sin">{t}: sin decidir</option></select>
        ))}
        {Object.values(filtros).some(Boolean) ? <button type="button" className="ghost" onClick={() => setFiltros(FILTROS_VACIOS)}>Limpiar filtros</button> : null}
      </div>
      <ClasifPlanilla deposito={dep} lista={lista} rows={rows} config={config} ubicDe={ubicDe} depNombre={depUbic === "mdq" ? "Mar del Plata" : "Villa Domínico"} onGuardar={async (cambios) => {
        const porSku = new Map(rows.map((row) => [normSku(row.sku), row]));
        const conFila = cambios.filter((c) => Object.keys(c.cambio).length);
        for (let i = 0; i < conFila.length; i += 200) {
          const tanda = conFila.slice(i, i + 200).map((c) => ({ sku: c.sku, fila: aplicarCambio(config.get(c.sku) || {}, c.cambio, porSku.get(c.sku)?.name || "") }));
          if (!(await guardar(tanda))) return false;
        }
        for (const g of gruposUbicacion(cambios)) if (!(await guardarUbic(g.skus, g.cambio))) return false;
        setAviso(`Listo: planilla guardada (${cambios.length} ${cambios.length === 1 ? "producto" : "productos"}).`);
        return true;
      }} />
      {sinZona ? <p className="small clasif-sin-zona">⚠️ {sinZona} {sinZona === 1 ? "producto" : "productos"} de esta lista sin zona. <button type="button" className="ghost" onClick={() => setFiltros({ ...filtros, zona: "-", pasillo: "" })}>Ver cuáles</button></p> : null}
      {aviso ? <p className="form-notice small" role="status">{aviso}</p> : null}
      {ubic.valor && ubic.sinPermiso ? <p className="muted small">Preparador, zona y pasillo los cambia un administrador de Logística (Felipe, Diego, Juan o David).</p> : null}
      {marcados.size ? (
        <div className="clasif-masivo" role="group" aria-label="Aplicar a los marcados">
          <strong>{marcados.size} marcados:</strong>
          <select value={masivo.um} onChange={(e) => setMasivo({ ...masivo, um: e.target.value, presentacion: "" })} aria-label="Unidad para los marcados"><option value="">Unidad…</option>{UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}</select>
          {dep ? null : <><input list="clasif-pres-masivo" value={masivo.presentacion} onChange={(e) => setMasivo({ ...masivo, presentacion: e.target.value })} placeholder="Presentación" aria-label="Presentación para los marcados" />
          <datalist id="clasif-pres-masivo">{opcionesPresentacion(masivo.um, config).map((p) => <option key={p} value={p} />)}</datalist></>}
          {[...(dep ? [] : [["es_tambor", "Tambores"], ["es_maquina", "Máquinas"], ["es_repuesto", "Repuestos"]]), ["conteo", "Se cuenta"], ["dosificado", "Se dosifica"]].map(([k, label]) => (
            <select key={k} value={masivo[k]} onChange={(e) => setMasivo({ ...masivo, [k]: e.target.value })} aria-label={label}><option value="">{label}: igual</option><option value="si">{label}: sí</option><option value="no">{label}: no</option></select>
          ))}
          {dep ? null : <><input type="number" inputMode="decimal" min={0} value={masivo.stock_minimo} onChange={(e) => setMasivo({ ...masivo, stock_minimo: e.target.value })} placeholder="Mínimo" aria-label="Stock mínimo para los marcados" className="clasif-ubic-inp" />
          <input type="number" inputMode="numeric" min={0} value={masivo.demora_dias} onChange={(e) => setMasivo({ ...masivo, demora_dias: e.target.value })} placeholder="Demora (días)" aria-label="Demora de entrega para los marcados" className="clasif-ubic-inp" />
          <span className="clasif-caja-masivo" title="Medidas de la caja para el Depósito 3D (todas las de una marca suelen ser iguales)">
            Caja (cm):
            {[["caja_alto_cm", "alto"], ["caja_ancho_cm", "ancho"], ["caja_largo_cm", "prof."], ["unidades_por_caja", "u./caja"]].map(([k, t]) => <input key={k} type="number" inputMode="decimal" min={1} value={masivo[k]} onChange={(e) => setMasivo({ ...masivo, [k]: e.target.value })} placeholder={t} aria-label={`${t} para los marcados`} className="clasif-ubic-inp" />)}
          </span></>}
          {ubic.puedeEditar ? <>
            <select value={masivo.prep} onChange={(e) => setMasivo({ ...masivo, prep: e.target.value })} aria-label="Preparador para los marcados"><option value="">Preparador…</option>{preparadores.map((p) => <option key={p} value={p}>{p}</option>)}</select>
            <ZonaSelect zonas={opcionesUbic.zonas} value={masivo.zona} onChange={(zona) => setMasivo({ ...masivo, zona, pasillo: "" })} vacio="Zona…" label="Zona para los marcados" />
            <select value={masivo.pasillo} onChange={(e) => setMasivo({ ...masivo, pasillo: e.target.value })} aria-label="Pasillo para los marcados" disabled={!masivo.zona}><option value="">Pasillo…</option>{(opcionesUbic.pasillos[masivo.zona] || []).map((p) => <option key={p} value={p}>{p}</option>)}</select>
          </> : null}
          <button type="button" className="primary" onClick={aplicarMasivo}>Aplicar</button>
          {onOcultar ? <button type="button" className="secondary" onClick={async () => { if (await onOcultar([...marcados])) setMarcados(new Set()); }}><EyeOff size={15} aria-hidden="true" /> Ocultar los {marcados.size}</button> : null}
          <button type="button" className="ghost" onClick={() => setMarcados(new Set())}>Desmarcar</button>
        </div>
      ) : null}
      {!lista.length ? <p className="muted">{estado === "sin" ? "✅ Todo lo de este filtro ya está clasificado." : "No hay productos con ese filtro."}</p> : (
        <div className="clasif-scroll">
          <table className={`clasif-tabla${dep ? "" : " clasif-completa"}`}>
            <thead>
              <tr>
                <th scope="col"><input type="checkbox" checked={todosMarcados} aria-label="Marcar todos los de esta página" onChange={(e) => setMarcados((actual) => { const n = new Set(actual); for (const sku of visibles) { if (e.target.checked) n.add(sku); else n.delete(sku); } return n; })} /></th>
{dep ? <>
                <th scope="col">Producto</th>
                <th scope="col">Unidad</th>
                <th scope="col">Se cuenta</th>
                <th scope="col">Se dosifica</th>
                <th scope="col" title="Quién prepara este producto (el mismo que ve Etiquetas). Vacío = el de su familia.">Preparador</th>
                <th scope="col">Zona <small className="muted">({depUbic === "mdq" ? "Mar del Plata" : "Villa Domínico"})</small></th>
                <th scope="col">Pasillo</th>
                </> : <>
                <th scope="col">Producto</th>
                <th scope="col">Familia</th>
                <th scope="col" title="Vacío = la del catálogo">Subfamilia</th>
                <th scope="col">Tipo</th>
                <th scope="col" title="Unidad de medida">Unidad</th>
                <th scope="col" title="Presentación">Present.</th>
                <th scope="col" title="Quién prepara este producto (el mismo que ve Etiquetas → Qué falta preparar). Vacío = el de su familia.">Preparador</th>
                <th scope="col" title="La misma ubicación que Etiquetas (Qué falta preparar) y el Depósito 3D. Vacío = la de su familia.">Zona <small className="muted">({depUbic === "mdq" ? "Mar del Plata" : "Villa Domínico"})</small></th>
                <th scope="col" title="Pasillo dentro de la zona. Vacío = el de su familia.">Pasillo</th>
                <th scope="col" title="Tambores (Gerencia ve su stock)">Tamb.</th>
                <th scope="col" title="Máquinas (sin tildar ninguna: la familia PURMAC)">Máq.</th>
                <th scope="col" title="Repuestos de máquinas (se ven junto a las máquinas en Tambores y máquinas)">Rep.</th>
                <th scope="col" title="Stock mínimo: si queda por debajo, avisa a Gerencia, administradores y Diego">Mín.</th>
                <th scope="col" title="Demora de entrega en días (para Compras, a futuro)">Demora</th>
                <th scope="col" title="Se cuenta en Conteo">Cont.</th>
                <th scope="col" title="Se dosifica">Dosif.</th>
                </>}
              </tr>
            </thead>
            <tbody>
              {paged.rows.map((row) => {
                const sku = normSku(row.sku);
                const fila = config.get(sku) || {};
                const sugerida = !fila.um ? sugerirUnidad(row.name, row.sku) : "";
                const opciones = opcionesPresentacion(fila.um, config);
                const escrito = borradores[sku] ?? fila.presentacion ?? "";
                const kit = kits.get(sku);
                const partes = row.tipo === "combo" ? desglose(kit) : [];
                return (
                  <Fragment key={sku}>
                  <tr className={clasificado(fila, { soloUnidad: dep }) ? "ok" : ""}>
                    <td><input type="checkbox" checked={marcados.has(sku)} aria-label={`Marcar ${sku}`} onChange={(e) => marcar(sku, e.target.checked)} /></td>
                    <td className="clasif-prod"><strong>{row.sku}</strong><span>{row.name && row.name !== row.sku ? row.name : ""}</span>{onOcultar ? <button type="button" className="icon-button stock-ocultar" title="Ocultar (no lo usamos)" aria-label={`Ocultar ${row.sku}`} onClick={() => onOcultar([sku])}><EyeOff size={15} aria-hidden="true" /></button> : null}</td>
                    {dep ? <>
                    <td>
                      <select value={fila.um || ""} onChange={(e) => cambiar(row, { um: e.target.value })} aria-label={`Unidad de ${sku}`}>
                        <option value="">—</option>
                        {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
                      </select>
                      {sugerida ? <button type="button" className="clasif-sug" onClick={() => cambiar(row, { um: sugerida })} title="Sugerida por el nombre">¿{sugerida}?</button> : null}
                    </td>
                    <td><Tilde value={fila.conteo ?? null} label={`Se cuenta: ${sku}`} onChange={(v) => cambiar(row, { conteo: v })} /></td>
                    <td><Tilde value={fila.dosificado ?? null} label={`Se dosifica: ${sku}`} onChange={(v) => cambiar(row, { dosificado: v })} /></td>
                    <UbicacionSku sku={sku} u={ubicDe(sku)} puede={ubic.puedeEditar} cargando={!ubic.valor || ubic.verificando} opciones={opcionesUbic} borrador={ubicBorrador[sku]} setBorrador={(v) => setUbicBorrador((b) => ({ ...b, [sku]: v }))} guardar={(cambio) => guardarUbic([sku], cambio)} preparadores={preparadores} />
                    </> : <>
                    <td className="clasif-fam">
                      <select value={fila.familia || ""} onChange={(e) => cambiar(row, { familia: e.target.value })} aria-label={`Familia de ${sku}`}>
                        <option value="">{row.familyCatalogo || row.family ? `${row.familyCatalogo || row.family} (catálogo)` : "—"}</option>
                        {familias.map((f) => <option key={f} value={f}>{f}</option>)}
                      </select>
                    </td>
                    <SubfamiliaCampo sku={sku} valor={fila.subfamilia || ""} catalogo={row.subfamilyCatalogo ?? row.subfamily ?? ""} opciones={subfamilias(fila.familia || row.familyCatalogo || row.family)} guardar={(v) => cambiar(row, { subfamilia: v })} />
                    <td>
                      <select value={fila.tipo || ""} onChange={(e) => cambiar(row, { tipo: e.target.value })} aria-label={`Tipo de ${sku}`}>
                        <option value="">{row.tipo === "combo" ? "Combo / kit (Dosificado)" : "Producto"}</option>
                        {TIPOS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                      </select>
                      {row.tipo === "combo" ? <button type="button" className="clasif-sug" aria-expanded={abierto === sku} onClick={() => setAbierto(abierto === sku ? "" : sku)}>{abierto === sku ? "Ocultar desglose" : partes.length ? `Desglose (${partes.length})` : "Sin desglose"}</button> : null}
                    </td>
                    <td>
                      <select value={fila.um || ""} onChange={(e) => cambiar(row, { um: e.target.value })} aria-label={`Unidad de ${sku}`}>
                        <option value="">—</option>
                        {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
                      </select>
                      {sugerida ? <button type="button" className="clasif-sug" onClick={() => cambiar(row, { um: sugerida })} title="Sugerida por el nombre">¿{sugerida}?</button> : null}
                    </td>
                    <td className="clasif-pres">
                      <input
                        list={`clasif-pres-${sku}`}
                        value={escrito}
                        placeholder={fila.um ? "Elegí o escribí" : "Primero la unidad"}
                        aria-label={`Presentación de ${sku}`}
                        onChange={(e) => setBorradores({ ...borradores, [sku]: e.target.value })}
                        onBlur={() => { if (borradores[sku] != null && borradores[sku] !== (fila.presentacion || "")) cambiar(row, { presentacion: borradores[sku].trim() }); setBorradores(({ [sku]: _quitado, ...resto }) => resto); }}
                        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                      />
                      <datalist id={`clasif-pres-${sku}`}>{opciones.map((p) => <option key={p} value={p} />)}</datalist>
                      {/* Felipe: «si tocaste tambor, que aparezcan las opciones de los kg si no está clasificado» */}
                      <button type="button" className={`clasif-sug clasif-medidas-ind ${paqueteCompleto(fila) ? "ok" : "falta"}`} aria-expanded={cajaAbierta === sku} onClick={() => setCajaAbierta(cajaAbierta === sku ? "" : sku)} title="Medidas del paquete de envío y de la caja (Depósito 3D)">{paqueteCompleto(fila) ? "✓ medidas" : "falta medidas"}</button>
                      {fila.um && !fila.presentacion && !borradores[sku] ? (
                        <div className="clasif-chips">{opciones.slice(0, 6).map((p) => <button key={p} type="button" className="clasif-chip" onClick={() => cambiar(row, { presentacion: p })}>{p}</button>)}</div>
                      ) : null}
                    </td>
                    <UbicacionSku sku={sku} u={ubicDe(sku)} puede={ubic.puedeEditar} cargando={!ubic.valor || ubic.verificando} opciones={opcionesUbic} borrador={ubicBorrador[sku]} setBorrador={(v) => setUbicBorrador((b) => ({ ...b, [sku]: v }))} guardar={(cambio) => guardarUbic([sku], cambio)} preparadores={preparadores} />
                    <td><Tilde value={fila.es_tambor ?? (fila.tambor_maquina && fila.um === "Tambor" ? true : null)} label={`Tambor: ${sku}`} onChange={(v) => cambiar(row, { es_tambor: v })} /></td>
                    <td><Tilde value={fila.es_maquina ?? (fila.tambor_maquina && fila.um !== "Tambor" ? true : null)} label={`Máquina: ${sku}`} onChange={(v) => cambiar(row, { es_maquina: v })} /></td>
                    <td><Tilde value={fila.es_repuesto ?? null} label={`Repuesto: ${sku}`} onChange={(v) => cambiar(row, { es_repuesto: v })} /></td>
                    <td><NumeroCampo valor={fila.stock_minimo} etiqueta={`Stock mínimo de ${sku}`} guardar={(v) => cambiar(row, { stock_minimo: v })} /></td>
                    <td><NumeroCampo valor={fila.demora_dias} etiqueta={`Demora de entrega de ${sku}`} guardar={(v) => cambiar(row, { demora_dias: v })} /></td>
                    <td><Tilde value={fila.conteo ?? null} label={`Conteo: ${sku}`} onChange={(v) => cambiar(row, { conteo: v })} /></td>
                    <td><Tilde value={fila.dosificado ?? null} label={`Dosificado: ${sku}`} onChange={(v) => cambiar(row, { dosificado: v })} /></td>
                    </>}
                  </tr>
                  {!dep && cajaAbierta === sku ? (
                    <tr className="clasif-desglose"><td colSpan={17}>
                      <MedidasCaja fila={fila} guardar={(c) => cambiar(row, c)} ubicacion={ubicDe(sku)} />
                    </td></tr>
                  ) : null}
                  {!dep && abierto === sku ? (
                    <tr className="clasif-desglose"><td colSpan={17}>
                      {partes.length ? <span>Lleva: {partes.map((c, i) => <span key={i}>{i ? " · " : ""}{c.descripcion} <b>{c.cantidad.toLocaleString("es-AR", { maximumFractionDigits: 3 })} {c.unidad}</b></span>)}</span>
                        : <span className="muted">Todavía no tiene los componentes cargados: se cargan abajo, en «Agregar o editar productos y kits».</span>}
                    </td></tr>
                  ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pager paged={paged} label="productos" />
      {/* 02/12 (Felipe: «Productos y kits también dentro de Hoja»): el alta y edición de productos de Conteo y kits de Dosificado, acá abajo */}
      {editor && !dep ? <details className="clasif-editor"><summary>Agregar o editar productos y kits</summary>{editor}</details> : null}
    </div>
  );
}

// 02/12: zona y pasillo de un SKU, editables ahí mismo. 03/12 (Diego): se eligen de «Zonas del depósito» (desplegable,
// ya no texto libre). Vacío = vale la familia. Se guarda al elegir.
function ZonaSelect({ zonas, value, onChange, vacio, label }) {
  const actual = zonas.find((z) => z.codigo === value);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className="clasif-zona-sel" style={actual ? { borderLeftColor: actual.color } : undefined}>
      <option value="">{vacio}</option>
      {zonas.filter((z) => z.activa || z.codigo === value).map((z) => <option key={z.codigo} value={z.codigo}>{z.codigo}{z.nombre && z.nombre !== `Zona ${z.codigo}` ? ` · ${z.nombre}` : ""}{z.fuera ? " (fuera de la lista)" : !z.activa ? " (desactivada)" : ""}</option>)}
    </select>
  );
}

function UbicacionSku({ sku, u, puede, cargando, opciones, borrador, setBorrador, guardar, preparadores = [] }) {
  const valor = borrador ?? { zona: u.propia.zona, pasillo: u.propia.pasillo, prep: u.propia.prep || "" };
  const fam = [u.deFamilia.zona, u.deFamilia.pasillo].filter(Boolean).join("-");
  if (cargando) return <td className="clasif-ubic" colSpan={3}><span className="muted small">…</span></td>;
  // 6/12 (Felipe): Preparador, Zona y Pasillo son tres columnas, bien a la vista (antes Zona y Pasillo iban juntas)
  if (!puede) return (
    <>
      <td className="clasif-ubic">{u.prep || <span className="muted">—</span>}</td>
      <td className="clasif-ubic">{u.zona || <span className="muted">—</span>}{!u.propia.zona && fam ? <span className="muted small"> (familia)</span> : null}</td>
      <td className="clasif-ubic">{u.pasillo || <span className="muted">—</span>}</td>
    </>
  );
  const pasillos = opciones.pasillos[valor.zona || u.deFamilia.zona] || [];
  const elegir = (cambio) => {
    const nuevo = { ...valor, ...cambio };
    setBorrador(nuevo);
    guardar({ zona: nuevo.zona, pasillo: nuevo.pasillo, prep: nuevo.prep }).then(() => setBorrador(undefined));
  };
  const lista = listaPreparadores(valor.prep ? [valor.prep] : [], preparadores);
  return (
    <>
      <td className="clasif-ubic">
        <select value={valor.prep} onChange={(e) => elegir({ prep: e.target.value })} aria-label={`Preparador de ${sku}`} className="clasif-prep-sel">
          <option value="">{u.deFamilia.prep ? `${u.deFamilia.prep} (familia)` : "Preparador"}</option>
          {lista.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </td>
      <td className="clasif-ubic">
        <ZonaSelect zonas={opciones.zonas} value={valor.zona} onChange={(zona) => elegir({ zona, pasillo: (opciones.pasillos[zona] || []).includes(valor.pasillo) ? valor.pasillo : "" })} vacio={u.deFamilia.zona ? `${u.deFamilia.zona} (familia)` : "Zona"} label={`Zona de ${sku}`} />
      </td>
      <td className="clasif-ubic">
        <select value={valor.pasillo} onChange={(e) => elegir({ pasillo: e.target.value })} aria-label={`Pasillo de ${sku}`} className="clasif-pas-sel">
          <option value="">{u.deFamilia.pasillo && !valor.zona ? `${u.deFamilia.pasillo} (familia)` : "Pasillo"}</option>
          {[...new Set([...pasillos, ...(valor.pasillo ? [valor.pasillo] : [])])].map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </td>
    </>
  );
}

// 02/12: medidas de la caja de un SKU (para dibujar el stock real en el Depósito 3D). Se guarda al salir de cada campo.
// 02/12 (Felipe): dos bloques aparte: la caja de N (para el 3D) y el PAQUETE de envío (lo de Zipnova, con peso), y al
// lado dónde va el producto (zona y pasillo) para que quien completa sepa dónde está.
const CAMPOS_CAJA_UI = [["caja_alto_cm", "Alto (cm)"], ["caja_ancho_cm", "Ancho (cm)"], ["caja_largo_cm", "Profundidad (cm)"], ["unidades_por_caja", "Unidades por caja"]];
const CAMPOS_PAQUETE_UI = [["paquete_alto_cm", "Alto (cm)"], ["paquete_ancho_cm", "Ancho (cm)"], ["paquete_largo_cm", "Largo (cm)"], ["paquete_peso_kg", "Peso (kg)"]];
function MedidasCaja({ fila, guardar, ubicacion = null }) {
  const [v, setV] = useState(() => Object.fromEntries([...CAMPOS_CAJA_UI, ...CAMPOS_PAQUETE_UI].map(([k]) => [k, fila[k] ?? ""])));
  const campo = ([k, t]) => (
    <label key={k}>{t}<input type="number" inputMode="decimal" min={k === "paquete_peso_kg" ? 0 : 1} step={k === "paquete_peso_kg" ? 0.01 : 1} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })}
      onBlur={() => { if (String(v[k]) !== String(fila[k] ?? "")) guardar({ [k]: v[k] }); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>
  );
  const donde = ubicacion && (ubicacion.zona || ubicacion.pasillo) ? `Zona ${ubicacion.zona || "—"}${ubicacion.pasillo ? ` · pasillo ${ubicacion.pasillo}` : ""}` : "Sin zona ni pasillo";
  return (
    <div className="clasif-medidas">
      <p className="clasif-donde small"><b>Va en:</b> {donde}</p>
      <div className="clasif-caja">
        <span className="muted small"><b>Caja de N</b> (para el Depósito 3D): medidas de la caja y cuántas unidades trae. Si no las sabés, alcanza con la unidad (lata, balde, tambor…).</span>
        {CAMPOS_CAJA_UI.map(campo)}
      </div>
      <div className="clasif-caja">
        <span className="muted small"><b>Medidas del paquete</b> (el bulto de envío: alto, ancho, largo y peso).</span>
        {CAMPOS_PAQUETE_UI.map(campo)}
      </div>
    </div>
  );
}

// 6/12 (Felipe: «poder elegir SUBFAMILIA»): se elige de las del catálogo o se escribe una; vacío = la del catálogo.
function SubfamiliaCampo({ sku, valor, catalogo, opciones = [], guardar }) {
  const [v, setV] = useState(valor);
  useEffect(() => { setV(valor); }, [valor]);
  const lista = `clasif-sub-${sku}`;
  return (
    <td className="clasif-fam">
      <input list={lista} value={v} placeholder={catalogo ? `${catalogo} (catálogo)` : "—"} aria-label={`Subfamilia de ${sku}`} onChange={(e) => setV(e.target.value)}
        onBlur={() => { if (v.trim() !== valor) guardar(v.trim()); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
      <datalist id={lista}>{opciones.map((o) => <option key={o} value={o} />)}</datalist>
    </td>
  );
}

// 02/12: número editable (stock mínimo, demora): se guarda al salir del campo.
function NumeroCampo({ valor, etiqueta, guardar }) {
  const [v, setV] = useState(valor ?? "");
  useEffect(() => { setV(valor ?? ""); }, [valor]);
  return <input type="number" inputMode="decimal" min={0} className="clasif-ubic-inp" value={v} aria-label={etiqueta} onChange={(e) => setV(e.target.value)}
    onBlur={() => { if (String(v) !== String(valor ?? "")) guardar(v); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />;
}

// 03/12 (Felipe: «el ranking tiene AJUSTE, envíos, flete, mano de obra…»): UNA lista central de lo que no es producto.
// La fija (non-product.mjs) se ve; lo que marca un administrador se suma o se quita acá aunque el código no esté en la
// hoja de stock (FLETE, MO-…). Lo usan el ranking, la ganancia y Gerencia.
function NoProductoPanel({ config, onAdd, onRemove }) {
  const [codigo, setCodigo] = useState("");
  const lista = useMemo(() => nonProductList(config), [config]);
  const marcados = lista.filter((row) => row.origen === "marcado");
  const agregar = async (event) => {
    event.preventDefault();
    const sku = normSku(codigo);
    if (!sku) return;
    if (await onAdd(sku)) setCodigo("");
  };
  return (
    <details className="clasif-noprod">
      <summary>No es producto: {lista.length} códigos ({marcados.length} marcados acá)</summary>
      <p className="muted small">Envíos, fletes, mano de obra, servicios por m², ajustes e impuesto interno. No entran al ranking, ni a la ganancia por producto, ni a Gerencia como producto (los servicios sí suman en ventas; los ajustes y el impuesto interno no).</p>
      <form className="clasif-noprod-add" onSubmit={agregar}>
        <input value={codigo} onChange={(event) => setCodigo(event.target.value)} placeholder="Código (ej. FLETE-2)" aria-label="Código que no es producto" />
        <button type="submit" className="secondary" disabled={!codigo.trim()}>Marcar como «No es producto»</button>
      </form>
      <ul className="clasif-noprod-list">
        {lista.map((row) => (
          <li key={row.sku}>
            <code>{row.sku}</code>
            <span className="muted small">{NON_PRODUCT_LABEL[row.clase] || "Servicio o envío"}{row.origen === "fijo" ? " · lista fija" : ""}</span>
            {row.origen === "marcado" ? <button type="button" className="ghost small" onClick={() => onRemove(row.sku)} aria-label={`Quitar ${row.sku} de «No es producto»`}>Quitar</button> : <span />}
          </li>
        ))}
      </ul>
      <p className="muted small">Además se reconocen por el nombre: «mano de obra», «flete», «envío», «viáticos», «seña de trabajo», «aplicación … x m²» e «impuesto interno».</p>
    </details>
  );
}

// 10/12 (Diego): clasificar en masa con una planilla. Se baja con lo que se ve (filtros de arriba), se completa y se sube.
function ClasifPlanilla({ deposito = false, lista, rows, config, ubicDe, depNombre, onGuardar }) {
  const [revision, setRevision] = useState(null);
  const [estado, setEstado] = useState("");
  const bajar = async () => {
    setEstado("Armando la planilla…");
    try {
      const ExcelJS = (await import("exceljs")).default;
      const buf = await excelPlanilla(filasPlanilla(lista, config, ubicDe, { deposito }), ExcelJS, { deposito });
      const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url; a.download = `clasificar-${new Date().toISOString().slice(0, 10)}.xlsx`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setEstado("");
    } catch (e) { setEstado(`No se pudo armar la planilla: ${e?.message || e}`); }
  };
  const subir = async (file) => {
    if (!file) return;
    setEstado("Leyendo la planilla…");
    try {
      const matriz = /\.csv$|\.txt$/i.test(file.name) ? leerCsv(await file.text()) : await leerExcel(await file.arrayBuffer(), (await import("exceljs")).default);
      setRevision(compararPlanilla(matriz, rows, config, ubicDe));
      setEstado("");
    } catch (e) { setEstado(`No se pudo leer el archivo (subí el Excel que bajó la app, o un .csv): ${e?.message || e}`); }
  };
  const guardarTodo = async () => {
    setEstado("Guardando…");
    const ok = await onGuardar(revision.cambios);
    setEstado(ok ? "" : "No se guardó todo: mirá el aviso de arriba.");
    if (ok) setRevision(null);
  };
  return (
    <details className="clasif-planilla">
      <summary>📄 Clasificar con planilla <span className="muted small">(bajar, completar en Excel y subir)</span></summary>
      <p className="small muted">Baja los {lista.length} productos que se ven ahora (usá los filtros de arriba para achicar la lista) con lo que ya tienen cargado. Completalo en Excel: una celda vacía no borra nada. Preparador, zona y pasillo son de <b>{depNombre}</b>. Al subirla, la app muestra qué cambia antes de guardar.</p>
      <div className="clasif-planilla-botones">
        <button type="button" className="secondary" onClick={bajar} disabled={!lista.length}>Bajar planilla ({lista.length})</button>
        <label className="secondary clasif-planilla-subir">Subir planilla<input type="file" accept=".xlsx,.csv,.txt" onChange={(e) => { subir(e.target.files?.[0]); e.target.value = ""; }} /></label>
        {estado ? <span className="small muted" role="status">{estado}</span> : null}
      </div>
      {revision ? (
        <div className="clasif-planilla-revision" role="region" aria-label="Qué cambia con la planilla">
          <p className="small"><b>{revision.cambios.length} {revision.cambios.length === 1 ? "producto cambia" : "productos cambian"}</b> · {revision.sinCambios} sin cambios{revision.noEstan.length ? ` · ${revision.noEstan.length} SKU que no están en la lista (no se tocan)` : ""}{revision.errores.length ? ` · ${revision.errores.length} con algo para corregir` : ""}</p>
          {revision.errores.length ? <ul className="small clasif-planilla-errores">{revision.errores.slice(0, 30).map((e, i) => <li key={i}>Fila {e.fila}{e.sku ? ` (${e.sku})` : ""}: {e.motivo}</li>)}{revision.errores.length > 30 ? <li>… y {revision.errores.length - 30} más</li> : null}</ul> : null}
          {revision.cambios.length ? <ul className="small clasif-planilla-cambios">{revision.cambios.slice(0, 200).map((c) => <li key={c.sku}><b>{c.sku}</b> {c.nombre ? <span className="muted">{c.nombre}</span> : null}<br />{c.detalle.join(" · ")}</li>)}{revision.cambios.length > 200 ? <li>… y {revision.cambios.length - 200} más</li> : null}</ul> : null}
          <div className="clasif-planilla-botones">
            {revision.cambios.length ? <button type="button" className="primary" onClick={guardarTodo}>Guardar {revision.cambios.length} {revision.cambios.length === 1 ? "cambio" : "cambios"}</button> : null}
            <button type="button" className="ghost" onClick={() => setRevision(null)}>Cancelar</button>
          </div>
        </div>
      ) : null}
    </details>
  );
}
