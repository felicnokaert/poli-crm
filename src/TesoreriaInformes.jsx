// Tesorería → «Informes de la semana» (07/12). Los tres informes que Juan Manuel mandaba a mano cada lunes: tenencias y
// cheques por rango de vencimiento, saldos P8 (Poliocho / Promo) y saldo de MAS TIN (Benosilio y SRL). Solo
// administradores y Gerencia (el servidor contesta 403 al resto y el bloque no se muestra). Lo que la base no tiene se carga
// a mano acá (solo administradores). «Copiar para WhatsApp» y «Mandarme una prueba». Lógica en src/tesoreria-informes.mjs;
// servidor en lib/tesoreria-informes.mjs. Pesos y dólares nunca se suman.
import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { EMPRESAS_MASTIN_LABEL, dosMonedas, fmt, parseImporte, whatsapp } from "./tesoreria-informes.mjs";

const ddmm = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : "");
const TABS = [["tenencias", "Tenencias y cheques"], ["p8", "Saldos P8"], ["mastin", "MAS TIN"]];
const MONEDAS = [["ARS", "Pesos"], ["USD", "Dólares"]];

function CopyButton({ text }) {
  const [ok, setOk] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1600); } catch { setOk(false); }
  };
  return <button type="button" className="secondary" onClick={copy}>{ok ? "Copiado" : "Copiar para WhatsApp"}</button>;
}

function Tenencias({ inf }) {
  return (
    <>
      <h4>Cheques en cartera <small className="muted">· sin depositar ni endosar</small></h4>
      {!inf.total.cantidad ? <p className="muted small">No hay cheques en cartera.</p> : (
        <div className="table-scroll"><table className="sales-history-table gerencia-table tes-table">
          <thead><tr><th scope="col">Vencimiento</th><th scope="col" className="num">Cheques</th><th scope="col" className="num">Pesos</th><th scope="col" className="num">Dólares</th></tr></thead>
          <tbody>
            {inf.rangos.filter((r) => r.cantidad).map((r) => (
              <tr key={r.id} className={r.id === "vencidos" ? "tes-falta" : ""}>
                <td data-label="Vencimiento"><strong>{r.label}</strong></td>
                <td data-label="Cheques" className="num">{r.cantidad}</td>
                <td data-label="Pesos" className="num">{r.total.ARS ? fmt(r.total.ARS, "ARS") : "—"}</td>
                <td data-label="Dólares" className="num">{r.total.USD ? fmt(r.total.USD, "USD") : "—"}</td>
              </tr>
            ))}
            <tr><td data-label="Vencimiento"><strong>Total</strong></td><td data-label="Cheques" className="num">{inf.total.cantidad}</td><td data-label="Pesos" className="num"><strong>{fmt(inf.total.ARS, "ARS")}</strong></td><td data-label="Dólares" className="num"><strong>{fmt(inf.total.USD, "USD")}</strong></td></tr>
          </tbody>
        </table></div>
      )}
      {inf.porEmpresa.length ? (
        <>
          <h4>Por empresa</h4>
          <ul className="tes-inv-lineas small">{inf.porEmpresa.map((e) => <li key={e.empresa}><span>{e.label} · {e.cantidad} {e.cantidad === 1 ? "cheque" : "cheques"}</span><span className="num">{dosMonedas(e)}</span></li>)}</ul>
        </>
      ) : null}
      <h4>Plata disponible por caja y banco</h4>
      {!inf.hayCajas ? <p className="muted small">Sin cajas cargadas en Cobros.</p> : (
        <>
          <ul className="tes-inv-lineas small">{inf.cajas.map((c) => <li key={c.id}><span>{c.nombre} <span className="muted">· {c.grupoLabel}</span></span><span className={`num${Number(c.saldo) < 0 ? " gerencia-down" : ""}`}>{c.saldo == null ? "sin saldo" : fmt(c.saldo, c.moneda)}</span></li>)}</ul>
          <p className="small"><strong>Disponible: {fmt(inf.disponible.ARS, "ARS")} y {fmt(inf.disponible.USD, "USD")}</strong> <span className="muted">(no se suman)</span></p>
        </>
      )}
    </>
  );
}

