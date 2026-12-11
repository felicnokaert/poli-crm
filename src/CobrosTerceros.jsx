import { PagedTable } from "./Pager.jsx";
import { useMemo, useState } from "react";
import { arToday, comisionVigente, estadoSercob, medioDePago, ordenMastin, sumarDias, textoOrdenMastin } from "./cobros-logic.mjs";
import { comisionesTercero, deshacerPagoSercob, entregaSercob, guardarComisionTercero, guardarLiquidacionMastin, listarCajas, marcarSercob, pagosDeTercero } from "./cobros-data.mjs";
import { AGING_SERCOB, cuentaSercob, promoDentroDeMastin } from "./tesoreria.mjs";
import { Aviso, Copiar, DiarioChip, SinBase, ars, bajarCsv, dia, useCobros, useDiarioDePagos, useLoad } from "./CobrosParts.jsx";

// Cobros → MASTIN y SERCOB (03/12, administración): son cuentas de terceros, no emiten recibo nuestro.
// 11/12 (Felipe): cada cobro dice si está en el diario (fila y recibo anotado) o no, igual que en «Recibos».
//  * MASTIN: se arma la orden de pago con los comprobantes de clientes que entraron a sus cuentas (se copia, se baja y,
//    con la migración 20261203_cobros_app aplicada, se guarda y esos comprobantes quedan «liquidados»).
//  * SERCOB (07/12): cuenta de tercero. El cliente le paga a SERCOB el bruto; SERCOB trae el efectivo menos su comisión de
//    a poco: se anota cuánto trajo y a qué caja entró, y se reparte entre los netos pendientes, del más viejo al más nuevo.
//    También el aviso de imputación (esperando / imputado / no imputado).

const SERCOB_AVISO = [["esperando", "Esperando aviso"], ["imputado", "Imputado"], ["no_imputado", "No imputado"]];

function Rango({ rango, setRango }) {
  return <>
    <label className="small">Desde <input type="date" value={rango.desde} onChange={(e) => e.target.value && setRango((r) => ({ ...r, desde: e.target.value }))} /></label>
    <label className="small">Hasta <input type="date" value={rango.hasta} onChange={(e) => e.target.value && setRango((r) => ({ ...r, hasta: e.target.value }))} /></label>
  </>;
}

