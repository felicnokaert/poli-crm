// 7/12 (Felipe): MAS TIN → Pedidos y Facturas 0003.
// Pedidos: el comercial (Juan, David o Felipe) carga el pedido de sistemas en vez de mandarlo al grupo; el expreso y el
// mail salen solos de lo último del cliente. Nicolás factura en Contabilium (POLIOCHO 0003) y la base une la factura al
// pedido sola (cada 3 minutos), con la venta a nombre del comercial. Juan Manuel arma el remito (pestaña Remitos).
// Facturas 0003: todas las facturas del punto de venta 0003 con su vendedor; si no salió de un pedido, se asigna a mano.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CATALOGO, DESTINOS, ESTADOS, VENDEDORES, armarRenglones, catalogoDeVentas, contactoSugerido, diferencias, filaPedido, textoPedido, totalKg, validarPedido, vendedorDe, vendedorPorMail } from "./mastin-pedidos.mjs";
import { asignarVendedor, buscarClientes, cancelarPedido, guardarPedido, loadFacturas0003, loadPedidos, loadRenglones, loadVendedoresCliente, loadVentas0003 } from "./mastin-pedidos-data.js";
import { addToMemory, loadExpresos, loadMemory } from "./contact-memory-data.js";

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

/** Una línea elegida (sistema o tambor) con su cantidad y botón para sacarla. */
function LineaElegida({ nombre, detalle, value, onChange }) {
  return (
    <div className="mtp-item">
      <span><strong>{nombre}</strong><span className="muted small">{detalle}</span></span>
      <span className="mtp-linea-acc">
        <Contador label={nombre} value={value} onChange={onChange} />
        <button type="button" className="ghost" aria-label={`Sacar ${nombre}`} onClick={() => onChange(0)}>Sacar</button>
      </span>
    </div>
  );
}

