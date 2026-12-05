// Tesorería → «Proyección de caja a 13 semanas» (07/12). Solo administradores y Gerencia (el servidor contesta 403 al
// resto y el bloque no se muestra). Pesos y dólares por separado, nunca sumados. Las opciones (ventas esperadas, gastos,
// deuda dudosa) se recalculan acá con la misma lógica pura del servidor (src/caja-proyeccion.mjs). Nada se mueve.
import { useCallback, useEffect, useMemo, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { GRUPOS_PROYECCION, OPCIONES_BASE, ORIGENES, SIN_CAJA, aciertos, esSalida, lunes, proyectarCaja, textoRojo } from "./caja-proyeccion.mjs";

const money = (n, moneda = "ARS") => `${Number(n) < 0 ? "−" : ""}${moneda === "USD" ? "USD" : "$"} ${Math.round(Math.abs(Number(n) || 0)).toLocaleString("es-AR")}`;
const ddmm = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : "");
const MONEDA_LABEL = { ARS: "Pesos", USD: "Dólares" };

function Barras({ semanas, moneda }) {
  const max = Math.max(1, ...semanas.map((fila) => Math.abs(fila.saldo)));
  const hayNegativo = semanas.some((fila) => fila.saldo < 0);
  return (
    <div className={`caja-bars${hayNegativo ? " has-neg" : ""}`} role="img" aria-label={`Saldo al final de cada semana en ${MONEDA_LABEL[moneda].toLowerCase()}`}>
      {semanas.map((fila) => {
        const alto = Math.max(2, Math.round((Math.abs(fila.saldo) / max) * 100));
        return (
          <div key={fila.n} className={`caja-bar${fila.saldo < 0 ? " is-neg" : ""}`} title={`Semana ${fila.n} (${ddmm(fila.desde)}): ${money(fila.saldo, moneda)}`}>
            <span className="caja-bar-col"><i style={{ height: `${alto}%` }} /></span>
            <small>{fila.n}</small>
          </div>
        );
      })}
    </div>
  );
}

function FilaSemana({ fila, moneda, abierta, onToggle, rojo }) {
  return (
    <>
      <tr className={`${fila.saldo < 0 ? "is-neg" : ""}${rojo ? " is-first-red" : ""}`}>
        <td data-label="Semana">
          <button type="button" className="link-button" aria-expanded={abierta} onClick={onToggle} disabled={!fila.lineas.length}>
            {fila.n} · {ddmm(fila.desde)} {fila.lineas.length ? (abierta ? "▴" : "▾") : ""}
          </button>
        </td>
        <td data-label="Entra" className="num">{fila.entra ? money(fila.entra, moneda) : "—"}</td>
        <td data-label="Sale" className="num">{fila.sale ? money(-fila.sale, moneda) : "—"}</td>
        <td data-label="Saldo final" className={`num${fila.saldo < 0 ? " gerencia-down" : ""}`}><strong>{money(fila.saldo, moneda)}</strong></td>
      </tr>
      {abierta ? (
        <tr className="caja-lineas"><td colSpan={4}>
          <ul>{fila.lineas.slice(0, 12).map((linea, index) => (
            <li key={index}>
              <span className="muted small">{ORIGENES[linea.origen] || linea.origen}</span>
              <span className="caja-linea-txt">{linea.texto}{linea.atrasado ? " · atrasado" : ""}{linea.vencido ? " · vencido" : ""}</span>
              <span className={`num${esSalida(linea.origen) ? " gerencia-down" : ""}`}>{money(esSalida(linea.origen) ? -linea.monto : linea.monto, moneda)}</span>
            </li>
          ))}</ul>
          {fila.lineas.length > 12 ? <p className="muted small">Y {fila.lineas.length - 12} más.</p> : null}
        </td></tr>
      ) : null}
    </>
  );
}

