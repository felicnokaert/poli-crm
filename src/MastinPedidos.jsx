// 7/12 (Felipe): MAS TIN → Pedidos y Facturas 0003.
// Pedidos: el comercial (Juan, David o Felipe) carga el pedido de sistemas en vez de mandarlo al grupo; el expreso y el
// mail salen solos de lo último del cliente. Nicolás factura en Contabilium (POLIOCHO 0003) y la base une la factura al
// pedido sola (cada 3 minutos), con la venta a nombre del comercial. Juan Manuel arma el remito (pestaña Remitos).
// Facturas 0003: todas las facturas del punto de venta 0003 con su vendedor; si no salió de un pedido, se asigna a mano.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DESTINOS, ESTADOS, PRODUCTOS, SISTEMAS, VENDEDORES, armarRenglones, contactoSugerido, diferencias, filaPedido, textoPedido, totalKg, validarPedido, vendedorDe, vendedorPorMail } from "./mastin-pedidos.mjs";
import { asignarVendedor, buscarClientes, cancelarPedido, guardarPedido, loadFacturas0003, loadPedidos, loadRenglones } from "./mastin-pedidos-data.js";
import { addToMemory, loadMemory } from "./contact-memory-data.js";

const fmtKg = (n) => `${Number(n || 0).toLocaleString("es-AR")} kg`;
const fechaCorta = (iso) => { const d = String(iso || "").slice(0, 10); return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : ""; };
const faltaTabla = (error) => /mastin_pedidos|comprobante_vendedor|PGRST205|42P01/.test(String(error?.message || error?.code || ""));

