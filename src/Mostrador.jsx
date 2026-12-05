import { useCallback, useEffect, useMemo, useState } from 'react';
import { Banknote, CheckCircle2, ClipboardCopy, Info, Pencil, MessageCircle, Minus, PackageCheck, Plus, RefreshCw, Search, Send, Trash2, X } from 'lucide-react';
import { ClientPicker } from './QuoteBuilder.jsx';
import QtyInput from './QtyInput.jsx';
import { FrenoAviso } from './CobranzaReclamos.jsx';
import { loadDollar } from './product-hub-data.js';
import { loadStock, normCode, stockLabel } from './quote-stock.mjs';
import { ars, usd } from './quote-model.mjs';
import {
  CAJAS_MOSTRADOR, DEFAULT_FAMILY, DEFAULT_LINEA, ESTADOS, LINEAS, LIST_MODES, MONEDAS_CAJA, MOSTRADOR_COMPANIES, MOSTRADOR_DEPOSITO,
  MOSTRADOR_FAMILIES, TIPOS_COMPROBANTE, addToCart, adjustedLines, arDay, asPriced, buildCobro, cajaFor, cajaMovimiento, cajaReport, canMove,
  cartTotals, depotSummary, inbox, invoiceDefaults, invoiceMissing, invoiceText, lineaInfo, medioLabel, montoLabel, orderLines, pointLabel, pointsFor,
  presupuestoText, removeFromCart, resolveCart, setQuantity, suggestedCobro,
  DEFAULT_CONDICION, canEdit, cartFromOrder, cobroRegistrado, condicionLabel, condicionesPago, orderCondicion, resendNote, resendPatch, withCondicion,
} from './mostrador.mjs';
import { RESINPLAST_CATEGORIES, categoryTitle, packHint, resinplastCategory, resinplastInfo, suggestComplements } from './resinplast-rules.mjs';
import { loadMemory } from './contact-memory-data.js';
import { createOrder, filterItems, insertCajaMovement, listOrders, loadCajas, loadFamily, loadLists, loadPaymentPolicies, loadPrices, updateOrder } from './mostrador-store.js';

