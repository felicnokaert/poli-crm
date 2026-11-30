// Entregas parciales (30/11, Felipe; hoja de ruta pa-entregas-parciales): cuánto de cada factura ya se entregó.
// Lógica pura (se prueba en test/entregas-parciales.test.mjs). Datos:
//  · facturas: renglones de contabilium_items (FC*, canal directo) con el CUIT del cliente (contabilium_clientes).
//  · entregas: pedidos de Entregas (entregas_pedidos) despachados o entregados, con su CUIT e items del remito.
// No hay número que una remito y factura (numeraciones distintas): se cruza por CUIT y producto, lo más viejo primero.
// Las notas de crédito del mismo cliente y producto cuentan como «no hay que entregar» (descuentan de lo más viejo).

export const normSku = (s = '') => String(s).toUpperCase().replace(/[\s.]/g, '').replace(/,/g, '.');
export const normCuit = (s = '') => String(s).replace(/\D/g, '');
const ESTADOS_ENTREGADO = new Set(['despachado', 'entregado']);

/** Qué producto de los facturados al cliente es cada renglón del remito (el texto del remito viene desordenado:
 *  a veces el código trae la cantidad y el SKU está en la descripción). Gana el SKU más largo que aparezca en el texto. */
export function skuDeRenglon(item = {}, skusCliente = []) {
  const texto = normSku(`${item.codigo || ''} ${item.descripcion || ''}`);
  const candidatos = skusCliente.filter((s) => s && texto.includes(s)).sort((a, b) => b.length - a.length);
  return candidatos[0] || null;
}

/** facturas: [{ id, numero, fecha, cuit, cliente, tipo, lineas: [{ sku, cantidad, nombre }] }] (tipo FC* o NC*)
 *  pedidos: [{ codigo, cuit, estado, fecha, items: [{ codigo, cantidad, descripcion }] }]
 *  hoy: 'AAAA-MM-DD' · diasRojo: días sin entregar para pasar a rojo.
 *  Devuelve { facturas: [{ ..., lineas: [{ sku, facturado, entregado, pendiente }], facturado, entregado, pendiente, estado }],
 *  sinFactura: renglones entregados que no encontraron factura }. estado: 'completa' | 'parcial' | 'sin-entregar' | 'atrasada'. */
export function entregasParciales({ facturas = [], pedidos = [], hoy = '', diasRojo = 3 } = {}) {
  const porCliente = new Map();
  const grupo = (cuit) => { const k = normCuit(cuit); if (!porCliente.has(k)) porCliente.set(k, { fc: [], nc: [], ped: [] }); return porCliente.get(k); };
  facturas.forEach((f) => { if (!normCuit(f.cuit)) return; (String(f.tipo || '').startsWith('NC') ? grupo(f.cuit).nc : grupo(f.cuit).fc).push(f); });
  pedidos.filter((p) => ESTADOS_ENTREGADO.has(p.estado)).forEach((p) => { if (normCuit(p.cuit)) grupo(p.cuit).ped.push(p); });
  const out = []; const sinFactura = [];
  for (const [, g] of porCliente) {
    const fcs = g.fc.slice().sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || String(a.numero).localeCompare(String(b.numero)));
    const lineas = fcs.flatMap((f) => (f.lineas || []).map((l) => ({ f, sku: normSku(l.sku), nombre: l.nombre || l.sku, facturado: Number(l.cantidad) || 0, entregado: 0 })));
    const skus = [...new Set(lineas.map((l) => l.sku))];
    // repartir una cantidad entre los renglones de ese producto, lo más viejo primero
    const repartir = (sku, cant, origen) => {
      let resto = cant;
      for (const l of lineas) { if (resto <= 0) break; if (l.sku !== sku) continue; const falta = l.facturado - l.entregado; if (falta <= 0) continue; const usa = Math.min(falta, resto); l.entregado += usa; resto -= usa; }
      if (resto > 0 && origen) sinFactura.push({ ...origen, sku, cantidad: resto });
    };
    g.nc.forEach((nc) => (nc.lineas || []).forEach((l) => repartir(normSku(l.sku), Math.abs(Number(l.cantidad) || 0), null)));
    g.ped.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))).forEach((p) => (p.items || []).forEach((it) => {
      const sku = skuDeRenglon(it, skus);
      const cant = Number(it.cantidad) || 0;
      if (!sku) { if (cant && !/descuento/i.test(it.codigo || '')) sinFactura.push({ pedido: p.codigo, cuit: p.cuit, texto: `${it.codigo || ''} ${it.descripcion || ''}`.trim(), cantidad: cant }); return; }
      repartir(sku, cant, { pedido: p.codigo, cuit: p.cuit });
    }));
    for (const f of fcs) {
      const ls = lineas.filter((l) => l.f === f).map((l) => ({ sku: l.sku, nombre: l.nombre, facturado: l.facturado, entregado: l.entregado, pendiente: Math.max(0, l.facturado - l.entregado) }));
      const facturado = ls.reduce((s, l) => s + l.facturado, 0); const entregado = ls.reduce((s, l) => s + l.entregado, 0);
      const dias = hoy && f.fecha ? Math.round((Date.parse(hoy) - Date.parse(String(f.fecha).slice(0, 10))) / 86400000) : 0;
      const estado = entregado >= facturado ? 'completa' : entregado > 0 ? 'parcial' : dias > diasRojo ? 'atrasada' : 'sin-entregar';
      out.push({ id: f.id, numero: f.numero, fecha: f.fecha, cliente: f.cliente, cuit: normCuit(f.cuit), company: f.company, lineas: ls, facturado, entregado, pendiente: Math.max(0, facturado - entregado), estado, dias });
    }
  }
  const ORDEN = { atrasada: 0, parcial: 1, 'sin-entregar': 2, completa: 3 };
  out.sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado] || String(a.fecha).localeCompare(String(b.fecha)));
  return { facturas: out, sinFactura };
}

export const COLOR_ESTADO = { completa: 'verde', parcial: 'amarillo', 'sin-entregar': 'gris', atrasada: 'rojo' };
