import { Pager, serverPaged, usePaged } from "./Pager.jsx";
import { useEffect, useMemo, useState } from "react";
import { CAJAS_SUGERIDAS, CONCEPTOS, CONCEPTOS_MANUALES, CONCEPTOS_SALIDA, TIPOS_CAJA, agruparCajasPorMoneda, aperturaDeCaja, conceptoNombre, arToday, arqueo, borrable, resumenSalidas, totalesPorMoneda } from "./cobros-logic.mjs";
import {
  abrirCaja, borrarMovimiento, catalogosCobros, cerrarCaja, datosCierre, guardarCaja, listarCajas, movimientosDeCaja, pasarEntreCajas, reabrirCaja, registrarMovimiento, salidasDelMes,
} from "./cobros-data.mjs";
import { Aviso, SinBase, bajarCsv, dia, plata, useCobros, useLoad } from "./CobrosParts.jsx";
import { BilletesGuardados, ContarBilletes } from "./CashCount.jsx";
import { billetesParaGuardar, coincideConContado, contarBilletes, puedeContarBilletes, totalComoTexto } from "./cash-count.mjs";
import CobrosPagosProveedor from "./CobrosPagosProveedor.jsx";
import { adminFetch } from "./admin-api.mjs";
import { esCajaMostrador } from "./cierre-mostrador.mjs";
import { GRUPOS_CAJA, cajaInicial, grupoNombre, ordenarConPredeterminada } from "./cajas-acceso.mjs";

// Cobros → Cajas, Salidas de caja y Cierre de caja (03/12), como /cajas de PoliRecibos: cajas en pesos, dólares, bancos y
// billeteras con su saldo (saldo inicial + movimientos, lo calcula la base), movimientos a mano, pases entre cajas (con TC si
// cambian de moneda), salidas del mes por concepto y el arqueo diario (lo contado contra el sistema, con ajuste opcional).
// Preparado para las cajas de mostrador de Villa Domínico y Mar del Plata: se crean con saldo 0 y la persona carga el real.

const VACIA = { nombre: "", tipo: "caja", moneda: "ARS", unidad_id: "", cuenta_bancaria_id: "", responsable: "", saldo_inicial: "", saldo_inicial_fecha: "", notas: "", activa: true, grupo: "" };
// 06/12: con «soloCajas» la persona tiene cajas asignadas sin Cobros completo (src/cajas-acceso.mjs): ve solo sus cajas,
// carga y cierra las que puede mover, y no crea, edita, borra ni reabre (eso queda para administración).