// Ventas → Mostrador (3/12, Felipe): el comercial de mostrador (Ezequiel, Resinplast, Mar del Plata) arma el pedido
// con el catálogo (Resinplast primero, con las subfamilias y reglas del cotizador de Resinplast), saca el presupuesto
// para WhatsApp y lo manda al depósito de Mar del Plata. El depósito (Braian, usuario de expedición) responde «Todo ok»
// o «Faltantes» desde Entregas (app de conteo); el comercial acepta y queda «Listo para facturar». La factura o la COT
// se carga A MANO en Contabilium con el detalle que arma acá (la app no escribe en Contabilium). El cobro es solo en
// efectivo, en pesos o en dólares, y va a la caja de esa moneda (Cobros → Cajas si existe; si no, queda en el pedido).
// Solo administradores y quien tenga tildado Ventas → Mostrador. Plan: docs/MOSTRADOR_PLAN_2026-12-03.md.
const VIEWS = [['vender', 'Vender'], ['pedidos', 'Mis pedidos'], ['caja', 'Caja']];
const SHOWN = 40;

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
const waLink = (text, phone = '') => {
  const digits = String(phone || '').replace(/\D/g, '');
  return `https://wa.me/${digits.length >= 10 ? digits : ''}?text=${encodeURIComponent(text)}`;
};
const when = (iso) => (iso ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
const pesos = (value) => `$ ${Math.round(Number(value) || 0).toLocaleString('es-AR')}`;

export default function Mostrador({ supabase = null, clients = [], sellerName = '', email = '', userId = null }) {
  const [view, setView] = useState('vender');
  const [lists, setLists] = useState([]);
  const [dollar, setDollar] = useState(null);
  const [stock, setStock] = useState({ map: new Map(), at: '' });
  const [cajas, setCajas] = useState([]);
  const [orders, setOrders] = useState([]);
  const [tableMissing, setTableMissing] = useState(false);
  const [notice, setNotice] = useState('');
  const [policies, setPolicies] = useState([]);
  // Pedido que se está editando para reenviar al depósito (5/12): se carga en «Vender».
  const [editing, setEditing] = useState(null);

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
      const [listRows, rate, stockData, cajaRows, policyRows] = await Promise.all([loadLists(supabase), loadDollar(), loadStock(supabase), loadCajas(supabase), loadPaymentPolicies(supabase)]);
      if (!alive) return;
      setLists(listRows); setDollar(rate); setStock(stockData); setCajas(cajaRows); setPolicies(policyRows);
    })();
    refresh();
    const timer = setInterval(refresh, 60000);
    return () => { alive = false; clearInterval(timer); };
  }, [supabase, refresh]);

  const counts = useMemo(() => inbox(orders, email), [orders, email]);
  const condiciones = useMemo(() => condicionesPago(policies), [policies]);
  const rate = dollar?.rate || null;
  const who = sellerName || email;

  const save = async (order, patch, what) => {
    const result = await updateOrder(supabase, order, patch, what, who);
    if (result.error) { setNotice(`No se guardó: ${result.error}`); if (result.stale) refresh(); return false; }
    setOrders((current) => current.map((item) => (item.id === order.id ? result.order : item)));
    setNotice('');
    return true;
  };

  // Cobro: si la caja de esa moneda existe en Cobros → Cajas, se registra el movimiento ahí; siempre queda en el pedido.
  const saveCobro = async (order, cobro, caja) => {
    // 5/12 (QA): primero queda el cobro en el pedido y DESPUÉS se anota en la caja; así un reintento nunca duplica el
    // movimiento (el pedido ya figura cobrado).
    const final = { ...(order.cobro || {}), ...cobro, efectivo: true };
    const result = await updateOrder(supabase, order, { cobro: final }, `Cobró ${montoLabel(final.monto, final.moneda)} en efectivo · ${final.caja}`, who);
    if (result.error) { setNotice(`No se guardó: ${result.error}`); if (result.stale) refresh(); return false; }
    let saved = result.order;
    let aviso = '';
    if (caja?.id) {
      const movement = await insertCajaMovement(supabase, cajaMovimiento(order, cobro, caja, { userId }));
      if (movement.error) aviso = `El cobro quedó en el pedido, pero no se pudo anotar en la caja «${caja.nombre}»: ${movement.error}. Cargalo a mano en Cobros → Cajas.`;
      else {
        const linked = await updateOrder(supabase, saved, { cobro: { ...final, movimiento_id: movement.id } }, '', who);
        if (!linked.error) saved = linked.order;
      }
    }
    setOrders((current) => current.map((item) => (item.id === order.id ? saved : item)));
    setNotice(aviso);
    return true;
  };

  if (!supabase) return <section className="panel"><p className="form-notice">Mostrador necesita la cuenta en línea (iniciá sesión).</p></section>;

  return (
    <div className="content-stack mostrador">
      <div className="mostrador-head">
        <div className="segmented" role="tablist" aria-label="Mostrador">
          {VIEWS.map(([id, label]) => {
            const badge = id === 'pedidos' ? counts.respondidos + counts.paraFacturar : 0;
            return <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? 'selected' : ''} onClick={() => setView(id)}>{label}{badge ? <span className="mostrador-badge">{badge}</span> : null}</button>;
          })}
        </div>
        <button type="button" className="secondary" onClick={refresh}><RefreshCw size={15}/> Actualizar</button>
      </div>
      {tableMissing && <p className="form-notice">Falta activar Mostrador en la base: ya podés armar presupuestos, pero «Mandar al depósito» se habilita cuando Felipe apruebe la tabla de pedidos.</p>}
      {notice && <p className="form-warning" role="alert">{notice}</p>}
      {view === 'vender' && <SellView key={editing?.id || 'nuevo'} supabase={supabase} clients={clients} lists={lists} rate={rate} stock={stock} who={who} tableMissing={tableMissing}
        condiciones={condiciones} editing={editing} onSaveEdit={save}
        onCancelEdit={() => { setEditing(null); setView('pedidos'); }}
        onCreated={(order) => { setOrders((current) => [order, ...current]); setView('pedidos'); setNotice(''); }}
        onResent={() => { setEditing(null); setView('pedidos'); }} onError={setNotice}/>}
      {view === 'pedidos' && <MyOrders orders={orders} email={email} rate={rate} cajas={cajas} who={who} condiciones={condiciones} onSave={save} onCobro={saveCobro}
        onEdit={(order) => { setEditing(order); setView('vender'); setNotice(''); window.scrollTo?.({ top: 0, behavior: 'smooth' }); }}/>}
      {view === 'caja' && <CajaView orders={orders} cajas={cajas}/>}
    </div>
  );
}

