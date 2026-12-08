// 7/12 (Felipe): MAS TIN → Pedidos. Lógica pura (sin red).
// Circuito: el comercial (Juan, David o Felipe) carga el pedido de sistemas → Nicolás factura en Contabilium (POLIOCHO,
// punto de venta 0003) → la base une la factura al pedido sola (mastin_vincular_facturas) y la venta queda a nombre del
// comercial → Juan Manuel arma el remito → Abigail (MAS TIN) avisa cuándo sale.
// Los sistemas van emparejados (poliol + iso) con sus kilos; el comercial también puede pedir tambores sueltos.

// Vendedores de Poliocho (IDVendedor de Contabilium). La base acepta solo estos tres (mastin_asignar_vendedor).
export const VENDEDORES = [
  { id: '19719', nombre: 'Felipe', email: 'felipe@grupopoliplast.com.ar' },
  { id: '20224', nombre: 'David', email: 'david@grupopoliplast.com.ar' },
  { id: '20594', nombre: 'Juan', email: 'juan@grupopoliplast.com.ar' },
];
export const vendedorDe = (id) => VENDEDORES.find((v) => v.id === String(id)) || null;
export function vendedorPorMail(email = '') {
  const mail = String(email || '').trim().toLowerCase();
  return VENDEDORES.find((v) => v.email === mail) || null;
}

// Productos (código de Contabilium) y kilos por tambor, medidos en las facturas 0003 de dic-2025 a dic-2026 (8/12):
// 618 y 770 = 220 kg de poliol + 250 de ISO PM (Felipe: «770 IR o IM es como el 618»); el visco es ViscoPlast 420 =
// poliol 426 en tambores de 200 kg + iso 1517 en tambores de 230 kg, y se vende casi siempre 800 + 460 (4 + 2 tambores).
export const PRODUCTOS = [
  { codigo: 'SP-618', nombre: 'Poliol 618 SP', tipo: 'poliol', kgUnidad: 220 },
  { codigo: '770IR', nombre: 'Poliol 770 IR / IM', tipo: 'poliol', kgUnidad: 220 },
  { codigo: '616SPB', nombre: 'Poliol 616 SPB', tipo: 'poliol', kgUnidad: 220 },
  { codigo: '773IR', nombre: 'Poliol 773 IR Panel', tipo: 'poliol', kgUnidad: 220, aConfirmar: true },
  { codigo: 'ISOPMTAM', nombre: 'Isocianato ISO PM', tipo: 'iso', kgUnidad: 250 },
  { codigo: 'PF-426', nombre: 'Poliol ViscoPlast 426', tipo: 'poliol', kgUnidad: 200 },
  { codigo: 'IF-1517', nombre: 'Iso ViscoPlast 1517', tipo: 'iso', kgUnidad: 230 },
];
export const productoDe = (codigo) => PRODUCTOS.find((p) => p.codigo === codigo) || null;

// Un sistema = poliol + iso con sus kilos.
export const SISTEMAS = [
  { id: '618', nombre: 'Sistema 618 SP', partes: [{ codigo: 'SP-618', kg: 220 }, { codigo: 'ISOPMTAM', kg: 250 }] },
  { id: '770', nombre: 'Sistema 770 IR', partes: [{ codigo: '770IR', kg: 220 }, { codigo: 'ISOPMTAM', kg: 250 }] },
  { id: '773', nombre: 'Sistema 773 IR Panel', partes: [{ codigo: '773IR', kg: 220 }, { codigo: 'ISOPMTAM', kg: 250 }], aConfirmar: true },
  { id: 'visco', nombre: 'Sistema ViscoPlast 420 (visco)', partes: [{ codigo: 'PF-426', kg: 800 }, { codigo: 'IF-1517', kg: 460 }] },
];
export const sistemaDe = (id) => SISTEMAS.find((s) => s.id === id) || null;

