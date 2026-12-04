// Entregas parciales (30/11, Felipe): conciliación entre lo que el cliente PAGÓ (factura) y lo que SE LLEVÓ (remito).
// «El cruce da una recomendación, pero casi que es a mano»: no importa la fecha (puede retirar en una semana o un mes).
// Va en el módulo Entregas (Felipe 30/11): la ven Expedición (para avisarle al comercial) y Ventas/Administración (para preguntarle al
// cliente y confirmar el cruce). Contabilium no asocia remito con factura, así que:
//   · la app SUGIERE qué remito compensa qué factura (mismo cliente por CUIT y mismo producto, lo más viejo primero),
//   · una persona CONFIRMA (o corrige) la compensación,
//   · alertas: remito sin factura · factura con mercadería pendiente de retirar.
import { NO_COMERCIALES } from './commissions.mjs';
// Lógica pura (test/entregas-parciales.test.mjs). Datos: renglones de contabilium_items (facturas y notas de crédito, canal directo) con el
// CUIT del cliente, y remitos de Entregas (entregas_pedidos: cuit + items leídos del PDF).

export const normSku = (s = '') => String(s).toUpperCase().replace(/\s/g, '').replace(/,/g, '.'); // sin espacios; el punto se respeta (1.6 ≠ 16)
export const normCuit = (s = '') => String(s).replace(/\D/g, '');
/** Razón social comparable: sin acentos, signos ni S.A./SRL (el remito lo carga el comercial y puede no traer CUIT). */
export const normRazon = (s = '') => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\b(s\.?\s?r\.?\s?l|s\.?\s?a\.?\s?s|s\.?\s?a|s\.?\s?h|sociedad anonima)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
/** Punto de venta de un número «0003-00000923» (o «FCA 0003-00000923»). */
export const puntoDeVenta = (numero = '') => (String(numero).match(/(\d{1,5})-\d{3,}/) || [])[1]?.padStart(4, '0') || '';
/** Tipos de comprobante que MUEVEN STOCK (Felipe 30/11): facturas y notas de crédito, incluidas COT y NCT. */
export const esFacturaDeStock = (tipo = '') => /^FC/.test(tipo) || tipo === 'COT';
export const esNotaDeCredito = (tipo = '') => /^NC/.test(tipo);
/** Desde cuándo cuenta (Felipe 30/11 noche: «arranque en 0, todo lo de atrás ya está»). */
export const DESDE_PARCIALES = '2026-11-01';
/** Depósitos de terceros (PANAMERICANA…). Felipe 30/11: sus remitos SÍ se ven y compensan como cualquiera, pero NO descuentan
 *  stock: el stock solo lo descuentan los remitos de Villa Domínico y Mar del Plata (Stock → salidasPorRemito). */
export const esDepositoTercero = (dep = '') => /panamericana/i.test(String(dep));
/** POLIOCHO punto de venta 0003: la venta que sale de MAS TIN NO pasa por Entregas, así que esas facturas no se muestran
 *  como «pendientes». Pero si alguien subió a Entregas un remito de POLIOCHO (movimos stock nuestro), se asocia y cuenta
 *  como cualquiera (Felipe 01/12). */
export const fueraDeCompensacion = (f = {}) => String(f.company || '').toUpperCase() === 'POLIOCHO' && puntoDeVenta(f.numero) === '0003';
/** Renglones que NO son mercadería (Felipe 30/11: las COT suelen traer «IMPUESTO INTERNO», que no es producto ni mueve stock). */
export const noEsProducto = (l = {}) => /impuesto|percepci|descuento|flete|env[ií]o/i.test(`${l.nombre || ''}`) || /^IMP\.?\s?INT|^IMPINTERNO$/i.test(String(l.sku || '').trim());

/** Qué producto de los facturados al cliente es cada renglón del remito (el texto del remito viene desordenado:
 *  a veces el código trae la cantidad y el SKU está en la descripción). Gana el SKU más largo que aparezca en el texto. */
export function skuDeRenglon(item = {}, skusCliente = []) {
  const texto = normSku(`${item.codigo || ''} ${item.descripcion || ''}`);
  const candidatos = skusCliente.filter((s) => s && texto.includes(s)).sort((a, b) => b.length - a.length);
  return candidatos[0] || null;
}

