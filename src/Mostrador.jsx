import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardCopy, MessageCircle, Minus, PackageCheck, Plus, RefreshCw, Search, Send, Trash2, X } from 'lucide-react';
import { ClientPicker } from './QuoteBuilder.jsx';
import { loadDollar } from './product-hub-data.js';
import { loadStock, normCode, stockLabel } from './quote-stock.mjs';
import { MODES, ars, usd } from './quote-model.mjs';
import { COMPANIES } from './billing-view.mjs';
import {
  DEFAULT_FAMILY, DEPOSITOS, ESTADOS, MOSTRADOR_FAMILIES, TIPOS_COMPROBANTE, addToCart, adjustedLines, asPriced, buildResponse,
  canMove, cartTotals, depotSummary, inbox, invoiceMissing, invoiceText, orderLines, pointsFor, presupuestoText, pricedCart,
  removeFromCart, setQuantity,
} from './mostrador.mjs';
import { createOrder, filterItems, listOrders, loadFamily, loadLists, loadPrices, updateOrder } from './mostrador-store.js';

// Ventas → Mostrador (3/12, Felipe): el comercial de mostrador (Ezequiel, Resinplast, Mar del Plata) arma el pedido
// con el catálogo (Resinplast primero), saca el presupuesto para WhatsApp y lo manda al depósito; el depósito (Braian)
// responde «Todo ok» o «Faltantes»; el comercial acepta y queda «Listo para facturar». La factura o la COT se carga A
// MANO en Contabilium con el detalle que arma acá (la app no escribe en Contabilium). Plan: docs/MOSTRADOR_PLAN_2026-12-03.md.
const VIEWS = [['vender', 'Vender'], ['pedidos', 'Mis pedidos'], ['deposito', 'Depósito']];
const SHOWN = 40;

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
const waLink = (text, phone = '') => {
  const digits = String(phone || '').replace(/\D/g, '');
  return `https://wa.me/${digits.length >= 10 ? digits : ''}?text=${encodeURIComponent(text)}`;
};
const when = (iso) => (iso ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

export default function Mostrador({ supabase = null, clients = [], sellerName = '', email = '' }) {
  const [view, setView] = useState('vender');
  const [lists, setLists] = useState([]);
  const [dollar, setDollar] = useState(null);
  const [stock, setStock] = useState({ map: new Map(), at: '' });
  const [orders, setOrders] = useState([]);
  const [tableMissing, setTableMissing] = useState(false);
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    if (!supabase) return;
    const result = await listOrders(supabase);
    setOrders(result.orders);
    setTableMissing(result.missing);
    if (result.error) setNotice(`No pude leer los pedidos: ${result.error}`);
  }, [supabase]);

  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    (async () => {
      const [listRows, rate, stockData] = await Promise.all([loadLists(supabase), loadDollar(), loadStock(supabase)]);
      if (!alive) return;
      setLists(listRows); setDollar(rate); setStock(stockData);
    })();
    refresh();
    const timer = setInterval(refresh, 60000);
    return () => { alive = false; clearInterval(timer); };
  }, [supabase, refresh]);

  const counts = useMemo(() => inbox(orders, email), [orders, email]);
  const rate = dollar?.rate || null;
  const who = sellerName || email;

  const save = async (order, patch, what) => {
    const result = await updateOrder(supabase, order, patch, what, who);
    if (result.error) { setNotice(`No se guardó: ${result.error}`); return false; }
    setOrders((current) => current.map((item) => (item.id === order.id ? result.order : item)));
    setNotice('');
    return true;
  };

  if (!supabase) return <section className="panel"><p className="form-notice">Mostrador necesita la cuenta en línea (iniciá sesión).</p></section>;

  return (
    <div className="content-stack mostrador">
      <div className="mostrador-head">
        <div className="segmented" role="tablist" aria-label="Mostrador">
          {VIEWS.map(([id, label]) => {
            const badge = id === 'pedidos' ? counts.respondidos + counts.paraFacturar : id === 'deposito' ? counts.deposito : 0;
            return <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? 'selected' : ''} onClick={() => setView(id)}>{label}{badge ? <span className="mostrador-badge">{badge}</span> : null}</button>;
          })}
        </div>
        <button type="button" className="secondary" onClick={refresh}><RefreshCw size={15}/> Actualizar</button>
      </div>
      {tableMissing && <p className="form-notice">Falta activar Mostrador en la base: ya podés armar presupuestos, pero «Mandar al depósito» se habilita cuando Felipe apruebe la tabla de pedidos.</p>}
      {notice && <p className="form-warning" role="alert">{notice}</p>}
      {view === 'vender' && <SellView supabase={supabase} clients={clients} lists={lists} rate={rate} stock={stock} who={who} tableMissing={tableMissing}
        onCreated={(order) => { setOrders((current) => [order, ...current]); setView('pedidos'); setNotice(''); }} onError={setNotice}/>}
      {view === 'pedidos' && <MyOrders orders={orders} email={email} rate={rate} onSave={save}/>}
      {view === 'deposito' && <DepotView orders={orders} stock={stock} who={who} onSave={save}/>}
    </div>
  );
}