function Parte({ p, titulo }) {
  return (
    <div className="tes-inv-sinusar">
      <span className="tes-hoy-label">{titulo}</span>
      <ul className="tes-inv-lineas small">
        <li><span>Lo que debemos</span><span className="num">{p.debemos.length ? fmt(p.debemosTotal, p.moneda) : <em className="muted">sin cargar</em>}</span></li>
        {p.debemos.map((d, i) => <li key={i}><span className="muted">– {d.concepto}{d.vence ? ` · vence ${ddmm(d.vence)}` : ""}{d.vencido ? " (vencido)" : ""}</span><span className="num">{fmt(d.monto, p.moneda)}</span></li>)}
        <li><span>Dinero en la calle</span><span className="num"><strong>{fmt(p.calle, p.moneda)}</strong></span></li>
        <li><span className="muted">– Cheques de terceros en cartera</span><span className="num">{fmt(p.cheques, p.moneda)}</span></li>
        <li><span className="muted">– Cobranzas pendientes{p.cobranzasClientes ? ` (${p.cobranzasClientes} clientes)` : ""}</span><span className="num">{p.cobranzas == null ? "no se pudo leer" : fmt(p.cobranzas, p.moneda)}</span></li>
        {p.moneda === "ARS" ? <li><span>SERCOB nos debe</span><span className="num">{p.sercob == null ? "no se pudo leer" : fmt(p.sercob, "ARS")}</span></li> : null}
        {p.aFavorPromo ? <li><span>A favor en la cuenta promo</span><span className="num">{fmt(p.aFavorPromo, p.moneda)}</span></li> : null}
      </ul>
    </div>
  );
}

function P8({ inf }) {
  return (
    <>
      <p className="small"><strong>Cuenta promo con MAS TIN:</strong> {inf.promo.sinCargar ? <em className="muted">sin cargar</em> : inf.promo.texto}{inf.promo.manual?.fecha ? ` (al ${ddmm(inf.promo.manual.fecha)})` : ""}{inf.promo.manual?.nota ? ` · ${inf.promo.manual.nota}` : ""}</p>
      {inf.promo.cajas.length ? <ul className="tes-inv-lineas small">{inf.promo.cajas.map((c) => <li key={c.nombre}><span>Caja {c.nombre}</span><span className="num">{c.saldo == null ? "sin saldo" : fmt(c.saldo, c.moneda)}</span></li>)}</ul> : null}
      <Parte p={inf.parteA} titulo="Parte A · en pesos" />
      <Parte p={inf.parteB} titulo="Parte B · en dólares" />
      {inf.sercob?.sinComision ? <p className="muted small">Ojo: falta cargar la comisión de SERCOB; lo que nos debe se calcula sin descontarla.</p> : null}
    </>
  );
}