/** facturas: [{ id, numero, fecha, cuit, cliente, tipo (FC… o NC…), lineas: [{ sku, cantidad, nombre }] }]
 *  remitos: [{ id, numero, fecha, cuit, cliente, items: [{ codigo, cantidad, descripcion }] }]
 *  vinculos: compensaciones confirmadas a mano [{ factura_id, remito_id, sku, cantidad }].
 *  Devuelve clientes: [{ cuit, cliente, facturas: [...], remitos: [...], pendiente, sinFactura }] y totales para las alertas.
 *  Por renglón de factura: facturado, confirmado (vinculos), sugerido (propuesta automática), pendiente (lo que falta retirar).
 *  Estado de factura: 'compensada' (todo confirmado) · 'por-confirmar' (cubierta con sugerencias) · 'parcial' · 'pendiente'.
 *  Estado de remito: 'compensado' · 'por-confirmar' · 'sin-factura' (algo o todo sin factura que lo cubra). */
export function conciliar({ facturas = [], remitos = [], vinculos = [] } = {}) {
  const grupos = new Map();
  // Mismo cliente = mismo CUIT; si el remito no trae CUIT, por razón social (y si esa razón social tiene CUIT en una factura, se usa ese).
  const cuitPorRazon = new Map();
  // 01/12 (caso DIEGO JOSE DOBAL): la ficha de Contabilium puede no tener CUIT pero el remito sí: el CUIT sale de cualquiera de los dos
  [...facturas, ...remitos].forEach((f) => { const c = normCuit(f.cuit); const r = normRazon(f.cliente); if (c && r && !cuitPorRazon.has(r)) cuitPorRazon.set(r, c); });
  const clave = (cuit, cliente) => normCuit(cuit) || cuitPorRazon.get(normRazon(cliente)) || (normRazon(cliente) ? `rs:${normRazon(cliente)}` : '');
  const g = (k, cliente) => { if (!grupos.has(k)) grupos.set(k, { clave: k, cuit: k.startsWith('rs:') ? '' : k, cliente: cliente || '', fc: [], nc: [], rem: [] }); const x = grupos.get(k); if (!x.cliente && cliente) x.cliente = cliente; return x; };
  facturas.forEach((f) => { const k = clave(f.cuit, f.cliente); if (!k) return; (esNotaDeCredito(String(f.tipo || '')) ? g(k, f.cliente).nc : g(k, f.cliente).fc).push(f); });
  remitos.forEach((r) => { const k = clave(r.cuit, r.cliente); if (k) g(k, r.cliente).rem.push(r); });
  const conf = vinculos.map((v) => ({ ...v, sku: normSku(v.sku), cantidad: Number(v.cantidad) || 0 }));
  const clientes = [];
  for (const x of grupos.values()) {
    const porFecha = (a, b) => String(a.fecha || '').localeCompare(String(b.fecha || '')) || String(a.numero || '').localeCompare(String(b.numero || ''));
    const fcs = x.fc.slice().sort(porFecha);
    const lineas = fcs.flatMap((f) => (f.lineas || []).filter((l) => !noEsProducto(l)).map((l) => ({ factura: f.id, pv: puntoDeVenta(f.numero), sku: normSku(l.sku), nombre: l.nombre || l.sku, facturado: Number(l.cantidad) || 0, unitUsd: Number(l.cantidad) && Number(l.usd) ? Math.abs(Number(l.usd)) / Math.abs(Number(l.cantidad)) : 0, confirmado: 0, sugerido: 0, nc: 0, sugerencias: [] })));
    const skus = [...new Set(lineas.map((l) => l.sku))];
    // renglones de remito con su producto y cantidad
    const rlineas = x.rem.slice().sort(porFecha).flatMap((r) => (r.items || []).filter((it) => !/descuento/i.test(String(it.codigo || ''))).map((it) => ({ remito: r.id, pv: puntoDeVenta(r.numero), sku: skuDeRenglon(it, skus), texto: `${it.codigo || ''} ${it.descripcion || ''}`.trim(), cantidad: Number(it.cantidad) || 0, confirmado: 0, sugerido: 0 })));
    // 1) lo confirmado a mano
    // (tope: lo confirmado nunca pasa de lo facturado ni de lo remitido; así un doble guardado no infla nada)
    conf.forEach((v) => {
      const l = lineas.find((y) => y.factura === v.factura_id && y.sku === v.sku);
      const rl = rlineas.find((y) => y.remito === v.remito_id && y.sku === v.sku);
      const cant = Math.min(v.cantidad, l ? l.facturado - l.confirmado : v.cantidad, rl ? rl.cantidad - rl.confirmado : v.cantidad);
      if (cant <= 0) return;
      if (l) l.confirmado += cant;
      if (rl) rl.confirmado += cant;
    });
    // 2) notas de crédito: lo que ya no hay que entregar (de lo más viejo)
    x.nc.forEach((nc) => (nc.lineas || []).filter((l) => !noEsProducto(l)).forEach((l) => { let resto = Math.abs(Number(l.cantidad) || 0); for (const y of lineas) { if (resto <= 0) break; if (y.sku !== normSku(l.sku)) continue; const libre = y.facturado - y.confirmado - y.nc; if (libre <= 0) continue; const usa = Math.min(libre, resto); y.nc += usa; resto -= usa; } }));
    // 3) sugerencias: lo que queda de cada remito contra lo que queda de cada factura, mismo producto, lo más viejo primero
    rlineas.forEach((rl) => {
      if (!rl.sku) return;
      let resto = rl.cantidad - rl.confirmado;
      // primero las facturas del mismo punto de venta que el remito, después el resto (siempre la más vieja primero)
      const orden = rl.pv ? [...lineas.filter((y) => y.pv === rl.pv), ...lineas.filter((y) => y.pv !== rl.pv)] : lineas;
      for (const y of orden) {
        if (resto <= 0) break; if (y.sku !== rl.sku) continue;
        const libre = y.facturado - y.confirmado - y.nc - y.sugerido; if (libre <= 0) continue;
        const usa = Math.min(libre, resto); y.sugerido += usa; rl.sugerido += usa; resto -= usa;
        y.sugerencias.push({ remito: rl.remito, cantidad: usa });
      }
    });
    const fOut = fcs.map((f) => {
      const ls = lineas.filter((l) => l.factura === f.id).map((l) => ({ sku: l.sku, nombre: l.nombre, unitUsd: l.unitUsd, facturado: l.facturado, confirmado: l.confirmado, sugerido: l.sugerido, nc: l.nc, pendiente: Math.max(0, l.facturado - l.confirmado - l.sugerido - l.nc), sugerencias: l.sugerencias }));
      const tot = (k) => ls.reduce((s, l) => s + l[k], 0);
      const facturado = tot('facturado'); const confirmado = tot('confirmado') + tot('nc'); const sugerido = tot('sugerido'); const pendiente = tot('pendiente');
      const estado = pendiente <= 0 && sugerido <= 0 ? 'compensada' : pendiente <= 0 ? 'por-confirmar' : confirmado + sugerido > 0 ? 'parcial' : 'pendiente';
      // nota de crédito del mismo cliente con el mismo SKU y la misma cantidad: probablemente anula esta factura (revisar)
      const ncIgual = x.nc.filter((nc) => (nc.lineas || []).some((l) => (f.lineas || []).some((fl) => !noEsProducto(fl) && normSku(fl.sku) === normSku(l.sku) && Math.abs(Number(fl.cantidad) || 0) === Math.abs(Number(l.cantidad) || 0)))).map((nc) => nc.numero);
      return { id: f.id, numero: f.numero, fecha: f.fecha, company: f.company, clienteId: f.clienteId ?? '', vendedor: f.vendedor || '', vendedorId: f.vendedorId ?? '', lineas: ls, facturado, confirmado, sugerido, remitido: confirmado + sugerido, pendiente, estado, ncIgual };
    });
    // POLIOCHO 0003 (MAS TIN): solo se ve si un remito de Entregas la tocó (confirmado o sugerido)
    const fVisibles = fOut.filter((f) => !(fueraDeCompensacion(f) && f.confirmado + f.sugerido <= 0));
    const rOut = x.rem.slice().sort(porFecha).map((r) => {
      const ls = rlineas.filter((l) => l.remito === r.id).map((l) => ({ ...l, sinFactura: Math.max(0, l.cantidad - l.confirmado - l.sugerido) }));
      const sinFactura = ls.reduce((s, l) => s + l.sinFactura, 0); const sugerido = ls.reduce((s, l) => s + l.sugerido, 0);
      return { id: r.id, numero: r.numero, fecha: r.fecha, vendedor: r.vendedor || '', vendedorNombre: r.vendedorNombre || '', deposito: r.deposito || '', tercero: esDepositoTercero(r.deposito), lineas: ls, sinFactura, sugerido, estado: sinFactura > 0 ? 'sin-factura' : sugerido > 0 ? 'por-confirmar' : 'compensado' };
    });
    if (!fVisibles.length && !rOut.length) continue;
    clientes.push({ clave: x.clave, cuit: x.cuit, cliente: x.cliente, facturas: fVisibles, remitos: rOut, pendiente: fVisibles.filter((f) => f.estado === 'pendiente' || f.estado === 'parcial').length, sinFactura: rOut.filter((r) => r.estado === 'sin-factura').length, porConfirmar: fVisibles.filter((f) => f.estado === 'por-confirmar').length + rOut.filter((r) => r.estado === 'por-confirmar').length });
  }
  clientes.sort((a, b) => (b.sinFactura + b.pendiente + b.porConfirmar) - (a.sinFactura + a.pendiente + a.porConfirmar) || a.cliente.localeCompare(b.cliente, 'es'));
  const suma = (k) => clientes.reduce((s, c) => s + c[k], 0);
  return { clientes, alertas: { facturasPendientes: suma('pendiente'), remitosSinFactura: suma('sinFactura'), porConfirmar: suma('porConfirmar') } };
}

