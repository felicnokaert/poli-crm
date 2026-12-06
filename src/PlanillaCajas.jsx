import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { arToday } from "./cobros-logic.mjs";
import { datosPlanilla, listarCajas } from "./cobros-data.mjs";
import { Aviso, SinBase, dia, plata, useCobros, useLoad } from "./CobrosParts.jsx";
import { MAX_DIAS, acotarRango, armarPlanilla, excelPlanilla, nombreArchivoPlanilla, rangoDeMes } from "./planilla-cajas.mjs";
import { nombreBillete } from "./cash-count.mjs";

// Cobros → Planilla de cajas (06/12, Felipe): la rendición de caja del Mostrador MdP (la del mail) en UNA sola planilla, una fila
// por día hábil, armada en vivo con los cierres guardados y el saldo del sistema de cada día. Las cuentas son las de
// armarRendicion (src/cierre-mostrador.mjs). Pesos y dólares nunca se suman. Máximo 31 días por consulta.

const ESTADO = { cerrado: "Cerrado", parcial: "Parcial", "sin cerrar": "Sin cerrar" };
const mal = (d) => d !== null && d !== undefined && Math.abs(d) >= 0.005;

function Detalle({ d }) {
  const bloque = (b, titulo) => {
    const filas = b.billetes.filter((f) => f.cantidad > 0);
    return (
      <div className="planilla-bloque" key={titulo}>
        <h4>{titulo}</h4>
        {filas.length || b.monedas > 0 ? (
          <ul className="recibos-formas">
            {filas.map((f) => <li key={f.valor}><span>{f.cantidad} × {nombreBillete(f.valor, b.moneda)}</span><span>{plata(f.importe, b.moneda)}</span></li>)}
            {b.monedas > 0 && <li><span>Monedas</span><span>{plata(b.monedas, b.moneda)}</span></li>}
          </ul>
        ) : <p className="small muted">Sin detalle de billetes.</p>}
        <ul className="recibos-formas">
          <li><b>Total físico</b><b>{b.totalFisico === null ? "sin contar" : plata(b.totalFisico, b.moneda)}</b></li>
          {b.moneda === "ARS" ? <>
            <li><span>Caja Resinplast</span><span>{plata(b.resinplast, b.moneda)}</span></li>
            <li><span>Caja Imperpur</span><span>{b.hayImperpur ? plata(b.imperpur, b.moneda) : "sin caja cargada"}</span></li>
          </> : b.cajas.map((c) => <li key={c.id}><span>{c.nombre}</span><span>{plata(c.sistema, b.moneda)}</span></li>)}
          <li><b>Total sistema</b><b>{plata(b.totalSistema, b.moneda)}</b></li>
          <li><b>Diferencia</b><b className={mal(b.diferencia) ? "planilla-mal" : ""}>{b.diferencia === null ? "sin contar" : plata(b.diferencia, b.moneda)}</b></li>
        </ul>
        {b.sinDetalle.length > 0 && <p className="small muted">{b.sinDetalle.join(", ")}: se cerró con el total, sin detalle.</p>}
      </div>
    );
  };
  return <div className="planilla-detalle">{bloque(d.rend.pesos, "Pesos")}{d.rend.dolares && bloque(d.rend.dolares, "Dólares (aparte)")}{d.rend.faltan.length > 0 && <p className="small muted">Sin cerrar: {d.rend.faltan.join(", ")} (va el saldo del sistema).</p>}</div>;
}