function Aciertos({ data, today }) {
  const actual = data.saldoInicial ? { semana: lunes(today), dia: today, inicial: data.saldoInicial } : null;
  const result = aciertos(data.historial || [], actual);
  return (
    <div className="caja-aciertos">
      <h4>Cómo nos fue con lo que proyectamos</h4>
      <p className="muted small">Una vez por semana la app guarda lo que esta pantalla decía que iba a haber en caja; cuando llegan esas semanas, lo compara con la plata que hubo de verdad, así sabemos cuánto confiar en la proyección.</p>
      {!result.filas.length ? (
        <p className="muted small">Todavía no hay con qué comparar{(data.historial || []).length ? ` (ya hay ${data.historial.length === 1 ? "1 semana guardada" : `${data.historial.length} semanas guardadas`})` : ""}: se guarda cuando un administrador abre esta pantalla y desde la semana que viene se ve cuánto le erramos.</p>
      ) : (
        <>
          {result.resumen.length ? (
            <p className="small">{result.resumen.map((row) => `A ${row.semanas === 1 ? "1 semana" : `${row.semanas} semanas`}: le erramos en promedio ${money(row.ARS, "ARS")} y ${money(row.USD, "USD")} (${row.n} ${row.n === 1 ? "comparación" : "comparaciones"})`).join(" · ")}.</p>
          ) : null}
          <div className="table-scroll"><table className="sales-history-table gerencia-table caja-table">
            <thead><tr><th scope="col">Lo dijimos el</th><th scope="col">Para la semana</th><th scope="col" className="num">Pesos: dijimos / hubo</th><th scope="col" className="num">Dólares: dijimos / hubo</th></tr></thead>
            <tbody>{result.filas.slice(0, 8).map((fila) => (
              <tr key={`${fila.hecha}-${fila.para}`}>
                <td data-label="Lo dijimos el">{ddmm(fila.hecha)}</td>
                <td data-label="Para la semana">{ddmm(fila.para)} <small className="muted">({fila.semanas} sem.)</small></td>
                <td data-label="Pesos" className="num">{money(fila.ARS.proyectado)} / {money(fila.ARS.real)}</td>
                <td data-label="Dólares" className="num">{money(fila.USD.proyectado, "USD")} / {money(fila.USD.real, "USD")}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </>
      )}
    </div>
  );
}

function SueldosAviso({ sueldos }) {
  if (!sueldos) return null;
  if (sueldos.missing) return <p className="muted small">• Sueldos: todavía no se restan. Falta preparar la base para que RRHH cargue la escala del convenio (lo hace un administrador).</p>;
  if (!sueldos.configurada) return <p className="muted small">• Sueldos: todavía no se restan. RRHH tiene que cargar la escala del convenio en RRHH → Sueldos; mientras tanto podés cargarlos a mano como compromiso.</p>;
  if (!sueldos.proximo) return <p className="muted small">• Sueldos: la escala está, pero a nadie le alcanza para calcular ({sueldos.faltan} sin categoría o sin montos). Lo completa RRHH.</p>;
  return (
    <p className="muted small">
      • Sueldos del {ddmm(sueldos.proximo.fecha)}: {money(sueldos.proximo.total)} con cargas ({sueldos.proximo.empresas.map((e) => `${e.empresa} ${money(e.total)}`).join(" · ")}).
      {sueldos.faltan ? ` Faltan ${sueldos.faltan} ${sueldos.faltan === 1 ? "persona" : "personas"} sin datos: el total queda corto.` : ""}
      {sueldos.sinCargas ? " Sin el % de cargas sociales cargado." : ""}
    </p>
  );
}

export function CajaProyeccion({ fetcher = adminFetch }) {
  const [data, setData] = useState(null);
  const [state, setState] = useState("loading");
  const [error, setError] = useState("");
  const [moneda, setMoneda] = useState("ARS");
  const [opciones, setOpciones] = useState(OPCIONES_BASE);
  const [abierta, setAbierta] = useState(0);

  const load = useCallback(async () => {
    try {
      const response = await fetcher({ action: "caja-proyeccion", op: "read" });
      const json = await response.json().catch(() => ({}));
      if (response.status === 401 || response.status === 403) { setState("hidden"); return; }
      if (response.status !== 200) { setError(json.error || "No se pudo leer."); setState("error"); return; }
      setData(json); setState("ready");
    } catch (err) { setError(String(err?.message || err)); setState("error"); }
  }, [fetcher]);
  useEffect(() => { load(); }, [load]);

  const proy = useMemo(() => (data ? proyectarCaja(data, opciones) : null), [data, opciones]);

  if (state === "hidden") return null;
  if (state === "loading") return <div className="caja-proy"><h3>Proyección de caja a 13 semanas</h3><p className="muted small">Calculando…</p></div>;
  if (state === "error") return <div className="caja-proy"><h3>Proyección de caja a 13 semanas</h3><p className="muted small">No se pudo leer: {error}</p></div>;

  const vista = proy[moneda];
  const rojo = textoRojo(proy, moneda);
  const otraRojo = textoRojo(proy, moneda === "ARS" ? "USD" : "ARS");
  const toggle = (key) => (event) => setOpciones((current) => ({ ...current, [key]: event.target.checked }));
  const dudoso = proy.dudoso[moneda];
  const grupoLabel = GRUPOS_PROYECCION.find((g) => g.id === opciones.grupo)?.label || "Todas las cajas";
  return (
    <div className="caja-proy">
      <h3>Proyección de caja a 13 semanas</h3>
      <p className="muted small">Lo que hay hoy, lo que esperamos cobrar y lo que tenemos que pagar, semana por semana (lunes a domingo). Pesos y dólares van por separado.</p>
      <div className="caja-proy-head">
        <div className="segmented" role="tablist" aria-label="Moneda">
          {["ARS", "USD"].map((id) => (
            <button key={id} type="button" role="tab" aria-selected={moneda === id} className={moneda === id ? "selected" : ""} onClick={() => { setMoneda(id); setAbierta(0); }}>
              {MONEDA_LABEL[id]}{proy[id].rojo ? " ⚠" : ""}
            </button>
          ))}
        </div>
        <div className="caja-proy-opts">
          <label className="small"><input type="checkbox" checked={opciones.ventas} onChange={toggle("ventas")} /> Sumar ventas esperadas</label>
          <label className="small"><input type="checkbox" checked={opciones.gastos} onChange={toggle("gastos")} /> Restar gastos habituales</label>
          <label className="small"><input type="checkbox" checked={opciones.dudoso} onChange={toggle("dudoso")} /> Contar deuda dudosa</label>
          <label className="small caja-proy-grupo">Caja{" "}
            <select value={opciones.grupo} onChange={(event) => { setOpciones((current) => ({ ...current, grupo: event.target.value })); setAbierta(0); }}>
              {GRUPOS_PROYECCION.map((g) => <option key={g.id || "todas"} value={g.id}>{g.label}</option>)}
            </select>
          </label>
        </div>
      </div>
      {opciones.grupo ? <p className="muted small">Viendo solo «{grupoLabel}»: {opciones.grupo === SIN_CAJA ? "lo que todavía no tiene caja (cobros de clientes, cheques en cartera, órdenes de compra, sueldos y gastos o compromisos sin caja elegida). Arranca de 0." : "su saldo de hoy y lo que entra o sale por esa caja (compromisos y gastos con esa caja, pagos diferidos)."}</p> : null}

      {data.saldoInicial ? null : <p className="form-notice">No se pudo leer lo disponible en las cajas: la proyección arranca de 0.</p>}
      {rojo ? <p className="caja-rojo" role="status">⚠ {rojo}</p> : <p className="caja-ok small">En {MONEDA_LABEL[moneda].toLowerCase()} no queda en rojo en las próximas 13 semanas.</p>}
      {otraRojo ? <p className="muted small">Ojo, en {moneda === "ARS" ? "dólares" : "pesos"}: {otraRojo}</p> : null}

      <dl className="caja-resumen">
        <div><dt>Hoy</dt><dd>{money(vista.inicial, moneda)}</dd></div>
        <div><dt>Entra</dt><dd>{money(vista.entra, moneda)}</dd></div>
        <div><dt>Sale</dt><dd>{money(-vista.sale, moneda)}</dd></div>
        <div className="is-total"><dt>En 13 semanas</dt><dd className={vista.final < 0 ? "gerencia-down" : ""}>{money(vista.final, moneda)}</dd></div>
      </dl>

      <Barras semanas={vista.semanas} moneda={moneda} />

      <div className="table-scroll"><table className="sales-history-table gerencia-table caja-table">
        <thead><tr><th scope="col">Semana</th><th scope="col" className="num">Entra</th><th scope="col" className="num">Sale</th><th scope="col" className="num">Saldo final</th></tr></thead>
        <tbody>{vista.semanas.map((fila) => (
          <FilaSemana key={fila.n} fila={fila} moneda={moneda} rojo={vista.rojo?.n === fila.n} abierta={abierta === fila.n} onToggle={() => setAbierta(abierta === fila.n ? 0 : fila.n)} />
        ))}</tbody>
      </table></div>

      {dudoso > 0.5 ? <p className="muted small">Deuda dudosa (más de 90 días): {money(dudoso, moneda)} {opciones.dudoso ? "— sumada en la semana 2." : "— no se cuenta."}</p> : null}
      {data.atrasado?.[moneda] > 0.5 ? <p className="muted small">Facturas ya atrasadas (menos de 90 días): {money(data.atrasado[moneda], moneda)}, se esperan en la semana 2.</p> : null}
      <SueldosAviso sueldos={data.sueldos} />
      {(data.gastosExcluidos || []).length ? (
        <p className="muted small">• Para no contarlo dos veces, «Gastos habituales» no suma: {data.gastosExcluidos.map((e) => `${e.nombre} (${e.motivo})`).join("; ")}.</p>
      ) : null}
      {(data.avisos || []).map((aviso) => <p key={aviso} className="muted small">• {aviso}</p>)}
      {data.errores?.length ? <p className="muted small">No se pudo leer: {data.errores.map((e) => e.split(":")[0]).join(", ")}.</p> : null}

      <details className="caja-como">
        <summary className="small">Cómo se calcula</summary>
        <ul className="small">
          <li>Hoy = «Disponible hoy» (cajas de las empresas, Mostrador y bancos).</li>
          <li>Entra: cheques en cartera en su fecha de pago (los vencidos, esta semana); lo que nos deben los clientes según cuánto tarda cada uno en pagar ({data.dias?.conHistoria || 0} clientes con historia; el resto, 30 días). Contabilium no da el día del cobro: se toma el día en que la copia vio el saldo en 0.</li>
          <li>Ventas esperadas (opcional): el ritmo de las últimas 8 semanas, cobrado a los {data.demoraVentas} días habituales; sin Mercado Libre.</li>
          <li>Sale: cheques propios y pagos diferidos, órdenes de compra sin pagar en su fecha de llegada (costo cargado), compromisos cargados a mano (los mensuales se repiten; salen de la caja elegida), sueldos y gastos al ritmo de las últimas 12 semanas (cada uno de su caja; sin la categoría que ya está como compromiso).</li>
          <li>Sueldos: los calcula RRHH con la escala del convenio, las paritarias y el último recibo de cada persona, más las cargas del empleador. Se restan el primer día hábil de cada mes (el sueldo del mes anterior) y el aguinaldo hasta el 30/6 y el 18/12. Acá se ve solo el total por empresa.</li>
          <li>No cuenta: lo que SERCOB nos debe ni lo que falta liquidarle a MAS TIN (sin fecha), ni Mercado Libre. Es una estimación: no mueve plata ni escribe en el banco o Contabilium.</li>
        </ul>
      </details>

      <Aciertos data={data} today={data.today} />
    </div>
  );
}