// En Contabilium el ISO PM a veces sale como ISOPM y a veces como ISOPMTAM: es el mismo producto.
const MISMO = { ISOPM: 'ISOPMTAM' };
export const codigoBase = (codigo = '') => MISMO[String(codigo).trim().toUpperCase()] || String(codigo).trim().toUpperCase();

const entero = (n) => Math.max(0, Math.floor(Number(n) || 0));
const kgs = (n) => Math.max(0, Math.round((Number(n) || 0) * 100) / 100);

/** Sistemas + sueltos → renglones por producto con los kilos totales. sueltos: [{ codigo, unidades }] (tambores). */
export function armarRenglones({ sistemas = [], sueltos = [] } = {}) {
  const por = new Map();
  const sumar = (codigo, kg, origen) => {
    const prod = productoDe(codigo);
    if (!prod || !(kg > 0)) return;
    const prev = por.get(codigo) || { codigo, nombre: prod.nombre, tipo: prod.tipo, kg: 0, origen: [] };
    prev.kg = kgs(prev.kg + kg);
    if (!prev.origen.includes(origen)) prev.origen.push(origen);
    por.set(codigo, prev);
  };
  for (const item of sistemas) {
    const sis = sistemaDe(item?.id);
    const cant = entero(item?.cantidad);
    if (!sis || !cant) continue;
    for (const parte of sis.partes) sumar(parte.codigo, parte.kg * cant, `${cant} × ${sis.nombre}`);
  }
  for (const item of sueltos) {
    const prod = productoDe(item?.codigo);
    const uni = entero(item?.unidades);
    if (!prod || !uni) continue;
    sumar(prod.codigo, prod.kgUnidad * uni, `${uni} tambor${uni === 1 ? '' : 'es'} suelto${uni === 1 ? '' : 's'}`);
  }
  return [...por.values()].map((r) => {
    const prod = productoDe(r.codigo);
    const tambores = prod?.kgUnidad ? r.kg / prod.kgUnidad : 0;
    return { ...r, tambores: Number.isInteger(tambores) ? tambores : Math.round(tambores * 100) / 100, origen: r.origen.join(' + ') };
  });
}

export const totalKg = (renglones = []) => kgs(renglones.reduce((s, r) => s + (Number(r.kg) || 0), 0));

/** Texto corto del pedido para listas y para copiar: «2 × Sistema 618 SP + 1 tambor suelto ISO PM». */
export function resumenPedido({ sistemas = [], sueltos = [] } = {}) {
  const partes = [];
  for (const item of sistemas) { const s = sistemaDe(item?.id); const c = entero(item?.cantidad); if (s && c) partes.push(`${c} × ${s.nombre}`); }
  for (const item of sueltos) { const p = productoDe(item?.codigo); const u = entero(item?.unidades); if (p && u) partes.push(`${u} tambor${u === 1 ? '' : 'es'} ${p.nombre}`); }
  return partes.join(' + ');
}

/** Qué falta para poder guardar el pedido. Devuelve el texto del error o ''. */
export function validarPedido(form = {}) {
  if (!vendedorDe(form.vendedorId)) return 'Elegí quién hizo la venta (Juan, David o Felipe).';
  if (!String(form.clienteNombre || '').trim()) return 'Elegí o escribí el cliente.';
  if (!armarRenglones(form).length) return 'Sumá al menos un sistema o un tambor.';
  const desc = Number(form.descuento);
  if (!Number.isFinite(desc) || desc < 0 || desc > 50) return 'El descuento tiene que ser de 0 a 50 %.';
  if (form.destino === 'otro' && !String(form.destinoTexto || '').trim()) return 'Escribí a dónde va.';
  if (form.entrega === 'expreso' && form.destino === 'cliente' && !String(form.expreso || '').trim()) return 'Falta el expreso (o marcá que lo retira).';
  const mail = String(form.mail || '').trim();
  if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return 'El mail no es válido.';
  return '';
}