function NuevoPedido({ supabase, email, catalogo, expresos, clients, onListo, onCerrar }) {
  const [form, setForm] = useState(() => VACIO(vendedorPorMail(email)?.id || ""));
  const [buscar, setBuscar] = useState("");
  const [resultados, setResultados] = useState([]);
  const [sugerido, setSugerido] = useState(null);
  const [elegirSistema, setElegirSistema] = useState("");
  const [elegirTambor, setElegirTambor] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pedidoBusqueda = useRef(0);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const cant = (lista, key, id) => (form[lista].find((x) => x[key] === id)?.[lista === "sistemas" ? "cantidad" : "unidades"] || 0);
  const setCant = (lista, key, id, n) => setForm((f) => {
    const campo = lista === "sistemas" ? "cantidad" : "unidades";
    const lista2 = f[lista].map((x) => (x[key] === id ? { ...x, [campo]: n } : x));
    if (!lista2.some((x) => x[key] === id) && n > 0) lista2.push({ [key]: id, [campo]: n });
    return { ...f, [lista]: lista2.filter((x) => (Number(x[campo]) || 0) > 0) };
  });
  const sumarUno = (lista, key, id) => { if (id) setCant(lista, key, id, (Number(cant(lista, key, id)) || 0) + 1); };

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
    setSugerido({ ...s, otrosMails: [...new Set([s.mail, ...s.otrosMails].filter((m) => m && m !== (mailCartera || s.mail)))] });
    const vendedor = vendedores.find((v) => vendedorDe(v));
    setForm((f) => ({ ...f, expreso: f.expreso || s.expreso, mail: f.mail || mailCartera || s.mail, vendedorId: f.vendedorId || vendedor || "" }));
  };

  const renglones = useMemo(() => armarRenglones(form, catalogo), [form, catalogo]);
  const fichaExpreso = useMemo(() => {
    const e = expresos.lista.find((x) => sinAcento(x.nombre) === sinAcento(form.expreso));
    return e ? { ...e, ficha: expresos.fichas.get(e.id) || null } : null;
  }, [expresos, form.expreso]);
  const guardar = async (event) => {
    event.preventDefault();
    const clienteNombre = form.clienteNombre || buscar.trim();
    const listo = { ...form, clienteNombre };
    const msg = validarPedido(listo, catalogo);
    if (msg) { setError(msg); return; }
    setBusy(true); setError("");
    try {
      const fila = await guardarPedido(supabase, filaPedido(listo, email, catalogo));
      const entries = [];
      if (fila.expreso) entries.push({ kind: "expreso", value: fichaExpreso ? { nombre: fichaExpreso.nombre, expreso_id: fichaExpreso.id } : { nombre: fila.expreso } });
      if (fila.mail) entries.push({ kind: "mail", value: { mail: fila.mail } });
      if (entries.length) addToMemory(supabase, { cuit: fila.cliente_cuit, name: fila.cliente_nombre }, entries, "mastin").catch(() => {});
      onListo(fila);
    } catch (failure) { setError(faltaTabla(failure) ? "Falta actualizar la base (tabla de pedidos)." : failure.message || "No se pudo guardar."); setBusy(false); }
  };
  const sistemasElegidos = form.sistemas.map((x) => ({ ...x, s: catalogo.sistemas.find((s) => s.id === x.id) })).filter((x) => x.s);
  const tamboresElegidos = form.sueltos.map((x) => ({ ...x, p: catalogo.productos.find((p) => p.codigo === x.codigo) })).filter((x) => x.p);
  const nombreDe = (codigo) => catalogo.productos.find((p) => p.codigo === codigo)?.nombre || codigo;
  const ventasTxt = (n) => (n ? ` · ${n} venta${n === 1 ? "" : "s"} en 2026` : "");

  return (
    <form className="panel mtp-form" onSubmit={guardar}>
      <div className="mtp-form-head"><h3>Nuevo pedido</h3><button type="button" className="ghost" onClick={onCerrar}>Cerrar</button></div>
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
        <legend>Sistemas (poliol + iso)</legend>
        <div className="mtp-agregar">
          <select aria-label="Elegí un sistema" value={elegirSistema} onChange={(e) => setElegirSistema(e.target.value)}>
            <option value="">Elegí un sistema…</option>
            {catalogo.sistemas.map((s) => <option key={s.id} value={s.id}>{s.nombre} ({s.partes.map((p) => `${p.kg}`).join(" + ")} kg){ventasTxt(s.ventas)}{s.aConfirmar ? " · a confirmar" : ""}</option>)}
          </select>
          <button type="button" className="secondary" disabled={!elegirSistema} onClick={() => { sumarUno("sistemas", "id", elegirSistema); setElegirSistema(""); }}>Agregar</button>
        </div>
        {sistemasElegidos.map(({ id, cantidad, s }) => (
          <LineaElegida key={id} nombre={s.nombre} detalle={s.partes.map((p) => `${p.kg} kg ${nombreDe(p.codigo)}`).join(" + ")} value={cantidad} onChange={(n) => setCant("sistemas", "id", id, n)} />
        ))}
      </fieldset>
      <fieldset className="mtp-items">
        <legend>Tambores sueltos</legend>
        <div className="mtp-agregar">
          <select aria-label="Elegí un producto" value={elegirTambor} onChange={(e) => setElegirTambor(e.target.value)}>
            <option value="">Elegí un producto…</option>
            {catalogo.productos.filter((p) => p.kgUnidad > 0).map((p) => <option key={p.codigo} value={p.codigo}>{p.nombre} · {p.kgUnidad} kg{ventasTxt(p.ventas)}</option>)}
          </select>
          <button type="button" className="secondary" disabled={!elegirTambor} onClick={() => { sumarUno("sueltos", "codigo", elegirTambor); setElegirTambor(""); }}>Agregar</button>
        </div>
        {tamboresElegidos.map(({ codigo, unidades, p }) => (
          <LineaElegida key={codigo} nombre={p.nombre} detalle={`${p.kgUnidad} kg por tambor${p.nuevo ? " (kilos tomados de las facturas)" : ""}`} value={unidades} onChange={(n) => setCant("sueltos", "codigo", codigo, n)} />
        ))}
      </fieldset>
      {renglones.length > 0 && (
        <div className="mtp-total">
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
        <>
          <label>Expreso del cliente
            <input list="mtp-expresos" value={form.expreso} onChange={(e) => set("expreso", e.target.value)} placeholder="El de siempre del cliente" />
            <datalist id="mtp-expresos">{expresos.lista.map((e) => <option key={e.id} value={e.nombre}>{e.es_empresa === false ? "de clientes" : "de la empresa"}</option>)}</datalist>
          </label>
          {sugerido?.otrosExpresos?.length > 0 && <p className="mtp-chips">Otros que usó: {sugerido.otrosExpresos.map((x) => <button key={x} type="button" className="secondary" onClick={() => set("expreso", x)}>{x}</button>)}</p>}
          {fichaExpreso?.ficha && (
            <p className="muted small mtp-ficha-expreso">
              {[fichaExpreso.ficha.telefono && `Tel. ${fichaExpreso.ficha.telefono}`, fichaExpreso.ficha.contacto, fichaExpreso.ficha.mail, fichaExpreso.ficha.horario].filter(Boolean).join(" · ")}
              {fichaExpreso.ficha.web && <> · <a href={/^https?:/.test(fichaExpreso.ficha.web) ? fichaExpreso.ficha.web : `https://${fichaExpreso.ficha.web}`} target="_blank" rel="noreferrer">web</a></>}
            </p>
          )}
        </>
      )}
      <label>Mail del cliente<input type="email" value={form.mail} onChange={(e) => set("mail", e.target.value)} placeholder="El de Clientes" /></label>
      {sugerido?.otrosMails?.length > 0 && <p className="mtp-chips">Otros: {sugerido.otrosMails.map((x) => <button key={x} type="button" className="secondary" onClick={() => set("mail", x)}>{x}</button>)}</p>}
      <label>Nota (opcional)<input value={form.nota} onChange={(e) => set("nota", e.target.value)} maxLength={200} /></label>
      <button type="submit" className="primary" disabled={busy}>{busy ? "Guardando…" : "Mandar el pedido a facturar"}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

function TarjetaPedido({ pedido, items, catalogo, onCancelar, onCopiar }) {
  const difs = pedido.estado === "facturado" && items ? diferencias(pedido.renglones, items, catalogo) : [];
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

export function MastinPedidos({ supabase, email = "", clients = [] }) {
  const [pedidos, setPedidos] = useState(null);
  const [catalogo, setCatalogo] = useState(CATALOGO);
  const [expresos, setExpresos] = useState({ lista: [], fichas: new Map() });
  // Lista de sistemas y tambores = lo que se facturó en 0003 desde el 1/1 (lo más comprado primero) + lo conocido.
  useEffect(() => {
    let vivo = true;
    loadVentas0003(supabase).then((items) => { if (vivo) setCatalogo(catalogoDeVentas(items)); }).catch(() => {});
    loadExpresos(supabase).then((r) => { if (vivo) setExpresos({ lista: r.expresos || [], fichas: r.fichas || new Map() }); }).catch(() => {});
    return () => { vivo = false; };
  }, [supabase]);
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
      {nuevo ? <NuevoPedido supabase={supabase} email={email} catalogo={catalogo} expresos={expresos} clients={clients} onCerrar={() => setNuevo(false)} onListo={(fila) => { setNuevo(false); setFiltro("para-facturar"); setMsg(`Pedido #${fila.numero} mandado a facturar.`); cargar(); }} />
        : <button type="button" className="primary" onClick={() => setNuevo(true)}>Nuevo pedido</button>}
      <div className="segmented mtp-filtro" role="tablist" aria-label="Qué pedidos ver">
        {Object.entries(ESTADOS).map(([k, v]) => <button key={k} type="button" role="tab" aria-selected={filtro === k} className={filtro === k ? "selected" : ""} onClick={() => setFiltro(k)}>{v} ({cuenta(k)})</button>)}
      </div>
      {msg && <p className="muted" role="status">{msg}</p>}
      {pedidos === null ? <p className="muted">Cargando…</p> : lista.length ? (
        <ul className="mtp-lista">{lista.map((p) => <TarjetaPedido key={p.id} pedido={p} catalogo={catalogo} items={items.get(p.factura_id)} onCancelar={cancelar} onCopiar={copiar} />)}</ul>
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

