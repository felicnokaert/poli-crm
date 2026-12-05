// RRHH → Sueldos (07/12). Lo ve solo quien puede ver RRHH (la base lo decide: puede_ver_rrhh). RRHH carga la escala del
// CCT 797/22 por categoría (remunerativo y no remunerativo), las paritarias (% por mes), las cargas del empleador y, por
// persona, su categoría y el último recibo; la app estima el sueldo de cada uno y el total por empresa. La proyección de
// caja de Tesorería usa SOLO el total por empresa. Lógica en src/rrhh-sueldos.mjs.
import { useEffect, useMemo, useState } from "react";
import { useSueldosData } from "./rrhh-data.js";
import {
  AYUDA_ESCALA, CONFIG_VACIA, CONVENIO, EJEMPLO, PARTES, cerradosDe, cleanConfig, cleanDatosLegajo, empresaDe, hayConQueCalcular,
  mesAnterior, mesMas, mesNombre, nominaDelMes, primerDiaHabil, ymOf,
} from "./rrhh-sueldos.mjs";

const money = (n) => `$ ${Math.round(Number(n) || 0).toLocaleString("es-AR")}`;
const ddmm = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "");
const num = (v) => (v == null || v === "" ? "" : String(v).replace(".", ","));

/** Próximo pago (primer día hábil de este mes si todavía no pasó; si no, el del mes que viene) y el mes que paga. */
function proximoPago(hoy, cerrados) {
  let mes = ymOf(hoy);
  let fecha = primerDiaHabil(mes, cerrados);
  if (fecha < hoy) { mes = mesMas(mes, 1); fecha = primerDiaHabil(mes, cerrados); }
  return { fecha, devengado: mesAnterior(mes) };
}