/** Fila para guardar en mastin_pedidos. */
export function filaPedido(form = {}, creadoPor = '') {
  const v = vendedorDe(form.vendedorId);
  return {
    created_by: creadoPor,
    vendedor_id: v?.id || '',
    vendedor_nombre: v?.nombre || '',
    cliente_nombre: String(form.clienteNombre || '').trim(),
    cliente_cuit: String(form.clienteCuit || '').replace(/\D/g, ''),
    cliente_ficha: String(form.clienteFicha || ''),
    renglones: armarRenglones(form),
    descuento: Number(form.descuento) || 0,
    destino: ['cliente', 'villa-dominico', 'otro'].includes(form.destino) ? form.destino : 'cliente',
    destino_texto: String(form.destinoTexto || '').trim(),
    entrega: form.entrega === 'retira' ? 'retira' : 'expreso',
    expreso: form.entrega === 'retira' ? '' : String(form.expreso || '').trim(),
    mail: String(form.mail || '').trim().toLowerCase(),
    nota: [resumenPedido(form), String(form.nota || '').trim()].filter(Boolean).join(' · '),
  };
}

export const DESTINOS = { cliente: 'Al cliente', 'villa-dominico': 'A Villa Domínico', otro: 'Otro lugar' };
export const ESTADOS = { 'para-facturar': 'Para facturar', facturado: 'Facturado', cancelado: 'Cancelado' };

/** Lo que pidió el comercial contra lo que se facturó (renglones de contabilium_items), por producto, en kilos. */
export function diferencias(renglones = [], items = []) {
  const pedido = new Map();
  for (const r of renglones) pedido.set(codigoBase(r.codigo), (pedido.get(codigoBase(r.codigo)) || 0) + (Number(r.kg) || 0));
  const facturado = new Map();
  for (const it of items) {
    const codigo = codigoBase(it.codigo);
    if (!codigo) continue;
    facturado.set(codigo, (facturado.get(codigo) || 0) + (Number(it.cantidad) || 0) * (Number(it.signo) || 1));
  }
  const out = [];
  for (const codigo of new Set([...pedido.keys(), ...facturado.keys()])) {
    if (!productoDe(codigo) && !pedido.has(codigo)) continue; // impuestos internos, fletes, etc.
    const p = kgs(pedido.get(codigo) || 0);
    const f = kgs(facturado.get(codigo) || 0);
    if (Math.abs(p - f) > 0.01) out.push({ codigo, nombre: productoDe(codigo)?.nombre || codigo, pedido: p, facturado: f });
  }
  return out;
}

/** Texto del pedido para copiar (por si alguien lo quiere pegar en el grupo). */
export function textoPedido(p = {}) {
  const lineas = [
    `Pedido MAS TIN #${p.numero || ''} · ${p.vendedor_nombre || ''}`,
    `Cliente: ${p.cliente_nombre}${p.cliente_cuit ? ` (CUIT ${p.cliente_cuit})` : ''}`,
    ...(p.renglones || []).map((r) => `- ${r.nombre}: ${r.kg} kg${r.tambores ? ` (${r.tambores} tambor${r.tambores === 1 ? '' : 'es'})` : ''}`),
    p.descuento ? `Descuento: ${p.descuento} %` : '',
    `Destino: ${p.destino === 'otro' ? p.destino_texto : DESTINOS[p.destino] || ''}`,
    p.entrega === 'retira' ? 'Lo retira el cliente' : `Expreso: ${p.expreso || '—'}`,
    p.mail ? `Mail: ${p.mail}` : '',
  ];
  return lineas.filter(Boolean).join('\n');
}

/** Lo último usado del cliente para completar solo: expreso y mail. groups = groupMemory(...) */
export function contactoSugerido(groups = {}, fichaMail = '') {
  const expreso = groups.expreso?.active?.[0]?.value?.nombre || '';
  const mail = groups.mail?.active?.[0]?.value?.mail || String(fichaMail || '').trim().toLowerCase();
  return { expreso, mail, otrosExpresos: (groups.expreso?.active || []).slice(1, 4).map((i) => i.value?.nombre).filter(Boolean), otrosMails: (groups.mail?.active || []).slice(1, 4).map((i) => i.value?.mail).filter(Boolean) };
}
