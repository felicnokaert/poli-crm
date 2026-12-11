// Cobros → Salidas de caja → «Pago a proveedor» (5/12). Carga el pago con su comprobante adjunto, la caja de donde sale,
// el cheque o e-cheq propio (la caja se descuenta el día que se cobra) y las órdenes de compra que cancela (quedan
// «Pagada» en Compras con fecha y referencia). Lógica en src/supplier-payments.mjs; base en src/supplier-payments-data.js.
import { useEffect, useMemo, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { pideAprobacion } from "./cierre-mes.mjs";
import { Paperclip } from "lucide-react";
import FileDrop from "./FileDrop.jsx";
import { arToday } from "./cobros-logic.mjs";
import { Aviso, dia, plata, useLoad } from "./CobrosParts.jsx";
import { FORMAS_PAGO_PROVEEDOR, chequesPorCobrar, esChequePropio, fechaDeCaja, formaNombre, ordenesParaPagar, proveedoresConDeuda, totalPorCobrar } from "./supplier-payments.mjs";
import { MIGRACION, adjuntarComprobante, anularPagoProveedor, linkComprobante, listarOrdenesSinPagar, listarPagosProveedor, registrarPagoProveedor } from "./supplier-payments-data.js";

const VACIO = { proveedor: "", fecha: "", cajaId: "", forma: "transferencia", importe: "", retenciones: "", cheque_nro: "", cheque_banco: "", cheque_fecha_cobro: "", referencia: "", detalle: "", ordenes: [] };

export default function CobrosPagosProveedor({ db, client, user, cajas = [], mes, onSaved, startOpen = false }) {
  const hoy = arToday();
  const [f, setF] = useState(() => ({ ...VACIO, fecha: hoy }));
  const [file, setFile] = useState(null);
  const [fileKey, setFileKey] = useState(0);
  const [aviso, setAviso] = useState(null);
  const [busy, setBusy] = useState(false);
  const [abierto, setAbierto] = useState(startOpen);
  // 11/12: pagos grandes con la firma de un administrador (control posterior: no frena el pago). null = no lo ve.
  const [aprob, setAprob] = useState(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const response = await adminFetch({ action: "control-admin", op: "read" });
        const data = await response.json().catch(() => null);
        if (alive && response.ok && data?.ok) setAprob({ umbral: data.umbral, aprobados: data.aprobados || {}, admin: data.admin });
      } catch { /* sin conexión: no se muestra */ }
    })();
    return () => { alive = false; };
  }, []);
  async function aprobar(pago, quitar = false) {
    try {
      const response = await adminFetch({ action: "control-admin", op: "pago-aprobar", id: pago.id, quitar });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.ok) setAprob((current) => ({ ...current, aprobados: data.aprobados }));
      else setAviso({ texto: data?.error || "No se pudo aprobar.", error: true });
    } catch { setAviso({ texto: "Sin conexión con el servidor.", error: true }); }
  }
  const datos = useLoad(async () => {
    const [lista, ordenes] = await Promise.all([listarPagosProveedor(db, mes, hoy), listarOrdenesSinPagar(client)]);
    const ids = [...new Set([...lista.pagos, ...lista.pendientes].flatMap((pago) => pago.ordenes || []))];
    let numeros = new Map();
    if (ids.length) {
      try { const { data } = await client.from("purchase_orders").select("id,number").in("id", ids.slice(0, 300)); numeros = new Map((data || []).map((row) => [row.id, row.number])); } catch { /* sin números: se muestra la cantidad */ }
    }
    return { ...lista, ordenes, numeros };
  }, `${mes}`, !!db);
  const ordenes = datos.data?.ordenes || [];
  const deudores = useMemo(() => proveedoresConDeuda(ordenes), [ordenes]);
  const pagables = useMemo(() => ordenesParaPagar(ordenes, f.proveedor), [ordenes, f.proveedor]);
  const activas = cajas.filter((caja) => caja.activa !== false);
  const caja = activas.find((row) => row.id === f.cajaId);
  const cheque = esChequePropio(f.forma);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value, ...(k === "proveedor" ? { ordenes: [] } : {}) }));
  const toggleOrden = (id) => setF((x) => ({ ...x, ordenes: x.ordenes.includes(id) ? x.ordenes.filter((o) => o !== id) : [...x.ordenes, id] }));
  const guardar = async () => {
    setAviso(null); setBusy(true);
    try {
      const r = await registrarPagoProveedor({ db, client, form: f, file, cajas: activas, orders: ordenes, user });
      if (!r.ok) setAviso({ texto: r.aviso, error: true });
      else {
        setAviso({ texto: [`Pago a proveedor N° ${r.numero} registrado.`, ...r.avisos].join(" ") });
        setF({ ...VACIO, fecha: hoy, cajaId: f.cajaId }); setFile(null); setFileKey((n) => n + 1);
        datos.reload(); onSaved?.();
      }
    } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
    setBusy(false);
  };
  const ver = async (pago) => {
    try { const url = await linkComprobante(client, pago.comprobante_path); if (url) window.open(url, "_blank", "noopener"); }
    catch (error) { setAviso({ texto: `No se pudo abrir el comprobante: ${error?.message || error}`, error: true }); }
  };
  const adjuntar = async (pago, archivo) => {
    if (!archivo) return;
    try { const r = await adjuntarComprobante({ db, client, pago, file: archivo }); setAviso(r.ok ? { texto: `Comprobante adjuntado al pago N° ${pago.numero}.` } : { texto: r.aviso, error: true }); if (r.ok) datos.reload(); }
    catch (error) { setAviso({ texto: `No se pudo adjuntar: ${error?.message || error}`, error: true }); }
  };
  const anular = async (pago) => {
    if (!window.confirm(`¿Anular el pago N° ${pago.numero} a ${pago.proveedor}? Se borra su salida de caja y sus órdenes vuelven a «sin pagar».`)) return;
    try { const r = await anularPagoProveedor({ db, client, pago }); setAviso(r.ok ? { texto: ["Pago anulado.", ...(r.avisos || [])].join(" ") } : { texto: r.aviso, error: true }); datos.reload(); onSaved?.(); }
    catch (error) { setAviso({ texto: `No se pudo anular: ${error?.message || error}`, error: true }); }
  };
  const pendientes = chequesPorCobrar(datos.data?.pendientes || [], hoy);
  const porCobrar = totalPorCobrar(pendientes);
  const numeros = datos.data?.numeros || new Map();
  const ordenesTexto = (pago) => (pago.ordenes || []).map((id) => numeros.get(id) || "orden").join(", ");

  return (
    <section className="recibos-editor pago-prov">
      <div className="pago-prov-head">
        <h3 className="cobros-h3">Pagos a proveedores</h3>
        <button type="button" className={abierto ? "secondary" : "primary"} onClick={() => setAbierto((v) => !v)}>{abierto ? "Cerrar" : "Cargar un pago a proveedor"}</button>
      </div>
      {datos.data && !datos.data.ready && <p className="form-notice">Falta aplicar la migración {MIGRACION}: se ven los pagos, pero todavía no se pueden cargar con comprobante, cheque propio ni órdenes de compra.</p>}
      {pendientes.length > 0 && (
        <div className="pago-prov-cheques">
          <strong className="small">Cheques propios por cobrar: {pendientes.length} · {[porCobrar.ARS && plata(porCobrar.ARS, "ARS"), porCobrar.USD && plata(porCobrar.USD, "USD")].filter(Boolean).join(" + ")}</strong>
          <ul className="small">{pendientes.slice(0, 8).map((pago) => <li key={pago.id}>{dia(pago.cheque_fecha_cobro)} · {pago.proveedor} · {formaNombre(pago.forma)} {pago.cheque_nro ? `N° ${pago.cheque_nro}` : ""} · {plata(pago.neto, pago.moneda)}</li>)}</ul>
          <p className="muted small">La caja los descuenta el día de cobro; hasta entonces el saldo de la caja no los resta.</p>
        </div>
      )}
      {abierto && (
        <>
          <div className="recibos-campos">
            <label>Proveedor<input list="pago-prov-deudores" value={f.proveedor} onChange={set("proveedor")} placeholder="A quién se le paga" /></label>
            <datalist id="pago-prov-deudores">{deudores.map((d) => <option key={d.key} value={d.name}>{d.count} sin pagar</option>)}</datalist>
            <label>Fecha del pago<input type="date" value={f.fecha} onChange={set("fecha")} /></label>
            <label>Forma<select value={f.forma} onChange={set("forma")}>{FORMAS_PAGO_PROVEEDOR.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
            <label>De qué caja o banco<select value={f.cajaId} onChange={set("cajaId")}><option value="">Elegí la caja</option>{activas.map((c) => <option key={c.id} value={c.id}>{c.nombre} ({c.moneda})</option>)}</select></label>
            <label>Importe{caja ? ` (${caja.moneda})` : ""}<input inputMode="decimal" value={f.importe} onChange={set("importe")} placeholder="Bruto" /></label>
            <label>Retenciones<input inputMode="decimal" value={f.retenciones} onChange={set("retenciones")} placeholder="0" /></label>
            {cheque && <label>N° de cheque<input value={f.cheque_nro} onChange={set("cheque_nro")} /></label>}
            {cheque && <label>Banco<input value={f.cheque_banco} onChange={set("cheque_banco")} /></label>}
            {cheque && <label>Fecha de cobro<input type="date" value={f.cheque_fecha_cobro} min={f.fecha} onChange={set("cheque_fecha_cobro")} /></label>}
            <label>Factura o referencia<input value={f.referencia} onChange={set("referencia")} placeholder="Ej.: FA 0003-00001234" /></label>
            <label className="recibos-ancho">Detalle<input value={f.detalle} onChange={set("detalle")} /></label>
            <FileDrop className="recibos-ancho" onFiles={(files) => { setFile(files[0]); setFileKey((n) => n + 1); }}>
              <label>Comprobante (transferencia o foto del cheque) <span className="muted small recibos-soltar-tip">— también podés arrastrarlo</span><input key={fileKey} type="file" accept="application/pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] || null)} /></label>
              {file && <span className="small">Adjunto: <b>{file.name}</b></span>}
            </FileDrop>
          </div>
          <fieldset className="pago-prov-ordenes">
            <legend className="small">Órdenes de compra que cancela</legend>
            {!f.proveedor.trim() ? <p className="muted small">Escribí el proveedor para ver sus órdenes sin pagar.</p>
              : !pagables.length ? <p className="muted small">No hay órdenes de compra sin pagar de este proveedor (o no tenés acceso a Compras). El pago se guarda igual.</p>
                : <ul>{pagables.map((order) => (
                  <li key={order.id}><label className="cobros-inline"><input type="checkbox" checked={f.ordenes.includes(order.id)} onChange={() => toggleOrden(order.id)} /> <b>{order.number}</b> <span className="muted small">{[order.ordered_at && `pedida ${dia(order.ordered_at)}`, order.invoice_ref && `factura ${order.invoice_ref}`, order.currency].filter(Boolean).join(" · ")}</span></label></li>
                ))}</ul>}
          </fieldset>
          {cheque && f.cheque_fecha_cobro && f.cheque_fecha_cobro > f.fecha && <p className="muted small">La caja se descuenta el {dia(fechaDeCaja(f))}, cuando el proveedor cobra el cheque.</p>}
          <div className="recibos-botones">{activas.length ? <button type="button" className="primary" disabled={busy} onClick={guardar}>{busy ? "Guardando…" : "Registrar pago"}</button> : <span className="small muted">Primero creá una caja en «Cajas».</span>}</div>
        </>
      )}
      <Aviso aviso={aviso} />
      {aprob && <UmbralAprobacion aprob={aprob} onSaved={(umbral) => setAprob((current) => ({ ...current, umbral }))} />}
      {datos.error ? <p className="recibos-error">No se pudo leer: {datos.error}</p> : (datos.data?.pagos || []).length > 0 && (
        <div className="table-scroll"><table className="billing-table">
          <thead><tr><th scope="col">N°</th><th scope="col">Fecha</th><th scope="col">Proveedor</th><th scope="col">Forma</th><th scope="col">Órdenes</th><th scope="col" className="num">Neto</th><th scope="col"><span className="visually-hidden">Acciones</span></th></tr></thead>
          <tbody>{datos.data.pagos.map((pago) => (
            <tr key={pago.id} className={pago.anulada ? "is-anulado" : ""}>
              <td data-label="N°">{pago.numero}</td>
              <td data-label="Fecha">{dia(pago.fecha)}{esChequePropio(pago.forma) && pago.cheque_fecha_cobro ? <><br /><span className="muted small">cobra {dia(pago.cheque_fecha_cobro)}</span></> : null}</td>
              <td data-label="Proveedor" className="small">{pago.proveedor}{pago.referencia ? <><br /><span className="muted">{pago.referencia}</span></> : null}</td>
              <td data-label="Forma" className="small">{formaNombre(pago.forma)}{pago.cheque_nro ? ` N° ${pago.cheque_nro}` : ""}{pago.anulada ? " · anulado" : ""}</td>
              <td data-label="Órdenes" className="small">{ordenesTexto(pago) || "—"}</td>
              <td data-label="Neto" className="num">{plata(pago.neto, pago.moneda)}{Number(pago.retenciones) > 0 ? <><br /><span className="muted small">ret. {plata(pago.retenciones, pago.moneda)}</span></> : null}
                {aprob && pideAprobacion(pago, aprob.umbral) && (aprob.aprobados[pago.id]
                  ? <><br /><span className="pago-aprobado">Aprobado · {aprob.aprobados[pago.id].by.split("@")[0]}</span>{aprob.admin && <button type="button" className="danger-link small" onClick={() => aprobar(pago, true)}>Quitar</button>}</>
                  : <><br /><span className="pago-por-aprobar">Falta aprobar</span>{aprob.admin && <button type="button" className="secondary small" onClick={() => aprobar(pago)}>Aprobar</button>}</>)}
              </td>
              <td data-label="" className="pago-prov-acciones">
                {pago.comprobante_path ? <button type="button" className="secondary small" onClick={() => ver(pago)}><Paperclip size={13} aria-hidden="true" /> Comprobante</button>
                  : !pago.anulada && datos.data.ready && <label className="secondary small pago-prov-adjuntar"><Paperclip size={13} aria-hidden="true" /> Adjuntar<input type="file" accept="application/pdf,image/*" onChange={(e) => adjuntar(pago, e.target.files?.[0])} /></label>}
                {!pago.anulada && <button type="button" className="danger-link small" onClick={() => anular(pago)}>Anular</button>}
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}

// 11/12: desde qué monto un pago a proveedor pide la firma de un administrador (lo cambia solo un administrador).
function UmbralAprobacion({ aprob, onSaved }) {
  const [editar, setEditar] = useState(false);
  const [v, setV] = useState(aprob.umbral);
  const [error, setError] = useState("");
  async function guardar() {
    setError("");
    try {
      const response = await adminFetch({ action: "control-admin", op: "umbral-save", umbral: v });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) { setError(data?.error || "No se pudo guardar."); return; }
      onSaved(data.umbral); setEditar(false);
    } catch { setError("Sin conexión con el servidor."); }
  }
  if (!editar) return <p className="muted small">Los pagos desde {plata(aprob.umbral.ARS, "ARS")} o {plata(aprob.umbral.USD, "USD")} piden la aprobación de un administrador (control posterior: el pago se registra igual).{aprob.admin && <> <button type="button" className="danger-link small" onClick={() => setEditar(true)}>Cambiar</button></>}</p>;
  return (
    <div className="cobros-inline">
      <label className="small">Pesos desde <input type="number" min="1" value={v.ARS} onChange={(e) => setV({ ...v, ARS: e.target.value })} /></label>
      <label className="small">Dólares desde <input type="number" min="1" value={v.USD} onChange={(e) => setV({ ...v, USD: e.target.value })} /></label>
      <button type="button" className="primary small" onClick={guardar}>Guardar</button>
      <button type="button" className="secondary small" onClick={() => setEditar(false)}>Cancelar</button>
      {error && <span className="recibos-error">{error}</span>}
    </div>
  );
}
