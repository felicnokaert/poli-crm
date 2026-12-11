// 7/12 (Felipe): MAS TIN → Pedidos y Facturas 0003.
// Pedidos: el comercial (Juan, David o Felipe) carga el pedido de sistemas en vez de mandarlo al grupo; el expreso y el
// mail salen solos de lo último del cliente. Nicolás factura en Contabilium (POLIOCHO 0003) y la base une la factura al
// pedido sola (cada 3 minutos), con la venta a nombre del comercial. Juan Manuel arma el remito (pestaña Remitos).
// Facturas 0003: todas las facturas del punto de venta 0003 con su vendedor; si no salió de un pedido, se asigna a mano.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CATALOGO, DESTINOS, ESTADOS, VENDEDORES, agregarSistema, armarRenglones, catalogoDeVentas, contactoSugerido, diferencias, equivalencias, faltantes, filaPedido, formDesdePedido, mensajeDevolucion, ponerTambores, sugeridos, textoPedido, totalKg, validarPedido, vendedorDe, vendedorPorMail } from "./mastin-pedidos.mjs";
import { asignarVendedor, buscarClientes, cancelarPedido, guardarPedido, loadFacturasTablero, loadPedidos, loadRenglones, loadVendedoresCliente, loadVentas0003, pedirDevolucion, reenviarPedido } from "./mastin-pedidos-data.js";
import { addToMemory, loadExpresos, loadMemory } from "./contact-memory-data.js";
import MastinProductos from "./MastinProductos.jsx";
import { FILTROS, enPeriodo, filasFacturas, filtrarFacturas, mesesDisponibles, porMes, resumenFacturas } from "./mastin-facturas-view.mjs";
import { everyVisible } from "./visible-interval.mjs";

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

const VACIO = (vendedorId) => ({ vendedorId, clienteNombre: "", clienteCuit: "", clienteFicha: "", fichaMail: "", sistemas: [], sueltos: [], descuento: 0, destino: "cliente", destinoTexto: "", entrega: "expreso", expreso: "", mail: "", nota: "", entregaFecha: "" });
const sinAcento = (t = "") => String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const digitos = (t = "") => String(t || "").replace(/\D/g, "");

/** Mail de la empresa en Clientes (la cartera de la app): por CUIT y, si no, por nombre. */
export function mailDeCartera(clients = [], { cuit = "", nombre = "" } = {}) {
  const tax = digitos(cuit);
  const key = sinAcento(nombre);
  const c = (tax.length === 11 && clients.find((x) => digitos(x.cuit) === tax)) || (key && clients.find((x) => sinAcento(x.name) === key)) || null;
  if (!c) return "";
  const mails = [c.email, ...(c.contacts || []).map((x) => x.email)].map((m) => String(m || "").trim().toLowerCase()).filter((m) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m));
  return mails[0] || "";
}

/** Un producto del pedido: tambores con − / + y los kilos al lado. */
function LineaTambor({ producto, unidades, onChange }) {
  return (
    <div className="mtp-item">
      <span className="mtp-item-txt"><strong>{producto.nombre}</strong><span className="muted small">{fmtKg(producto.kgUnidad * unidades)} · {producto.kgUnidad} kg por tambor</span></span>
      <Contador label={`tambores de ${producto.nombre}`} value={unidades} onChange={onChange} />
    </div>
  );
}

const urlWeb = (web) => (/^https?:/.test(web) ? web : `https://${web}`);

/**
 * Expreso del pedido (9/12, Felipe: «a mejorar, que se cargue bien la info»): los que usó este cliente arriba (con
 * cuántas veces), el buscador con la lista de expresos de Entregas y la ficha completa del elegido (teléfono, contacto,
 * horario, sucursales, web) más lo particular de este cliente (sucursal, horario o nota guardados en su memoria).
 */