export default function PlanillaCajas({ client }) {
  const { db, user, por } = useCobros(client);
  const hoy = arToday();
  const [mes, setMes] = useState(hoy.slice(0, 7));
  const [rango, setRango] = useState(null); // { desde, hasta } si se eligió a mano
  const [abierto, setAbierto] = useState("");
  const [aviso, setAviso] = useState(null);
  const base = rango || rangoDeMes(mes);
  const acot = acotarRango(base.desde, base.hasta, hoy);
  const cajas = useLoad(() => listarCajas(db, { soloActivas: true }), "cajas", !!db);
  const datos = useLoad(() => datosPlanilla(db, acot.desde, acot.hasta, cajas.data), `${acot.desde}|${acot.hasta}|${cajas.data ? 1 : 0}`, !!db && !!cajas.data);
  const planilla = useMemo(() => {
    if (!cajas.data || !datos.data) return null;
    const nombres = user ? { [user.id]: por || "Vos" } : {};
    return armarPlanilla({ desde: acot.desde, hasta: acot.hasta, cajas: cajas.data, cierres: datos.data.cierres, saldosPorDia: datos.data.saldosPorDia, nombres });
  }, [cajas.data, datos.data, acot.desde, acot.hasta, user, por]);
  if (!db) return <SinBase />;
  const bajar = async () => {
    try {
      const ExcelJS = (await import("exceljs")).default;
      const buf = await excelPlanilla(planilla.dias, { desde: acot.desde, hasta: acot.hasta }, ExcelJS);
      const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url; a.download = nombreArchivoPlanilla(acot.desde, acot.hasta); a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setAviso({ texto: `No se pudo armar el Excel: ${e.message || e}`, error: true }); }
  };
  const t = planilla?.totales;
  return (
    <div className="recibos-bandeja planilla-cajas">
      <div className="billing-filters">
        <label className="small">Mes <input type="month" value={rango ? "" : mes} onChange={(e) => { if (e.target.value) { setMes(e.target.value); setRango(null); setAbierto(""); } }} /></label>
        <label className="small">Desde <input type="date" value={acot.desde} max={hoy} onChange={(e) => e.target.value && setRango({ desde: e.target.value, hasta: acot.hasta })} /></label>
        <label className="small">Hasta <input type="date" value={acot.hasta} max={hoy} onChange={(e) => e.target.value && setRango({ desde: acot.desde, hasta: e.target.value })} /></label>
        <button type="button" className="secondary" disabled={!planilla} onClick={bajar}><Download size={15} aria-hidden="true" /> Descargar Excel</button>
      </div>
      <p className="small muted">Una fila por día hábil con la rendición de caja del Mostrador Mar del Plata (la misma que sale por mail). Se actualiza sola con los cierres de «Cierre de caja». Tocá un día para ver los billetes.</p>
      {acot.recortado && <p className="small planilla-aviso">El rango pasaba de {MAX_DIAS} días: se muestran los últimos {MAX_DIAS} (hasta {dia(acot.hasta)}).</p>}
      <Aviso aviso={aviso} />
      {(cajas.loading || datos.loading) && !planilla ? <p className="muted">Cargando…</p>
        : cajas.error || datos.error ? <p className="recibos-error">No se pudo leer: {cajas.error || datos.error}</p>
          : !planilla ? null
            : !planilla.dias.length ? <p className="muted">No hay días con cierre ni movimiento en el Mostrador en este período (o no hay cajas del Mostrador en «Cajas»).</p>
              : <>
                <div className="table-wrap"><table className="planilla-tabla">
                  <thead><tr><th>Día</th><th className="num">Total físico</th><th className="num">Resinplast</th><th className="num">Imperpur</th><th className="num">Total sistema</th><th className="num">Diferencia</th><th className="num">Dólares</th><th>Cerró</th><th>Estado</th></tr></thead>
                  <tbody>{planilla.dias.map((d) => {
                    const open = abierto === d.fecha;
                    const usd = d.dolares;
                    return [
                      <tr key={d.fecha} className="planilla-fila" onClick={() => setAbierto(open ? "" : d.fecha)}>
                        <td data-label="Día"><button type="button" className="secondary" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setAbierto(open ? "" : d.fecha); }}>{dia(d.fecha)}</button></td>
                        <td className="num" data-label="Total físico">{d.fisico === null ? "—" : plata(d.fisico, "ARS")}</td>
                        <td className="num" data-label="Resinplast">{plata(d.resinplast, "ARS")}</td>
                        <td className="num" data-label="Imperpur">{d.hayImperpur ? plata(d.imperpur, "ARS") : "—"}</td>
                        <td className="num" data-label="Total sistema">{plata(d.sistema, "ARS")}</td>
                        <td className={`num ${mal(d.diferencia) ? "planilla-mal" : ""}`} data-label="Diferencia">{d.diferencia === null ? "—" : plata(d.diferencia, "ARS")}</td>
                        <td className="num" data-label="Dólares">{usd ? <span className={mal(usd.diferencia) ? "planilla-mal" : ""}>{usd.totalFisico === null ? `${plata(usd.totalSistema, "USD")} (sist.)` : plata(usd.totalFisico, "USD")}</span> : "—"}</td>
                        <td data-label="Cerró">{d.por.length ? d.por.join(", ") : (d.rend.cerradas ? "otra persona" : "—")}</td>
                        <td data-label="Estado"><span className={`planilla-estado planilla-${d.estado.replace(" ", "-")}`}>{ESTADO[d.estado]}</span></td>
                      </tr>,
                      open && <tr key={`${d.fecha}-d`} className="planilla-detalle-fila"><td colSpan={9}><Detalle d={d} /></td></tr>,
                    ];
                  })}</tbody>
                </table></div>
                <div className="planilla-totales">
                  <b>Totales del período</b>
                  <span>{t.dias} días · {t.cerrados} cerrados · {t.sinCerrar} sin cerrar · {t.conDiferencia} con diferencia</span>
                  <span>Pesos: físico {plata(t.pesos.fisico, "ARS")} · sistema {plata(t.pesos.sistema, "ARS")} · diferencia <b className={mal(t.pesos.diferencia) ? "planilla-mal" : ""}>{plata(t.pesos.diferencia, "ARS")}</b></span>
                  {t.dolares.dias > 0 && <span>Dólares (aparte): físico {plata(t.dolares.fisico, "USD")} · sistema {plata(t.dolares.sistema, "USD")} · diferencia <b className={mal(t.dolares.diferencia) ? "planilla-mal" : ""}>{plata(t.dolares.diferencia, "USD")}</b></span>}
                </div>
              </>}
    </div>
  );
}
