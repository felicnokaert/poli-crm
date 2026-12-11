import { useMemo, useState } from "react";
import { catalogosCobros, guardarCuenta } from "./cobros-data.mjs";
import { CUENTAS_ORDEN, bancosDe, bankTone, filtrarCuentas } from "./bank-colors.mjs";
import { Pager, usePaged } from "./Pager.jsx";
import { Aviso, SinBase, useCobros, useLoad } from "./CobrosParts.jsx";
import { BancosContabilium } from "./CobrosBancosCb.jsx";

// Cobros → Cuentas (03/12), como /cuentas de PoliRecibos. 6/12 (Felipe): sin «Clientes» (la lista está en Vender → Clientes),
// con filtro por empresa y banco, orden, un color por banco (src/bank-colors.mjs) y páginas.
// Cuentas: las cuentas bancarias de cada empresa (y de MASTIN y SERCOB), con CBU/alias; la bandeja las usa para saber
// a qué empresa entró la plata. Clientes: CUIT, mails y teléfonos (para mandar el recibo), saldo abierto de Contabilium y
// los que no tienen mail (Nahuel, 27/11: la mitad no tiene y sin mail no se puede mandar el recibo solo).

const VACIA = { unidad_id: "", banco: "", moneda: "ARS", nro_cuenta: "", cbu: "", alias: "", titular: "", tipo_identificador: "CBU", notas: "", activa: true, contabilium_banco_id: "" };