function FormCaja({ db, cat, inicial, id, onDone, onCancel }) {
  const [f, setF] = useState(inicial);
  const [aviso, setAviso] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const guardar = async () => {
    try { const r = await guardarCaja(db, f, id); if (!r.ok) setAviso({ texto: r.aviso, error: true }); else onDone(id ? "Cambios guardados." : "Caja creada."); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  return (
    <div className="recibos-editor">
      <div className="recibos-campos">
        <label>Nombre<input value={f.nombre} onChange={set("nombre")} /></label>
        {!id && <label>Tipo<select value={f.tipo} onChange={set("tipo")}>{TIPOS_CAJA.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>}
        {!id && <label>Moneda<select value={f.moneda} onChange={set("moneda")}><option value="ARS">Pesos</option><option value="USD">Dólares</option></select></label>}
        <label>Empresa<select value={f.unidad_id || ""} onChange={set("unidad_id")}><option value="">Sin empresa</option>{cat.unidades.map((u) => <option key={u.id} value={u.id}>{u.codigo}</option>)}</select></label>
        {!id && f.tipo === "banco" && <label>Cuenta del banco<select value={f.cuenta_bancaria_id || ""} onChange={set("cuenta_bancaria_id")}><option value="">Sin vincular</option>{cat.cuentas.filter((c) => !f.unidad_id || c.unidad_id === f.unidad_id).map((c) => <option key={c.id} value={c.id}>{c.banco} {c.moneda}{c.alias ? ` · ${c.alias}` : ""}</option>)}</select></label>}
        <label>Grupo<select value={f.grupo || ""} onChange={set("grupo")}><option value="">Según el tipo</option>{GRUPOS_CAJA.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label>Responsable<input value={f.responsable || ""} onChange={set("responsable")} placeholder="Quién la maneja" /></label>
        <label>Saldo inicial<input inputMode="decimal" value={f.saldo_inicial ?? ""} onChange={set("saldo_inicial")} placeholder="Lo que tiene hoy" /></label>
        {!id && <label>Desde el día<input type="date" value={f.saldo_inicial_fecha || ""} onChange={set("saldo_inicial_fecha")} /></label>}
        <label className="recibos-ancho">Notas<input value={f.notas || ""} onChange={set("notas")} /></label>
        {id && <label className="cobros-inline"><input type="checkbox" checked={f.activa !== false} onChange={set("activa")} /> Activa</label>}
      </div>
      <div className="recibos-botones"><button type="button" className="primary" onClick={guardar}>Guardar</button><button type="button" className="secondary" onClick={onCancel}>Cancelar</button></div>
      <Aviso aviso={aviso} />
    </div>
  );
}

function Movimiento({ db, caja, user, onDone }) {
  const [f, setF] = useState({ sentido: "sale", concepto: "gasto", fecha: arToday(), importe: "", contraparte: "", descripcion: "" });
  const [aviso, setAviso] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const ok = async () => {
    try { const r = await registrarMovimiento(db, { cajaId: caja.id, ...f }, user); if (!r.ok) setAviso({ texto: r.aviso, error: true }); else { setF((x) => ({ ...x, importe: "", contraparte: "", descripcion: "" })); onDone("Movimiento registrado."); } } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  return (
    <div className="recibos-editor">
      <div className="recibos-campos">
        <label>Entra o sale<select value={f.sentido} onChange={set("sentido")}><option value="sale">Sale plata</option><option value="entra">Entra plata</option></select></label>
        <label>Concepto<select value={f.concepto} onChange={set("concepto")}>{CONCEPTOS_MANUALES.map((k) => <option key={k} value={k}>{CONCEPTOS[k]}</option>)}</select></label>
        <label>Fecha<input type="date" value={f.fecha} onChange={set("fecha")} /></label>
        <label>Importe ({caja.moneda === "USD" ? "USD" : "$"})<input inputMode="decimal" value={f.importe} onChange={set("importe")} /></label>
        <label>A quién / de quién<input value={f.contraparte} onChange={set("contraparte")} /></label>
        <label className="recibos-ancho">Detalle<input value={f.descripcion} onChange={set("descripcion")} /></label>
      </div>
      <div className="recibos-botones"><button type="button" className="primary" onClick={ok}>Registrar</button></div>
      <Aviso aviso={aviso} />
    </div>
  );
}

function Pase({ db, cajas, user, onDone }) {
  const [f, setF] = useState({ origen: "", destino: "", fecha: arToday(), importe: "", tc: "", importeDestino: "", descripcion: "" });
  const [aviso, setAviso] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const o = cajas.find((c) => c.id === f.origen); const d = cajas.find((c) => c.id === f.destino);
  const ok = async () => {
    try { const r = await pasarEntreCajas(db, { ...f, origen: o, destino: d }, user); if (!r.ok) setAviso({ texto: r.aviso, error: true }); else onDone(`Movimiento interno registrado: ${o.nombre} → ${d.nombre}.`); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  return (
    <div className="recibos-editor">
      <div className="recibos-campos">
        <label>De<select value={f.origen} onChange={set("origen")}><option value="">Elegí la caja</option>{cajas.map((c) => <option key={c.id} value={c.id}>{c.nombre} ({c.moneda})</option>)}</select></label>
        <label>A<select value={f.destino} onChange={set("destino")}><option value="">Elegí la caja</option>{cajas.map((c) => <option key={c.id} value={c.id}>{c.nombre} ({c.moneda})</option>)}</select></label>
        <label>Fecha<input type="date" value={f.fecha} onChange={set("fecha")} /></label>
        <label>Importe que sale<input inputMode="decimal" value={f.importe} onChange={set("importe")} /></label>
        {o && d && o.moneda !== d.moneda && <><label>Tipo de cambio<input inputMode="decimal" value={f.tc} onChange={set("tc")} /></label><label>Entra (opcional)<input inputMode="decimal" value={f.importeDestino} onChange={set("importeDestino")} /></label></>}
        <label className="recibos-ancho">Detalle<input value={f.descripcion} onChange={set("descripcion")} placeholder="Ej. caja → Diego para compras" /></label>
        <p className="recibos-ancho small muted">Plata que pasa de una caja nuestra a otra (por ejemplo, del mostrador al banco). No es un gasto ni un cobro.</p>
      </div>
      <div className="recibos-botones"><button type="button" className="primary" onClick={ok}>Registrar movimiento interno</button></div>
      <Aviso aviso={aviso} />
    </div>
  );
}

function Movimientos({ db, caja, onChange, puedeBorrar = true }) {
  const [page, setPage] = useState(1);
  const [aviso, setAviso] = useState(null);
  const lista = useLoad(() => movimientosDeCaja(db, caja.id, { page }), `${caja.id}|${page}|${caja.movimientos}`);
  const borrar = async (m) => {
    if (!window.confirm("¿Borrar este movimiento?")) return;
    try { const r = await borrarMovimiento(db, m); if (!r.ok) setAviso({ texto: r.aviso, error: true }); else { lista.reload(); onChange(); } } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  const total = lista.data?.total || 0;
  return (
    <div>
      <Aviso aviso={aviso} />
      {lista.loading && !lista.data ? <p className="muted">Cargando…</p> : !(lista.data?.movimientos || []).length ? <p className="muted small">Sin movimientos todavía.</p> : (
        <div className="table-scroll"><table className="billing-table">
          <thead><tr><th scope="col">Fecha</th><th scope="col">Concepto</th><th scope="col">Detalle</th><th scope="col" className="num">Importe</th><th scope="col"><span className="visually-hidden">Acciones</span></th></tr></thead>
          <tbody>{lista.data.movimientos.map((m) => (
            <tr key={m.id}>
              <td data-label="Fecha">{dia(m.fecha)}</td>
              <td data-label="Concepto" className="small">{conceptoNombre(m.concepto)}</td>
              <td data-label="Detalle" className="small">{[m.contraparte, m.descripcion, m.referencia].filter(Boolean).join(" · ") || "—"}</td>
              <td data-label="Importe" className={`num${Number(m.importe) < 0 ? " recibos-error" : ""}`}>{plata(m.importe, caja.moneda)}</td>
              <td data-label="">{puedeBorrar && !borrable(m) && <button type="button" className="danger-link small" onClick={() => borrar(m)}>Borrar</button>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <Pager paged={serverPaged(page, total, 25, setPage)} label="movimientos" />
    </div>
  );
}

export function CobrosCajas({ client, soloCajas = false }) {
  const { db, user } = useCobros(client);
  const lista = useLoad(() => listarCajas(db), "cajas", !!db);
  const cat = useLoad(() => catalogosCobros(db), "cat", !!db && !soloCajas);
  const [modo, setModo] = useState({ tipo: "", id: "" });
  const [aviso, setAviso] = useState(null);
  // 06/12: arranca con la caja predeterminada abierta (sus movimientos), una sola vez.
  const [arranco, setArranco] = useState(false);
  useEffect(() => {
    if (arranco || !lista.data) return;
    setArranco(true);
    const id = cajaInicial(lista.data);
    if (id) setModo({ tipo: "mov", id });
  }, [lista.data, arranco]);
  if (!db) return <SinBase />;
  const cajas = ordenarConPredeterminada(lista.data || []);
  const movibles = cajas.filter((c) => c.activa !== false && c.puede_mover !== false);
  const catalogo = cat.data || { unidades: [], cuentas: [] };
  const listo = (texto) => { setModo({ tipo: "", id: "" }); setAviso({ texto }); lista.reload(); };
  const faltan = CAJAS_SUGERIDAS.filter((s) => !cajas.some((c) => c.nombre.toLowerCase().includes(s.nombre.split(" ").pop().toLowerCase().slice(0, 6))));
  const totArs = cajas.filter((c) => c.activa !== false && c.moneda === "ARS").reduce((s, c) => s + c.saldo, 0);
  const totUsd = cajas.filter((c) => c.activa !== false && c.moneda === "USD").reduce((s, c) => s + c.saldo, 0);
  return (
    <div className="recibos-bandeja">
      <div className="recibos-botones">
        {!soloCajas && <button type="button" className="primary" onClick={() => setModo({ tipo: "nueva", id: "", inicial: VACIA })}>Nueva caja</button>}
        {movibles.length > 1 && <button type="button" className="secondary" onClick={() => setModo({ tipo: "pase", id: "" })}>Movimientos internos</button>}
        {!soloCajas && faltan.map((s) => <button key={s.nombre} type="button" className="secondary" onClick={() => setModo({ tipo: "nueva", id: "", inicial: { ...VACIA, ...s } })}>+ {s.nombre}</button>)}
      </div>
      <Aviso aviso={aviso} />
      {modo.tipo === "nueva" && <FormCaja db={db} cat={catalogo} inicial={modo.inicial} onDone={listo} onCancel={() => setModo({ tipo: "", id: "" })} />}
      {modo.tipo === "pase" && <Pase db={db} cajas={movibles} user={user} onDone={listo} />}
      {lista.loading && !lista.data ? <p className="muted">Cargando…</p>
        : lista.error ? <p className="recibos-error">No se pudo leer: {lista.error}</p>
          : cajas.length === 0 && soloCajas ? <p className="muted">No tenés cajas asignadas. Pedíselas a un administrador (Equipo y cuentas → Qué ve → Cajas).</p>
          : cajas.length === 0 ? <p className="muted">Todavía no hay cajas. Creá las de efectivo (mostrador de Villa Domínico y Mar del Plata), las de dólares y una por cada banco con su saldo de hoy.</p>
            : <>
              <div className="metric-grid">
                <article className="metric-card"><span>En pesos</span><strong>{plata(totArs, "ARS")}</strong><small>suma de tus cajas activas</small></article>
                {(totUsd !== 0 || cajas.some((c) => c.activa !== false && c.moneda === "USD")) && <article className="metric-card"><span>En dólares</span><strong>{plata(totUsd, "USD")}</strong><small>suma de tus cajas activas (aparte de los pesos)</small></article>}
              </div>
              <div className="recibos-pagos">
                {agruparCajasPorMoneda(cajas).map((g) => {
                  const tarjeta = (c, etiqueta = "") => {
                    const open = modo.id === c.id;
                    return (
                    <article key={c.id} className={`recibos-pago${open ? " is-open" : ""}${c.activa === false ? " is-inactiva" : ""}`}>
                      <header className="recibos-pago-head">
                        <div><strong>{etiqueta || c.nombre}</strong>{c.predeterminada && <span className="pill ok small"> Tu caja</span>}<span className="muted small"> · {TIPOS_CAJA.find(([k]) => k === c.tipo)?.[1] || c.tipo}{grupoNombre(c) ? ` · ${grupoNombre(c)}` : ""}{c.responsable ? ` · ${c.responsable}` : ""}{c.activa === false ? " · inactiva" : ""}{c.puede_mover === false ? " · solo ver" : ""}</span></div>
                        <span className={`recibos-saldo${c.saldo < 0 ? " is-negative" : ""}`}>{plata(c.saldo, c.moneda)}</span>
                      </header>
                      <p className="muted small">{c.movimientos} movimientos{c.ultimo_movimiento ? ` · último ${dia(c.ultimo_movimiento)}` : ""}</p>
                      <div className="recibos-botones">
                        <button type="button" className="secondary" onClick={() => setModo(open && modo.tipo === "mov" ? { tipo: "", id: "" } : { tipo: "mov", id: c.id })}>{open && modo.tipo === "mov" ? "Cerrar" : "Movimientos"}</button>
                        {!soloCajas && <button type="button" className="secondary" onClick={() => setModo(open && modo.tipo === "editar" ? { tipo: "", id: "" } : { tipo: "editar", id: c.id })}>Editar</button>}
                      </div>
                      {open && modo.tipo === "editar" && <FormCaja db={db} cat={catalogo} id={c.id} inicial={{ ...VACIA, ...c, grupo: c.grupo || "", saldo_inicial: String(c.saldo_inicial).replace(".", ",") }} onDone={listo} onCancel={() => setModo({ tipo: "", id: "" })} />}
                      {open && modo.tipo === "mov" && <>{c.puede_mover !== false && <Movimiento db={db} caja={c} user={user} onDone={(t) => { setAviso({ texto: t }); lista.reload(); }} />}<Movimientos db={db} caja={c} onChange={lista.reload} puedeBorrar={!soloCajas && c.puede_mover !== false} /></>}
                    </article>
                    );
                  };
                  // 11/12 (Felipe): las cajas de efectivo van en una tarjeta con sus dos monedas. Si falta la de dólares,
                  // administración la puede sumar (queda como otra caja en la base, con la misma empresa y grupo).
                  const efectivo = g.cajas[0].tipo === "caja";
                  if (!efectivo) return tarjeta(g.cajas[0]);
                  const sinDolares = !soloCajas && g.cajas.length === 1 && g.cajas[0].moneda !== "USD" && g.cajas[0].activa !== false && (g.cajas[0].grupo === "mostrador" || /mostrador|mdp/i.test(g.cajas[0].nombre));
                  return (
                    <section key={g.key} className="cobros-caja-grupo" aria-label={g.nombre}>
                      <h4>{g.nombre}</h4>
                      <div className="cobros-caja-monedas">{g.cajas.map((c) => tarjeta(c, c.moneda === "USD" ? "Dólares" : "Pesos"))}</div>
                      {sinDolares && <div className="recibos-botones"><button type="button" className="secondary" onClick={() => { setModo({ tipo: "nueva", id: "", inicial: { ...VACIA, nombre: `${g.nombre} (dólares)`, tipo: "caja", moneda: "USD", unidad_id: g.cajas[0].unidad_id || "", grupo: g.cajas[0].grupo || "", responsable: g.cajas[0].responsable || "" } }); try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch { /* sin scroll */ } }}>+ Sumar dólares a esta caja</button></div>}
                    </section>
                  );
                })}
              </div>
            </>}
    </div>
  );
}

export function CobrosSalidas({ client, soloCajas = false }) {
  const { db, user, client: base } = useCobros(client);
  const [mes, setMes] = useState(arToday().slice(0, 7));
  const salidas = useLoad(() => salidasDelMes(db, mes), mes, !!db);
  const salidasPaged = usePaged(salidas.data || [], 25, mes);
  const cajas = useLoad(() => listarCajas(db), "cajas", !!db);
  const [f, setF] = useState({ cajaId: "", concepto: "pago_proveedor", fecha: arToday(), importe: "", contraparte: "", referencia: "", descripcion: "" });
  const [aviso, setAviso] = useState(null);
  const porId = useMemo(() => new Map((cajas.data || []).map((c) => [c.id, c])), [cajas.data]);
  // 06/12: la caja del formulario arranca en la predeterminada de la persona (si tiene).
  useEffect(() => {
    const id = cajaInicial(cajas.data || []);
    if (id) setF((x) => (x.cajaId ? x : { ...x, cajaId: id }));
  }, [cajas.data]);
  if (!db) return <SinBase />;
  const res = resumenSalidas(salidas.data || [], porId);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const registrar = async () => {
    setAviso(null);
    try {
      const r = await registrarMovimiento(db, { ...f, sentido: "sale" }, user);
      if (!r.ok) setAviso({ texto: r.aviso, error: true }); else { setAviso({ texto: "Salida registrada." }); setF((x) => ({ ...x, importe: "", contraparte: "", referencia: "", descripcion: "" })); salidas.reload(); }
    } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  const borrar = async (m) => {
    if (!window.confirm("¿Borrar esta salida?")) return;
    try { const r = await borrarMovimiento(db, m); if (!r.ok) setAviso({ texto: r.aviso, error: true }); else salidas.reload(); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  const activas = ordenarConPredeterminada((cajas.data || []).filter((c) => c.activa !== false && c.puede_mover !== false));
  return (
    <div className="recibos-bandeja">
      {!soloCajas && <CobrosPagosProveedor db={db} client={base} user={user} cajas={cajas.data || []} mes={mes} onSaved={() => { salidas.reload(); cajas.reload(); }} />}
      <section className="recibos-editor">
        <h3 className="cobros-h3">Registrar una salida</h3>
        {!soloCajas && <p className="muted small">Para pagarle a un proveedor con comprobante, cheque propio u órdenes de compra, usá «Pagos a proveedores» (arriba). Acá van sueldos, gastos y salidas sueltas.</p>}
        <div className="recibos-campos">
          <label>De qué caja<select value={f.cajaId} onChange={set("cajaId")}><option value="">Elegí la caja</option>{activas.map((c) => <option key={c.id} value={c.id}>{c.nombre} ({c.moneda})</option>)}</select></label>
          <label>Concepto<select value={f.concepto} onChange={set("concepto")}>{CONCEPTOS_SALIDA.map((k) => <option key={k} value={k}>{CONCEPTOS[k]}</option>)}</select></label>
          <label>Fecha<input type="date" value={f.fecha} onChange={set("fecha")} /></label>
          <label>Importe<input inputMode="decimal" value={f.importe} onChange={set("importe")} /></label>
          <label>{f.concepto === "pago_proveedor" ? "Proveedor" : "A quién"}<input value={f.contraparte} onChange={set("contraparte")} /></label>
          <label>Comprobante / ref.<input value={f.referencia} onChange={set("referencia")} /></label>
          <label className="recibos-ancho">Detalle<input value={f.descripcion} onChange={set("descripcion")} /></label>
        </div>
        <div className="recibos-botones">{activas.length ? <button type="button" className="primary" onClick={registrar}>Registrar salida</button> : <span className="small muted">{soloCajas ? "No tenés ninguna caja donde puedas cargar salidas." : "Primero creá una caja en «Cajas»."}</span>}</div>
        <Aviso aviso={aviso} />
      </section>
      <div className="billing-filters">
        <label className="small">Mes <input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} /></label>
        <span className="small">Total {plata(res.ars, "ARS")}{res.usd ? ` + ${plata(res.usd, "USD")}` : ""}</span>
        {(salidas.data || []).length > 0 && <button type="button" className="secondary" onClick={() => bajarCsv(`salidas-${mes}.csv`, [["Fecha", "Caja", "Concepto", "A quién", "Ref.", "Detalle", "Importe"], ...(salidas.data || []).map((m) => [m.fecha, porId.get(m.caja_id)?.nombre, conceptoNombre(m.concepto), m.contraparte, m.referencia, m.descripcion, String(Math.abs(m.importe)).replace(".", ",")])])}>Descargar CSV</button>}
      </div>
      {res.conceptos.length > 0 && <ul className="recibos-formas small cobros-conceptos">{res.conceptos.map((c) => <li key={c.concepto}><span>{c.nombre} <span className="muted">· {c.cantidad} {c.cantidad === 1 ? "salida" : "salidas"}</span></span><span>{plata(c.ars, "ARS")}{c.usd ? ` + ${plata(c.usd, "USD")}` : ""}</span></li>)}</ul>}
      {salidas.loading && !salidas.data ? <p className="muted">Cargando…</p> : salidas.error ? <p className="recibos-error">No se pudo leer: {salidas.error}</p> : !(salidas.data || []).length ? <p className="muted">Sin salidas en ese mes.</p> : (
        <>
        <div className="table-scroll"><table className="billing-table">
          <thead><tr><th scope="col">Fecha</th><th scope="col">Caja</th><th scope="col">Concepto</th><th scope="col">A quién</th><th scope="col" className="num">Importe</th><th scope="col"><span className="visually-hidden">Acciones</span></th></tr></thead>
          <tbody>{salidasPaged.rows.map((m) => (
            <tr key={m.id}>
              <td data-label="Fecha">{dia(m.fecha)}</td>
              <td data-label="Caja" className="small">{porId.get(m.caja_id)?.nombre || "—"}</td>
              <td data-label="Concepto" className="small">{conceptoNombre(m.concepto)}</td>
              <td data-label="A quién" className="small">{[m.contraparte, m.referencia, m.descripcion].filter(Boolean).join(" · ") || "—"}</td>
              <td data-label="Importe" className="num">{plata(Math.abs(m.importe), porId.get(m.caja_id)?.moneda)}</td>
              <td data-label="">{!soloCajas && !borrable(m) && !m.grupo_id && <button type="button" className="danger-link small" onClick={() => borrar(m)}>Borrar</button>}</td>
            </tr>
          ))}</tbody>
        </table></div>
        <Pager paged={salidasPaged} label="salidas" />
        </>
      )}
    </div>
  );
}

// 09/12 (Felipe): «Abrir caja». La caja abre con lo que se contó al cerrar el día anterior; se cuenta al empezar y si no
// coincide se avisa (posible error de caja o de conteo). Queda registrada en recibos.aperturas_caja.
function AbrirCaja({ db, caja, saldo, anterior, apertura, sinTabla, fecha, user, onDone }) {
  const [abierto, setAbierto] = useState(false);
  const [contado, setContado] = useState("");
  const [conteo, setConteo] = useState({});
  const [contando, setContando] = useState(false);
  const [nota, setNota] = useState("");
  const [aviso, setAviso] = useState(null);
  const [busy, setBusy] = useState(false);
  const conBilletes = puedeContarBilletes(caja);
  const cuenta = contarBilletes(caja.moneda, conteo);
  const a = aperturaDeCaja({ cierreAnterior: anterior, aperturaSistema: saldo?.apertura ?? null, contado });
  const cambiarConteo = (nuevo) => { setConteo(nuevo); const c = contarBilletes(caja.moneda, nuevo); setContado(c.vacio ? "" : totalComoTexto(c.total)); };
  if (apertura) {
    const dif = Number(apertura.diferencia) || 0;
    return <p className={`small${Math.abs(dif) < 0.005 ? "" : " quote-warn"}`}>Abierta{apertura.abierta_por_nombre ? ` por ${apertura.abierta_por_nombre}` : ""}{apertura.created_at ? ` a las ${new Date(apertura.created_at).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Buenos_Aires" })}` : ""}: contaron {plata(apertura.contado, caja.moneda)}{Math.abs(dif) < 0.005 ? " (coincide con el cierre anterior)" : ` · diferencia con el cierre anterior: ${dif < 0 ? "faltan" : "sobran"} ${plata(Math.abs(dif), caja.moneda)}. Posible error de caja o de conteo.`}</p>;
  }
  if (caja.puede_mover === false) return null;
  const registrar = async () => {
    setBusy(true); setAviso(null);
    try {
      const billetes = contando && !cuenta.vacio && Math.abs(cuenta.total - (a.contado ?? -1)) < 0.005 ? billetesParaGuardar(caja.moneda, conteo) : null;
      const r = await abrirCaja(db, { caja, fecha, contado, cierreAnterior: anterior, aperturaSistema: saldo?.apertura ?? null, billetes, nota }, user);
      if (!r.ok) { setAviso({ texto: r.aviso, error: true }); return; }
      const base = Math.abs(r.diferenciaConteo || 0) < 0.005 ? `${caja.nombre}: abierta con ${plata(r.contado, caja.moneda)}, coincide con el cierre anterior.` : `${caja.nombre}: abierta con ${plata(r.contado, caja.moneda)}. Diferencia con el cierre anterior: ${r.diferenciaConteo < 0 ? "faltan" : "sobran"} ${plata(Math.abs(r.diferenciaConteo), caja.moneda)}. Posible error de caja o de conteo.`;
      onDone(base + (r.sinTabla ? " (No quedó guardada: falta actualizar la base.)" : ""));
    } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); } finally { setBusy(false); }
  };
  if (!abierto) return <div className="recibos-botones"><button type="button" className="secondary" onClick={() => setAbierto(true)}>Abrir caja</button>{sinTabla ? <span className="small muted">La apertura se compara pero todavía no se guarda (falta actualizar la base).</span> : null}</div>;
  return (
    <div className="cobros-apertura">
      <p className="small"><b>Abrir caja</b> · {a.base === null ? "No hay un cierre anterior: contá lo que hay." : <>tiene que haber {plata(a.base, caja.moneda)} ({a.desde ? `lo que se contó al cerrar el ${dia(a.desde)}` : "según el sistema"}).</>}</p>
      {conBilletes && <div className="recibos-botones"><button type="button" className={contando ? "secondary" : "primary"} aria-expanded={contando} onClick={() => setContando((v) => !v)}>{contando ? "Ocultar billetes" : "Contar billetes"}</button></div>}
      {contando && <ContarBilletes moneda={caja.moneda} conteo={conteo} onChange={cambiarConteo} />}
      <div className="recibos-campos">
        <label>Lo que hay al abrir<input inputMode="decimal" value={contado} onChange={(e) => setContado(e.target.value)} /></label>
        <label>Nota<input value={nota} onChange={(e) => setNota(e.target.value)} /></label>
      </div>
      {a.diferenciaConteo !== null && <p className={`small${Math.abs(a.diferenciaConteo) < 0.005 ? "" : " quote-warn"}`} role="status">{Math.abs(a.diferenciaConteo) < 0.005 ? "Coincide con el cierre anterior." : `Diferencia con el cierre anterior: ${a.diferenciaConteo < 0 ? "faltan" : "sobran"} ${plata(Math.abs(a.diferenciaConteo), caja.moneda)}. Posible error de caja o de conteo.`}</p>}
      <div className="recibos-botones">
        <button type="button" className="primary" disabled={busy || a.contado === null} onClick={registrar}>{busy ? "Guardando…" : "Registrar apertura"}</button>
        <button type="button" className="secondary" onClick={() => setAbierto(false)}>Cancelar</button>
      </div>
      <Aviso aviso={aviso} />
    </div>
  );
}

export function FilaCierre({ db, caja, saldo, cierre, fecha, user, onDone, puedeReabrir = true, anterior = null, apertura = null, sinAperturas = false, titulo = "" }) {
  const [contado, setContado] = useState("");
  const [nota, setNota] = useState("");
  const [ajustar, setAjustar] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [contando, setContando] = useState(false);
  const [conteo, setConteo] = useState({});
  const previa = contado ? arqueo(saldo?.cierre || 0, contado) : null;
  const conBilletes = puedeContarBilletes(caja);
  const cuenta = contarBilletes(caja.moneda, conteo);
  const difApertura = anterior ? aperturaDeCaja({ cierreAnterior: anterior, aperturaSistema: saldo?.apertura ?? null }).diferenciaSistema : 0;
  // Si cambiaron «Lo que contaste» a mano después de contar, el detalle no se guarda (no coincidiría con lo cerrado).
  const coincide = !cuenta.vacio && previa && !previa.error && coincideConContado(cuenta.total, previa.contado);
  const billetes = contando && coincide ? billetesParaGuardar(caja.moneda, conteo) : null;
  const cambiarConteo = (nuevo) => {
    setConteo(nuevo);
    const c = contarBilletes(caja.moneda, nuevo);
    setContado(c.vacio ? "" : totalComoTexto(c.total));
  };
  const cerrar = async () => {
    setAviso(null);
    try {
      const r = await cerrarCaja(db, { cajaId: caja.id, fecha, contado, nota, ajustar, billetes }, user);
      const extra = r.sinBilletes ? " El detalle de billetes no se guardó (falta actualizar la base): quedó solo el total." : "";
      if (!r.ok) { setAviso({ texto: r.aviso, error: true }); return; }
      // 05/12: caja del Mostrador MdP cerrada hoy → el servidor manda la rendición por mail si ya está todo cerrado.
      let rendicion = "";
      if (esCajaMostrador(caja) && fecha === arToday()) {
        try {
          const res = await adminFetch({ action: "recibos", op: "cierre-mostrador" });
          const data = await res.json().catch(() => null);
          if (data?.enviado) rendicion = " Rendición de caja enviada por mail.";
          else if (data?.motivo === "todavía no") rendicion = " La rendición sale por mail cuando se cierren las otras cajas del Mostrador (o a las 17:30).";
        } catch { /* el reloj de las 17:30 la manda igual */ }
      }
      onDone((Math.abs(r.diferencia) < 0.005 ? `${caja.nombre}: cerrada, coincide con lo contado.` : `${caja.nombre}: cerrada con una diferencia de ${plata(r.diferencia, caja.moneda)}.`) + extra + rendicion);
    } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  const reabrir = async () => {
    if (!window.confirm("¿Reabrir el día? Se borra el cierre y su ajuste.")) return;
    try { await reabrirCaja(db, cierre); onDone(`${caja.nombre}: día reabierto.`); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  return (
    <article className="recibos-pago">
      <header className="recibos-pago-head"><strong>{titulo || caja.nombre}</strong><span className="muted small">{caja.moneda === "USD" ? "Dólares" : "Pesos"}{caja.puede_mover === false ? " · solo ver" : ""}</span></header>
      <ul className="recibos-formas small">
        <li><span>Abrió con</span><span>{plata(saldo?.apertura, caja.moneda)}</span></li>
        <li><span>Entró</span><span>{plata(saldo?.entradas, caja.moneda)}</span></li>
        <li><span>Salió</span><span>{plata(saldo?.salidas, caja.moneda)}</span></li>
        <li><b>Según el sistema</b><b>{plata(saldo?.cierre, caja.moneda)}</b></li>
      </ul>
      {anterior && <p className="small muted">Cierre anterior ({dia(anterior.fecha)}): contaron {plata(anterior.saldo_contado, caja.moneda)}.</p>}
      {difApertura !== 0 && <p className="small quote-warn">El día arranca en {plata(saldo?.apertura, caja.moneda)} y el cierre anterior contó {plata(anterior.saldo_contado, caja.moneda)} ({plata(difApertura, caja.moneda)}). Diferencia con el cierre anterior: posible error de caja o de conteo (¿un movimiento cargado con fecha vieja o una diferencia sin ajustar?).</p>}
      {caja.tipo === "caja" && !cierre && <AbrirCaja db={db} caja={caja} saldo={saldo} anterior={anterior} apertura={apertura} sinTabla={sinAperturas} fecha={fecha} user={user} onDone={onDone} />}
      {cierre ? <>
        <p className={`small${Math.abs(Number(cierre.diferencia)) < 0.005 ? "" : " quote-warn"}`}>Cerrada: contaron {plata(cierre.saldo_contado, caja.moneda)}{Math.abs(Number(cierre.diferencia)) < 0.005 ? " (coincide)" : ` · diferencia ${plata(cierre.diferencia, caja.moneda)}${cierre.ajuste_id ? " (ajustada)" : ""}`}{cierre.nota ? ` · ${cierre.nota}` : ""}</p>
        <BilletesGuardados billetes={cierre.billetes} moneda={caja.moneda} />
        {puedeReabrir && caja.puede_mover !== false && <div className="recibos-botones"><button type="button" className="secondary" onClick={reabrir}>Reabrir el día</button></div>}
      </> : caja.puede_mover === false ? <p className="small muted">Sin cerrar ese día.</p> : <>
        {conBilletes && <div className="recibos-botones">
          <button type="button" className={contando ? "secondary" : "primary"} aria-expanded={contando} onClick={() => setContando((v) => !v)}>{contando ? "Ocultar billetes" : "Contar billetes"}</button>
        </div>}
        {contando && <ContarBilletes moneda={caja.moneda} conteo={conteo} onChange={cambiarConteo} />}
        {contando && !cuenta.vacio && contado && !coincide && <p className="small quote-warn">Lo escrito en «Lo que contaste» no es lo que suman los billetes: se cierra con lo escrito y sin el detalle.</p>}
        <div className="recibos-campos">
          <label>Lo que contaste<input inputMode="decimal" value={contado} onChange={(e) => setContado(e.target.value)} /></label>
          <label>Nota<input value={nota} onChange={(e) => setNota(e.target.value)} /></label>
        </div>
        {previa && !previa.error && <p className={`small${previa.coincide ? "" : " quote-warn"}`}>{previa.coincide ? "Coincide con el sistema." : `Diferencia: ${plata(previa.diferencia, caja.moneda)}`}</p>}
        {previa && !previa.coincide && !previa.error && <label className="cobros-inline small"><input type="checkbox" checked={ajustar} onChange={(e) => setAjustar(e.target.checked)} /> Corregir el saldo con un ajuste por esa diferencia</label>}
        <div className="recibos-botones">{contado ? <button type="button" className="primary" onClick={cerrar}>Cerrar el día</button> : <span className="small muted">Escribí lo que contaste para cerrar el día.</span>}</div>
      </>}
      <Aviso aviso={aviso} />
    </article>
  );
}

/**
 * 11/12 (Felipe: «Ezequiel tiene 2 cajas, que vea la suma de todo»): el total de las cajas que ve la persona, en pesos y
 * en dólares por separado (nunca se suman entre sí). saldoDe elige el saldo (el del día en el cierre).
 */
export function TotalesCajas({ cajas = [], saldoDe = (c) => c.saldo, titulo = "Todas tus cajas" }) {
  if ((cajas || []).length < 2) return null;
  const t = totalesPorMoneda(cajas, saldoDe);
  return (
    <p className="cobros-totales-cajas small" role="status">
      <span>{titulo}:</span>
      <strong>{plata(t.ARS, "ARS")}</strong>
      {t.hayUsd && <><span className="muted">y</span><strong>{plata(t.USD, "USD")}</strong></>}
      <span className="muted">(pesos y dólares van por separado)</span>
    </p>
  );
}

/** Cierre agrupado: una tarjeta por caja de efectivo con sus dos monedas adentro; los bancos, solos. */
export function CierrePorCaja({ cajas, fila }) {
  return agruparCajasPorMoneda(cajas).map((g) => (g.cajas.length > 1
    ? <section key={g.key} className="cobros-caja-grupo" aria-label={g.nombre}><h4>{g.nombre}</h4><div className="cobros-caja-monedas">{g.cajas.map((c) => fila(c, c.moneda === "USD" ? "Dólares" : "Pesos"))}</div></section>
    : fila(g.cajas[0], "")));
}

export function CobrosCierre({ client, soloCajas = false }) {
  const { db, user } = useCobros(client);
  const [fecha, setFecha] = useState(arToday());
  const [aviso, setAviso] = useState(null);
  const cajas = useLoad(() => listarCajas(db, { soloActivas: true }), "cajas", !!db);
  const datos = useLoad(() => datosCierre(db, fecha), fecha, !!db);
  if (!db) return <SinBase />;
  const saldos = new Map((datos.data?.saldos || []).map((s) => [s.caja_id, s]));
  const cierres = new Map((datos.data?.cierres || []).map((c) => [c.caja_id, c]));
  // 06/12: la caja predeterminada de la persona va primero.
  const efectivo = ordenarConPredeterminada((cajas.data || []).filter((c) => c.tipo === "caja"));
  const otras = (cajas.data || []).filter((c) => c.tipo !== "caja");
  const listo = (texto) => { setAviso({ texto }); datos.reload(); cajas.reload(); };
  return (
    <div className="recibos-bandeja">
      <div className="billing-filters">
        <label className="small">Día <input type="date" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} /></label>
        <span className="small muted">{cierres.size} de {(cajas.data || []).length} cajas cerradas ese día</span>
      </div>
      <p className="small muted">Al empezar el día tocá «Abrir caja» y contá: tiene que dar lo mismo que se contó al cerrar el día anterior. Al terminar, contá la plata de cada caja y escribí lo que hay (en las cajas de efectivo podés «Contar billetes» y el total se completa solo): la app lo compara con lo que dice el sistema. Si no coincide, podés dejar la diferencia anotada o corregir el saldo con un ajuste.</p>
      <Aviso aviso={aviso} />
      {(cajas.loading || datos.loading) && !datos.data ? <p className="muted">Cargando…</p>
        : datos.error ? <p className="recibos-error">No se pudo leer: {datos.error}</p>
          : !(cajas.data || []).length ? <p className="muted">No hay cajas activas. Crealas en «Cajas».</p>
            : <div className="recibos-empresas">
              <TotalesCajas cajas={[...efectivo, ...otras]} saldoDe={(c) => saldos.get(c.id)?.cierre ?? c.saldo} titulo="Suma de tus cajas según el sistema" />
              <CierrePorCaja cajas={[...efectivo, ...otras]} fila={(c, titulo) => <FilaCierre key={`${c.id}|${fecha}|${cierres.get(c.id)?.id || ""}`} db={db} caja={c} saldo={saldos.get(c.id)} cierre={cierres.get(c.id)} fecha={fecha} user={user} onDone={listo} puedeReabrir={!soloCajas} titulo={titulo}
                anterior={datos.data?.anteriores?.get?.(c.id) || null} apertura={datos.data?.aperturas?.get?.(c.id) || null} sinAperturas={!!datos.data?.sinAperturas} />} />
            </div>}
    </div>
  );
}