function Contador({ value, onChange, label }) {
  const n = Number(value) || 0;
  return (
    <span className="mtp-contador" role="group" aria-label={label}>
      <button type="button" className="secondary" aria-label={`Restar ${label}`} disabled={!n} onClick={() => onChange(Math.max(0, n - 1))}>−</button>
      <input type="number" inputMode="numeric" min="0" value={n || ""} placeholder="0" aria-label={label} onChange={(e) => onChange(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
      <button type="button" className="secondary" aria-label={`Sumar ${label}`} onClick={() => onChange(n + 1)}>+</button>
    </span>
  );
}

const VACIO = (vendedorId) => ({ vendedorId, clienteNombre: "", clienteCuit: "", clienteFicha: "", fichaMail: "", sistemas: [], sueltos: [], descuento: 0, destino: "cliente", destinoTexto: "", entrega: "expreso", expreso: "", mail: "", nota: "" });

function NuevoPedido({ supabase, email, onListo, onCerrar }) {
  const [form, setForm] = useState(() => VACIO(vendedorPorMail(email)?.id || ""));
  const [buscar, setBuscar] = useState("");
  const [resultados, setResultados] = useState([]);
  const [sugerido, setSugerido] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pedidoBusqueda = useRef(0);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const cant = (lista, key, id) => (form[lista].find((x) => x[key] === id)?.[lista === "sistemas" ? "cantidad" : "unidades"] || 0);
  const setCant = (lista, key, id, n) => setForm((f) => {
    const campo = lista === "sistemas" ? "cantidad" : "unidades";
    const otros = f[lista].filter((x) => x[key] !== id);
    return { ...f, [lista]: n > 0 ? [...otros, { [key]: id, [campo]: n }] : otros };
  });

  useEffect(() => {
    const q = buscar.trim();
    if (q.length < 2 || q === form.clienteNombre) { setResultados([]); return undefined; }
    const yo = ++pedidoBusqueda.current;
    const t = setTimeout(() => { buscarClientes(supabase, q).then((r) => { if (yo === pedidoBusqueda.current) setResultados(r); }).catch(() => {}); }, 300);
    return () => clearTimeout(t);
  }, [buscar, supabase, form.clienteNombre]);

  const elegirCliente = async (c) => {
    setResultados([]);
    setBuscar(c.razon_social);
    setForm((f) => ({ ...f, clienteNombre: c.razon_social, clienteCuit: c.cuit || "", clienteFicha: `${c.company}:${c.id}`, fichaMail: c.email || "" }));
    const mem = await loadMemory(supabase, { cuit: c.cuit, name: c.razon_social });
    const s = contactoSugerido(mem.groups, c.email);
    setSugerido(s);
    setForm((f) => ({ ...f, expreso: f.expreso || s.expreso, mail: f.mail || s.mail }));
  };

  const renglones = useMemo(() => armarRenglones(form), [form]);
  const guardar = async (event) => {
    event.preventDefault();
    const clienteNombre = form.clienteNombre || buscar.trim();
    const listo = { ...form, clienteNombre };
    const msg = validarPedido(listo);
    if (msg) { setError(msg); return; }
    setBusy(true); setError("");
    try {
      const fila = await guardarPedido(supabase, filaPedido(listo, email));
      const entries = [];
      if (fila.expreso) entries.push({ kind: "expreso", value: { nombre: fila.expreso } });
      if (fila.mail) entries.push({ kind: "mail", value: { mail: fila.mail } });
      if (entries.length) addToMemory(supabase, { cuit: fila.cliente_cuit, name: fila.cliente_nombre }, entries, "mastin").catch(() => {});
      onListo(fila);
    } catch (failure) { setError(faltaTabla(failure) ? "Falta actualizar la base (tabla de pedidos)." : failure.message || "No se pudo guardar."); setBusy(false); }
  };

  return (
    <form className="panel mtp-form" onSubmit={guardar}>
      <div className="mtp-form-head"><h3>Nuevo pedido</h3><button type="button" className="ghost" onClick={onCerrar}>Cerrar</button></div>
      <label>¿Quién hizo la venta?
        <select value={form.vendedorId} onChange={(e) => set("vendedorId", e.target.value)}>
          <option value="">Elegí…</option>
          {VENDEDORES.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
        </select>
      </label>
      <label className="mtp-cliente">Cliente (nombre o CUIT)
        <input value={buscar} onChange={(e) => { setBuscar(e.target.value); if (form.clienteNombre && e.target.value !== form.clienteNombre) setForm((f) => ({ ...f, clienteNombre: "", clienteCuit: "", clienteFicha: "", fichaMail: "" })); }} placeholder="Ej.: Araujo o 30-12345678-9" autoComplete="off" />
      </label>
      {resultados.length > 0 && (
        <ul className="mtp-resultados">
          {resultados.map((c) => <li key={`${c.company}:${c.id}`}><button type="button" className="secondary" onClick={() => elegirCliente(c)}><strong>{c.razon_social}</strong><span className="muted small">{[c.cuit, c.ciudad, c.company === "POLIOCHO" ? "" : c.company].filter(Boolean).join(" · ")}</span></button></li>)}
        </ul>
      )}
      {form.clienteNombre && <p className="muted small">Cliente elegido{form.clienteCuit ? ` · CUIT ${form.clienteCuit}` : ""}. Si no está en Contabilium, escribí el nombre y seguí.</p>}

      <fieldset className="mtp-items">
        <legend>Sistemas (poliol + iso)</legend>
        {SISTEMAS.map((s) => (
          <div key={s.id} className="mtp-item">
            <span><strong>{s.nombre}</strong><span className="muted small">{s.partes.map((p) => `${p.kg} kg ${PRODUCTOS.find((x) => x.codigo === p.codigo)?.nombre}`).join(" + ")}{s.aConfirmar ? " · a confirmar" : ""}</span></span>
            <Contador label={s.nombre} value={cant("sistemas", "id", s.id)} onChange={(n) => setCant("sistemas", "id", s.id, n)} />
          </div>
        ))}
      </fieldset>
      <fieldset className="mtp-items">
        <legend>Tambores sueltos</legend>
        {PRODUCTOS.map((p) => (
          <div key={p.codigo} className="mtp-item">
            <span><strong>{p.nombre}</strong><span className="muted small">{p.kgUnidad} kg por tambor{p.aConfirmar ? " (a confirmar)" : ""}</span></span>
            <Contador label={p.nombre} value={cant("sueltos", "codigo", p.codigo)} onChange={(n) => setCant("sueltos", "codigo", p.codigo, n)} />
          </div>
        ))}
      </fieldset>
      {renglones.length > 0 && (
        <div className="mtp-total">
          {renglones.map((r) => <div key={r.codigo}><span>{r.nombre}</span><strong>{fmtKg(r.kg)}</strong></div>)}
          <div className="mtp-total-fila"><span>Total</span><strong>{fmtKg(totalKg(renglones))}</strong></div>
        </div>
      )}
      <div className="mtp-dos">
        <label>Descuento %<input type="number" inputMode="decimal" min="0" max="50" step="0.5" value={form.descuento} onChange={(e) => set("descuento", e.target.value)} /></label>
        <label>¿A dónde va?
          <select value={form.destino} onChange={(e) => set("destino", e.target.value)}>{Object.entries(DESTINOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
      </div>
      {form.destino === "otro" && <label>Dirección o lugar<input value={form.destinoTexto} onChange={(e) => set("destinoTexto", e.target.value)} /></label>}
      <div className="mtp-entrega" role="radiogroup" aria-label="Entrega">
        <label><input type="radio" name="mtp-entrega" checked={form.entrega === "expreso"} onChange={() => set("entrega", "expreso")} /> Va por expreso</label>
        <label><input type="radio" name="mtp-entrega" checked={form.entrega === "retira"} onChange={() => set("entrega", "retira")} /> Lo retira el cliente</label>
      </div>
      {form.entrega === "expreso" && (
        <label>Expreso<input value={form.expreso} onChange={(e) => set("expreso", e.target.value)} placeholder={form.destino === "cliente" ? "El de siempre del cliente" : ""} /></label>
      )}
      {sugerido?.otrosExpresos?.length > 0 && form.entrega === "expreso" && <p className="mtp-chips">Otros: {sugerido.otrosExpresos.map((x) => <button key={x} type="button" className="secondary" onClick={() => set("expreso", x)}>{x}</button>)}</p>}
      <label>Mail del cliente<input type="email" value={form.mail} onChange={(e) => set("mail", e.target.value)} placeholder="Para mandarle la factura y el remito" /></label>
      {sugerido?.otrosMails?.length > 0 && <p className="mtp-chips">Otros: {sugerido.otrosMails.map((x) => <button key={x} type="button" className="secondary" onClick={() => set("mail", x)}>{x}</button>)}</p>}
      <label>Nota (opcional)<input value={form.nota} onChange={(e) => set("nota", e.target.value)} maxLength={200} /></label>
      <button type="submit" className="primary" disabled={busy}>{busy ? "Guardando…" : "Mandar el pedido a facturar"}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

function TarjetaPedido({ pedido, items, onCancelar, onCopiar }) {
  const difs = pedido.estado === "facturado" && items ? diferencias(pedido.renglones, items) : [];
  return (
    <li className={`mtp-card estado-${pedido.estado}`}>
      <div className="mtp-card-head">
        <strong>#{pedido.numero} · {pedido.cliente_nombre}</strong>
        <span className={`mtp-estado e-${pedido.estado}`}>{ESTADOS[pedido.estado]}</span>
      </div>
      <p className="small">{(pedido.renglones || []).map((r) => `${r.nombre} ${fmtKg(r.kg)}`).join(" · ")}</p>
      <p className="muted small">
        {[`Vendió ${pedido.vendedor_nombre}`, fechaCorta(pedido.created_at), pedido.descuento ? `${pedido.descuento} % desc.` : "", pedido.destino === "otro" ? pedido.destino_texto : DESTINOS[pedido.destino], pedido.entrega === "retira" ? "Retira el cliente" : pedido.expreso ? `Expreso ${pedido.expreso}` : "Sin expreso", pedido.mail].filter(Boolean).join(" · ")}
      </p>
      {pedido.estado === "facturado" && <p className="small">Factura {pedido.factura_numero} del {fechaCorta(pedido.factura_fecha)}{pedido.vinculado_por === "automático" ? " (unida sola)" : ""}</p>}
      {difs.length > 0 && <p className="mtp-dif" role="alert">No coincide con la factura: {difs.map((d) => `${d.nombre}: pedido ${fmtKg(d.pedido)}, facturado ${fmtKg(d.facturado)}`).join(" · ")}</p>}
      {pedido.estado === "cancelado" && pedido.cancelado_motivo && <p className="muted small">Motivo: {pedido.cancelado_motivo}</p>}
      <div className="mtp-acciones">
        <button type="button" className="secondary" onClick={() => onCopiar(pedido)}>Copiar</button>
        {pedido.estado === "para-facturar" && <button type="button" className="ghost" onClick={() => onCancelar(pedido)}>Cancelar</button>}
      </div>
    </li>
  );
}

export function MastinPedidos({ supabase, email = "" }) {
  const [pedidos, setPedidos] = useState(null);
  const [items, setItems] = useState(new Map());
  const [filtro, setFiltro] = useState("para-facturar");
  const [nuevo, setNuevo] = useState(false);
  const [msg, setMsg] = useState("");
  const cargar = useCallback(async () => {
    try {
      const rows = await loadPedidos(supabase);
      setPedidos(rows);
      const ids = rows.filter((p) => p.factura_id).map((p) => p.factura_id);
      setItems(await loadRenglones(supabase, ids).catch(() => new Map()));
    } catch (failure) { setPedidos([]); setMsg(faltaTabla(failure) ? "Falta actualizar la base para usar los pedidos." : failure.message); }
  }, [supabase]);
  useEffect(() => { cargar(); const t = setInterval(cargar, 60000); return () => clearInterval(t); }, [cargar]);
  const lista = (pedidos || []).filter((p) => p.estado === filtro);
  const cuenta = (estado) => (pedidos || []).filter((p) => p.estado === estado).length;
  const copiar = async (p) => { try { await navigator.clipboard.writeText(textoPedido(p)); setMsg("Pedido copiado."); } catch { setMsg("No se pudo copiar."); } };
  const cancelar = async (p) => {
    const motivo = window.prompt(`¿Cancelar el pedido #${p.numero} de ${p.cliente_nombre}? Escribí el motivo:`);
    if (motivo === null) return;
    try { await cancelarPedido(supabase, p.id, motivo.trim()); cargar(); } catch (failure) { setMsg(failure.message); }
  };
  return (
    <div className="mtp">
      <p className="muted small">El comercial carga el pedido acá. Nicolás lo factura en Contabilium (punto de venta 0003) y la app une la factura al pedido sola, con la venta a nombre del comercial. Después Juan Manuel arma el remito.</p>
      {nuevo ? <NuevoPedido supabase={supabase} email={email} onCerrar={() => setNuevo(false)} onListo={(fila) => { setNuevo(false); setFiltro("para-facturar"); setMsg(`Pedido #${fila.numero} mandado a facturar.`); cargar(); }} />
        : <button type="button" className="primary" onClick={() => setNuevo(true)}>Nuevo pedido</button>}
      <div className="segmented mtp-filtro" role="tablist" aria-label="Qué pedidos ver">
        {Object.entries(ESTADOS).map(([k, v]) => <button key={k} type="button" role="tab" aria-selected={filtro === k} className={filtro === k ? "selected" : ""} onClick={() => setFiltro(k)}>{v} ({cuenta(k)})</button>)}
      </div>
      {msg && <p className="muted" role="status">{msg}</p>}
      {pedidos === null ? <p className="muted">Cargando…</p> : lista.length ? (
        <ul className="mtp-lista">{lista.map((p) => <TarjetaPedido key={p.id} pedido={p} items={items.get(p.factura_id)} onCancelar={cancelar} onCopiar={copiar} />)}</ul>
      ) : <p className="muted">No hay pedidos {ESTADOS[filtro].toLowerCase()}.</p>}
    </div>
  );
}

const NOMBRE_CONTABILIUM = { 18003: "Nicolás (administración)", 27102: "Nahuel" };
const quienFacturo = (id) => vendedorDe(id)?.nombre || NOMBRE_CONTABILIUM[id] || (id && id !== "0" ? `Vendedor ${id}` : "Sin vendedor");

export function MastinFacturas({ supabase }) {
  const [data, setData] = useState(null);
  const [soloSin, setSoloSin] = useState(true);
  const [msg, setMsg] = useState("");
  const cargar = useCallback(async () => {
    try { setData(await loadFacturas0003(supabase)); } catch (failure) { setData({ facturas: [], asignados: new Map() }); setMsg(failure.message); }
  }, [supabase]);
  useEffect(() => { cargar(); }, [cargar]);
  const asignar = async (f, vendedor) => {
    if (!vendedor) return;
    try { await asignarVendedor(supabase, { comprobanteId: f.id, vendedor }); setMsg(`${f.numero}: venta de ${vendedorDe(vendedor)?.nombre}.`); cargar(); } catch (failure) { setMsg(faltaTabla(failure) ? "Falta actualizar la base." : failure.message); }
  };
  if (!data) return <p className="muted">Cargando…</p>;
  const filas = data.facturas.map((f) => ({ ...f, asignado: data.asignados.get(f.id) || null, esVendedor: Boolean(vendedorDe(f.vendedor)) }));
  const sin = filas.filter((f) => !f.esVendedor);
  const ver = soloSin ? sin : filas;
  return (
    <div className="mtp">
      <p className="muted small">Facturas del punto de venta 0003 (Poliocho) de los últimos 45 días. Contabilium las deja a nombre de quien factura (Nicolás): acá se dice quién hizo la venta, y así figura en Ventas y comisiones. Las que salen de un pedido de la app se asignan solas.</p>
      <label className="mtp-check"><input type="checkbox" checked={soloSin} onChange={(e) => setSoloSin(e.target.checked)} /> Solo las que no tienen vendedor ({sin.length} de {filas.length})</label>
      {msg && <p className="muted" role="status">{msg}</p>}
      {ver.length ? (
        <ul className="mtp-lista">
          {ver.map((f) => (
            <li key={f.id} className="mtp-card">
              <div className="mtp-card-head"><strong>{f.numero} · {f.cliente}</strong><span className="muted small">{fechaCorta(f.fecha)}</span></div>
              <div className="mtp-asignar">
                <span className="small">{f.esVendedor ? `Venta de ${quienFacturo(f.vendedor)}${f.asignado?.origen === "mastin-pedido" ? " (del pedido)" : f.asignado ? " (asignada)" : ""}` : `En Contabilium: ${quienFacturo(f.vendedor)}`}</span>
                <select aria-label={`Vendedor de ${f.numero}`} value={f.esVendedor ? f.vendedor : ""} onChange={(e) => asignar(f, e.target.value)}>
                  <option value="">¿Quién la vendió?</option>
                  {VENDEDORES.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
                </select>
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="muted">{soloSin ? "Todas las facturas 0003 tienen vendedor." : "No hay facturas 0003 en estos días."}</p>}
    </div>
  );
}