function Mastin({ inf }) {
  return (
    <>
      {inf.empresas.map((e) => (
        <div key={e.empresa} className="tes-inv-sinusar">
          <span className="tes-hoy-label">{e.label}</span>
          <ul className="tes-inv-lineas small">
            <li><span>Según Contabilium{e.reporte ? ` (reporte del ${ddmm(e.reporte.fecha)})` : ""}</span><span className="num">{e.reporte ? fmt(e.reporte.saldo, "ARS") : <em className="muted">sin reporte subido</em>}</span></li>
            <li><span>Le debemos (pagos con vencimiento)</span><span className="num">{e.sinPagos ? <em className="muted">sin cargar</em> : dosMonedas(e.totalPagos)}</span></li>
            {e.pagos.map((p, i) => <li key={i}><span className={p.vencido ? "gerencia-down" : "muted"}>– vence {ddmm(p.vence)}{p.vencido ? " (vencido)" : ""}{p.nota ? ` · ${p.nota}` : ""}</span><span className="num">{fmt(p.monto, p.moneda)}</span></li>)}
            {e.aFavor ? <li><span>A favor nuestro</span><span className="num">{fmt(e.aFavor.monto, e.aFavor.moneda)}</span></li> : null}
          </ul>
        </div>
      ))}
      {!inf.reporteLeido ? <p className="muted small">No se pudo leer el reporte de saldos de proveedores (Facturación → Reporte de saldos).</p> : null}
      {inf.sinLiquidar?.cobros ? <p className="muted small">Cobros en cuentas de MAS TIN sin liquidar: {inf.sinLiquidar.cobros} · {fmt(inf.sinLiquidar.monto, "ARS")}.</p> : null}
      <p className="muted small">MAS TIN cobra en pesos: el saldo del reporte de Contabilium se toma como pesos aunque diga «U$S». Positivo = le debemos.</p>
    </>
  );
}

const EMPTY_DEUDA = { concepto: "", monto: "", moneda: "ARS", vence: "" };
const EMPTY_PAGO = { empresa: "POLIPLAST", monto: "", moneda: "ARS", vence: "", nota: "" };