function ConfigForm({ config, onSave, ejemplo, busy }) {
  const [draft, setDraft] = useState(() => toDraft(config));
  useEffect(() => { setDraft(toDraft(config)); }, [config]);
  const setRow = (i, key, value) => setDraft((d) => ({ ...d, escala: d.escala.map((row, j) => (j === i ? { ...row, [key]: value } : row)) }));
  const setPar = (i, key, value) => setDraft((d) => ({ ...d, paritarias: d.paritarias.map((row, j) => (j === i ? { ...row, [key]: value } : row)) }));
  const submit = (event) => { event.preventDefault(); onSave(cleanConfig({ ...draft, escala: draft.escala.filter((row) => row.categoria.trim()) })); };
  return (
    <form className="rrhh-sueldos-config" onSubmit={submit}>
      <h4>Escala del convenio ({CONVENIO}) {ejemplo ? <span className="rrhh-sueldos-tag">ejemplo</span> : null}</h4>
      <p className="muted small">{AYUDA_ESCALA} Cargá el básico de cada categoría separado en remunerativo y no remunerativo, como en el recibo.</p>
      <div className="table-scroll"><table className="sales-history-table rrhh-sueldos-table">
        <thead><tr><th scope="col">Categoría</th><th scope="col" className="num">Remunerativo</th><th scope="col" className="num">No remunerativo</th><th scope="col"><span className="visually-hidden">Quitar</span></th></tr></thead>
        <tbody>{draft.escala.map((row, i) => (
          <tr key={i}>
            <td data-label="Categoría"><input aria-label="Categoría" value={row.categoria} onChange={(e) => setRow(i, "categoria", e.target.value)} placeholder="Ej.: Operario calificado" /></td>
            <td data-label="Remunerativo" className="num"><input aria-label="Remunerativo" inputMode="decimal" value={row.remunerativo} onChange={(e) => setRow(i, "remunerativo", e.target.value)} placeholder="de la escala" /></td>
            <td data-label="No remunerativo" className="num"><input aria-label="No remunerativo" inputMode="decimal" value={row.noRemunerativo} onChange={(e) => setRow(i, "noRemunerativo", e.target.value)} placeholder="de la escala" /></td>
            <td><button type="button" className="link-button" onClick={() => setDraft((d) => ({ ...d, escala: d.escala.filter((_, j) => j !== i) }))}>Quitar</button></td>
          </tr>
        ))}</tbody>
      </table></div>
      <button type="button" className="ghost" onClick={() => setDraft((d) => ({ ...d, escala: [...d.escala, { categoria: "", remunerativo: "", noRemunerativo: "" }] }))}>+ Sumar categoría</button>

      <div className="rrhh-sueldos-grid">
        <label>Escala vigente desde (mes)<input type="month" value={draft.escalaDesde} onChange={(e) => setDraft({ ...draft, escalaDesde: e.target.value })} /></label>
        <label>Cargas sociales del empleador (%)<input inputMode="decimal" value={draft.cargasPct} onChange={(e) => setDraft({ ...draft, cargasPct: e.target.value })} placeholder="la que informe el contador" /></label>
        <label>Aportes del empleado (%)<input inputMode="decimal" value={draft.aportesPct} onChange={(e) => setDraft({ ...draft, aportesPct: e.target.value })} /></label>
        <label>Antigüedad por año (%)<input inputMode="decimal" value={draft.antiguedadPct} onChange={(e) => setDraft({ ...draft, antiguedadPct: e.target.value })} placeholder="si la escala lo define" /></label>
        <label className="rrhh-check"><input type="checkbox" checked={draft.sac} onChange={(e) => setDraft({ ...draft, sac: e.target.checked })} /> Contar el aguinaldo (junio y diciembre)</label>
      </div>
      <p className="muted small">Las cargas se aplican solo a lo remunerativo. Los aportes del empleado (17 % de ley: jubilación, PAMI y obra social) sirven para pasar un neto cobrado a bruto.</p>

      <h4>Paritarias</h4>
      <p className="muted small">Cada aumento con el mes desde el que rige. Se acumulan: 3 % en enero y 2 % en febrero dan 5,06 % en febrero.</p>
      {draft.paritarias.map((row, i) => (
        <div key={i} className="rrhh-sueldos-par">
          <label>Mes<input type="month" value={row.mes} onChange={(e) => setPar(i, "mes", e.target.value)} /></label>
          <label>Aumento (%)<input inputMode="decimal" value={row.pct} onChange={(e) => setPar(i, "pct", e.target.value)} /></label>
          <label>Sobre<select value={row.aplica} onChange={(e) => setPar(i, "aplica", e.target.value)}>{PARTES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
          <button type="button" className="link-button" onClick={() => setDraft((d) => ({ ...d, paritarias: d.paritarias.filter((_, j) => j !== i) }))}>Quitar</button>
        </div>
      ))}
      <button type="button" className="ghost" onClick={() => setDraft((d) => ({ ...d, paritarias: [...d.paritarias, { mes: "", pct: "", aplica: "ambos" }] }))}>+ Sumar paritaria</button>
      <div className="rrhh-sueldos-actions">
        <button type="submit" className="primary" disabled={busy}>{ejemplo ? "Probar (no se guarda)" : "Guardar escala y paritarias"}</button>
      </div>
    </form>
  );
}

function toDraft(config) {
  const c = config || CONFIG_VACIA;
  return {
    escala: (c.escala || []).map((row) => ({ categoria: row.categoria, remunerativo: num(row.remunerativo), noRemunerativo: num(row.noRemunerativo) })),
    escalaDesde: c.escalaDesde || "",
    paritarias: (c.paritarias || []).map((row) => ({ mes: row.mes, pct: num(row.pct), aplica: row.aplica || "ambos" })),
    cargasPct: num(c.cargasPct), aportesPct: num(c.aportesPct), antiguedadPct: num(c.antiguedadPct), sac: c.sac !== false,
  };
}

function PersonaForm({ legajo, datos, categorias, onSave, onCancel, busy }) {
  const [form, setForm] = useState(() => ({
    categoria: datos?.categoria || "", remunerativo_manual: num(datos?.remunerativo_manual), no_remunerativo_manual: num(datos?.no_remunerativo_manual),
    ultimo_bruto: num(datos?.ultimo_bruto), ultimo_neto: num(datos?.ultimo_neto), ultimo_periodo: datos?.ultimo_periodo || "",
  }));
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const submit = (event) => {
    event.preventDefault();
    onSave(cleanDatosLegajo({ ...form, legajo_id: legajo.id }));
  };
  return (
    <form className="rrhh-sueldos-persona" onSubmit={submit}>
      <label>Categoría<select value={form.categoria} onChange={set("categoria")}><option value="">Sin categoría</option>{categorias.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
      <label>Fuera de convenio: remunerativo<input inputMode="decimal" value={form.remunerativo_manual} onChange={set("remunerativo_manual")} placeholder="solo si no va por escala" /></label>
      <label>Fuera de convenio: no remunerativo<input inputMode="decimal" value={form.no_remunerativo_manual} onChange={set("no_remunerativo_manual")} /></label>
      <label>Último bruto cobrado<input inputMode="decimal" value={form.ultimo_bruto} onChange={set("ultimo_bruto")} placeholder="total de haberes" /></label>
      <label>o último neto cobrado<input inputMode="decimal" value={form.ultimo_neto} onChange={set("ultimo_neto")} /></label>
      <label>De qué mes<input type="month" value={form.ultimo_periodo} onChange={set("ultimo_periodo")} /></label>
      <div className="rrhh-sueldos-actions">
        <button type="submit" className="primary" disabled={busy}>Guardar</button>
        <button type="button" className="ghost" onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}

function FilaPersona({ fila, legajo, datos, categorias, abierta, onToggle, onSave, busy }) {
  return (
    <>
      <tr className={fila.falta ? "is-missing" : ""}>
        <td data-label="Persona"><button type="button" className="link-button" aria-expanded={abierta} onClick={onToggle}>{fila.nombre || legajo.id}</button><div className="muted small">{fila.categoria || (fila.fuente === "manual" ? "fuera de convenio" : "")}</div></td>
        <td data-label="Empresa" className="small">{fila.empresa}</td>
        {fila.falta ? (
          <td colSpan={5} data-label="Estimado" className="muted small">Falta: {fila.falta}</td>
        ) : (
          <>
            <td data-label="Remunerativo" className="num">{money(fila.rem + fila.antig)}{fila.antig ? <div className="muted small">antig. {money(fila.antig)}</div> : null}</td>
            <td data-label="No remunerativo" className="num">{money(fila.noRem)}</td>
            <td data-label="Cargas" className="num">{money(fila.cargas)}</td>
            <td data-label="Costo empresa" className="num"><strong>{money(fila.total)}</strong></td>
            <td data-label="Ajuste" className="small">{fila.ref ? `× ${String(fila.factor).replace(".", ",")} (recibo ${fila.ref.periodo.slice(5)}/${fila.ref.periodo.slice(2, 4)})` : "sin recibo"}{fila.raro ? " ⚠ revisar" : ""}</td>
          </>
        )}
      </tr>
      {abierta ? <tr><td colSpan={7}><PersonaForm legajo={legajo} datos={datos} categorias={categorias} onSave={onSave} onCancel={onToggle} busy={busy} /></td></tr> : null}
    </>
  );
}

export function RrhhSueldos({ supabase = null, legajos = [], hoy = "", feriadosLista = [] }) {
  const store = useSueldosData(supabase, Boolean(supabase));
  const [ejemplo, setEjemplo] = useState(null);
  const [abierta, setAbierta] = useState("");
  const [busy, setBusy] = useState(false);
  const [aviso, setAviso] = useState("");
  const cerrados = useMemo(() => cerradosDe(feriadosLista), [feriadosLista]);
  const pago = proximoPago(hoy, cerrados);
  const [mes, setMes] = useState(pago.devengado);

  const config = useMemo(() => (ejemplo ? ejemplo.config : cleanConfig(store.config?.datos || {})), [ejemplo, store.config]);
  const datosLista = ejemplo ? ejemplo.datos : store.datos;
  const recibos = ejemplo ? [] : store.recibos;
  const nomina = useMemo(() => nominaDelMes({ legajos, datosLista, recibos, config, mes }), [legajos, datosLista, recibos, config, mes]);
  const categorias = config.escala.map((row) => row.categoria);
  const datosPor = new Map(datosLista.map((row) => [row.legajo_id, row]));
  const legajoPor = new Map(legajos.map((l) => [l.id, l]));

  const verEjemplo = () => {
    const activos = legajos.filter((l) => l.estado !== "baja");
    setEjemplo({ config: cleanConfig(EJEMPLO.config), datos: activos.map((l, i) => ({ legajo_id: l.id, categoria: i % 2 ? "Ejemplo B" : "Ejemplo A" })) });
  };
  const saveConfig = async (next) => {
    if (ejemplo) { setEjemplo({ ...ejemplo, config: next }); setAviso("Ejemplo actualizado (no se guarda)."); return; }
    setBusy(true); const r = await store.saveConfig(next); setBusy(false);
    setAviso(r.ok ? "Escala y paritarias guardadas." : `No se guardó: ${r.error}`);
  };
  const saveDatos = async (row) => {
    if (ejemplo) { setEjemplo({ ...ejemplo, datos: [...ejemplo.datos.filter((d) => d.legajo_id !== row.legajo_id), row] }); setAbierta(""); return; }
    setBusy(true); const r = await store.saveDatos(row); setBusy(false);
    if (r.ok) setAbierta(""); else setAviso(`No se guardó: ${r.error}`);
  };

  if (store.status.loading && !ejemplo) return <section className="panel"><p className="muted">Leyendo sueldos…</p></section>;
  if ((store.status.missing || !supabase) && !ejemplo) {
    return (
      <section className="panel rrhh-sueldos">
        <h3>Sueldos</h3>
        <p className="form-notice">Falta preparar la base para guardar la escala y los sueldos (migración <code>20261207_rrhh_sueldos.sql</code>, la aplica un administrador con el OK de Felipe). Hasta entonces la proyección de caja no resta sueldos.</p>
        <p className="muted small">Podés ver cómo funciona con números de EJEMPLO (inventados, no se guardan).</p>
        <button type="button" className="ghost" onClick={verEjemplo}>Ver un ejemplo</button>
      </section>
    );
  }

  const listo = hayConQueCalcular(config, datosLista);
  return (
    <section className="panel rrhh-sueldos">
      <h3>Sueldos {ejemplo ? <span className="rrhh-sueldos-tag">ejemplo · no se guarda</span> : null}</h3>
      <p className="muted small">Estimado de lo que cuesta cada persona: escala del convenio + paritarias + antigüedad, ajustado por su último recibo, más las cargas del empleador. La proyección de caja de Tesorería resta solo el <b>total por empresa</b> el primer día hábil de cada mes (el próximo: {ddmm(pago.fecha)}, sueldo de {mesNombre(pago.devengado)}). Nadie fuera de RRHH ve el sueldo de una persona.</p>
      {store.status.error ? <p className="form-warning">{store.status.error}</p> : null}
      {ejemplo ? <p className="form-notice">Estás viendo números de ejemplo (inventados). <button type="button" className="link-button" onClick={() => setEjemplo(null)}>Salir del ejemplo</button></p> : null}

      <div className="rrhh-sueldos-head">
        <label className="small">Sueldo del mes <input type="month" value={mes} onChange={(e) => setMes(e.target.value || pago.devengado)} /></label>
        {!listo ? <span className="muted small">Cargá la escala abajo (o un sueldo a mano) para ver los números.</span> : null}
      </div>

      {listo ? (
        <>
          <dl className="caja-resumen rrhh-sueldos-total">
            <div><dt>Personas con estimado</dt><dd>{nomina.total.personas}</dd></div>
            <div><dt>Remunerativo</dt><dd>{money(nomina.total.rem + nomina.total.antig)}</dd></div>
            <div><dt>No remunerativo</dt><dd>{money(nomina.total.noRem)}</dd></div>
            <div className="is-total"><dt>Costo empresa</dt><dd>{money(nomina.total.total)}</dd></div>
          </dl>
          {nomina.faltan.length ? <p className="form-notice">Faltan datos de {nomina.faltan.length} {nomina.faltan.length === 1 ? "persona" : "personas"}: {nomina.faltan.map((f) => f.nombre).join(", ")}. El total queda corto hasta completarlos.</p> : null}
          {nomina.sinCargas ? <p className="muted small">Sin el % de cargas sociales: el costo empresa no las incluye.</p> : null}
          <h4>Por empresa</h4>
          <div className="table-scroll"><table className="sales-history-table rrhh-sueldos-table">
            <thead><tr><th scope="col">Empresa</th><th scope="col" className="num">Personas</th><th scope="col" className="num">Remunerativo</th><th scope="col" className="num">No remunerativo</th><th scope="col" className="num">Cargas</th><th scope="col" className="num">Costo empresa</th></tr></thead>
            <tbody>{nomina.empresas.map((e) => (
              <tr key={e.empresa}>
                <td data-label="Empresa">{e.empresa}</td>
                <td data-label="Personas" className="num">{e.personas}</td>
                <td data-label="Remunerativo" className="num">{money(e.rem + e.antig)}</td>
                <td data-label="No remunerativo" className="num">{money(e.noRem)}</td>
                <td data-label="Cargas" className="num">{money(e.cargas)}</td>
                <td data-label="Costo empresa" className="num"><strong>{money(e.total)}</strong></td>
              </tr>
            ))}</tbody>
          </table></div>
        </>
      ) : null}

      <h4>Por persona</h4>
      <p className="muted small">Tocá el nombre para elegir la categoría, cargar el sueldo si está fuera de convenio o anotar el último bruto o neto que cobró (la app ajusta el estimado con eso).</p>
      <div className="table-scroll"><table className="sales-history-table rrhh-sueldos-table">
        <thead><tr><th scope="col">Persona</th><th scope="col">Empresa</th><th scope="col" className="num">Remunerativo</th><th scope="col" className="num">No remunerativo</th><th scope="col" className="num">Cargas</th><th scope="col" className="num">Costo empresa</th><th scope="col">Ajuste</th></tr></thead>
        <tbody>{nomina.filas.map((fila) => (
          <FilaPersona key={fila.legajo_id} fila={fila} legajo={legajoPor.get(fila.legajo_id) || { id: fila.legajo_id }} datos={datosPor.get(fila.legajo_id)} categorias={categorias}
            abierta={abierta === fila.legajo_id} onToggle={() => setAbierta(abierta === fila.legajo_id ? "" : fila.legajo_id)} onSave={saveDatos} busy={busy} />
        ))}</tbody>
      </table></div>
      {legajos.some((l) => !l.razon_social && l.estado !== "baja") ? <p className="muted small">Hay personas sin razón social en su legajo: van como «{empresaDe({})}». Completala en Personas.</p> : null}

      <ConfigForm config={config} onSave={saveConfig} ejemplo={Boolean(ejemplo)} busy={busy} />
      {aviso ? <p className="small" role="status">{aviso}</p> : null}

      <details className="rrhh-plan">
        <summary className="small">Qué viene: recibos y horas extras</summary>
        <ol className="small">
          <li><b>Recibos de sueldo.</b> Se suben los PDF; se leen período, bruto, neto y conceptos y se guardan por persona (la estimación se ajusta sola con el último). RRHH revisa antes de confirmar.</li>
          <li><b>Horas extras.</b> Del recibo (50 % y 100 %) y del Fichero; se comparan y se marca la diferencia.</li>
          <li><b>Vacaciones en el recibo.</b> Se cruzan los días pagados con los aprobados, incluido el 15 % de mayo a septiembre.</li>
        </ol>
      </details>
    </section>
  );
}