function FormCuenta({ db, cat, inicial, id, onDone, onCancel }) {
  const [f, setF] = useState(inicial);
  const [aviso, setAviso] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const guardar = async () => {
    try { const r = await guardarCuenta(db, f, id); if (!r.ok) setAviso({ texto: r.aviso, error: true }); else onDone(id ? "Cuenta guardada." : "Cuenta creada."); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  return (
    <div className="recibos-editor">
      <div className="recibos-campos">
        <label>Empresa<select value={f.unidad_id || ""} onChange={set("unidad_id")}><option value="">Elegí</option>{cat.unidades.map((u) => <option key={u.id} value={u.id}>{u.codigo}</option>)}</select></label>
        <label>Banco<input value={f.banco || ""} onChange={set("banco")} /></label>
        <label>Moneda<select value={f.moneda} onChange={set("moneda")}><option value="ARS">Pesos</option><option value="USD">Dólares</option></select></label>
        <label>Nº de cuenta<input value={f.nro_cuenta || ""} onChange={set("nro_cuenta")} /></label>
        <label>{f.tipo_identificador === "CVU" ? "CVU" : "CBU"}<input inputMode="numeric" value={f.cbu || ""} onChange={set("cbu")} /></label>
        <label>Tipo<select value={f.tipo_identificador || "CBU"} onChange={set("tipo_identificador")}><option value="CBU">CBU (banco)</option><option value="CVU">CVU (billetera)</option></select></label>
        <label>Alias<input value={f.alias || ""} onChange={set("alias")} /></label>
        <label>Titular<input value={f.titular || ""} onChange={set("titular")} /></label>
        <label title="El número con que Contabilium conoce esta cuenta (hace falta para emitir el recibo)">Nº de banco en Contabilium<input inputMode="numeric" value={f.contabilium_banco_id ?? ""} onChange={set("contabilium_banco_id")} /></label>
        <label className="recibos-ancho">Notas<input value={f.notas || ""} onChange={set("notas")} /></label>
        {id && <label className="cobros-inline"><input type="checkbox" checked={f.activa !== false} onChange={set("activa")} /> Activa</label>}
      </div>
      <div className="recibos-botones"><button type="button" className="primary" onClick={guardar}>Guardar</button><button type="button" className="secondary" onClick={onCancel}>Cancelar</button></div>
      <Aviso aviso={aviso} />
    </div>
  );
}

export function CobrosCuentas({ client }) {
  const { db } = useCobros(client);
  const cat = useLoad(() => catalogosCobros(db), "cat", !!db);
  const [modo, setModo] = useState("");
  const [verInactivas, setVerInactivas] = useState(false);
  const [empresa, setEmpresa] = useState("");
  const [banco, setBanco] = useState("");
  const [orden, setOrden] = useState("empresa");
  const [aviso, setAviso] = useState(null);
  const data = cat.data || { unidades: [], cuentas: [] };
  const lista = useMemo(() => filtrarCuentas(data.cuentas, data.unidades, { empresa, banco, orden, verInactivas }), [data, empresa, banco, orden, verInactivas]);
  const paged = usePaged(lista, 12, `${empresa}|${banco}|${orden}|${verInactivas}`);
  const bancos = useMemo(() => bancosDe(data.cuentas), [data.cuentas]);
  if (!db) return <SinBase />;
  const listo = (texto) => { setModo(""); setAviso({ texto }); cat.reload(); };
  const terceros = new Set(data.unidades.filter((u) => u.tipo === "tercero").map((u) => u.id));
  return (
    <div className="recibos-bandeja">
      <div className="recibos-botones">
        <button type="button" className="primary" onClick={() => setModo("nueva")}>Nueva cuenta</button>
        <label className="cobros-inline small"><input type="checkbox" checked={verInactivas} onChange={(e) => setVerInactivas(e.target.checked)} /> Ver las inactivas</label>
      </div>
      <div className="billing-filters cuentas-filtros">
        <label className="filter-field"><span>Empresa</span><select value={empresa} onChange={(e) => setEmpresa(e.target.value)}><option value="">Todas</option>{data.unidades.map((u) => <option key={u.id} value={u.id}>{u.codigo}</option>)}</select></label>
        <label className="filter-field"><span>Banco</span><select value={banco} onChange={(e) => setBanco(e.target.value)}><option value="">Todos</option>{bancos.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
        <label className="filter-field"><span>Ordenar por</span><select value={orden} onChange={(e) => setOrden(e.target.value)}>{CUENTAS_ORDEN.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
        <span className="small muted cuentas-total">{lista.length} {lista.length === 1 ? "cuenta" : "cuentas"}</span>
      </div>
      <Aviso aviso={aviso} />
      {cat.data && <BancosContabilium db={db} data={data} onCambio={() => cat.reload()} />}
      {modo === "nueva" && <FormCuenta db={db} cat={data} inicial={VACIA} onDone={listo} onCancel={() => setModo("")} />}
      {cat.loading && !cat.data ? <p className="muted">Cargando…</p> : cat.error ? <p className="recibos-error">No se pudo leer: {cat.error}</p> : !lista.length ? (
        <p className="muted small cobros-vacio">{empresa || banco ? "No hay cuentas con ese filtro." : `Todavía no hay cuentas${verInactivas ? "" : " activas"}. Cargá acá las cuentas bancarias y billeteras donde los clientes transfieren (banco, CBU o alias y titular) de cada empresa: así la app sabe a qué empresa corresponde cada pago que entra.`}</p>
      ) : (
        <>
          <div className="recibos-pagos cuentas-lista">
            {paged.rows.map((c) => {
              const tone = bankTone(c.banco);
              return (
                <article key={c.id} className={`recibos-pago cuenta-banco banco-${tone.key}${c.activa === false ? " is-inactiva" : ""}`}>
                  <header className="recibos-pago-head">
                    <strong><span className="banco-punto" aria-hidden="true" />{c.banco || "Sin banco"} · {c.moneda}</strong>
                    <span className="purchasing-chip">{c.empresa || "Sin empresa"}{terceros.has(c.unidad_id) ? " · terceros" : ""}</span>
                    {c.activa === false && <span className="purchasing-chip is-sin-stock">Inactiva</span>}
                  </header>
                  <p className="small">{c.tipo_identificador || "CBU"} {c.cbu || <span className="muted">sin cargar</span>}{c.alias ? ` · alias ${c.alias}` : ""}{(c.aliases || []).length ? ` (+${c.aliases.length})` : ""}{c.nro_cuenta ? ` · cta. ${c.nro_cuenta}` : ""}</p>
                  {c.titular && <p className="small muted">Titular: {c.titular}</p>}
                  {!terceros.has(c.unidad_id) && <p className="small muted">Nº en Contabilium: {c.contabilium_banco_id || <span className="recibos-error">falta (sin él no se emite el recibo de esta cuenta)</span>}</p>}
                  {modo === c.id ? <FormCuenta db={db} cat={data} id={c.id} inicial={{ ...VACIA, ...c }} onDone={listo} onCancel={() => setModo("")} />
                    : <div className="recibos-botones"><button type="button" className="secondary" onClick={() => setModo(c.id)}>Editar</button></div>}
                </article>
              );
            })}
          </div>
          <Pager paged={paged} label="cuentas" />
        </>
      )}
    </div>
  );
}
