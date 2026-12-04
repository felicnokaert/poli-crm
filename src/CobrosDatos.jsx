import { useState } from "react";
import { CRITERIOS_CAMBIO, validarMails } from "./cobros-logic.mjs";
import { buscarClientesCobros, catalogosCobros, guardarContactoCliente, guardarCuenta, saldosDeClientes } from "./cobros-data.mjs";
import { Aviso, SinBase, ars, useCobros, useLoad, usd } from "./CobrosParts.jsx";

// Cobros → Cuentas y Clientes (03/12), como /cuentas y /clientes de PoliRecibos.
// Cuentas: las cuentas bancarias de cada empresa (y de MASTIN y SERCOB), con CBU/alias; la bandeja las usa para saber
// a qué empresa entró la plata. Clientes: CUIT, mails y teléfonos (para mandar el recibo), saldo abierto de Contabilium y
// los que no tienen mail (Nahuel, 27/11: la mitad no tiene y sin mail no se puede mandar el recibo solo).

const VACIA = { unidad_id: "", banco: "", moneda: "ARS", nro_cuenta: "", cbu: "", alias: "", titular: "", tipo_identificador: "CBU", notas: "", activa: true };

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
  const [aviso, setAviso] = useState(null);
  if (!db) return <SinBase />;
  const data = cat.data || { unidades: [], cuentas: [] };
  const listo = (texto) => { setModo(""); setAviso({ texto }); cat.reload(); };
  const grupos = data.unidades.map((u) => ({ u, cuentas: data.cuentas.filter((c) => c.unidad_id === u.id && (verInactivas || c.activa !== false)) })).filter((g) => g.cuentas.length);
  return (
    <div className="recibos-bandeja">
      <div className="recibos-botones">
        <button type="button" className="primary" onClick={() => setModo("nueva")}>Nueva cuenta</button>
        <label className="cobros-inline small"><input type="checkbox" checked={verInactivas} onChange={(e) => setVerInactivas(e.target.checked)} /> Ver las inactivas</label>
      </div>
      <Aviso aviso={aviso} />
      {modo === "nueva" && <FormCuenta db={db} cat={data} inicial={VACIA} onDone={listo} onCancel={() => setModo("")} />}
      {cat.loading && !cat.data ? <p className="muted">Cargando…</p> : cat.error ? <p className="recibos-error">No se pudo leer: {cat.error}</p> : !grupos.length ? (
        <p className="muted small cobros-vacio">Todavía no hay cuentas{verInactivas ? "" : " activas"}. Cargá acá las cuentas bancarias y billeteras donde los clientes transfieren (banco, CBU o alias y titular) de cada empresa: así la app sabe a qué empresa corresponde cada pago que entra.</p>
      ) : grupos.map(({ u, cuentas }) => (
        <section key={u.id} className="recibos-empresa">
          <h3>{u.codigo}{u.tipo === "tercero" ? <span className="muted small"> · cuenta de terceros (no emite recibos)</span> : null}</h3>
          <div className="recibos-pagos">
            {cuentas.map((c) => (
              <article key={c.id} className={`recibos-pago${c.activa === false ? " is-inactiva" : ""}`}>
                <header className="recibos-pago-head"><strong>{c.banco} · {c.moneda}</strong>{c.activa === false && <span className="purchasing-chip is-sin-stock">Inactiva</span>}</header>
                <p className="small">{c.tipo_identificador || "CBU"} {c.cbu || <span className="muted">sin cargar</span>}{c.alias ? ` · alias ${c.alias}` : ""}{(c.aliases || []).length ? ` (+${c.aliases.length})` : ""}{c.nro_cuenta ? ` · cta. ${c.nro_cuenta}` : ""}</p>
                {c.titular && <p className="small muted">Titular: {c.titular}</p>}
                {modo === c.id ? <FormCuenta db={db} cat={data} id={c.id} inicial={{ ...VACIA, ...c }} onDone={listo} onCancel={() => setModo("")} />
                  : <div className="recibos-botones"><button type="button" className="secondary" onClick={() => setModo(c.id)}>Editar</button></div>}
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function EditarCliente({ db, cliente, user, onDone }) {
  const [mails, setMails] = useState((cliente.emails || []).join(", "));
  const [tels, setTels] = useState((cliente.telefonos || []).join(", "));
  const [aviso, setAviso] = useState(null);
  const guardar = async () => {
    const emails = validarMails(mails);
    const telefonos = [...new Set(tels.split(/[,;\n]+/).map((t) => t.trim()).filter(Boolean))];
    if (mails.trim() && !emails.length) { setAviso({ texto: "Ese mail no parece válido.", error: true }); return; }
    try { await guardarContactoCliente(db, cliente.id, { emails, telefonos }, user); onDone("Contacto guardado."); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  return (
    <div className="recibos-editor">
      <div className="recibos-campos">
        <label className="recibos-ancho">Mails (para mandar el recibo)<input value={mails} onChange={(e) => setMails(e.target.value)} placeholder="pagos@cliente.com, compras@cliente.com" /></label>
        <label className="recibos-ancho">Teléfonos<input value={tels} onChange={(e) => setTels(e.target.value)} /></label>
      </div>
      <div className="recibos-botones"><button type="button" className="primary" onClick={guardar}>Guardar</button></div>
      <Aviso aviso={aviso} />
    </div>
  );
}

export function CobrosClientes({ client }) {
  const { db, user } = useCobros(client);
  const [q, setQ] = useState("");
  const [buscar, setBuscar] = useState("");
  const [sinMail, setSinMail] = useState(false);
  const [page, setPage] = useState(1);
  const [abierto, setAbierto] = useState("");
  const [aviso, setAviso] = useState(null);
  const lista = useLoad(async () => {
    const r = await buscarClientesCobros(db, { q: buscar, sinMail, page });
    const saldos = await saldosDeClientes(db, r.clientes.map((c) => c.id));
    return { ...r, saldos };
  }, `${buscar}|${sinMail}|${page}`, !!db);
  if (!db) return <SinBase />;
  const total = lista.data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / 25));
  return (
    <div className="recibos-bandeja">
      <form className="billing-filters" onSubmit={(e) => { e.preventDefault(); setBuscar(q.trim()); setPage(1); }}>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre o CUIT" aria-label="Buscar cliente" />
        <button type="submit" className="secondary">Buscar</button>
        <label className="cobros-inline small"><input type="checkbox" checked={sinMail} onChange={(e) => { setSinMail(e.target.checked); setPage(1); }} /> Solo sin mail</label>
        {lista.data && <span className="small muted">{total.toLocaleString("es-AR")} {total === 1 ? "cliente" : "clientes"}</span>}
      </form>
      <Aviso aviso={aviso} />
      {lista.loading && !lista.data ? <p className="muted">Cargando…</p> : lista.error ? <p className="recibos-error">No se pudo leer: {lista.error}</p> : !(lista.data?.clientes || []).length ? <p className="muted">Sin clientes con ese filtro.</p> : (
        <div className="recibos-pagos">
          {lista.data.clientes.map((c) => {
            const s = lista.data.saldos.get(c.id);
            const crit = CRITERIOS_CAMBIO.find(([k]) => k === c.criterio_cambio)?.[1];
            return (
              <article key={c.id} className="recibos-pago">
                <header className="recibos-pago-head">
                  <div><strong>{c.razon_social || "Sin nombre cargado"}</strong>{c.cuit && <span className="muted small"> · CUIT {c.cuit}</span>}</div>
                  <div className="recibos-pago-chips">
                    {!(c.emails || []).length && <span className="purchasing-chip is-bajo">Sin mail</span>}
                    {s && (s.ars || s.usd) ? <span className="purchasing-chip">Debe {s.ars ? ars(s.ars) : ""}{s.ars && s.usd ? " + " : ""}{s.usd ? usd(s.usd) : ""}</span> : null}
                  </div>
                </header>
                {[(c.emails || []).join(", "), (c.telefonos || []).join(", "), c.ciudad].some(Boolean) && <p className="small">{[(c.emails || []).join(", "), (c.telefonos || []).join(", "), c.ciudad].filter(Boolean).join(" · ")}</p>}
                {crit && <p className="small muted">Diferencia de cambio: {crit}{c.tolerancia_usd != null ? ` · perdona hasta USD ${c.tolerancia_usd}` : ""}</p>}
                {abierto === c.id ? <EditarCliente db={db} cliente={c} user={user} onDone={(t) => { setAbierto(""); setAviso({ texto: t }); lista.reload(); }} />
                  : <div className="recibos-botones"><button type="button" className="secondary" onClick={() => setAbierto(c.id)}>{(c.emails || []).length ? "Editar contacto" : "Cargar mail"}</button></div>}
              </article>
            );
          })}
        </div>
      )}
      {pages > 1 && <div className="recibos-botones recibos-paginas"><button type="button" className="secondary small" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Anterior</button><span className="small">Página {page} de {pages}</span><button type="button" className="secondary small" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Siguiente</button></div>}
    </div>
  );
}
