import { useEffect, useState } from "react";
import { CRITERIOS_CAMBIO, TOLERANCIA_USD, arToday, diferenciaCambio, parseMonto, sumarDias, tcEnFecha, textoDiferenciaCambio } from "./cobros-logic.mjs";
import { chequesParaCambio, facturasUsdDe, guardarCriterio, tiposDeCambio } from "./cobros-data.mjs";
import { Aviso, Copiar, SinBase, ars, dia, usd, useCobros, useLoad } from "./CobrosParts.jsx";
import { FILTRO_TIPO_CHEQUE, filtrarPorTipoCheque, formatoCheque, quienDelCheque } from "./cheque-format.mjs";

// Cobros → Diferencia de cambio (03/12, administración): los cheques y e-cheqs largos se acreditan 24-48 h (o semanas)
// después del pago; si el dólar se movió, se propone una nota de débito (el cliente quedó debiendo) o de crédito (pagó de más)
// según el criterio de cada cliente (dólar del día que se acredita, el de la factura —ej. Wilson— o no ajustar). Las diferencias
// chicas (hasta USD 3 por defecto) se perdonan si es buen pagador. Solo propone: la nota se hace en Contabilium. A validar con el contador.

function Calculo({ db, cheque, tcs, sinMigracion, user, onSaved }) {
  const cliente = cheque.pago?.cliente;
  const facturas = useLoad(() => facturasUsdDe(db, { clienteId: cheque.pago?.cliente_id, unidadId: cheque.pago?.unidad_id }), cheque.id);
  const fechaRecibo = cheque.pago?.fecha_operacion;
  const fechaAcred = cheque.estado === "acreditado" && cheque.estado_fecha ? cheque.estado_fecha : cheque.fecha_pago;
  const [f, setF] = useState(() => ({
    criterio: cliente?.criterio_cambio || "acreditacion",
    tolerancia: String(cliente?.tolerancia_usd ?? TOLERANCIA_USD),
    tcRecibo: String(cheque.pago?.tc_aplicado || tcEnFecha(tcs, fechaRecibo)?.venta || "").replace(".", ","),
    tcAcred: String(tcEnFecha(tcs, fechaAcred)?.venta || "").replace(".", ","),
    tcFactura: "",
  }));
  const [aviso, setAviso] = useState(null);
  useEffect(() => {
    const primera = facturas.data?.[0];
    if (primera && !f.tcFactura) setF((x) => ({ ...x, tcFactura: String(primera.tipo_cambio).replace(".", ",") }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facturas.data]);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const d = diferenciaCambio({ importeArs: cheque.importe, tcRecibo: parseMonto(f.tcRecibo), tcAcreditacion: parseMonto(f.tcAcred), tcFactura: parseMonto(f.tcFactura), criterio: f.criterio, toleranciaUsd: parseMonto(f.tolerancia) ?? TOLERANCIA_USD });
  const texto = textoDiferenciaCambio(d, { cliente: cliente?.razon_social || cheque.pago?.cliente_texto || "", empresa: cheque.pago?.unidad?.codigo || "", cheque: `${formatoCheque(cheque, cheque.pago?.tipo)} por ${ars(cheque.importe)}`, criterio: f.criterio });
  const guardar = async () => {
    setAviso(null);
    try { const r = await guardarCriterio(db, cliente.id, { criterio: f.criterio, toleranciaUsd: f.tolerancia }, user); setAviso(r.ok ? { texto: "Criterio guardado en la ficha del cliente." } : { texto: r.aviso, error: true }); if (r.ok) onSaved(); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  return (
    <div className="recibos-editor">
      <div className="recibos-campos">
        <label className="recibos-ancho">Criterio del cliente<select value={f.criterio} onChange={set("criterio")}>{CRITERIOS_CAMBIO.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label>Se perdona hasta (USD)<input inputMode="decimal" value={f.tolerancia} onChange={set("tolerancia")} /></label>
        <label>Dólar del recibo ({dia(fechaRecibo)})<input inputMode="decimal" value={f.tcRecibo} onChange={set("tcRecibo")} /></label>
        {f.criterio === "acreditacion" && <label>Dólar al acreditar ({dia(fechaAcred)})<input inputMode="decimal" value={f.tcAcred} onChange={set("tcAcred")} /></label>}
        {f.criterio === "factura" && <label>Dólar de la factura<input inputMode="decimal" value={f.tcFactura} onChange={set("tcFactura")} /></label>}
      </div>
      {f.criterio === "factura" && (facturas.data || []).length > 0 && <p className="small muted">Facturas en dólares del cliente: {facturas.data.slice(0, 4).map((x) => `${x.tipo} ${x.numero} (TC ${x.tipo_cambio})`).join(" · ")}</p>}
      {d.error ? <p className="small muted">{d.error}</p> : (
        <div className={`cobros-resultado${d.corresponde ? " is-alerta" : ""}`}>
          <p>Dólares imputados: <b>{usd(d.usd)}</b> · diferencia <b>{ars(d.diferenciaArs)}</b> ({usd(d.diferenciaUsd)})</p>
          <p><b>{!d.tipo ? "Sin diferencia: no hay que hacer nota." : d.perdonada ? `Diferencia chica (hasta USD ${f.tolerancia}): se perdona si es buen pagador.` : `Corresponde ${d.tipo === "ND" ? "NOTA DE DÉBITO" : "NOTA DE CRÉDITO"}: neto ${ars(d.neto)} + IVA ${ars(d.iva)} = ${ars(d.total)}`}</b></p>
        </div>
      )}
      <div className="recibos-botones">
        {d.corresponde && <Copiar texto={texto} label="Copiar para Contabilium" className="primary" />}
        {cliente?.id && <button type="button" className="secondary" onClick={guardar}>Guardar criterio en la ficha</button>}
      </div>
      {sinMigracion && <p className="small muted">El criterio todavía no se guarda (falta aplicar la migración 20261203_cobros_app): se usa el normal.</p>}
      <Aviso aviso={aviso} />
    </div>
  );
}

export default function CobrosCambio({ client }) {
  const { db, user } = useCobros(client);
  const [rango, setRango] = useState({ desde: sumarDias(arToday(), -45), hasta: sumarDias(arToday(), 60) });
  const [abierto, setAbierto] = useState("");
  const [tipo, setTipo] = useState("");
  const datos = useLoad(() => chequesParaCambio(db, rango), `${rango.desde}|${rango.hasta}`, !!db);
  const tcs = useLoad(() => tiposDeCambio(db, sumarDias(rango.desde, -60), arToday()), rango.desde, !!db);
  if (!db) return <SinBase />;
  const cheques = filtrarPorTipoCheque(datos.data?.cheques || [], tipo);
  return (
    <div className="recibos-bandeja">
      <p className="small muted">Para cheques y e-cheqs que se cobran días después del pago. Elegí uno: la app trae el dólar BNA de cada día (guardado) y el criterio del cliente, y te dice si va nota de débito, de crédito o nada. Es una propuesta: la nota se hace en Contabilium.</p>
      <div className="billing-filters">
        <label className="small">Cobro desde <input type="date" value={rango.desde} onChange={(e) => e.target.value && setRango((r) => ({ ...r, desde: e.target.value }))} /></label>
        <label className="small">hasta <input type="date" value={rango.hasta} onChange={(e) => e.target.value && setRango((r) => ({ ...r, hasta: e.target.value }))} /></label>
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Cheques o e-cheqs">{FILTRO_TIPO_CHEQUE.map(([id, t]) => <option key={id} value={id}>{t}</option>)}</select>
      </div>
      {datos.loading && !datos.data ? <p className="muted">Cargando…</p> : datos.error ? <p className="recibos-error">No se pudo leer: {datos.error}</p> : !cheques.length ? <p className="muted">No hay cheques ni e-cheqs con fecha de cobro en ese rango.</p> : (
        <div className="recibos-pagos">
          {cheques.map((c) => {
            const open = abierto === c.id;
            const dias = c.pago?.fecha_operacion && c.fecha_pago ? Math.round((Date.parse(`${c.fecha_pago}T12:00:00Z`) - Date.parse(`${c.pago.fecha_operacion}T12:00:00Z`)) / 86400000) : null;
            return (
              <article key={c.id} className={`recibos-pago${open ? " is-open" : ""}`}>
                <header className="recibos-pago-head">
                  <div><span className="recibos-importe">{ars(c.importe)}</span><span className="muted small"> · {formatoCheque(c, c.pago?.tipo)} · pagó {dia(c.pago?.fecha_operacion)} · cobro {dia(c.fecha_pago)}{dias != null ? ` (${dias} días)` : ""}</span></div>
                  <div className="recibos-pago-chips">{c.pago?.unidad?.codigo && <span className="purchasing-chip">{c.pago.unidad.codigo}</span>}{c.pago?.cliente?.criterio_cambio && <span className="purchasing-chip">{CRITERIOS_CAMBIO.find(([k]) => k === c.pago.cliente.criterio_cambio)?.[1].split(" (")[0]}</span>}</div>
                </header>
                <p className="recibos-pago-quien">{(() => { const q = quienDelCheque(c.pago, c.librador_nombre); return <><b className={q.sinCliente ? "muted" : ""}>{q.texto}</b>{q.librador ? <span className="muted small"> · librador {q.librador}</span> : null}</>; })()}</p>
                <div className="recibos-botones"><button type="button" className={open ? "secondary" : "primary"} onClick={() => setAbierto(open ? "" : c.id)}>{open ? "Cerrar" : "Calcular diferencia"}</button></div>
                {open && <Calculo key={`${c.id}|${(tcs.data || []).length}`} db={db} cheque={c} tcs={tcs.data || []} sinMigracion={datos.data?.sinMigracion} user={user} onSaved={datos.reload} />}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