function Carga({ manual, onSave, busy }) {
  const [promo, setPromo] = useState({ estado: manual.promo?.estado || "", monto: manual.promo?.monto ?? "", moneda: manual.promo?.moneda || "USD", fecha: manual.promo?.fecha || "", nota: manual.promo?.nota || "" });
  const [deuda, setDeuda] = useState(EMPTY_DEUDA);
  const [pago, setPago] = useState(EMPTY_PAGO);
  const [favor, setFavor] = useState({ POLIPLAST: manual.mastinFavor?.POLIPLAST?.monto ?? "", BENOSILIO: manual.mastinFavor?.BENOSILIO?.monto ?? "" });
  const save = (patch) => onSave({ ...manual, ...patch });
  const guardarPromo = (event) => {
    event.preventDefault();
    if (!promo.estado) return save({ promo: null });
    return save({ promo: { ...promo, monto: promo.estado === "cero" ? 0 : parseImporte(promo.monto) } });
  };
  const sumarDeuda = async (event) => {
    event.preventDefault();
    const monto = parseImporte(deuda.monto);
    if (!deuda.concepto.trim() || !monto) return;
    if (await save({ deudasP8: [...manual.deudasP8, { ...deuda, monto }] })) setDeuda(EMPTY_DEUDA);
  };
  const sumarPago = async (event) => {
    event.preventDefault();
    const monto = parseImporte(pago.monto);
    if (!monto || !pago.vence) return;
    if (await save({ mastinPagos: [...manual.mastinPagos, { ...pago, monto }] })) setPago({ ...EMPTY_PAGO, empresa: pago.empresa });
  };
  const guardarFavor = (event) => {
    event.preventDefault();
    const out = {};
    for (const key of ["POLIPLAST", "BENOSILIO"]) { const m = parseImporte(favor[key]); if (m) out[key] = { monto: m, moneda: "ARS" }; }
    return save({ mastinFavor: out });
  };
  return (
    <details className="tes-inv-manual">
      <summary><strong>Cargar lo que la app no ve</strong> <span className="muted small">(solo administradores)</span></summary>
      <form className="tes-inv-form" onSubmit={guardarPromo}>
        <label>Cuenta promo con MAS TIN<select value={promo.estado} onChange={(event) => setPromo({ ...promo, estado: event.target.value })}><option value="">Sin cargar</option><option value="cero">Estamos en 0</option><option value="a-favor">A favor nuestro</option><option value="debemos">Le debemos</option></select></label>
        {promo.estado && promo.estado !== "cero" ? <>
          <label>Monto<input inputMode="decimal" value={promo.monto} onChange={(event) => setPromo({ ...promo, monto: event.target.value })} placeholder="380" /></label>
          <label>Moneda<select value={promo.moneda} onChange={(event) => setPromo({ ...promo, moneda: event.target.value })}>{MONEDAS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        </> : null}
        <label>Al día<input type="date" value={promo.fecha} onChange={(event) => setPromo({ ...promo, fecha: event.target.value })} /></label>
        <label>Nota<input value={promo.nota} onChange={(event) => setPromo({ ...promo, nota: event.target.value })} /></label>
        <button type="submit" className="primary" disabled={busy}>Guardar cuenta promo</button>
      </form>

      <h4>Otras deudas de P8</h4>
      {manual.deudasP8.length ? <ul className="tes-inv-lineas small">{manual.deudasP8.map((d, i) => (
        <li key={i}><span>{d.concepto}{d.vence ? ` · vence ${ddmm(d.vence)}` : ""}</span><span className="num">{fmt(d.monto, d.moneda)}</span><button type="button" className="link-button" disabled={busy} onClick={() => save({ deudasP8: manual.deudasP8.filter((_, j) => j !== i) })} aria-label={`Quitar ${d.concepto}`}>Quitar</button></li>
      ))}</ul> : <p className="muted small">Ninguna cargada.</p>}
      <form className="tes-inv-form" onSubmit={sumarDeuda}>
        <label>Qué es<input value={deuda.concepto} onChange={(event) => setDeuda({ ...deuda, concepto: event.target.value })} placeholder="Ej.: proveedor de envases" /></label>
        <label>Monto<input inputMode="decimal" value={deuda.monto} onChange={(event) => setDeuda({ ...deuda, monto: event.target.value })} /></label>
        <label>Moneda<select value={deuda.moneda} onChange={(event) => setDeuda({ ...deuda, moneda: event.target.value })}>{MONEDAS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Vence<input type="date" value={deuda.vence} onChange={(event) => setDeuda({ ...deuda, vence: event.target.value })} /></label>
        <button type="submit" className="secondary" disabled={busy}>Sumar deuda</button>
      </form>

      <h4>Pagos a MAS TIN con vencimiento</h4>
      {manual.mastinPagos.length ? <ul className="tes-inv-lineas small">{manual.mastinPagos.map((p, i) => (
        <li key={i}><span>{EMPRESAS_MASTIN_LABEL[p.empresa]} · vence {ddmm(p.vence)}{p.nota ? ` · ${p.nota}` : ""}</span><span className="num">{fmt(p.monto, p.moneda)}</span><button type="button" className="link-button" disabled={busy} onClick={() => save({ mastinPagos: manual.mastinPagos.filter((_, j) => j !== i) })} aria-label="Quitar pago">Ya se pagó / quitar</button></li>
      ))}</ul> : <p className="muted small">Ninguno cargado.</p>}
      <form className="tes-inv-form" onSubmit={sumarPago}>
        <label>Empresa<select value={pago.empresa} onChange={(event) => setPago({ ...pago, empresa: event.target.value })}>{Object.entries(EMPRESAS_MASTIN_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Monto<input inputMode="decimal" value={pago.monto} onChange={(event) => setPago({ ...pago, monto: event.target.value })} /></label>
        <label>Moneda<select value={pago.moneda} onChange={(event) => setPago({ ...pago, moneda: event.target.value })}>{MONEDAS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Vence<input type="date" required value={pago.vence} onChange={(event) => setPago({ ...pago, vence: event.target.value })} /></label>
        <label>Nota<input value={pago.nota} onChange={(event) => setPago({ ...pago, nota: event.target.value })} placeholder="Ej.: factura 0003-…" /></label>
        <button type="submit" className="secondary" disabled={busy}>Sumar pago</button>
      </form>

      <h4>Saldo a favor con MAS TIN (en pesos)</h4>
      <form className="tes-inv-form" onSubmit={guardarFavor}>
        {Object.entries(EMPRESAS_MASTIN_LABEL).map(([id, label]) => <label key={id}>{label}<input inputMode="decimal" value={favor[id]} onChange={(event) => setFavor({ ...favor, [id]: event.target.value })} placeholder="0" /></label>)}
        <button type="submit" className="secondary" disabled={busy}>Guardar a favor</button>
      </form>
    </details>
  );
}

export function TesoreriaInformes({ fetcher = adminFetch }) {
  const [data, setData] = useState(null);
  const [state, setState] = useState("loading");
  const [error, setError] = useState("");
  const [tab, setTab] = useState("tenencias");
  const [busy, setBusy] = useState(false);
  const [aviso, setAviso] = useState("");

  const call = useCallback(async (body) => {
    const response = await fetcher({ action: "tesoreria-informes", ...body });
    const json = await response.json().catch(() => ({}));
    return { status: response.status, json };
  }, [fetcher]);
  const load = useCallback(async () => {
    try {
      const { status, json } = await call({ op: "read" });
      if (status === 401 || status === 403) { setState("hidden"); return; }
      if (status !== 200) { setError(json.error || "No se pudo leer."); setState("error"); return; }
      setData(json); setState("ready");
    } catch (err) { setError(String(err?.message || err)); setState("error"); }
  }, [call]);
  useEffect(() => { load(); }, [load]);

  if (state === "hidden") return null;
  const head = <h3>Informes de la semana</h3>;
  if (state === "loading") return <div className="tes-inv tes-informes">{head}<p className="muted small">Cargando…</p></div>;
  if (state === "error") return <div className="tes-inv tes-informes">{head}<p className="muted small">No se pudo leer: {error}</p></div>;

  const save = async (manual) => {
    setBusy(true); setAviso("");
    try {
      const { status, json } = await call({ op: "save-manual", manual });
      if (status !== 200) { setAviso(json.error || "No se guardó."); return false; }
      setAviso("Guardado."); await load(); return true;
    } finally { setBusy(false); }
  };
  const prueba = async () => {
    setBusy(true); setAviso("");
    try {
      const { json } = await call({ op: "test-mail" });
      setAviso(json.ok ? `Prueba enviada a ${json.para}.` : json.error || "No salió.");
    } finally { setBusy(false); }
  };
  const inf = data[tab === "p8" ? "p8" : tab];
  const envio = data.envio || {};
  return (
    <div className="tes-inv tes-informes" aria-label="Informes de la semana">
      {head}
      <p className="muted small">Los tres informes de los lunes. {envio.activo ? `Salen solos por mail el lunes a la mañana (o el primer día hábil de la semana) a ${envio.para.join(", ")}.` : "El mail de los lunes está apagado."} Se cambia en Configuración → Datos → Conexiones → Avisos por mail.{envio.dia ? ` Último envío: ${ddmm(envio.dia)}.` : ""}{envio.error ? ` Último intento falló: ${envio.error}` : ""}</p>
      <div className="segmented" role="tablist" aria-label="Informe">
        {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "selected" : ""} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      <div role="tabpanel">
        {tab === "tenencias" ? <Tenencias inf={inf} /> : tab === "p8" ? <P8 inf={inf} /> : <Mastin inf={inf} />}
      </div>
      <div className="tes-inv-actions">
        <CopyButton text={whatsapp(tab, inf, data.today)} />
        {data.canEdit ? <button type="button" className="ghost" disabled={busy} onClick={prueba}>Mandarme una prueba</button> : null}
      </div>
      {data.canEdit ? <Carga key={data.manualAt || "0"} manual={data.manual} onSave={save} busy={busy} /> : <p className="muted small">Lo que dice «sin cargar» lo completa un administrador.</p>}
      {aviso ? <p className="small" role="status">{aviso}</p> : null}
      {data.errores?.length ? <p className="muted small">No se pudo leer: {data.errores.map((text) => text.split(":")[0]).join(", ")}.</p> : null}
    </div>
  );
}