function SellView({ supabase, clients, lists, rate, stock, who, tableMissing, condiciones = [], editing = null, onSaveEdit, onCancelEdit, onResent, onCreated, onError }) {
  const start = editing || {};
  const startCond = editing ? orderCondicion(editing) : { condicion: DEFAULT_CONDICION, efectivo: false };
  const [linea, setLinea] = useState(start.linea || DEFAULT_LINEA);
  const [family, setFamily] = useState(DEFAULT_FAMILY);
  const [sub, setSub] = useState('');
  const [catalog, setCatalog] = useState({ items: [], loading: true, error: '' });
  const [text, setText] = useState('');
  const [prices, setPrices] = useState(new Map());
  const [cart, setCart] = useState(() => (editing ? cartFromOrder(editing) : []));
  const [mode, setMode] = useState(() => (!editing || (start.linea || DEFAULT_LINEA) === 'resinplast' ? 'auto' : (start.modo || 'minorista')));
  const [client, setClient] = useState(start.cliente || '');
  const [cuit, setCuit] = useState(start.cuit || '');
  const [phone, setPhone] = useState(start.telefono || '');
  const [nota, setNota] = useState(start.nota || '');
  const [condicion, setCondicion] = useState(startCond.condicion);
  const [efectivo, setEfectivo] = useState(startCond.efectivo);
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  // 4/12: teléfonos que ya usó este cliente (memoria): el último se completa solo si el campo está vacío.
  const [memPhones, setMemPhones] = useState([]);
  useEffect(() => {
    let alive = true;
    const name = client.trim();
    if (!supabase || (!name && !cuit)) { setMemPhones([]); return undefined; }
    const timer = setTimeout(async () => {
      const result = await loadMemory(supabase, { cuit, name });
      if (!alive) return;
      const phones = (result.groups?.telefono?.active || []).slice(0, 3).map((item) => item.value.telefono).filter(Boolean);
      setMemPhones(phones);
      if (phones[0]) setPhone((current) => current || phones[0]);
    }, 400);
    return () => { alive = false; clearTimeout(timer); };
  }, [supabase, client, cuit]);

  useEffect(() => {
    let alive = true;
    setCatalog({ items: [], loading: true, error: '' });
    (async () => {
      const result = await loadFamily(supabase, family);
      if (alive) setCatalog({ items: result.items.map((item) => ({ ...item, sub: family === 'RESINPLAST' ? resinplastCategory(item) : '' })), loading: false, error: result.error });
    })();
    return () => { alive = false; };
  }, [supabase, family]);

  const subs = useMemo(() => {
    if (family !== 'RESINPLAST') return [];
    const present = new Set(catalog.items.map((item) => item.sub));
    return [...RESINPLAST_CATEGORIES.map((category) => category.id), 'otros'].filter((id, index, all) => present.has(id) && all.indexOf(id) === index);
  }, [catalog.items, family]);
  const matching = useMemo(() => filterItems(sub ? catalog.items.filter((item) => item.sub === sub) : catalog.items, text), [catalog.items, text, sub]);
  const shown = useMemo(() => matching.slice(0, SHOWN), [matching]);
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

  // Al editar: los precios de lista vigentes de los productos del pedido (mientras tanto, el precio guardado).
  useEffect(() => {
    if (!editing || !lists.length) return undefined;
    let alive = true;
    (async () => {
      const items = (editing.lineas || []).filter((line) => line.variant_id).map((line) => ({ variant_id: line.variant_id }));
      const found = await loadPrices(supabase, items, lists);
      if (!alive) return;
      setPrices((current) => new Map([...current, ...found]));
      setCart((current) => current.map((line) => {
        const rows = line.variant_id ? found.get(line.variant_id) : null;
        return rows?.length ? { ...line, rows } : line;
      }));
    })();
    return () => { alive = false; };
  }, [supabase, editing, lists]);

  const resolved = useMemo(() => resolveCart(cart, mode), [cart, mode]);
  const priced = resolved.priced;
  const totals = useMemo(() => cartTotals(priced, rate), [priced, rate]);
  const lines = useMemo(() => orderLines(priced), [priced]);
  const quoteText = presupuestoText({ client, lines, rate, seller: who, deposito: MOSTRADOR_DEPOSITO, linea, mode: resolved.mode, falta: resolved.falta, ahorro: resolved.ahorro, nota });
  const complements = useMemo(() => suggestComplements(cart), [cart]);

  const add = (item, quantity = 1) => setCart((current) => addToCart(current, { ...item, rows: prices.get(item.variant_id) || [] }, quantity));
  const addComplement = async (suggestion) => {
    const item = catalog.items.find((entry) => String(entry.sku).toUpperCase() === suggestion.sku);
    if (!item) { onError(`No encontré ${suggestion.name} (${suggestion.sku}) en el catálogo: buscalo a mano.`); return; }
    let rows = prices.get(item.variant_id);
    if (!rows) {
      const found = await loadPrices(supabase, [item], lists);
      setPrices((current) => new Map([...current, ...found]));
      rows = found.get(item.variant_id) || [];
    }
    setCart((current) => addToCart(current, { ...item, rows }, suggestion.quantity));
  };
  const onCopy = async () => { const ok = await copyText(quoteText); setCopied(ok); if (!ok) onError('No se pudo copiar: seleccioná el texto a mano.'); setTimeout(() => setCopied(false), 1800); };
  const condicionPick = { condicion, label: condicionLabel(condicion, condiciones), efectivo };
  const send = async () => {
    if (!client.trim() || !cart.length) return;
    setSending(true);
    const fields = { cliente: client.trim(), cuit: String(cuit || '').replace(/\D/g, ''), telefono: phone, deposito: MOSTRADOR_DEPOSITO, linea, modo: resolved.mode, lineas: lines, nota: nota.trim() };
    if (editing) {
      // Mismo pedido: vuelve a «Esperando al depósito», sin la respuesta anterior (queda en el historial).
      const ok = await onSaveEdit(editing, resendPatch({ ...fields, cobro: withCondicion(editing.cobro, condicionPick) }), resendNote(editing));
      setSending(false);
      if (ok) onResent();
      return;
    }
    const result = await createOrder(supabase, { vendedor_nombre: who, ...fields, cobro: withCondicion(null, condicionPick) }, who);
    setSending(false);
    if (result.error) { onError(`No se mandó: ${result.error}`); return; }
    setCart([]); setClient(''); setCuit(''); setPhone(''); setNota(''); setCondicion(DEFAULT_CONDICION); setEfectivo(false);
    onCreated(result.order);
  };
  const pickLinea = (id) => {
    setLinea(id);
    if (id === 'resinplast') { setFamily('RESINPLAST'); setMode('auto'); }
    else if (mode === 'auto') setMode('minorista');
  };

  return (
    <div className="mostrador-grid">
      <section className="panel mostrador-catalog">
        <div className="panel-head"><div><span className="eyebrow">Catálogo</span><h2>Productos</h2><p>Precios de lista vigentes en USD, IVA incluido. Elegí otra familia si el cliente pide algo de otra línea.</p></div></div>
        <div className="mostrador-chips" role="group" aria-label="Familia">
          {MOSTRADOR_FAMILIES.map(([id, label]) => <button key={id} type="button" className={`mostrador-chip${family === id ? ' is-on' : ''}`} aria-pressed={family === id} onClick={() => { setFamily(id); setSub(''); setText(''); }}>{label}</button>)}
        </div>
        {subs.length > 1 && (
          <div className="mostrador-chips mostrador-subchips" role="group" aria-label="Subfamilia de Resinplast">
            <button type="button" className={`mostrador-chip${!sub ? ' is-on' : ''}`} aria-pressed={!sub} onClick={() => setSub('')}>Todas</button>
            {subs.map((id) => <button key={id} type="button" className={`mostrador-chip${sub === id ? ' is-on' : ''}`} aria-pressed={sub === id} onClick={() => setSub(id)}>{categoryTitle(id)}</button>)}
          </div>
        )}
        <label className="mostrador-search"><Search size={15}/><input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar por nombre o SKU" aria-label="Buscar producto"/></label>
        {catalog.loading ? <p className="muted">Cargando catálogo…</p> : catalog.error ? <p className="form-warning">No pude leer el catálogo: {catalog.error}</p> : (
          <>
            <p className="muted small">{matching.length} productos{matching.length > SHOWN ? ` · se ven los primeros ${SHOWN}, buscá para achicar` : ''}</p>
            <ul className="mostrador-products">
              {shown.map((item) => <ProductRow key={item.key} item={item} rows={prices.get(item.variant_id)} mode={resolved.mode} rate={rate} stock={stock} inCart={cart.find((line) => line.key === item.key)?.quantity || 0} onAdd={() => add(item)}/>)}
            </ul>
          </>
        )}
        {priced.length ? <a className="mostrador-jump primary" href="#mostrador-carrito">Ver carrito ({priced.length}) · {usd(totals.gross)}</a> : null}
      </section>
      <section className="panel mostrador-cart" id="mostrador-carrito">
        <div className="panel-head"><div><span className="eyebrow">Pedido · {MOSTRADOR_DEPOSITO}</span><h2>{editing ? `Editando el pedido N° ${editing.numero}` : 'Carrito'}</h2></div></div>
        {editing ? (
          <div className="form-notice mostrador-editing">
            <span>Cambiá productos, cantidades o cliente y reenvialo: es el mismo pedido y vuelve a «Esperando al depósito».</span>
            {editing.respuesta ? <OrderLines lines={editing.lineas || []} summary={depotSummary(editing.lineas || [], editing.respuesta)}/> : null}
            <button type="button" className="secondary" onClick={onCancelEdit}><X size={15}/> Dejar de editar</button>
          </div>
        ) : null}
        <label className="field">Cliente<ClientPicker supabase={supabase} clients={clients} value={client} onChange={(name, pickedCuit = '', extra = {}) => { setClient(name); if (pickedCuit) setCuit(pickedCuit); if (extra?.telefono) setPhone(extra.telefono); }}/></label>
        <FrenoAviso supabase={supabase} cuit={cuit} cliente={client}/>
        <div className="mostrador-row2">
          <label className="field">CUIT<input value={cuit} onChange={(event) => setCuit(event.target.value)} inputMode="numeric" placeholder="Opcional"/></label>
          <label className="field">Teléfono<input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" placeholder="Para WhatsApp"/></label>
        </div>
        {memPhones.length > 1 || (memPhones.length === 1 && memPhones[0] !== phone) ? (
          <div className="mostrador-memory small" role="group" aria-label="Teléfonos que ya usó este cliente">
            <span className="muted">Ya usó:</span>
            {memPhones.map((item) => <button key={item} type="button" className="secondary" aria-pressed={item === phone} onClick={() => setPhone(item)}>{item}</button>)}
          </div>
        ) : null}
        <div className="mostrador-row2">
          <label className="field">Línea<select value={linea} onChange={(event) => pickLinea(event.target.value)}>{LINEAS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          <label className="field">Lista<select value={mode} onChange={(event) => setMode(event.target.value)}>{LIST_MODES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        </div>
        {!priced.length ? <p className="muted">Sumá productos del catálogo con «Agregar».</p> : (
          <ul className="mostrador-lines">
            {priced.map((line) => {
              const pack = packHint(line.sku, line.quantity);
              return (
                <li key={line.key}>
                  <div>
                    <strong>{line.name}</strong>
                    <span className="muted small">{line.sku || 's/SKU'} · {line.row ? `${usd(line.row.gross)} c/u` : 'precio a confirmar'}{line.row?.belowMin ? ' · mínimo del primer tramo' : ''}</span>
                    {pack ? <span className="muted small">{pack.pack}{pack.reached ? ' · precio de tambor/rollo' : ''}</span> : null}
                  </div>
                  <div className="mostrador-qty">
                    <button type="button" className="secondary" aria-label="Uno menos" onClick={() => setCart((current) => setQuantity(current, line.key, line.quantity - 1))}><Minus size={14}/></button>
                    <QtyInput value={line.quantity} aria-label={`Cantidad de ${line.name}`} onChange={(qty) => setCart((current) => setQuantity(current, line.key, qty))}/>
                    <button type="button" className="secondary" aria-label="Uno más" onClick={() => setCart((current) => setQuantity(current, line.key, line.quantity + 1))}><Plus size={14}/></button>
                    <button type="button" className="danger-link" aria-label={`Quitar ${line.name}`} onClick={() => setCart((current) => removeFromCart(current, line.key))}><Trash2 size={14}/></button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {complements.length ? (
          <div className="mostrador-complements">
            <strong className="small">Para la resina (cotizador Resinplast)</strong>
            {complements.map((item) => (
              <div key={item.sku} className="mostrador-complement">
                <span className="small">{item.name}: aprox. {String(item.quantity).replace('.', ',')} {item.unit} <span className="muted">({item.why})</span></span>
                <button type="button" className="secondary" onClick={() => addComplement(item)}><Plus size={14}/> Sumar</button>
              </div>
            ))}
          </div>
        ) : null}
        <div className="mostrador-total">
          <span>Neto {usd(totals.net)} + IVA {usd(totals.vat)}</span>
          <strong>{usd(totals.gross)}</strong>
          {totals.ars ? <span className="muted small">{ars(totals.ars.gross)} al dólar BNA {ars(totals.ars.rate)}</span> : <span className="muted small">Sin dólar BNA: solo en USD</span>}
          {resolved.auto && priced.length ? (resolved.mode === 'mayorista'
            ? <span className="mostrador-ok small">Lista mayorista ✓{resolved.ahorro > 0 ? ` · ahorra ${usd(resolved.ahorro)}` : ''}</span>
            : <span className="muted small">Consumidor final · faltan {usd(resolved.falta)} para mayorista</span>) : null}
          {totals.withoutPrice ? <span className="form-warning small">{totals.withoutPrice} sin precio de lista (precio a confirmar)</span> : null}
        </div>
        <div className="mostrador-row2">
          <label className="field">Condición de pago<select value={condicion} onChange={(event) => setCondicion(event.target.value)}>{condiciones.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          <label className="checkbox-line mostrador-efectivo"><input type="checkbox" checked={efectivo} onChange={(event) => setEfectivo(event.target.checked)}/> Pagó en efectivo (cobro en caja)</label>
        </div>
        <label className="field">Nota para el depósito<input value={nota} onChange={(event) => setNota(event.target.value)} placeholder="Ej.: lo retira hoy a la tarde"/></label>
        <div className="mostrador-actions">
          <button type="button" className="secondary" disabled={!priced.length} onClick={onCopy}><ClipboardCopy size={15}/> {copied ? 'Copiado ✓' : 'Presupuesto: copiar'}</button>
          <a className={`secondary button-link${priced.length ? '' : ' is-disabled'}`} aria-disabled={!priced.length} href={priced.length ? waLink(quoteText, phone) : undefined} target="_blank" rel="noreferrer"><MessageCircle size={15}/> Presupuesto por WhatsApp</a>
          <button type="button" className="primary" disabled={!priced.length || !client.trim() || sending || tableMissing} title={tableMissing ? 'Falta activar Mostrador en la base' : !client.trim() ? 'Elegí el cliente' : undefined} onClick={send}><Send size={15}/> {sending ? 'Mandando…' : editing ? `Reenviar a ${MOSTRADOR_DEPOSITO}` : `Mandar a ${MOSTRADOR_DEPOSITO}`}</button>
        </div>
      </section>
    </div>
  );
}

function ProductRow({ item, rows, mode, rate, stock, inCart, onAdd }) {
  const [tip, setTip] = useState(false);
  const priced = resolveCart([{ key: item.key, quantity: 1, rows: rows || [] }], mode).priced[0];
  const label = item.sku ? stockLabel(stock.map.get(normCode(item.sku))) : null;
  const info = resinplastInfo(item.sku);
  return (
    <li>
      <div className="mostrador-product-text">
        <strong>{item.name}</strong>
        <span className="muted small">{item.sku || 's/SKU'}{label ? ` · ${label.text}` : ''}{info?.pack ? ` · ${info.pack}` : ''}</span>
        {tip && info?.tip ? <span className="mostrador-tip small">{info.tip}</span> : null}
      </div>
      <div className="mostrador-product-price">
        {rows === undefined ? <span className="muted small">…</span> : priced.row ? <><strong>{usd(priced.row.gross)}</strong>{rate ? <span className="muted small">{ars(priced.row.gross * rate)}</span> : null}</> : <span className="muted small">sin precio</span>}
      </div>
      <div className="mostrador-product-actions">
        {info?.tip ? <button type="button" className="secondary" aria-pressed={tip} aria-label={`Datos técnicos de ${item.name}`} onClick={() => setTip((value) => !value)}><Info size={14}/></button> : null}
        <button type="button" className={inCart ? 'primary' : 'secondary'} onClick={onAdd} aria-label={`Agregar ${item.name}`}><Plus size={14}/> {inCart ? inCart : 'Agregar'}</button>
      </div>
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

function MyOrders({ orders, email, rate, cajas, who, condiciones, onSave, onCobro, onEdit }) {
  const [all, setAll] = useState(false);
  const mine = orders.filter((order) => all || !email || String(order.vendedor_email || '').toLowerCase() === email.toLowerCase());
  return (
    <section className="panel">
      <div className="panel-head">
        <div><span className="eyebrow">Mostrador</span><h2>Mis pedidos</h2><p>El depósito de {MOSTRADOR_DEPOSITO} responde desde Entregas. Cuando responde, aceptás (se ajusta a lo que hay), rechazás o editás el pedido y lo reenviás. Aceptado, queda listo para facturar a mano en Contabilium y cobrar.</p></div>
        <label className="checkbox-line"><input type="checkbox" checked={all} onChange={(event) => setAll(event.target.checked)}/> Ver los de todos</label>
      </div>
      {!mine.length ? <p className="muted">Todavía no hay pedidos.</p> : <div className="mostrador-orders">{mine.map((order) => <OrderCard key={order.id} order={order} rate={rate} cajas={cajas} who={who} condiciones={condiciones} onSave={onSave} onCobro={onCobro} onEdit={onEdit}/>)}</div>}
    </section>
  );
}

function OrderCard({ order, rate, cajas, who, condiciones, onSave, onCobro, onEdit }) {
  const cond = orderCondicion(order);
  const summary = order.respuesta ? depotSummary(order.lineas || [], order.respuesta) : null;
  const finalLines = order.lineas_finales || (summary ? adjustedLines(order.lineas || [], order.respuesta) : order.lineas || []);
  const totals = cartTotals(asPriced(finalLines), rate);
  return (
    <article className="mostrador-order">
      <header>
        <div><strong>N° {order.numero} · {order.cliente}</strong><span className="muted small">{lineaInfo(order.linea).label} · {order.deposito} · {when(order.created_at)}{order.vendedor_nombre ? ` · ${order.vendedor_nombre}` : ''}</span></div>
        <StatusTag estado={order.estado}/>
      </header>
      <OrderLines lines={order.lineas || []} summary={summary}/>
      {order.respuesta?.nota ? <p className="small">Depósito: «{order.respuesta.nota}»{order.respuesta.by ? ` (${order.respuesta.by})` : ''}</p> : order.respuesta?.by ? <p className="muted small">Respondió {order.respuesta.by} · {when(order.respuesta.at)}</p> : null}
      <p className="small muted">Condición de pago: {cond.label}{cond.efectivo ? ' · pagó en efectivo' : ''}</p>
      <p className="small"><strong>{usd(totals.gross)}</strong>{totals.ars ? ` · ${ars(totals.ars.gross)}` : ''}{summary?.kind === 'faltantes' && order.estado === 'respondido' ? ' (con lo que hay)' : ''}</p>
      {order.estado === 'respondido' && (
        <div className="mostrador-actions">
          <button type="button" className="primary" onClick={() => onSave(order, { estado: 'confirmado', lineas_finales: adjustedLines(order.lineas || [], order.respuesta) }, summary?.kind === 'faltantes' ? 'Aceptó los faltantes' : 'Confirmó')}><CheckCircle2 size={15}/> {summary?.kind === 'faltantes' ? 'Aceptar con lo que hay' : 'Confirmar'}</button>
          <button type="button" className="secondary" onClick={() => onEdit(order)}><Pencil size={15}/> Editar y reenviar</button>
          <button type="button" className="secondary" onClick={() => onSave(order, { estado: 'rechazado' }, 'Rechazó la respuesta del depósito')}><X size={15}/> Rechazar</button>
        </div>
      )}
      {order.estado === 'rechazado' && canEdit(order) && (
        <div className="mostrador-actions">
          <button type="button" className="primary" onClick={() => onEdit(order)}><Pencil size={15}/> Editar y reenviar</button>
        </div>
      )}
      {order.estado === 'confirmado' && <InvoicePanel order={order} rate={rate} onSave={onSave}/>}
      {order.estado === 'facturado' && order.comprobante ? <p className="small">Comprobante: {order.tipo_comprobante} {order.comprobante}</p> : null}
      {['confirmado', 'facturado'].includes(order.estado) && (cobroRegistrado(order.cobro) ? <CobroDone cobro={order.cobro}/>
        : cond.efectivo ? <CobroPanel order={order} rate={rate} cajas={cajas} who={who} onCobro={onCobro}
          onUndo={() => onSave(order, { cobro: withCondicion(order.cobro, { ...cond, efectivo: false }) }, 'Sacó «pagó en efectivo»')}/>
          : <CondicionPanel order={order} condiciones={condiciones} onSave={onSave}/>)}
      {canMove(order.estado, 'cancelado') && !(order.estado === 'confirmado' && cobroRegistrado(order.cobro)) && <button type="button" className="danger-link" onClick={() => onSave(order, { estado: 'cancelado' }, 'Canceló el pedido')}>Cancelar pedido</button>}
    </article>
  );
}

function InvoicePanel({ order, rate, onSave }) {
  const defaults = invoiceDefaults(order.linea || DEFAULT_LINEA);
  const [unidad, setUnidad] = useState(order.unidad || defaults.unidad);
  const [pv, setPv] = useState(order.punto_venta || defaults.punto_venta);
  const [tipo, setTipo] = useState(order.tipo_comprobante || '');
  const [numero, setNumero] = useState('');
  const [cuit, setCuit] = useState(order.cuit || '');
  const [copied, setCopied] = useState(false);
  const cuitDigits = cuit.replace(/\D/g, '');
  const cuitMal = cuitDigits && cuitDigits.length !== 11;
  const draft = { ...order, unidad, punto_venta: pv, tipo_comprobante: tipo, cuit: cuitDigits };
  const missing = invoiceMissing(draft);
  const text = invoiceText(draft, rate);
  const changed = unidad !== (order.unidad || '') || pv !== (order.punto_venta || '') || tipo !== (order.tipo_comprobante || '') || cuitDigits !== String(order.cuit || '').replace(/\D/g, '');
  const points = pointsFor(unidad);
  const isDefault = unidad === defaults.unidad && pv === defaults.punto_venta;
  return (
    <div className="mostrador-invoice">
      <strong>Listo para facturar</strong>
      <div className="mostrador-row3">
        <label className="field">Empresa<select value={unidad} onChange={(event) => { setUnidad(event.target.value); setPv(''); }}><option value="">Elegí…</option>{MOSTRADOR_COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label className="field">Punto de venta<select value={pv} onChange={(event) => setPv(event.target.value)} disabled={!unidad}><option value="">Elegí…</option>{points.map((item) => <option key={item} value={item}>{pointLabel(unidad, item)}</option>)}</select></label>
        <label className="field">Tipo<select value={tipo} onChange={(event) => setTipo(event.target.value)}><option value="">Elegí…</option>{TIPOS_COMPROBANTE.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      </div>
      {tipo === 'FC' ? <label className="field">CUIT del cliente<input value={cuit} inputMode="numeric" onChange={(event) => setCuit(event.target.value)} placeholder="30-12345678-9"/>{cuitMal ? <small className="form-warning">El CUIT tiene que tener 11 números.</small> : null}</label> : null}
      {isDefault && defaults.aConfirmar ? <p className="form-notice small">Punto de venta {pv} para {lineaInfo(order.linea).label}: a confirmar con Felipe antes de facturar.</p> : null}
      {missing.length ? <p className="muted small">Falta: {missing.join(', ')}.</p> : <pre className="mostrador-invoice-text">{text}</pre>}
      <div className="mostrador-actions">
        {changed && <button type="button" className="secondary" onClick={() => onSave(order, { unidad, punto_venta: pv, tipo_comprobante: tipo, cuit: cuitDigits || order.cuit || '' }, `Eligió ${tipo || '—'} ${unidad || ''} ${pv || ''}`.trim())}>Guardar datos</button>}
        <button type="button" className="secondary" disabled={missing.length > 0} onClick={async () => { setCopied(await copyText(text)); setTimeout(() => setCopied(false), 1800); }}><ClipboardCopy size={15}/> {copied ? 'Copiado ✓' : 'Copiar para Contabilium'}</button>
      </div>
      <div className="mostrador-row2">
        <label className="field">N° de comprobante (ya cargado en Contabilium)<input value={numero} onChange={(event) => setNumero(event.target.value)} placeholder="0011-00001234"/></label>
        <button type="button" className="primary" disabled={missing.length > 0 || cuitMal || !numero.trim()} onClick={() => onSave(order, { unidad, punto_venta: pv, tipo_comprobante: tipo, cuit: cuitDigits || order.cuit || '', comprobante: numero.trim(), estado: 'facturado' }, `Facturado: ${tipo} ${numero.trim()}`)}><PackageCheck size={15}/> Marcar facturado</button>
      </div>
    </div>
  );
}

// Condición de pago del pedido (sin cobro en caja): se puede cambiar o tildar «Pagó en efectivo» para cobrar en caja.
function CondicionPanel({ order, condiciones = [], onSave }) {
  const cond = orderCondicion(order);
  const [condicion, setCondicion] = useState(cond.condicion);
  const save = (next, efectivo) => onSave(order, { cobro: withCondicion(order.cobro, { condicion: next, label: condicionLabel(next, condiciones), efectivo }) },
    efectivo ? 'Marcó que pagó en efectivo' : `Condición de pago: ${condicionLabel(next, condiciones)}`);
  return (
    <div className="mostrador-cobro">
      <div className="mostrador-row2">
        <label className="field">Condición de pago<select value={condicion} onChange={(event) => { setCondicion(event.target.value); save(event.target.value, false); }}>{condiciones.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label className="checkbox-line mostrador-efectivo"><input type="checkbox" checked={false} onChange={() => save(condicion, true)}/> Pagó en efectivo (cobro en caja)</label>
      </div>
    </div>
  );
}

function CobroDone({ cobro }) {
  const medio = cobro.medio && cobro.medio !== 'efectivo' ? ` · ${medioLabel(cobro.medio)}` : ' · efectivo';
  return <p className="mostrador-cobro-ok small"><Banknote size={14}/> Cobrado {montoLabel(cobro.monto, cobro.moneda)}{medio} · {cobro.caja}{cobro.movimiento_id ? ' (anotado en Cobros)' : ''}{cobro.by ? ` · ${cobro.by}` : ''}</p>;
}

function CobroPanel({ order, rate, cajas, who, onCobro, onUndo = null }) {
  const [moneda, setMoneda] = useState('ARS');
  const suggested = suggestedCobro(order, rate, moneda);
  const [monto, setMonto] = useState(suggested ? String(suggested) : '');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const caja = cajaFor(cajas, moneda);
  const pickMoneda = (next) => {
    setMoneda(next);
    if (!touched) { const value = suggestedCobro(order, rate, next); setMonto(value ? String(value) : ''); }
  };
  const submit = async () => {
    const result = buildCobro({ moneda, monto, cajaId: caja?.id || null, rate, by: who });
    if (result.error) { setError(result.error); return; }
    setError(''); setBusy(true);
    await onCobro(order, result.cobro, caja);
    setBusy(false);
  };
  return (
    <div className="mostrador-cobro">
      <strong>Cobro en caja · efectivo</strong>
      <div className="mostrador-cobro-row">
        <div className="mostrador-chips" role="group" aria-label="Moneda">
          {MONEDAS_CAJA.map(([id, label]) => <button key={id} type="button" className={`mostrador-chip${moneda === id ? ' is-on' : ''}`} aria-pressed={moneda === id} onClick={() => pickMoneda(id)}>{label}</button>)}
        </div>
        <label className="field">Monto en {moneda === 'USD' ? 'dólares' : 'pesos'}<input value={monto} onChange={(event) => { setMonto(event.target.value); setTouched(true); }} inputMode="decimal" placeholder={suggested ? String(suggested) : (moneda === 'USD' ? 'Ej.: 120' : 'Ej.: 150000')}/></label>
      </div>
      <p className="muted small">Va a «{CAJAS_MOSTRADOR[moneda]}»{caja ? ' y se anota también en Cobros → Cajas.' : '. Queda en el pedido y en la pestaña Caja (la caja todavía no existe en Cobros).'}{moneda === 'USD' && rate ? ` Total al dólar BNA ${pesos(rate)}.` : ''}</p>
      {error ? <p className="form-warning small" role="alert">{error}</p> : null}
      <div className="mostrador-actions"><button type="button" className="primary" disabled={busy} onClick={submit}><Banknote size={15}/> {busy ? 'Guardando…' : 'Registrar cobro'}</button>{onUndo ? <button type="button" className="secondary" disabled={busy} onClick={onUndo}>No pagó en efectivo</button> : null}</div>
    </div>
  );
}

const PERIODS = [['hoy', 'Hoy'], ['7', 'Últimos 7 días'], ['mes', 'Este mes']];
function rangeFor(period) {
  const today = arDay(new Date().toISOString());
  if (period === 'hoy') return [today, today];
  if (period === 'mes') return [`${today.slice(0, 8)}01`, today];
  return [arDay(new Date(Date.now() - 6 * 86400000).toISOString()), today];
}

function CajaView({ orders, cajas }) {
  const [period, setPeriod] = useState('hoy');
  const [desde, hasta] = rangeFor(period);
  const report = useMemo(() => cajaReport(orders, desde, hasta), [orders, desde, hasta]);
  const enCobros = MONEDAS_CAJA.filter(([id]) => cajaFor(cajas, id)).length;
  return (
    <section className="panel">
      <div className="panel-head">
        <div><span className="eyebrow">Caja de mostrador · efectivo</span><h2>Lo cobrado</h2><p>Cobros en efectivo de los pedidos de mostrador, por moneda y por día. {enCobros ? 'Los que van a una caja de Cobros también figuran allá.' : 'Las cajas todavía no existen en Cobros: todo queda en los pedidos.'}</p></div>
        <div className="mostrador-chips" role="group" aria-label="Período">
          {PERIODS.map(([id, label]) => <button key={id} type="button" className={`mostrador-chip${period === id ? ' is-on' : ''}`} aria-pressed={period === id} onClick={() => setPeriod(id)}>{label}</button>)}
        </div>
      </div>
      <div className="mostrador-caja-totals">
        {MONEDAS_CAJA.map(([id]) => <div key={id}><span className="muted small">{CAJAS_MOSTRADOR[id]}</span><strong>{montoLabel(report.porMoneda[id].total, id)}</strong><span className="muted small">{report.porMoneda[id].cantidad} cobro{report.porMoneda[id].cantidad === 1 ? '' : 's'}</span></div>)}
      </div>
      {!report.rows.length ? <p className="muted">No hay cobros en este período.</p> : (
        <>
          {report.dias.length > 1 ? (
            <ul className="mostrador-order-lines">
              {report.dias.map((day) => <li key={day.dia}><span>{day.dia.split('-').reverse().join('/')} · {day.cantidad} cobro{day.cantidad === 1 ? '' : 's'}</span><strong>{[day.ARS ? montoLabel(day.ARS, 'ARS') : '', day.USD ? montoLabel(day.USD, 'USD') : ''].filter(Boolean).join(' · ')}</strong></li>)}
            </ul>
          ) : null}
          <ul className="mostrador-order-lines">
            {report.rows.map((row) => <li key={row.id}><span>N° {row.numero} · {row.cliente} <span className="muted small">{when(row.at)} · {row.medio && row.medio !== 'efectivo' ? medioLabel(row.medio) : 'Efectivo'} · {row.caja}</span></span><strong>{montoLabel(row.monto, row.moneda)}</strong></li>)}
          </ul>
        </>
      )}
    </section>
  );
}