/** Las sugerencias de una factura listas para confirmar (lo que se guarda como vínculo). */
export const vinculosSugeridos = (factura) => factura.lineas.flatMap((l) => l.sugerencias.map((s) => ({ factura_id: factura.id, remito_id: s.remito, sku: l.sku, cantidad: s.cantidad })));

/** 30/11 noche (Felipe: «simple, desde el remito»): cada remito cargado en Entregas, del más nuevo al más viejo, con las facturas de
 *  ESE cliente que siguen abiertas (o que este remito compensa). Las compensadas no aparecen salvo que las toque este remito. */
export function porRemito(resultado) {
  const out = [];
  for (const c of resultado.clientes) {
    for (const r of c.remitos) {
      const facturas = c.facturas.filter((f) => f.estado !== 'compensada' || f.lineas.some((l) => l.sugerencias.some((s) => s.remito === r.id)));
      out.push({ cliente: c, remito: r, facturas });
    }
  }
  return out.sort((a, b) => String(b.remito.fecha || '').localeCompare(String(a.remito.fecha || '')) || String(b.remito.numero).localeCompare(String(a.remito.numero)));
}
/** Lo sugerido de una factura solo para ESTE remito (lo que se confirma desde la tarjeta del remito). */
export const vinculosDelRemito = (factura, remitoId) => vinculosSugeridos(factura).filter((v) => v.remito_id === remitoId);