function SellView({ supabase, clients, lists, rate, stock, who, tableMissing, onCreated, onError }) {
  const [family, setFamily] = useState(DEFAULT_FAMILY);
  const [catalog, setCatalog] = useState({ items: [], loading: true, error: '' });
  const [text, setText] = useState('');
  const [prices, setPrices] = useState(new Map());
  const [cart, setCart] = useState([]);
  const [mode, setMode] = useState('minorista');
  const [client, setClient] = useState('');
  const [cuit, setCuit] = useState('');
  const [phone, setPhone] = useState('');
  const [deposito, setDeposito] = useState('Mar del Plata');
  const [nota, setNota] = useState('');
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let alive = true;
    setCatalog({ items: [], loading: true, error: '' });
    (async () => {
      const result = await loadFamily(supabase, family);
      if (alive) setCatalog({ items: result.items, loading: false, error: result.error });
    })();
    return () => { alive = false; };
  }, [supabase, family]);

  const shown = useMemo(() => filterItems(catalog.items, text).slice(0, SHOWN), [catalog.items, text]);
  const missingPrices = useMemo(() => shown.filter((item) => !prices.has(item.variant_id)), [shown, prices]);
  useEffect(() => {
    if (!missingPrices.length || !lists.length) return undefined;
    let alive = true;
    (async () => {
      const found = await loadPrices(supabase, missingPrices, lists);
      if (alive) setPrices((current) => new Map([...current, ...found]));
    })();
    return () => { alive = false; };
  }, [supabase, missingPrices, lists]);

  const priced = useMemo(() => pricedCart(cart, mode), [cart, mode]);
  const totals = useMemo(() => cartTotals(priced, rate), [priced, rate]);
  const lines = useMemo(() => orderLines(priced), [priced]);
  const quoteText = presupuestoText({ client, lines, rate, seller: who, deposito });

  const add = (item) => setCart((current) => addToCart(current, { ...item, rows: prices.get(item.variant_id) || [] }));
  const onCopy = async () => { const ok = await copyText(quoteText); setCopied(ok); if (!ok) onError('No se pudo copiar: seleccioná el texto a mano.'); setTimeout(() => setCopied(false), 1800); };
  const send = async () => {
    if (!client.trim() || !cart.length) return;
    setSending(true);
    const result = await createOrder(supabase, { vendedor_nombre: who, cliente: client.trim(), cuit: String(cuit || '').replace(/\D/g, ''), telefono: phone, deposito, modo: mode, lineas: lines, nota: nota.trim() }, who);
    setSending(false);
    if (result.error) { onError(`No se mandó: ${result.error}`); return; }
    setCart([]); setClient(''); setCuit(''); setPhone(''); setNota('');
    onCreated(result.order);
  };

  return (
    <div className="mostrador-grid">
      <section className="panel mostrador-catalog">
        <div className="panel-head"><div><span className="eyebrow">Catálogo</span><h2>Productos</h2><p>Precios de lista vigentes en USD, IVA incluido. Elegí otra familia si el cliente pide algo de otra línea.</p></div></div>
        <div className="mostrador-chips" role="group" aria-label="Familia">
          {MOSTRADOR_FAMILIES.map(([id, label]) => <button key={id} type="button" className={`mostrador-chip${family === id ? ' is-on' : ''}`} aria-pressed={family === id} onClick={() => { setFamily(id); setText(''); }}>{label}</button>)}
        </div>
        <label className="mostrador-search"><Search size={15}/><input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar por nombre o SKU" aria-label="Buscar producto"/></label>
        {catalog.loading ? <p className="muted">Cargando catálogo…</p> : catalog.error ? <p className="form-warning">No pude leer el catálogo: {catalog.error}</p> : (
          <>
            <p className="muted small">{filterItems(catalog.items, text).length} productos{filterItems(catalog.items, text).length > SHOWN ? ` · se ven los primeros ${SHOWN}, buscá para achicar` : ''}</p>
            <ul className="mostrador-products">
              {shown.map((item) => <ProductRow key={item.key} item={item} rows={prices.get(item.variant_id)} mode={mode} rate={rate} stock={stock} inCart={cart.find((line) => line.key === item.key)?.quantity || 0} onAdd={() => add(item)}/>)}
            </ul>
          </>
        )}
        {priced.length ? <a className="mostrador-jump primary" href="#mostrador-carrito">Ver carrito ({priced.length}) · {usd(totals.gross)}</a> : null}
      </section>
      <section className="panel mostrador-cart" id="mostrador-carrito">
        <div className="panel-head"><div><span className="eyebrow">Pedido</span><h2>Carrito</h2></div></div>
        <label className="field">Cliente<ClientPicker supabase={supabase} clients={clients} value={client} onChange={(name, pickedCuit = '', extra = {}) => { setClient(name); if (pickedCuit) setCuit(pickedCuit); if (extra?.telefono) setPhone(extra.telefono); }}/></label>
        <div className="mostrador-row2">
          <label className="field">CUIT<input value={cuit} onChange={(event) => setCuit(event.target.value)} inputMode="numeric" placeholder="Opcional"/></label>
          <label className="field">Teléfono<input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" placeholder="Para WhatsApp"/></label>
        </div>
        <div className="mostrador-row2">
          <label className="field">Lista<select value={mode} onChange={(event) => setMode(event.target.value)}>{MODES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          <label className="field">Depósito<select value={deposito} onChange={(event) => setDeposito(event.target.value)}>{DEPOSITOS.map((name) => <option key={name}>{name}</option>)}</select></label>
        </div>
        {!priced.length ? <p className="muted">Sumá productos del catálogo con «Agregar».</p> : (
          <ul className="mostrador-lines">
            {priced.map((line) => (
              <li key={line.key}>
                <div><strong>{line.name}</strong><span className="muted small">{line.sku || 's/SKU'} · {line.row ? `${usd(line.row.gross)} c/u` : 'precio a confirmar'}</span></div>
                <div className="mostrador-qty">
                  <button type="button" className="secondary" aria-label="Uno menos" onClick={() => setCart((current) => setQuantity(current, line.key, line.quantity - 1))}><Minus size={14}/></button>
                  <input type="number" min="0" step="1" value={line.quantity} aria-label={`Cantidad de ${line.name}`} onChange={(event) => setCart((current) => setQuantity(current, line.key, event.target.value))}/>
                  <button type="button" className="secondary" aria-label="Uno más" onClick={() => setCart((current) => setQuantity(current, line.key, line.quantity + 1))}><Plus size={14}/></button>
                  <button type="button" className="danger-link" aria-label={`Quitar ${line.name}`} onClick={() => setCart((current) => removeFromCart(current, line.key))}><Trash2 size={14}/></button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="mostrador-total">
          <span>Neto {usd(totals.net)} + IVA {usd(totals.vat)}</span>
          <strong>{usd(totals.gross)}</strong>
          {totals.ars ? <span className="muted small">{ars(totals.ars.gross)} al dólar BNA {ars(totals.ars.rate)}</span> : <span className="muted small">Sin dólar BNA: solo en USD</span>}
          {totals.withoutPrice ? <span className="form-warning small">{totals.withoutPrice} sin precio de lista (precio a confirmar)</span> : null}
        </div>
        <label className="field">Nota para el depósito<input value={nota} onChange={(event) => setNota(event.target.value)} placeholder="Ej.: lo retira hoy a la tarde"/></label>
        <div className="mostrador-actions">
          <button type="button" className="secondary" disabled={!priced.length} onClick={onCopy}><ClipboardCopy size={15}/> {copied ? 'Copiado ✓' : 'Presupuesto: copiar'}</button>
          <a className={`secondary button-link${priced.length ? '' : ' is-disabled'}`} aria-disabled={!priced.length} href={priced.length ? waLink(quoteText, phone) : undefined} target="_blank" rel="noreferrer"><MessageCircle size={15}/> Presupuesto por WhatsApp</a>
          <button type="button" className="primary" disabled={!priced.length || !client.trim() || sending || tableMissing} title={tableMissing ? 'Falta activar Mostrador en la base' : !client.trim() ? 'Elegí el cliente' : undefined} onClick={send}><Send size={15}/> {sending ? 'Mandando…' : 'Mandar al depósito'}</button>
        </div>
      </section>
    </div>
  );
}

function ProductRow({ item, rows, mode, rate, stock, inCart, onAdd }) {
  const priced = pricedCart([{ key: item.key, quantity: 1, rows: rows || [] }], mode)[0];
  const label = item.sku ? stockLabel(stock.map.get(normCode(item.sku))) : null;
  return (
    <li>
      <div className="mostrador-product-text">
        <strong>{item.name}</strong>
        <span className="muted small">{item.sku || 's/SKU'}{label ? ` · ${label.text}` : ''}</span>
      </div>
      <div className="mostrador-product-price">
        {rows === undefined ? <span className="muted small">…</span> : priced.row ? <><strong>{usd(priced.row.gross)}</strong>{rate ? <span className="muted small">{ars(priced.row.gross * rate)}</span> : null}</> : <span className="muted small">sin precio</span>}
      </div>
      <button type="button" className={inCart ? 'primary' : 'secondary'} onClick={onAdd} aria-label={`Agregar ${item.name}`}><Plus size={14}/> {inCart ? inCart : 'Agregar'}</button>
    </li>
  );
}

function StatusTag({ estado }) {
  const info = ESTADOS[estado] || { label: estado, tone: 'muted' };
  return <span className={`mostrador-status is-${info.tone}`}>{info.label}</span>;
}

function OrderLines({ lines, summary = null }) {
  return (
    <ul className="mostrador-order-lines">
      {lines.map((line) => {
        const row = summary?.rows.find((item) => item.key === line.key);
        return <li key={line.key}><span>{line.quantity} × {line.name} <span className="muted small">{line.sku}</span></span>{row?.falta ? <span className="mostrador-falta">hay {row.hay} · faltan {row.falta}</span> : summary ? <span className="mostrador-ok">ok</span> : null}</li>;
      })}
    </ul>
  );
}

function MyOrders({ orders, email, rate, onSave }) {
  const [all, setAll] = useState(false);
  const mine = orders.filter((order) => all || !email || String(order.vendedor_email || '').toLowerCase() === email.toLowerCase());
  return (
    <section className="panel">
      <div className="panel-head">
        <div><span className="eyebrow">Mostrador</span><h2>Mis pedidos</h2><p>Cuando el depósito responde, aceptás (se ajusta a lo que hay) o rechazás. Aceptado, queda listo para facturar a mano en Contabilium.</p></div>
        <label className="checkbox-line"><input type="checkbox" checked={all} onChange={(event) => setAll(event.target.checked)}/> Ver los de todos</label>
      </div>
      {!mine.length ? <p className="muted">Todavía no hay pedidos.</p> : <div className="mostrador-orders">{mine.map((order) => <OrderCard key={order.id} order={order} rate={rate} onSave={onSave}/>)}</div>}
    </section>
  );
}

function OrderCard({ order, rate, onSave }) {
  const summary = order.respuesta ? depotSummary(order.lineas || [], order.respuesta) : null;
  const finalLines = order.lineas_finales || (summary ? adjustedLines(order.lineas || [], order.respuesta) : order.lineas || []);
  const totals = cartTotals(asPriced(finalLines), rate);
  return (
    <article className="mostrador-order">
      <header>
        <div><strong>N° {order.numero} · {order.cliente}</strong><span className="muted small">{order.deposito} · {when(order.created_at)}{order.vendedor_nombre ? ` · ${order.vendedor_nombre}` : ''}</span></div>
        <StatusTag estado={order.estado}/>
      </header>
      <OrderLines lines={order.lineas || []} summary={summary}/>
      {order.respuesta?.nota ? <p className="small">Depósito: «{order.respuesta.nota}»{order.respuesta.by ? ` (${order.respuesta.by})` : ''}</p> : null}
      <p className="small"><strong>{usd(totals.gross)}</strong>{totals.ars ? ` · ${ars(totals.ars.gross)}` : ''}{summary?.kind === 'faltantes' && order.estado === 'respondido' ? ' (con lo que hay)' : ''}</p>
      {order.estado === 'respondido' && (
        <div className="mostrador-actions">
          <button type="button" className="primary" onClick={() => onSave(order, { estado: 'confirmado', lineas_finales: adjustedLines(order.lineas || [], order.respuesta) }, summary?.kind === 'faltantes' ? 'Aceptó los faltantes' : 'Confirmó')}><CheckCircle2 size={15}/> {summary?.kind === 'faltantes' ? 'Aceptar con lo que hay' : 'Confirmar'}</button>
          <button type="button" className="secondary" onClick={() => onSave(order, { estado: 'rechazado' }, 'Rechazó la respuesta del depósito')}><X size={15}/> Rechazar</button>
        </div>
      )}
      {order.estado === 'confirmado' && <InvoicePanel order={order} rate={rate} onSave={onSave}/>}
      {order.estado === 'facturado' && order.comprobante ? <p className="small">Comprobante: {order.tipo_comprobante} {order.comprobante}</p> : null}
      {canMove(order.estado, 'cancelado') && order.estado !== 'confirmado' && <button type="button" className="danger-link" onClick={() => onSave(order, { estado: 'cancelado' }, 'Canceló el pedido')}>Cancelar pedido</button>}
    </article>
  );
}

function InvoicePanel({ order, rate, onSave }) {
  const [unidad, setUnidad] = useState(order.unidad || '');
  const [pv, setPv] = useState(order.punto_venta || '');
  const [tipo, setTipo] = useState(order.tipo_comprobante || '');
  const [numero, setNumero] = useState('');
  const [copied, setCopied] = useState(false);
  const draft = { ...order, unidad, punto_venta: pv, tipo_comprobante: tipo };
  const missing = invoiceMissing(draft);
  const text = invoiceText(draft, rate);
  const changed = unidad !== (order.unidad || '') || pv !== (order.punto_venta || '') || tipo !== (order.tipo_comprobante || '');
  return (
    <div className="mostrador-invoice">
      <strong>Listo para facturar</strong>
      <div className="mostrador-row3">
        <label className="field">Empresa<select value={unidad} onChange={(event) => { setUnidad(event.target.value); setPv(''); }}><option value="">Elegí…</option>{COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label className="field">Punto de venta<select value={pv} onChange={(event) => setPv(event.target.value)} disabled={!unidad}><option value="">Elegí…</option>{pointsFor(unidad).map((item) => <option key={item}>{item}</option>)}</select></label>
        <label className="field">Tipo<select value={tipo} onChange={(event) => setTipo(event.target.value)}><option value="">Elegí…</option>{TIPOS_COMPROBANTE.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      </div>
      {missing.length ? <p className="muted small">Falta: {missing.join(', ')}.</p> : <pre className="mostrador-invoice-text">{text}</pre>}
      <div className="mostrador-actions">
        {changed && <button type="button" className="secondary" onClick={() => onSave(order, { unidad, punto_venta: pv, tipo_comprobante: tipo }, `Eligió ${tipo || '—'} ${unidad || ''} ${pv || ''}`.trim())}>Guardar datos</button>}
        <button type="button" className="secondary" disabled={missing.length > 0} onClick={async () => { setCopied(await copyText(text)); setTimeout(() => setCopied(false), 1800); }}><ClipboardCopy size={15}/> {copied ? 'Copiado ✓' : 'Copiar para Contabilium'}</button>
      </div>
      <div className="mostrador-row2">
        <label className="field">N° de comprobante (ya cargado en Contabilium)<input value={numero} onChange={(event) => setNumero(event.target.value)} placeholder="0011-00001234"/></label>
        <button type="button" className="primary" disabled={missing.length > 0 || !numero.trim()} onClick={() => onSave(order, { unidad, punto_venta: pv, tipo_comprobante: tipo, comprobante: numero.trim(), estado: 'facturado' }, `Facturado: ${tipo} ${numero.trim()}`)}><PackageCheck size={15}/> Marcar facturado</button>
      </div>
    </div>
  );
}

function DepotView({ orders, stock, who, onSave }) {
  const pending = orders.filter((order) => order.estado === 'pendiente');
  return (
    <section className="panel">
      <div className="panel-head"><div><span className="eyebrow">Depósito</span><h2>Pedidos de mostrador para preparar</h2><p>Revisá cada pedido: si está todo, «Todo ok»; si falta algo, «Faltantes» y poné cuánto hay de cada producto.</p></div></div>
      {!pending.length ? <p className="muted">No hay pedidos esperando.</p> : <div className="mostrador-orders">{pending.map((order) => <DepotCard key={order.id} order={order} stock={stock} who={who} onSave={onSave}/>)}</div>}
    </section>
  );
}

function DepotCard({ order, stock, who, onSave }) {
  const [editing, setEditing] = useState(false);
  const [available, setAvailable] = useState({});
  const [nota, setNota] = useState('');
  const respond = (values) => {
    const response = buildResponse(order.lineas || [], values, { by: who, nota });
    return onSave(order, { estado: 'respondido', respuesta: response }, response.kind === 'ok' ? 'Depósito: todo ok' : `Depósito: faltantes en ${response.lines.length}`);
  };
  return (
    <article className="mostrador-order">
      <header>
        <div><strong>N° {order.numero} · {order.cliente}</strong><span className="muted small">{order.deposito} · {when(order.created_at)}{order.vendedor_nombre ? ` · ${order.vendedor_nombre}` : ''}</span></div>
        <StatusTag estado={order.estado}/>
      </header>
      {order.nota ? <p className="small">Nota: «{order.nota}»</p> : null}
      <ul className="mostrador-order-lines">
        {(order.lineas || []).map((line) => {
          const label = line.sku ? stockLabel(stock.map.get(normCode(line.sku))) : null;
          return (
            <li key={line.key}>
              <span>{line.quantity} × {line.name} <span className="muted small">{line.sku}{label ? ` · ${label.text}` : ''}</span></span>
              {editing && <label className="mostrador-hay">Hay<input type="number" min="0" max={line.quantity} value={available[line.key] ?? line.quantity} aria-label={`Cuánto hay de ${line.name}`} onChange={(event) => setAvailable((current) => ({ ...current, [line.key]: event.target.value }))}/></label>}
            </li>
          );
        })}
      </ul>
      {editing && <label className="field">Nota para el comercial<input value={nota} onChange={(event) => setNota(event.target.value)} placeholder="Ej.: entra el jueves"/></label>}
      <div className="mostrador-actions">
        {!editing ? <>
          <button type="button" className="primary" onClick={() => respond({})}><CheckCircle2 size={15}/> Todo ok</button>
          <button type="button" className="secondary" onClick={() => setEditing(true)}>Faltantes</button>
        </> : <>
          <button type="button" className="primary" onClick={() => respond(available)}>Mandar faltantes</button>
          <button type="button" className="secondary" onClick={() => { setEditing(false); setAvailable({}); }}>Volver</button>
        </>}
      </div>
    </article>
  );
}