// 05/12 (Felipe: «la promo puede estar en MAS TIN»): la cuenta promo (COT de POLIOCHO, para pagarle a MAS TIN) se ve acá
// como una línea de MAS TIN, con el saldo de su caja; al tocar, el detalle. La caja no se toca: solo se agrupa.
function PromoDeMastin({ db }) {
  const cajas = useLoad(() => listarCajas(db), "mastin-promo-cajas");
  if (cajas.loading && !cajas.data) return null;
  if (cajas.error) return <p className="small muted">Cuenta promo (dentro de MAS TIN): no se pudo leer la caja.</p>;
  const p = promoDentroDeMastin(cajas.data || []);
  const saldo = p.creada ? [ars(p.total.ARS), p.total.USD ? `USD ${p.total.USD.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ""].filter(Boolean).join(" · ") : "todavía no está creada";
  return (
    <details className="tes-promo">
      <summary><span>Incluye la <strong>cuenta promo</strong> (COT de POLIOCHO para MAS TIN)</span><span className="num">{saldo}</span></summary>
      <ul className="tes-pend small">
        {p.cajas.map((c) => <li key={c.id}>{c.nombre}: {c.moneda === "USD" ? `USD ${c.saldo}` : ars(c.saldo)}{c.ultimo_movimiento ? ` · último movimiento ${dia(c.ultimo_movimiento)}` : ""}</li>)}
        {!p.creada ? <li>Se crea en Cobros → Cajas con el nombre «Cuenta promo».</li> : null}
        <li>Cuánto de la promo se le pasa a MAS TIN: a definir con Felipe. La orden de pago de abajo es solo lo que entró a cuentas de MAS TIN.</li>
      </ul>
    </details>
  );
}

function Mastin({ db, user }) {
  const [rango, setRango] = useState({ desde: sumarDias(arToday(), -30), hasta: arToday() });
  const [verLiquidados, setVerLiquidados] = useState(false);
  const [numero, setNumero] = useState("");
  const [aviso, setAviso] = useState(null);
  const datos = useLoad(() => pagosDeTercero(db, "MASTIN", rango), `${rango.desde}|${rango.hasta}`);
  const orden = ordenMastin(datos.data?.pagos || [], rango);
  const visibles = verLiquidados ? orden.items : orden.items.filter((x) => !x.liquidado);
  const aLiquidar = { items: visibles.filter((x) => !x.liquidado), total: 0 };
  aLiquidar.total = Math.round(aLiquidar.items.reduce((s, x) => s + x.importe, 0) * 100) / 100;
  const texto = textoOrdenMastin(aLiquidar, { numero, fecha: arToday() });
  // 11/12: cada comprobante con su lugar en el diario (por Nº de operación o cheque e importe).
  const crudos = useMemo(() => new Map((datos.data?.pagos || []).map((p) => [p.id, p])), [datos.data]);
  const diario = useDiarioDePagos(visibles.map((x) => crudos.get(x.id)).filter(Boolean));
  const guardar = async () => {
    setAviso(null);
    try {
      const r = await guardarLiquidacionMastin(db, { items: aLiquidar.items, numero, fecha: arToday() }, user);
      setAviso(r.ok ? { texto: `Orden guardada: ${r.cantidad} comprobantes por ${ars(r.total)}.` } : { texto: r.aviso, error: true });
      if (r.ok) datos.reload();
    } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  return (
    <section className="recibos-bandeja">
      <h3 className="cobros-h3">MAS TIN (incluye promo) · orden de pago</h3>
      <PromoDeMastin db={db} />
      <div className="billing-filters">
        <Rango rango={rango} setRango={setRango} />
        {!datos.data?.sinMigracion && <label className="cobros-inline small"><input type="checkbox" checked={verLiquidados} onChange={(e) => setVerLiquidados(e.target.checked)} /> Ver los ya liquidados</label>}
      </div>
      {datos.data?.sinMigracion && <p className="small muted">Todavía no se guarda qué comprobantes ya se liquidaron (falta aplicar la migración 20261203_cobros_app). Elegí bien las fechas para no repetir.</p>}
      <Aviso aviso={aviso} />
      {datos.loading && !datos.data ? <p className="muted">Cargando…</p> : datos.error ? <p className="recibos-error">No se pudo leer: {datos.error}</p> : !visibles.length ? <p className="muted">No hay comprobantes confirmados en cuentas de MASTIN en esas fechas.</p> : <>
        <PagedTable rows={visibles} label="comprobantes" head={<><tr><th scope="col">Fecha</th><th scope="col">Cliente</th><th scope="col">Forma</th><th scope="col">Banco</th><th scope="col">Ref.</th><th scope="col">Diario</th><th scope="col" className="num">Importe</th></tr></>} renderRow={(x) => <tr key={x.id} className={x.liquidado ? "is-inactiva" : ""}><td data-label="Fecha">{dia(x.fecha)}</td><td data-label="Cliente">{x.cliente}{x.liquidado ? <span className="muted small"> · liquidado</span> : null}</td><td data-label="Forma" className="small">{x.medio || "—"}</td><td data-label="Banco" className="small">{x.banco || "—"}</td><td data-label="Ref." className="small">{x.referencia || "—"}</td><td data-label="Diario">{crudos.get(x.id) ? <DiarioChip pago={crudos.get(x.id)} diario={diario} /> : null}</td><td data-label="Importe" className="num">{ars(x.importe)}</td></tr>} />
        {diario.error && <p className="small muted">El diario no se pudo leer: {diario.error}</p>}
        <p><b>A liquidar: {ars(aLiquidar.total)}</b> <span className="muted small">({aLiquidar.items.length} comprobantes)</span></p>
        <div className="recibos-botones">
          <input value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="Nº de orden (opcional)" aria-label="Número de orden" />
          <Copiar texto={texto} label="Copiar la orden" className="primary" />
          <button type="button" className="secondary" onClick={() => bajarCsv(`orden-mastin-${arToday()}.csv`, [["Fecha", "Cliente", "Forma", "Banco", "Referencia", "Importe"], ...aLiquidar.items.map((x) => [x.fecha, x.cliente, x.medio, x.banco, x.referencia, String(x.importe).replace(".", ",")]), ["", "", "", "", "Total", String(aLiquidar.total).replace(".", ",")]])}>Descargar CSV</button>
          <button type="button" className="secondary" onClick={guardar} disabled={!aLiquidar.items.length}>Guardar y marcar liquidados</button>
        </div>
      </>}
    </section>
  );
}

// 07/12 (Felipe): SERCOB es una CUENTA DE TERCERO, no una caja. El cliente le paga a SERCOB el bruto (el recibo va por el
// bruto); SERCOB nos trae el efectivo MENOS su comisión. Acá: la comisión (con fecha desde; la cargan administradores o
// Administrativo), la cuenta (cobrado − comisión − efectivo que trajo = nos debe, por antigüedad) y «SERCOB trajo
// efectivo» (entra a la caja elegida y se aplica a los netos pendientes, del más viejo al más nuevo).
function ComisionSercob({ db, user, comisiones, onSaved }) {
  const historial = comisiones.data?.historial || [];
  const hoy = comisionVigente(historial, arToday());
  const [abierto, setAbierto] = useState(false);
  const [pct, setPct] = useState("");
  const [desde, setDesde] = useState(arToday());
  const [nota, setNota] = useState("");
  const [aviso, setAviso] = useState(null);
  const guardar = async () => {
    setAviso(null);
    try {
      const r = await guardarComisionTercero(db, { tercero: "SERCOB", pct, desde, nota }, user);
      if (r.ok) { setPct(""); setNota(""); setAbierto(false); onSaved(); setAviso({ texto: "Comisión guardada." }); } else setAviso({ texto: r.aviso, error: true });
    } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  return (
    <div className="recibos-editor">
      <h4 className="cobros-h3">Comisión de SERCOB</h4>
      {comisiones.data?.sinMigracion ? <p className="small muted">Todavía no se puede guardar la comisión (falta aplicar la migración 20261207_terceros_comision). Mientras tanto el neto se calcula sin descontarla.</p>
        : <p className="small">{hoy != null ? <>Hoy: <b>{String(hoy).replace(".", ",")} %</b>{historial[0]?.desde ? <span className="muted"> · desde {dia(historial[0].desde)}</span> : null}</> : <span className="muted">Todavía no se cargó la comisión: el neto se calcula sin descontarla.</span>}</p>}
      {!comisiones.data?.sinMigracion && (abierto ? (
        <>
          <div className="recibos-campos">
            <label>Comisión (%)<input inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} placeholder="Ej. 3,5" /></label>
            <label>Rige desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
            <label>Nota<input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Opcional" /></label>
          </div>
          <p className="small muted">Cada cobro usa la comisión que regía el día que el cliente le pagó a SERCOB. La anterior queda en el historial.</p>
          <div className="recibos-botones"><button type="button" className="primary" onClick={guardar} disabled={!pct}>Guardar comisión</button><button type="button" className="secondary" onClick={() => setAbierto(false)}>Cancelar</button></div>
        </>
      ) : <div className="recibos-botones"><button type="button" className="secondary" onClick={() => setAbierto(true)}>{hoy != null ? "Cambiar la comisión" : "Cargar la comisión"}</button></div>)}
      {historial.length > 1 ? <p className="small muted">Antes: {historial.slice(1, 4).map((h) => `${String(h.pct).replace(".", ",")} % desde ${dia(h.desde)}`).join(" · ")}</p> : null}
      <Aviso aviso={aviso} />
    </div>
  );
}

function Sercob({ db, user }) {
  const [rango, setRango] = useState({ desde: sumarDias(arToday(), -365), hasta: arToday() });
  const [ver, setVer] = useState("pendientes");
  const [monto, setMonto] = useState("");
  const [fecha, setFecha] = useState(arToday());
  const [cajaId, setCajaId] = useState("");
  const [aviso, setAviso] = useState(null);
  const datos = useLoad(() => pagosDeTercero(db, "SERCOB", rango), `${rango.desde}|${rango.hasta}`);
  const comisiones = useLoad(() => comisionesTercero(db, "SERCOB"), "sercob-comision");
  const cajas = useLoad(() => listarCajas(db, { soloActivas: true }), "cajas-activas");
  const historial = comisiones.data?.historial || [];
  const enPesos = (cajas.data || []).filter((c) => (c.moneda || "ARS") === "ARS");
  const pagos = (datos.data?.pagos || []).map((p) => ({ ...p, s: estadoSercob(p, comisionVigente(historial, p.fecha_operacion) ?? 0) }));
  const cuenta = cuentaSercob(datos.data?.pagos || [], historial, arToday());
  const pendientes = pagos.filter((p) => p.s.estado !== "pagado");
  const lista = ver === "pendientes" ? pendientes : ver === "pagados" ? pagos.filter((p) => p.s.estado === "pagado") : pagos;
  const diario = useDiarioDePagos(lista);
  const entrega = async () => {
    setAviso(null);
    try {
      const caja = enPesos.find((c) => c.id === cajaId) || null;
      const r = await entregaSercob(db, { pagos: pendientes, monto, fecha, caja, historial }, user);
      setAviso(r.ok ? { texto: `Entró a ${caja.nombre} y se aplicó a ${r.aplicados} cobro(s).${r.sobra > 0 ? ` Sobran ${ars(r.sobra)}: no hay más pendientes en estas fechas.` : ""}` } : { texto: r.aviso, error: true });
      if (r.ok) { setMonto(""); datos.reload(); cajas.reload(); }
    } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  const avisoSercob = async (p, estado) => { try { await marcarSercob(db, p, estado, user); datos.reload(); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); } };
  const deshacer = async (p) => { try { await deshacerPagoSercob(db, p, user); datos.reload(); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); } };
  return (
    <section className="recibos-bandeja">
      <h3 className="cobros-h3">SERCOB · cuenta de tercero</h3>
      <p className="small muted">El cliente le paga a SERCOB y el recibo va por el total. SERCOB nos trae el efectivo menos su comisión.</p>
      <div className="billing-filters">
        <Rango rango={rango} setRango={setRango} />
        <select value={ver} onChange={(e) => setVer(e.target.value)} aria-label="Cuáles"><option value="pendientes">Pendientes</option><option value="pagados">Ya traídos</option><option value="todos">Todos</option></select>
      </div>
      <div className="metric-grid">
        <article className="metric-card"><span>Cobrado por SERCOB</span><strong>{ars(cuenta.bruto)}</strong><small>{cuenta.cobros} cobros</small></article>
        <article className="metric-card"><span>Comisión</span><strong>{ars(cuenta.comision)}</strong><small>neto {ars(cuenta.neto)}</small></article>
        <article className="metric-card"><span>Efectivo que ya trajo</span><strong>{ars(cuenta.recibido)}</strong></article>
        <article className="metric-card"><span>SERCOB nos debe</span><strong>{ars(cuenta.nosDebe)}</strong><small>{AGING_SERCOB.filter(([k]) => cuenta.aging[k] > 0.5).map(([k, label]) => `${label}: ${ars(cuenta.aging[k])}`).join(" · ") || "al día"}</small></article>
      </div>
      <ComisionSercob db={db} user={user} comisiones={comisiones} onSaved={() => { comisiones.reload(); datos.reload(); }} />
      <div className="recibos-editor">
        <h4 className="cobros-h3">SERCOB trajo efectivo</h4>
        <div className="recibos-campos">
          <label>Cuánto<input inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} /></label>
          <label>Fecha<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
          <label>A qué caja entró<select value={cajaId} onChange={(e) => setCajaId(e.target.value)}><option value="">Elegí la caja</option>{enPesos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        </div>
        {cajas.data && !enPesos.length ? <p className="small muted">No hay cajas en pesos: creá una en «Cajas».</p> : null}
        <p className="small muted">Entra a esa caja como cobro de SERCOB y se aplica a lo que debe, del cobro más viejo al más nuevo.</p>
        <div className="recibos-botones"><button type="button" className="primary" onClick={entrega} disabled={!monto || !cajaId || !pendientes.length}>Anotar efectivo de SERCOB</button></div>
      </div>
      <Aviso aviso={aviso} />
      {datos.loading && !datos.data ? <p className="muted">Cargando…</p> : datos.error ? <p className="recibos-error">No se pudo leer: {datos.error}</p> : !lista.length ? <p className="muted">No hay cobros en esa lista.</p> : (
        <PagedTable rows={lista} label="pagos" head={<><tr><th scope="col">Fecha</th><th scope="col">Cliente</th><th scope="col">Imputación</th><th scope="col" className="num">Cobrado</th><th scope="col" className="num">Neto</th><th scope="col" className="num">Falta traer</th><th scope="col"><span className="visually-hidden">Acciones</span></th></tr></>} renderRow={(p) => (
            <tr key={p.id}>
              <td data-label="Fecha">{dia(p.fecha_operacion)}</td>
              <td data-label="Cliente">{p.cliente?.razon_social || p.cliente_texto || "—"}<span className="muted small"> · {medioDePago(p) || "—"}</span>{p.referencia ? <span className="muted small"> · ref. {p.referencia}</span> : null}<br /><DiarioChip pago={p} diario={diario} /></td>
              <td data-label="Imputación"><select value={p.sercob_estado || "esperando"} onChange={(e) => avisoSercob(p, e.target.value)} aria-label="Aviso de SERCOB">{SERCOB_AVISO.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></td>
              <td data-label="Cobrado" className="num">{ars(p.s.importe)}</td>
              <td data-label="Neto" className="num">{ars(p.s.neto)}</td>
              <td data-label="Falta traer" className="num">{p.s.estado === "pagado" ? <span className="purchasing-chip is-ok">Traído {dia(p.sercob_liquidacion_fecha)}</span> : ars(p.s.falta)}</td>
              <td data-label="">{p.s.pagado > 0 && <button type="button" className="danger-link small" onClick={() => deshacer(p)}>Deshacer</button>}</td>
            </tr>
          )} />
      )}
    </section>
  );
}

export default function CobrosTerceros({ client }) {
  const { db, user } = useCobros(client);
  const [cual, setCual] = useState("mastin");
  if (!db) return <SinBase />;
  return (
    <div className="recibos-bandeja">
      <div className="segmented cobros-sub" role="tablist" aria-label="Tercero">
        <button type="button" role="tab" aria-selected={cual === "mastin"} className={cual === "mastin" ? "selected" : ""} onClick={() => setCual("mastin")}>MAS TIN (incluye promo)</button>
        <button type="button" role="tab" aria-selected={cual === "sercob"} className={cual === "sercob" ? "selected" : ""} onClick={() => setCual("sercob")}>SERCOB</button>
      </div>
      {cual === "mastin" ? <Mastin db={db} user={user} /> : <Sercob db={db} user={user} />}
    </div>
  );
}