function ExpresoElegir({ value, onChange, expresos, sugerido, ficha }) {
  const usados = sugerido?.expresosMemoria || [];
  const f = ficha?.ficha || null;
  const p = ficha?.particular || null;
  const conocido = Boolean(ficha?.id);
  return (
    <div className="mtp-expreso">
      {usados.length > 0 && (
        <div className="mtp-chips" role="group" aria-label="Expresos que usó este cliente">
          <span>Usó:</span>
          {usados.map((x) => <button key={x.nombre} type="button" className={`secondary${x.nombre === value ? " on" : ""}`} aria-pressed={x.nombre === value} onClick={() => onChange(x.nombre)}>{x.nombre}{x.usos > 1 ? ` · ${x.usos} veces` : ""}</button>)}
        </div>
      )}
      <label>Expreso del cliente
        <input list="mtp-expresos" value={value} onChange={(e) => onChange(e.target.value)} placeholder={usados.length ? "Elegí uno de arriba o buscá" : "Buscá el expreso"} />
        <datalist id="mtp-expresos">{expresos.lista.filter((e) => e.activo !== false).map((e) => <option key={e.id} value={e.nombre}>{e.es_empresa === false ? "de clientes" : "de la empresa"}</option>)}</datalist>
      </label>
      {value && (f || p) && (
        <div className="mtp-ficha-expreso small">
          {f && <p>{[f.telefono && `Tel. ${f.telefono}`, f.contacto, f.mail, f.horario].filter(Boolean).join(" · ")}{f.web && <> · <a href={urlWeb(f.web)} target="_blank" rel="noreferrer">web</a></>}</p>}
          {Array.isArray(f?.sucursales) && f.sucursales.length > 0 && <p className="muted">Sucursales: {f.sucursales.map((x) => (typeof x === "string" ? x : [x?.nombre, x?.direccion, x?.horario, x?.telefono].filter(Boolean).join(", "))).filter(Boolean).join(" · ")}</p>}
          {f?.notas && <p className="muted">{f.notas}</p>}
          {p && [p.sucursal, p.horario, p.telefono, p.nota].some(Boolean) && <p><strong>Para este cliente:</strong> {[p.sucursal && `sucursal ${p.sucursal}`, p.horario, p.telefono && `tel. ${p.telefono}`, p.nota].filter(Boolean).join(" · ")}</p>}
        </div>
      )}
      {value && !conocido && <p className="muted small">«{value}» no está en la lista de expresos de Entregas: se guarda igual en la memoria del cliente. Si es un expreso nuevo, cargale la ficha en Entregas → Ajustes → Expresos.</p>}
    </div>
  );
}

