import { Fragment, useEffect, useMemo, useState } from "react";
import { Pager, usePaged } from "./Pager.jsx";
import { SKU_INTERRUPTOR } from "./tambores.mjs";
import { TIPOS, UNIDADES, aplicarCambio, clasificado, desglose, filaParaGuardar, filtrarClasificar, normSku, opcionesPresentacion, sugerirUnidad, tipoDe } from "./stock-clasificar.mjs";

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

export function StockClasificar({ rows: rowsIn = [], supabase = null, who = "", skuConfig = null, kits = new Map(), familias = [], editor = null }) {
  const propio = useSkuConfig(skuConfig ? null : supabase);
  const { config, setConfig, error } = skuConfig || propio;
  const [abierto, setAbierto] = useState("");
  const [estado, setEstado] = useState("sin");
  const [marcados, setMarcados] = useState(() => new Set());
  const [masivo, setMasivo] = useState({ um: "", presentacion: "", tambor_maquina: "", conteo: "", dosificado: "" });
  const [guardando, setGuardando] = useState("");
  const [aviso, setAviso] = useState("");
  const [borradores, setBorradores] = useState({}); // presentación que se está escribiendo (se guarda al salir del campo)

  const rows = useMemo(() => rowsIn.map((row) => ({ ...row, tipo: tipoDe(config?.get(normSku(row.sku)), kits.has(normSku(row.sku))) })), [rowsIn, config, kits]);

  const lista = useMemo(() => filtrarClasificar(rows, config || new Map(), estado), [rows, config, estado]);
  const paged = usePaged(lista, 50, `${estado}|${rows.length}`);
  const total = rows.length;
  const hechos = useMemo(() => (config ? rows.filter((row) => clasificado(config.get(normSku(row.sku)))).length : 0), [rows, config]);

  async function guardar(cambios) {
    // cambios: [{ sku, fila }] — se aplica al instante y vuelve atrás si la base lo rechaza
    const antes = new Map(config);
    const nuevo = new Map(config);
    for (const { sku, fila } of cambios) nuevo.set(normSku(sku), fila);
    setConfig(nuevo);
    setGuardando(cambios.length > 1 ? `Guardando ${cambios.length}…` : "Guardando…");
    const { error: e } = await supabase.from("stock_sku_config").upsert(cambios.map(({ sku, fila }) => filaParaGuardar(sku, fila, who)), { onConflict: "sku" });
    setGuardando("");
    if (e) { setConfig(antes); setAviso(/row-level|permission|policy/i.test(e.message || "") ? "No se guardó: solo un administrador puede clasificar." : `No se guardó: ${e.message}`); return false; }
    setAviso(cambios.length > 1 ? `Listo: ${cambios.length} productos clasificados.` : "");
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
    for (const k of ["tambor_maquina", "conteo", "dosificado"]) if (masivo[k]) cambio[k] = masivo[k] === "si";
    if (!Object.keys(cambio).length || !marcados.size) return;
    const porSku = new Map(rows.map((row) => [normSku(row.sku), row]));
    guardar([...marcados].map((sku) => ({ sku, fila: aplicarCambio(config.get(sku) || {}, cambio, porSku.get(sku)?.name || "") }))).then((ok) => { if (ok) setMarcados(new Set()); });
  };
  const marcar = (sku, on) => setMarcados((actual) => { const n = new Set(actual); if (on) n.add(sku); else n.delete(sku); return n; });
  const visibles = paged.rows.map((row) => normSku(row.sku));
  const todosMarcados = visibles.length > 0 && visibles.every((sku) => marcados.has(sku));

  if (!supabase?.from) return <p className="muted">Clasificar necesita estar conectado.</p>;
  if (!config) return <p className="muted">Leyendo la clasificación…</p>;
  return (
    <div className="clasif">
      <p className="muted small">Unidad de medida, cuánto trae cada una y dónde aparece. Lo que se carga acá lo ven: Tambores y máquinas → Gerencia y Expedición; Conteo y Dosificado → Expedición y Diego. Sin tildar = sin decidir (todo sigue como hoy).</p>
      {error ? <p className="form-notice">{error.includes("stock_sku_config") ? "Falta la tabla de clasificación en la base." : error}</p> : null}
      <div className="clasif-barra">
        <div className="segmented" role="group" aria-label="Qué mostrar">
          {[["sin", `Sin clasificar (${total - hechos})`], ["con", `Clasificados (${hechos})`], ["tambores", "Tambores y máquinas"], ["combos", "Combos / kits"], ["", `Todos (${total})`]].map(([id, label]) => (
            <button key={id || "todos"} type="button" aria-pressed={estado === id} className={estado === id ? "selected" : ""} onClick={() => { setEstado(id); setMarcados(new Set()); }}>{label}</button>
          ))}
        </div>
        {guardando ? <span className="muted small" role="status">{guardando}</span> : null}
      </div>
      {/* 02/12: «solo lo tildado» se prende cuando Diego termina de tildar (apagado, un tilde no esconde el resto) */}
      <div className="clasif-interruptores" role="group" aria-label="Usar solo lo tildado">
        {[["conteo", "Conteo"], ["dosificado", "Dosificado"]].map(([campo, label]) => {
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
      {aviso ? <p className="form-notice small" role="status">{aviso}</p> : null}
      {marcados.size ? (
        <div className="clasif-masivo" role="group" aria-label="Aplicar a los marcados">
          <strong>{marcados.size} marcados:</strong>
          <select value={masivo.um} onChange={(e) => setMasivo({ ...masivo, um: e.target.value, presentacion: "" })} aria-label="Unidad para los marcados"><option value="">Unidad…</option>{UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}</select>
          <input list="clasif-pres-masivo" value={masivo.presentacion} onChange={(e) => setMasivo({ ...masivo, presentacion: e.target.value })} placeholder="Presentación" aria-label="Presentación para los marcados" />
          <datalist id="clasif-pres-masivo">{opcionesPresentacion(masivo.um, config).map((p) => <option key={p} value={p} />)}</datalist>
          {[["tambor_maquina", "Tambores/Máq."], ["conteo", "Conteo"], ["dosificado", "Dosificado"]].map(([k, label]) => (
            <select key={k} value={masivo[k]} onChange={(e) => setMasivo({ ...masivo, [k]: e.target.value })} aria-label={label}><option value="">{label}: igual</option><option value="si">{label}: sí</option><option value="no">{label}: no</option></select>
          ))}
          <button type="button" className="primary" onClick={aplicarMasivo}>Aplicar</button>
          <button type="button" className="ghost" onClick={() => setMarcados(new Set())}>Desmarcar</button>
        </div>
      ) : null}
      {!lista.length ? <p className="muted">{estado === "sin" ? "✅ Todo lo de este filtro ya está clasificado." : "No hay productos con ese filtro."}</p> : (
        <div className="clasif-scroll">
          <table className="clasif-tabla">
            <thead>
              <tr>
                <th scope="col"><input type="checkbox" checked={todosMarcados} aria-label="Marcar todos los de esta página" onChange={(e) => setMarcados((actual) => { const n = new Set(actual); for (const sku of visibles) { if (e.target.checked) n.add(sku); else n.delete(sku); } return n; })} /></th>
                <th scope="col">Producto</th>
                <th scope="col">Familia</th>
                <th scope="col">Tipo</th>
                <th scope="col">Unidad (UM)</th>
                <th scope="col">Presentación</th>
                <th scope="col" title="Tambores y máquinas">Tamb./Máq.</th>
                <th scope="col">Conteo</th>
                <th scope="col">Dosificado</th>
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
                  <tr className={clasificado(fila) ? "ok" : ""}>
                    <td><input type="checkbox" checked={marcados.has(sku)} aria-label={`Marcar ${sku}`} onChange={(e) => marcar(sku, e.target.checked)} /></td>
                    <td className="clasif-prod"><strong>{row.sku}</strong><span>{row.name && row.name !== row.sku ? row.name : ""}</span></td>
                    <td className="clasif-fam">
                      <select value={fila.familia || ""} onChange={(e) => cambiar(row, { familia: e.target.value })} aria-label={`Familia de ${sku}`}>
                        <option value="">{row.familyCatalogo || row.family ? `${row.familyCatalogo || row.family} (catálogo)` : "—"}</option>
                        {familias.map((f) => <option key={f} value={f}>{f}</option>)}
                      </select>
                    </td>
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
                      {fila.um && !fila.presentacion && !borradores[sku] ? (
                        <div className="clasif-chips">{opciones.slice(0, 6).map((p) => <button key={p} type="button" className="clasif-chip" onClick={() => cambiar(row, { presentacion: p })}>{p}</button>)}</div>
                      ) : null}
                    </td>
                    <td><Tilde value={fila.tambor_maquina ?? null} label={`Tambores y máquinas: ${sku}`} onChange={(v) => cambiar(row, { tambor_maquina: v })} /></td>
                    <td><Tilde value={fila.conteo ?? null} label={`Conteo: ${sku}`} onChange={(v) => cambiar(row, { conteo: v })} /></td>
                    <td><Tilde value={fila.dosificado ?? null} label={`Dosificado: ${sku}`} onChange={(v) => cambiar(row, { dosificado: v })} /></td>
                  </tr>
                  {abierto === sku ? (
                    <tr className="clasif-desglose"><td colSpan={9}>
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
      {editor ? <details className="clasif-editor"><summary>Agregar o editar productos y kits</summary>{editor}</details> : null}
    </div>
  );
}