/** Qué compensa un remito con una factura elegida a mano: cada renglón del remito contra el mismo producto de la factura. */
/** Plan de «Asociar factura» (01/12, Felipe: primero se elige, se ve el resumen y recién después se guarda).
 *  vinculos: los ya guardados (para no pasarse de lo que la factura o el remito tienen libre). Devuelve
 *  { vinculos, resumen:[{sku, cantidad, quedaPendiente}], motivo }: motivo explica en una línea por qué no se puede. */
export function planAsociacion(remito = {}, factura = {}, vinculos = []) {
  const lineas = (factura.lineas || []).filter((l) => !noEsProducto(l));
  if (!lineas.length) return { vinculos: [], resumen: [], motivo: 'Esa factura todavía no tiene productos leídos de Contabilium.' };
  const skus = [...new Set(lineas.map((l) => normSku(l.sku)).filter(Boolean))];
  const libreF = new Map();
  lineas.forEach((l) => { const k = normSku(l.sku); libreF.set(k, (libreF.get(k) || 0) + Math.abs(Number(l.cantidad) || 0)); });
  vinculos.filter((v) => v.factura_id === factura.id).forEach((v) => { const k = normSku(v.sku); libreF.set(k, (libreF.get(k) || 0) - (Number(v.cantidad) || 0)); });
  const yaDelRemito = new Map();
  vinculos.filter((v) => v.remito_id === remito.id && v.factura_id).forEach((v) => { const k = normSku(v.sku); yaDelRemito.set(k, (yaDelRemito.get(k) || 0) + (Number(v.cantidad) || 0)); });
  if ([...libreF.values()].every((n) => n <= 0)) return { vinculos: [], resumen: [], motivo: 'Esa factura ya está compensada: no le queda nada pendiente.' };
  const out = []; let coincide = false;
  for (const it of remito.items || []) {
    const sku = skuDeRenglon(it, skus);
    if (!sku) continue;
    coincide = true;
    const ya = yaDelRemito.get(sku) || 0;
    const resto = (Number(it.cantidad) || 0) - ya;
    yaDelRemito.set(sku, Math.max(0, ya - (Number(it.cantidad) || 0)));
    const cant = Math.min(resto, Math.max(0, libreF.get(sku) || 0));
    if (cant <= 0) continue;
    libreF.set(sku, libreF.get(sku) - cant);
    out.push({ factura_id: factura.id, factura_numero: factura.numero, remito_id: remito.id, sku, cantidad: cant });
  }
  if (!coincide) return { vinculos: [], resumen: [], motivo: `Ningún producto del remito coincide con los de esa factura (${skus.slice(0, 4).join(', ')}).` };
  if (!out.length) return { vinculos: [], resumen: [], motivo: 'Lo de este remito ya está asociado, o esa factura no tiene pendiente de esos productos.' };
  return { vinculos: out, resumen: out.map((v) => ({ sku: v.sku, cantidad: v.cantidad, quedaPendiente: Math.max(0, libreF.get(v.sku) || 0) })), motivo: '' };
}
export const vinculosAsociados = (remito, factura, vinculos = []) => planAsociacion(remito, factura, vinculos).vinculos;