function NuevoPedido({ supabase, email, catalogo, expresos, clients, editar = null, onListo, onCerrar }) {
  const [form, setForm] = useState(() => (editar ? formDesdePedido(editar, catalogo) : VACIO(vendedorPorMail(email)?.id || "")));
  const [buscar, setBuscar] = useState(() => editar?.cliente_nombre || "");
  const [resultados, setResultados] = useState([]);
  const [sugerido, setSugerido] = useState(null);
  const [otroProducto, setOtroProducto] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pedidoBusqueda = useRef(0);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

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
    const [mem, vendedores] = await Promise.all([loadMemory(supabase, { cuit: c.cuit, name: c.razon_social }), loadVendedoresCliente(supabase, c.cuit)]);
    // Mail: el de Clientes (la cartera) primero; si no, lo último usado y la ficha de Contabilium.
    const mailCartera = mailDeCartera(clients, { cuit: c.cuit, nombre: c.razon_social });
    const s = contactoSugerido(mem.groups, c.email);
    setSugerido({ ...s, otrosMails: [...new Set([s.mail, ...s.otrosMails].filter((m) => m && m !== (mailCartera || s.mail)))], expresosMemoria: (mem.groups?.expreso?.active || []).slice(0, 6).map((i) => ({ ...i.value, usos: i.uses, ultimo: i.lastUsed })).filter((x) => x.nombre) });
    const vendedor = vendedores.find((v) => vendedorDe(v));
    setForm((f) => ({ ...f, expreso: f.expreso || s.expreso, mail: f.mail || mailCartera || s.mail, vendedorId: f.vendedorId || vendedor || "" }));
  };

  const renglones = useMemo(() => armarRenglones(form, catalogo), [form, catalogo]);
  const equivale = useMemo(() => equivalencias(form, catalogo), [form, catalogo]);
  const falta = faltantes({ ...form, clienteNombre: form.clienteNombre || buscar.trim() }, catalogo);
  const fichaExpreso = useMemo(() => {
    const e = expresos.lista.find((x) => sinAcento(x.nombre) === sinAcento(form.expreso));
    const particular = (sugerido?.expresosMemoria || []).find((x) => sinAcento(x.nombre) === sinAcento(form.expreso)) || null;
    return e ? { ...e, ficha: expresos.fichas.get(e.id) || null, particular } : particular ? { nombre: particular.nombre, ficha: null, particular } : null;
  }, [expresos, form.expreso, sugerido]);
  const guardar = async (event) => {
    event.preventDefault();
    const clienteNombre = form.clienteNombre || buscar.trim();
    const listo = { ...form, clienteNombre };
    const msg = validarPedido(listo, catalogo);
    if (msg) { setError(msg); return; }
    setBusy(true); setError("");
    try {
      const row = filaPedido(listo, email, catalogo);
      const fila = editar ? await reenviarPedido(supabase, editar.id, row, email) : await guardarPedido(supabase, row);
      const entries = [];
      if (fila.expreso) entries.push({ kind: "expreso", value: fichaExpreso?.id ? { nombre: fichaExpreso.nombre, expreso_id: fichaExpreso.id } : { nombre: fila.expreso } });
      if (fila.mail) entries.push({ kind: "mail", value: { mail: fila.mail } });
      if (entries.length) addToMemory(supabase, { cuit: fila.cliente_cuit, name: fila.cliente_nombre }, entries, "mastin").catch(() => {});
      onListo(fila);
    } catch (failure) { setError(faltaTabla(failure) ? "Falta actualizar la base (tabla de pedidos)." : failure.message || "No se pudo guardar."); setBusy(false); }
  };
  const elegidos = (form.sueltos || []).map((x) => ({ ...x, p: catalogo.productos.find((p) => p.codigo === x.codigo) })).filter((x) => x.p);
  const yaElegidos = new Set(elegidos.map((x) => x.codigo));
  const sug = sugeridos(catalogo);

  return (
    <form className="panel mtp-form" onSubmit={guardar}>
      <div className="mtp-form-head"><h3>{editar ? `Editar pedido #${editar.numero}` : "Nuevo pedido"}</h3><button type="button" className="ghost" onClick={onCerrar}>Cerrar</button></div>
      <label className="mtp-cliente">Cliente (nombre o CUIT)
        <input value={buscar} onChange={(e) => { setBuscar(e.target.value); if (form.clienteNombre && e.target.value !== form.clienteNombre) setForm((f) => ({ ...f, clienteNombre: "", clienteCuit: "", clienteFicha: "", fichaMail: "" })); }} placeholder="Ej.: Araujo o 30-12345678-9" autoComplete="off" />
      </label>
      {resultados.length > 0 && (
        <ul className="mtp-resultados">
          {resultados.map((c) => <li key={`${c.company}:${c.id}`}><button type="button" className="secondary" onClick={() => elegirCliente(c)}><strong>{c.razon_social}</strong><span className="muted small">{[c.cuit, c.ciudad, c.company === "POLIOCHO" ? "" : c.company].filter(Boolean).join(" · ")}</span></button></li>)}
        </ul>
      )}
      {form.clienteNombre && <p className="muted small">Cliente elegido{form.clienteCuit ? ` · CUIT ${form.clienteCuit}` : ""}. Si no está en Contabilium, escribí el nombre y seguí.</p>}
      <label>¿Quién hizo la venta?
        <select value={form.vendedorId} onChange={(e) => set("vendedorId", e.target.value)}>
          <option value="">Elegí…</option>
          {VENDEDORES.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
        </select>
      </label>

      <fieldset className="mtp-items">
        <legend>¿Qué lleva?</legend>
        <p className="muted small mtp-ayuda">Tocá un sistema para sumarlo. Después ajustá los tambores de cada producto con − y + (por ejemplo, un poliol más).</p>
        <div className="mtp-sugeridos" role="group" aria-label="Sistemas sugeridos">
          {sug.map((s) => (
            <button key={s.id} type="button" className="secondary mtp-sug" onClick={() => setForm((f) => agregarSistema(f, s.id, catalogo))}>
              <span>+ {s.nombre.replace(/^Sistema /, "")}</span>
              <small>{s.partes.map((p) => `${p.kg}`).join(" + ")} kg</small>
            </button>
          ))}
        </div>
        {elegidos.map(({ codigo, unidades, p }) => (
          <LineaTambor key={codigo} producto={p} unidades={unidades} onChange={(n) => setForm((f) => ponerTambores(f, codigo, n))} />
        ))}
        <label className="mtp-otro">Sumar otro producto (tambor suelto)
          <select value={otroProducto} onChange={(e) => { const c = e.target.value; setOtroProducto(""); if (c) setForm((f) => ponerTambores(f, c, (f.sueltos.find((x) => x.codigo === c)?.unidades || 0) + 1)); }}>
            <option value="">Elegí un producto…</option>
            {catalogo.productos.filter((p) => p.kgUnidad > 0 && !yaElegidos.has(p.codigo)).map((p) => <option key={p.codigo} value={p.codigo}>{p.nombre} ({p.kgUnidad} kg)</option>)}
          </select>
        </label>
      </fieldset>
      {renglones.length > 0 && (
        <div className="mtp-total">
          {equivale.sistemas.length > 0 && <p className="small mtp-equivale">Son {[...equivale.sistemas.map((s) => `${s.cantidad} × ${s.nombre}`), ...equivale.sueltos.map((x) => `${x.unidades} tambor${x.unidades === 1 ? "" : "es"} de ${x.nombre}`)].join(" + ")}</p>}
          {renglones.map((r) => <div key={r.codigo}><span>{r.nombre}{r.tambores ? ` (${r.tambores} tambor${r.tambores === 1 ? "" : "es"})` : ""}</span><strong>{fmtKg(r.kg)}</strong></div>)}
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
        <ExpresoElegir value={form.expreso} onChange={(v) => set("expreso", v)} expresos={expresos} sugerido={sugerido} ficha={fichaExpreso} />
      )}
      <label>Mail del cliente<input type="email" value={form.mail} onChange={(e) => set("mail", e.target.value)} placeholder="El de Clientes" /></label>
      {sugerido?.otrosMails?.length > 0 && <p className="mtp-chips">Otros: {sugerido.otrosMails.map((x) => <button key={x} type="button" className="secondary" onClick={() => set("mail", x)}>{x}</button>)}</p>}
      <label>¿Para cuándo lo necesita? (opcional)<input type="date" value={form.entregaFecha || ""} onChange={(e) => set("entregaFecha", e.target.value)} /></label>
      <label>Nota (opcional)<input value={form.nota} onChange={(e) => set("nota", e.target.value)} maxLength={200} /></label>
      {falta.length > 0 && <p className="mtp-falta" role="status">Para mandarlo falta: {falta.join(", ")}.</p>}
      <button type="submit" className="primary" disabled={busy}>{busy ? "Guardando…" : editar ? "Guardar y mandar de nuevo a facturar" : "Mandar el pedido a facturar"}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

function TarjetaPedido({ pedido, items, catalogo, onCancelar, onCopiar, onPedirDevolucion, onEditar }) {
  const difs = pedido.estado === "facturado" && items ? diferencias(pedido.renglones, items, catalogo) : [];
  return (
    <li className={`mtp-card estado-${pedido.estado}`}>
      <div className="mtp-card-head">
        <strong>#{pedido.numero} · {pedido.cliente_nombre}</strong>
        <span className={`mtp-estado e-${pedido.estado}`}>{pedido.estado === "devuelto" ? "Devuelto" : ESTADOS[pedido.estado]}</span>
      </div>
      <p className="small">{(pedido.renglones || []).map((r) => `${r.nombre} ${fmtKg(r.kg)}`).join(" · ")}</p>
      <p className="muted small">
        {[`Vendió ${pedido.vendedor_nombre}`, fechaCorta(pedido.created_at), pedido.descuento ? `${pedido.descuento} % desc.` : "", pedido.destino === "otro" ? pedido.destino_texto : DESTINOS[pedido.destino], pedido.entrega === "retira" ? "Retira el cliente" : pedido.expreso ? `Expreso ${pedido.expreso}` : "Sin expreso", pedido.mail].filter(Boolean).join(" · ")}
      </p>
      {pedido.estado === "para-facturar" && pedido.devolucion_pedida_at && <p className="mtp-espera small">Le pediste a Nicolás que lo devuelva{pedido.devolucion_motivo ? ` (${pedido.devolucion_motivo})` : ""}. Hasta que lo devuelva no se puede editar.</p>}
      {pedido.estado === "devuelto" && <p className="mtp-espera small">Nicolás lo devolvió: editalo y mandalo de nuevo a facturar.</p>}
      {pedido.estado === "facturado" && <p className="mtp-facturado small">{pedido.vinculado_por === "automático" ? "Facturado automáticamente" : "Facturado"} con {String(pedido.factura_numero || "").startsWith("FC") ? "" : "FC "}{pedido.factura_numero} del {fechaCorta(pedido.factura_fecha)}{pedido.vinculado_por === "automático" ? ": la app la encontró sola, nadie tuvo que marcar nada." : "."}</p>}
      {pedido.entrega_fecha && pedido.estado !== "cancelado" && <p className="muted small">Lo necesita para el {fechaCorta(pedido.entrega_fecha)}.</p>}
      {difs.length > 0 && <p className="mtp-dif" role="alert">No coincide con la factura: {difs.map((d) => `${d.nombre}: pedido ${fmtKg(d.pedido)}, facturado ${fmtKg(d.facturado)}`).join(" · ")}</p>}
      {pedido.estado === "cancelado" && pedido.cancelado_motivo && <p className="muted small">Motivo: {pedido.cancelado_motivo}</p>}
      <div className="mtp-acciones">
        <button type="button" className="secondary" onClick={() => onCopiar(pedido)}>Copiar</button>
        {pedido.estado === "para-facturar" && <button type="button" className="secondary" onClick={() => onPedirDevolucion(pedido)}>{pedido.devolucion_pedida_at ? "Volver a pedírselo a Nicolás" : "Pedirle a Nicolás que lo devuelva"}</button>}
        {pedido.estado === "devuelto" && <button type="button" className="primary" onClick={() => onEditar(pedido)}>Editar y reenviar</button>}
        {["para-facturar", "devuelto"].includes(pedido.estado) && <button type="button" className="ghost" onClick={() => onCancelar(pedido)}>Cancelar</button>}
      </div>
    </li>
  );
}

export function MastinPedidos({ supabase, email = "", clients = [], esAdmin = false, productosConfig = null, onProductos }) {
  const [pedidos, setPedidos] = useState(null);
  const [ventas, setVentas] = useState([]);
  const catalogo = useMemo(() => (ventas.length || productosConfig ? catalogoDeVentas(ventas, productosConfig) : CATALOGO), [ventas, productosConfig]);
  const [expresos, setExpresos] = useState({ lista: [], fichas: new Map() });
  // Lista de sistemas y tambores = lo que se facturó en 0003 desde el 1/1 (lo más comprado primero) + lo conocido.
  useEffect(() => {
    let vivo = true;
    loadVentas0003(supabase).then((items) => { if (vivo) setVentas(items); }).catch(() => {});
    loadExpresos(supabase).then((r) => { if (vivo) setExpresos({ lista: r.expresos || [], fichas: r.fichas || new Map() }); }).catch(() => {});
    return () => { vivo = false; };
  }, [supabase]);
  const [items, setItems] = useState(new Map());
  const [filtro, setFiltro] = useState("para-facturar");
  const yo = vendedorPorMail(email);
  const [soloMios, setSoloMios] = useState(Boolean(yo));
  const [nuevo, setNuevo] = useState(false);
  const [editar, setEditar] = useState(null);
  const [msg, setMsg] = useState("");
  const cargar = useCallback(async () => {
    try {
      const rows = await loadPedidos(supabase);
      setPedidos(rows);
      const ids = rows.filter((p) => p.factura_id).map((p) => p.factura_id);
      setItems(await loadRenglones(supabase, ids).catch(() => new Map()));
    } catch (failure) { setPedidos([]); setMsg(faltaTabla(failure) ? "Falta actualizar la base para usar los pedidos." : failure.message); }
  }, [supabase]);
  useEffect(() => { cargar(); return everyVisible(cargar, 60000); }, [cargar]);
  const mios = (p) => p.created_by === email || (yo && p.vendedor_id === yo.id);
  const base = (pedidos || []).filter((p) => !soloMios || mios(p));
  const lista = base.filter((p) => p.estado === filtro);
  const cuenta = (estado) => base.filter((p) => p.estado === estado).length;
  const pesos = catalogo.productos.filter((p) => p.pesoReciente);
  const copiar = async (p) => { try { await navigator.clipboard.writeText(textoPedido(p)); setMsg("Pedido copiado."); } catch { setMsg("No se pudo copiar."); } };
  const cancelar = async (p) => {
    const motivo = window.prompt(`¿Cancelar el pedido #${p.numero} de ${p.cliente_nombre}? Escribí el motivo:`);
    if (motivo === null) return;
    try { await cancelarPedido(supabase, p.id, motivo.trim()); cargar(); } catch (failure) { setMsg(failure.message); }
  };
  const pedirDev = async (p) => {
    const motivo = window.prompt("¿Qué tenés que cambiar? (por ejemplo: cambiar el expreso, sumar un sistema)", p.devolucion_motivo || "");
    if (motivo === null) return;
    try {
      await pedirDevolucion(supabase, p.id, motivo.trim(), email);
      let copiado = false;
      try { await navigator.clipboard.writeText(mensajeDevolucion(p, motivo.trim())); copiado = true; } catch { /* sin portapapeles */ }
      setMsg(copiado ? "Listo. Copié el mensaje para Nicolás: pegalo en su WhatsApp. Él lo ve también en su link." : "Listo. Nicolás lo ve en su link.");
      cargar();
    } catch (failure) { setMsg(failure.message); }
  };
  const abierto = nuevo || editar;
  return (
    <div className="mtp">
      <p className="muted small">El comercial carga el pedido acá. Nicolás lo factura en Contabilium (punto de venta 0003) y la app une la factura al pedido sola, con la venta a nombre del comercial. Después Juan Manuel arma el remito.</p>
      {pesos.length > 0 && <p className="mtp-falta" role="status">Ojo: en las últimas facturas {pesos.map((p) => `${p.nombre} sale de a ${p.pesoReciente.kg} kg (acá figura ${p.kgUnidad} kg por tambor)`).join("; ")}. Si cambió el tambor, avisale a Felipe para actualizarlo.</p>}
      {abierto ? <NuevoPedido key={editar?.id || "nuevo"} supabase={supabase} email={email} catalogo={catalogo} expresos={expresos} clients={clients} editar={editar} onCerrar={() => { setNuevo(false); setEditar(null); }} onListo={(fila) => { setNuevo(false); setEditar(null); setFiltro("para-facturar"); setMsg(`Pedido #${fila.numero} mandado a facturar.`); cargar(); }} />
        : <button type="button" className="primary" onClick={() => setNuevo(true)}>Nuevo pedido</button>}
      <div className="mtp-filtros">
        <div className="segmented mtp-filtro" role="tablist" aria-label="Qué pedidos ver">
          {Object.entries(ESTADOS).map(([k, v]) => <button key={k} type="button" role="tab" aria-selected={filtro === k} className={filtro === k ? "selected" : ""} onClick={() => setFiltro(k)}>{v} ({cuenta(k)})</button>)}
        </div>
        <label className="mtp-check"><input type="checkbox" checked={soloMios} onChange={(e) => setSoloMios(e.target.checked)} /> Solo mis pedidos</label>
      </div>
      {msg && <p className="muted" role="status">{msg}</p>}
      {esAdmin && <MastinProductos key={JSON.stringify(productosConfig?.at || "")} config={productosConfig} esAdmin={esAdmin} onGuardado={onProductos} />}
      {pedidos === null ? <p className="muted">Cargando…</p> : lista.length ? (
        <ul className="mtp-lista">{lista.map((p) => <TarjetaPedido key={p.id} pedido={p} catalogo={catalogo} items={items.get(p.factura_id)} onCancelar={cancelar} onCopiar={copiar} onPedirDevolucion={pedirDev} onEditar={(x) => { setNuevo(false); setEditar(x); window.scrollTo?.({ top: 0, behavior: "smooth" }); }} />)}</ul>
      ) : <p className="muted">No hay pedidos {ESTADOS[filtro].toLowerCase()}{soloMios ? " tuyos" : ""}.</p>}
    </div>
  );
}

const NOMBRE_CONTABILIUM = { 18003: "Nicolás (administración)", 27102: "Nahuel" };
const quienFacturo = (id) => vendedorDe(id)?.nombre || NOMBRE_CONTABILIUM[id] || (id && id !== "0" ? `Vendedor ${id}` : "Sin vendedor");

const kgCorto = (n) => (n == null ? "" : fmtKg(n));
const POR_PAGINA = 25;

function ChipEstado({ ok, parcial = false, children }) {
  return <span className={`mtf-chip ${ok ? "ok" : parcial ? "parcial" : "falta"}`}>{ok ? "✓ " : ""}{children}</span>;
}

function FilaFactura({ f, onAsignar }) {
  const [cambiar, setCambiar] = useState(false);
  const mostrarSelect = !f.anulada && (!f.vendedorId || cambiar);
  return (
    <li className={`mtf-fila${f.completa ? " completa" : ""}${f.anulada ? " anulada" : ""}`}>
      <div className="mtf-fila-head">
        <strong>{f.cliente}</strong>
        <span className="muted small">{[f.numero, fechaCorta(f.fecha), kgCorto(f.kg)].filter(Boolean).join(" · ")}</span>
      </div>
      {f.anulada ? <p className="muted small">Anulada con una nota de crédito: no lleva remito ni LP.</p> : (
        <div className="mtf-chips">
          {f.vendedorId
            ? <button type="button" className="mtf-chip ok" onClick={() => setCambiar((x) => !x)} aria-expanded={cambiar} title="Cambiar quién la vendió">✓ {quienFacturo(f.vendedorId)}</button>
            : <ChipEstado ok={false}>Falta vendedor</ChipEstado>}
          <ChipEstado ok={f.remito === "hecho"} parcial={f.remito === "parcial"}>{f.remito === "hecho" ? (f.remitoNumeros.length ? `Remito ${f.remitoNumeros.map((n) => n.slice(-4)).join(", ")}` : "Remito a mano") : f.remito === "parcial" ? "Remito parcial" : "Falta remito"}{f.remito !== "hecho" && f.remitoAnulados?.length ? ` (el ${f.remitoAnulados.map((n) => n.slice(-4)).join(", ")} se anuló)` : ""}</ChipEstado>
          <ChipEstado ok={f.lp === "hecha"}>{f.lp === "hecha" ? (f.lpNumero ? `LP ${f.lpNumero.slice(-4)}` : "LP a mano") : "Falta LP"}</ChipEstado>
        </div>
      )}
      {mostrarSelect && (
        <select aria-label={`Vendedor de ${f.numero}`} value={f.vendedorId} onChange={(e) => { onAsignar(f, e.target.value); setCambiar(false); }}>
          <option value="">¿Quién la vendió?</option>
          {VENDEDORES.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
        </select>
      )}
    </li>
  );
}

// 11/12 (Felipe: «una vista mejor, sin esa lista eterna»): arriba cuántas faltan de cada cosa; abajo, por mes, la lista.
// 11/12 (Felipe: «de lo más reciente a lo más viejo y con filtros: fecha, mes»): siempre la más nueva arriba, filtro de
// mes y desde/hasta que se combinan con el estado y el buscador; el resumen cuenta solo el período elegido.
export function MastinFacturas({ supabase, docs = {} }) {
  const [data, setData] = useState(null);
  const [filtro, setFiltro] = useState("pendientes");
  const [texto, setTexto] = useState("");
  const [mes, setMes] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [cuantas, setCuantas] = useState(POR_PAGINA);
  const [msg, setMsg] = useState("");
  const cargar = useCallback(async () => {
    try { setData(await loadFacturasTablero(supabase)); } catch (failure) { setData({ facturas: [], asignados: new Map(), pedidos: [], remitos: [], anuladas: new Set() }); setMsg(failure.message); }
  }, [supabase]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { setCuantas(POR_PAGINA); }, [filtro, texto, mes, desde, hasta]);
  const asignar = async (f, vendedor) => {
    if (!vendedor) return;
    try { await asignarVendedor(supabase, { comprobanteId: f.id, vendedor }); setMsg(`${f.numero}: venta de ${vendedorDe(vendedor)?.nombre}.`); cargar(); } catch (failure) { setMsg(faltaTabla(failure) ? "Falta actualizar la base." : failure.message); }
  };
  const filas = useMemo(() => (data ? filasFacturas({ ...data, docs }) : []), [data, docs]);
  const meses = useMemo(() => mesesDisponibles(filas), [filas]);
  const [d1, d2] = desde && hasta && desde > hasta ? [hasta, desde] : [desde, hasta];
  const delPeriodo = useMemo(() => enPeriodo(filas, { mes, desde: d1, hasta: d2 }), [filas, mes, d1, d2]);
  const resumen = useMemo(() => resumenFacturas(delPeriodo), [delPeriodo]);
  const ver = useMemo(() => filtrarFacturas(filas, { filtro, texto, mes, desde, hasta }), [filas, filtro, texto, mes, desde, hasta]);
  if (!data) return <p className="muted">Cargando…</p>;
  const visibles = ver.slice(0, cuantas);
  const conPeriodo = Boolean(mes || desde || hasta);
  const hayFiltros = conPeriodo || texto || filtro !== "pendientes";
  const limpiar = () => { setMes(""); setDesde(""); setHasta(""); setTexto(""); setFiltro("pendientes"); };
  const periodoTexto = conPeriodo ? [mes && meses.find((m) => m.clave === mes)?.titulo, d1 && `desde ${fechaCorta(d1)}`, d2 && `hasta ${fechaCorta(d2)}`].filter(Boolean).join(" · ") : "últimos 45 días";
  const tarjetas = [["pendientes", "Para hacer", resumen.pendientes], ["vendedor", "Sin vendedor", resumen.vendedor], ["remito", "Sin remito", resumen.remito], ["lp", "Sin LP", resumen.lp]];
  return (
    <div className="mtp mtf">
      <p className="muted small">Facturas del punto de venta 0003 de los últimos 45 días: a quién se le asigna la venta y si ya tienen remito y LP. De la más reciente a la más vieja.</p>
      <div className="mtf-resumen" role="group" aria-label={`Resumen de facturas 0003 (${periodoTexto})`}>
        {tarjetas.map(([id, label, n]) => (
          <button key={id} type="button" className={`mtf-tarjeta${filtro === id ? " selected" : ""}${n ? "" : " cero"}`} aria-pressed={filtro === id} onClick={() => setFiltro(id)}>
            <strong>{n}</strong><span>{label}</span>
          </button>
        ))}
      </div>
      <div className="mtf-barra">
        <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar cliente o número" aria-label="Buscar cliente o número de factura" />
        <select value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Qué facturas ver">
          {FILTROS.map(([id, label]) => <option key={id} value={id}>{label}{id === "completas" ? ` (${resumen.completas})` : id === "todas" ? ` (${delPeriodo.length})` : ""}</option>)}
        </select>
      </div>
      <div className="mtf-fechas" role="group" aria-label="Filtrar por fecha">
        <label className="mtf-mes-filtro"><span>Mes</span>
          <select value={mes} onChange={(e) => setMes(e.target.value)} aria-label="Mes de la factura">
            <option value="">Todos los meses</option>
            {meses.map((m) => <option key={m.clave} value={m.clave}>{m.titulo} ({m.cantidad})</option>)}
          </select>
        </label>
        <label><span>Desde</span><input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} aria-label="Desde la fecha" /></label>
        <label><span>Hasta</span><input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} aria-label="Hasta la fecha" /></label>
      </div>
      {hayFiltros && <p className="muted small mtf-activos">{ver.length} {ver.length === 1 ? "factura" : "facturas"} · {periodoTexto}{texto ? ` · «${texto}»` : ""} <button type="button" className="danger-link" onClick={limpiar}>Limpiar filtros</button></p>}
      {msg && <p className="muted" role="status">{msg}</p>}
      {visibles.length ? porMes(visibles).map((g) => (
        <section key={g.clave} className="mtf-mes" aria-label={g.titulo}>
          <h4>{g.titulo} <span className="muted small">· {g.filas.length}</span></h4>
          <ul className="mtf-lista">{g.filas.map((f) => <FilaFactura key={f.id} f={f} onAsignar={asignar} />)}</ul>
        </section>
      )) : <p className="muted">{texto ? "No hay facturas con esa búsqueda." : conPeriodo ? "No hay facturas en ese período con este filtro." : filtro === "pendientes" ? "No falta nada: todas las facturas 0003 tienen vendedor, remito y LP." : "No hay facturas en esta vista."}</p>}
      {ver.length > cuantas && <button type="button" className="secondary" onClick={() => setCuantas((n) => n + POR_PAGINA)}>Ver {Math.min(POR_PAGINA, ver.length - cuantas)} más (de {ver.length - cuantas})</button>}
      {filtro === "pendientes" && resumen.completas > 0 && <p className="muted small">{resumen.completas} completas (vendedor, remito y LP). <button type="button" className="danger-link" onClick={() => setFiltro("completas")}>Verlas</button></p>}
    </div>
  );
}