/** Por qué un remito no tiene nada para «Confirmar» (para no dejar botones muertos). */
export function motivoSinConfirmar(remito = {}, facturas = []) {
  if (remito.estado === 'compensado') return 'Ya está todo confirmado.';
  if (!facturas.length) return 'Este cliente no tiene facturas abiertas con estos productos: usá «Asociar factura».';
  if ((remito.lineas || []).every((l) => !l.sku)) return 'Los productos del remito no coinciden con los de sus facturas: usá «Asociar factura».';
  return 'Sus facturas abiertas no tienen pendiente de estos productos: usá «Asociar factura» o «No lleva factura».';
}


// ── 02/12 (Felipe: «controlar si el cliente se llevó o no se llevó») ─────────────────────────────────────────────

/** Semáforo por antigüedad del pendiente (días desde la factura más vieja con algo sin retirar). */
export const semaforoDias = (dias) => (dias == null ? '' : dias > 30 ? 'rojo' : dias >= 15 ? 'amarillo' : 'verde');
const diasEntre = (desde, hoy) => (desde ? Math.max(0, Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${String(desde).slice(0, 10)}T12:00:00Z`)) / 86400000)) : null);

/** Por cliente: facturado vs. entregado vs. pendiente, en unidades y en USD (neto), y cuántos días lleva lo pendiente. */
export function resumenCliente(c = {}, hoy = new Date().toISOString().slice(0, 10)) {
  const r = { facturado: 0, entregado: 0, pendiente: 0, usd: { facturado: 0, entregado: 0, pendiente: 0 }, diasPendiente: null, semaforo: '' };
  let masVieja = '';
  for (const f of c.facturas || []) {
    for (const l of f.lineas || []) {
      const entregado = (l.confirmado || 0) + (l.sugerido || 0) + (l.nc || 0);
      r.facturado += l.facturado || 0;
      r.entregado += entregado;
      r.pendiente += l.pendiente || 0;
      const u = l.unitUsd || 0;
      r.usd.facturado += u * (l.facturado || 0);
      r.usd.entregado += u * entregado;
      r.usd.pendiente += u * (l.pendiente || 0);
    }
    if (f.pendiente > 0 && (!masVieja || String(f.fecha) < masVieja)) masVieja = String(f.fecha || '');
  }
  for (const k of Object.keys(r.usd)) r.usd[k] = Math.round(r.usd[k] * 100) / 100;
  r.diasPendiente = r.pendiente > 0 ? diasEntre(masVieja, hoy) : null;
  r.semaforo = semaforoDias(r.diasPendiente);
  return r;
}

/** «Se llevó todo» o «Se llevó parte» SIN remito: se guarda como una entrega más (remito_id «retiro:…») con quién y cuándo
 *  (lo pone la base). No mueve stock: queda marcado para hacer el remito. cantidades: { SKU: n } (sin cantidades = todo). */
export function vinculosRetiro(factura = {}, cantidades = null, { ahora = Date.now() } = {}) {
  const todo = !cantidades;
  const id = `retiro:${factura.id}:${ahora}`;
  return (factura.lineas || []).filter((l) => l.pendiente > 0).map((l) => {
    const pedido = todo ? l.pendiente : Math.min(l.pendiente, Math.max(0, Number(cantidades[l.sku]) || 0));
    return pedido > 0 ? { factura_id: factura.id, factura_numero: factura.numero, remito_id: id, sku: l.sku, cantidad: pedido, motivo: todo ? 'Se llevó todo (sin remito)' : 'Se llevó parte (sin remito)' } : null;
  }).filter(Boolean);
}
export const esRetiroSinRemito = (remitoId = '') => String(remitoId).startsWith('retiro:');

/** Historial del cliente: cada entrega guardada (con remito o «sin remito»), de la más nueva a la más vieja. */
export function historialCliente(c = {}, vinculos = []) {
  const facturas = new Map((c.facturas || []).map((f) => [f.id, f]));
  const remitos = new Map((c.remitos || []).map((r) => [r.id, r]));
  const grupos = new Map();
  for (const v of vinculos) {
    if (!facturas.has(v.factura_id) && !remitos.has(v.remito_id)) continue;
    const k = `${v.remito_id}|${v.factura_id || ''}`;
    if (!grupos.has(k)) grupos.set(k, { fecha: v.created_at || '', por: v.created_by || '', factura: facturas.get(v.factura_id)?.numero || v.factura_numero || '', remito: esRetiroSinRemito(v.remito_id) ? '' : remitos.get(v.remito_id)?.numero || '', sinRemito: esRetiroSinRemito(v.remito_id), motivo: v.motivo || '', productos: [] });
    if (v.sku) grupos.get(k).productos.push({ sku: v.sku, cantidad: Number(v.cantidad) || 0 });
  }
  return [...grupos.values()].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
}

/** Quién ve montos en USD: administración y gerencia siempre; el comercial solo de SUS clientes; Expedición nunca. */
export function puedeVerMontos({ rol = '', email = '', esAdmin = false } = {}, cliente = {}) {
  if (rol === 'expedicion') return false;
  if (esAdmin || rol === 'admin' || rol === 'administrativo') return true;
  const mio = String(email || '').toLowerCase();
  return Boolean(mio) && (cliente.remitos || []).some((r) => String(r.vendedor || '').toLowerCase() === mio);
}

// 02/12 (Felipe, vía orquestador): «todo lo que pasa 7 días, marcalo como "se llevó todo" / confirmado, así no tenemos
// tantas facturas». Solo cambia lo que se MUESTRA (no se escribe nada en la base). 02/12 (Felipe eligió la B): pasados
// `dias` días se cierran solos SOLO lo «por confirmar» (facturas y remitos) y los remitos «sin factura asociada». Las
// facturas con mercadería pagada sin retirar (pendiente o parcial) NO se cierran: siguen en la lista, en los números y en
// el aviso de «más de 30 días». Con «Ver también los cerrados solos» se ven de nuevo, marcados.
export const DIAS_CIERRE_SOLO = 7;
export function cerrarSolos(res, { dias = DIAS_CIERRE_SOLO, hoy = new Date().toISOString().slice(0, 10) } = {}) {
  if (!res) return res;
  const viejo = (fecha) => Boolean(fecha) && diasEntre(String(fecha).slice(0, 10), hoy) > dias;
  let cerrados = 0;
  const clientes = res.clientes.map((c) => {
    const facturas = c.facturas.map((f) => {
      if (f.estado !== 'por-confirmar' || !viejo(f.fecha)) return f;
      cerrados += 1;
      return { ...f, estado: 'cerrada-sola', pendiente: 0, lineas: f.lineas.map((l) => ({ ...l, pendiente: 0 })) };
    });
    const remitos = c.remitos.map((r) => {
      if (!['por-confirmar', 'sin-factura'].includes(r.estado) || !viejo(r.fecha)) return r;
      cerrados += 1;
      return { ...r, estado: 'cerrado-solo' };
    });
    return {
      ...c, facturas, remitos,
      pendiente: facturas.filter((f) => f.estado === 'pendiente' || f.estado === 'parcial').length,
      sinFactura: remitos.filter((r) => r.estado === 'sin-factura').length,
      porConfirmar: facturas.filter((f) => f.estado === 'por-confirmar').length + remitos.filter((r) => r.estado === 'por-confirmar').length,
    };
  });
  const suma = (k) => clientes.reduce((s, c) => s + c[k], 0);
  return { ...res, clientes, cerradosSolos: cerrados, alertas: { facturasPendientes: suma('pendiente'), remitosSinFactura: suma('sinFactura'), porConfirmar: suma('porConfirmar') } };
}


// ── 04/12 (Felipe: «que se pueda filtrar por vendedor, así cada uno se ocupa de lo suyo, simple») ──────────────────
// El vendedor de cada cliente sale, en este orden:
//  1) el vendedor de sus comprobantes de Contabilium (IDVendedor). Si lo facturó alguien que no es vendedor (Nicolás /
//     Francisco 18003 en POLIOCHO 0003, NO_COMERCIALES) o salió sin vendedor, el/los vendedor/es del cliente de la ficha
//     (tabla cliente_vendedores, cliente_key 'cuit:<11>' o 'ficha:<EMPRESA>:<id>');
//  2) si nada de eso da un vendedor, quien subió el remito a Entregas (vendedor_email).
// Clave de cada vendedor: el IDVendedor de Contabilium; un mail que no se pudo emparejar queda como 'mail:<mail>'.
export const VENDEDOR_TODOS = 'todos';
export const VENDEDOR_MIOS = 'mios';
const sinAcentos = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const primeraPalabra = (t) => sinAcentos(t).split(/[\s.@_-]+/)[0] || '';
export function nombreDeMail(mail) {
  const local = String(mail || '').split('@')[0].replace(/[._-]+/g, ' ').trim();
  return local ? local.replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : '';
}

/** IDVendedor de Contabilium de un mail: el mail cargado y, si no, el mismo primer nombre (la regla de Gerencia). */
export function vendedoresDeMail(mail = '', { names = {}, emails = {} } = {}) {
  const me = String(mail || '').trim().toLowerCase();
  if (!me) return [];
  const ids = Object.keys(emails || {}).filter((id) => String(emails[id] || '').toLowerCase() === me);
  if (ids.length) return ids;
  const palabra = primeraPalabra(me);
  // por nombre, solo los que no tienen otro mail cargado (si tienen, no son esta persona)
  return palabra ? Object.keys(names || {}).filter((id) => !emails?.[id] && primeraPalabra(names[id]) === palabra) : [];
}
const claveDeMail = (mail, dir) => { const ids = vendedoresDeMail(mail, dir); return ids.length ? ids : mail ? [`mail:${String(mail).toLowerCase()}`] : []; };

/** Claves de cliente_vendedores para un cliente de la conciliación: su CUIT y cada ficha de Contabilium de sus facturas. */
export function clavesClienteVendedores(c = {}) {
  const out = new Set();
  const cuit = normCuit(c.cuit);
  if (cuit.length === 11) out.add(`cuit:${cuit}`);
  for (const f of c.facturas || []) if (f.company && f.clienteId !== '' && f.clienteId != null) out.add(`ficha:${String(f.company).toUpperCase()}:${f.clienteId}`);
  return [...out];
}

/** Vendedores de un cliente (claves, sin repetir). porCliente: Map cliente_key → [IDVendedor] (de cliente_vendedores). */
export function vendedoresDeCliente(c = {}, { names = {}, emails = {}, porCliente = new Map(), noComerciales = NO_COMERCIALES } = {}) {
  const out = new Set();
  let delCliente = null;
  const deLaFicha = () => {
    if (!delCliente) delCliente = clavesClienteVendedores(c).flatMap((k) => porCliente.get(k) || []).map(String);
    return delCliente;
  };
  for (const f of c.facturas || []) {
    const id = String(f.vendedorId ?? '').trim();
    if (id && id !== '0' && !noComerciales.has(id)) out.add(id);
    else deLaFicha().forEach((v) => out.add(v));
  }
  if (!out.size) for (const r of c.remitos || []) claveDeMail(r.vendedor, { names, emails }).forEach((k) => out.add(k));
  return [...out];
}

export const etiquetaVendedor = (clave, names = {}) => (String(clave).startsWith('mail:') ? nombreDeMail(String(clave).slice(5)) : names?.[clave] || `Vendedor ${clave}`);

/** Mis claves de vendedor (para «Mis clientes»): mis IDVendedor y mi mail (los remitos que subí). */
export const misClavesVendedor = (email = '', dir = {}) => new Set([...vendedoresDeMail(email, dir), ...(email ? [`mail:${String(email).toLowerCase()}`] : [])]);

/** Con qué filtro arranca: lo guardado en el navegador; si no, el comercial ve «Mis clientes» y el resto «Todos». */
export function vendedorInicial({ guardado = '', rol = '', esAdmin = false } = {}) {
  if (guardado) return guardado;
  return rol === 'comercial' && !esAdmin ? VENDEDOR_MIOS : VENDEDOR_TODOS;
}

/** ¿El cliente entra con el filtro elegido? vendedoresDe(c) → claves. mias: Set de mis claves. */
export function clienteDelVendedor(c, sel, vendedoresDe, mias = new Set()) {
  if (!sel || sel === VENDEDOR_TODOS) return true;
  const ks = vendedoresDe(c);
  if (sel === VENDEDOR_MIOS) return ks.some((k) => mias.has(k));
  return ks.includes(sel);
}

/** Opciones del desplegable: cada vendedor con clientes con algo pendiente (por confirmar, sin factura o con pendiente) y cuántos. */
export function opcionesVendedor(clientes = [], vendedoresDe, names = {}) {
  const cuenta = new Map();
  for (const c of clientes) {
    if (!((c.porConfirmar || 0) + (c.sinFactura || 0) + (c.pendiente || 0) > 0)) continue;
    for (const k of vendedoresDe(c)) cuenta.set(k, (cuenta.get(k) || 0) + 1);
  }
  return [...cuenta.entries()].map(([value, count]) => ({ value, label: etiquetaVendedor(value, names), count })).sort((a, b) => a.label.localeCompare(b.label, 'es'));
}

/** 4/12 (Felipe): la tarjeta de Inicio «mercadería sin retirar» es por comercial: cada uno ve solo SUS clientes (mismo
 *  criterio que «Mis clientes» de Entregas parciales: su IDVendedor en las facturas o en la ficha del cliente, o el
 *  remito que subió a Entregas con su mail). todos = administradores y gerencia (ven todo). */
export function clientesParaInicio(clientes = [], { email = '', todos = false, dir = {}, porCliente = new Map() } = {}) {
  if (todos) return clientes;
  const mias = misClavesVendedor(email, dir);
  if (!email || !mias.size) return [];
  const datos = { names: dir.names || {}, emails: dir.emails || {}, porCliente };
  return clientes.filter((c) => clienteDelVendedor(c, VENDEDOR_MIOS, (x) => vendedoresDeCliente(x, datos), mias));
}
