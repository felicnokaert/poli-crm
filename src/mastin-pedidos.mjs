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

// Productos (código de Contabilium) y kilos por tambor, medidos en las facturas 0003 de 2026 (9/12):
// 618 y 770 = 220 kg de poliol + 250 de ISO PM (Felipe: «770 IR o IM es como el 618»); el visco es ViscoPlast 420 =
// poliol 426 en tambores de 200 kg + iso 1517 en tambores de 230 kg, y UN sistema = 400 + 230 (2 + 1 tambores): las
// facturas son 400+230, 800+460, 1200+690… siempre esa proporción. Lo que se vende y no está acá entra solo desde las
// facturas (catalogoDeVentas): la lista de la pantalla es lo más comprado, no solo lo que está escrito.
export const PRODUCTOS = [
  { codigo: 'SP-618', nombre: 'Poliol 618 SP', tipo: 'poliol', kgUnidad: 220 },
  // 9/12 (Felipe): 770 IR (inyección rápida) y 770 IM (inyección media) son DOS productos. En Contabilium el IM sale
  // con el código 770IR y el nombre «770 IM»: codigoDe lo separa por el nombre para que nunca se mezclen.
  { codigo: '770IR', nombre: 'Poliol 770 IR (inyección rápida)', tipo: 'poliol', kgUnidad: 220 },
  { codigo: '770IM', nombre: 'Poliol 770 IM (inyección media)', tipo: 'poliol', kgUnidad: 220 },
  { codigo: '616SPB', nombre: 'Poliol 616 SPB', tipo: 'poliol', kgUnidad: 220 },
  { codigo: '773IR', nombre: 'Poliol 773 IR Panel', tipo: 'poliol', kgUnidad: 220 },
  { codigo: '775IR', nombre: 'Poliol 775 IR Panel', tipo: 'poliol', kgUnidad: 220 },
  { codigo: 'ISOPMTAM', nombre: 'Isocianato ISO PM', tipo: 'iso', kgUnidad: 250 },
  { codigo: 'PF-426', nombre: 'Poliol ViscoPlast 426', tipo: 'poliol', kgUnidad: 200 },
  { codigo: 'IF-1517', nombre: 'Iso ViscoPlast 1517', tipo: 'iso', kgUnidad: 230 },
  // 9/12: hecho para CHINA GEZHOUBA (FCA 0003-00001874, 04/12: 1.100 kg + 1.250 de ISO PM = 5 sistemas). En Contabilium
  // va SIN código: se reconoce por el nombre (codigoDe).
  { codigo: '650SP', nombre: 'Poliol Poli-Plus 650 SP', tipo: 'poliol', kgUnidad: 220 },
];

// Un sistema = poliol + iso con sus kilos.
export const SISTEMAS = [
  { id: '618', nombre: 'Sistema 618 SP', partes: [{ codigo: 'SP-618', kg: 220 }, { codigo: 'ISOPMTAM', kg: 250 }] },
  { id: '770', nombre: 'Sistema 770 IR (rápida)', partes: [{ codigo: '770IR', kg: 220 }, { codigo: 'ISOPMTAM', kg: 250 }] },
  { id: '770im', nombre: 'Sistema 770 IM (media)', partes: [{ codigo: '770IM', kg: 220 }, { codigo: 'ISOPMTAM', kg: 250 }] },
  { id: 'visco', nombre: 'Sistema ViscoPlast 420 (visco)', partes: [{ codigo: 'PF-426', kg: 400 }, { codigo: 'IF-1517', kg: 230 }] },
  { id: '650', nombre: 'Sistema Poli-Plus 650 SP', partes: [{ codigo: '650SP', kg: 220 }, { codigo: 'ISOPMTAM', kg: 250 }] },
  { id: '616', nombre: 'Sistema 616 SPB', partes: [{ codigo: '616SPB', kg: 220 }, { codigo: 'ISOPMTAM', kg: 250 }], aConfirmar: true },
  { id: '773', nombre: 'Sistema 773 IR Panel', partes: [{ codigo: '773IR', kg: 220 }, { codigo: 'ISOPMTAM', kg: 250 }], aConfirmar: true },
  { id: '775', nombre: 'Sistema 775 IR Panel', partes: [{ codigo: '775IR', kg: 220 }, { codigo: 'ISOPMTAM', kg: 250 }], aConfirmar: true },
];

// En Contabilium el ISO PM a veces sale como ISOPM y a veces como ISOPMTAM: es el mismo producto.
const MISMO = { ISOPM: 'ISOPMTAM' };
export const codigoBase = (codigo = '') => MISMO[String(codigo).trim().toUpperCase()] || String(codigo).trim().toUpperCase();
// Renglones de Contabilium sin código: se reconocen por el nombre.
const POR_NOMBRE = [[/POLI-?\s*PLUS\s*650|\b650\s*SP\b/i, '650SP']];
// Mismo código en Contabilium, producto distinto según el nombre (9/12: «770 IM» y «POLIPLUS 771 IR» salen como 770IR).
const POR_NOMBRE_DENTRO = { '770IR': [[/\b770\s*-?\s*IM\b/i, '770IM'], [/\b771\b/, '771IR']] };
/** Código de un renglón de factura: el suyo o, si no tiene, el que sale del nombre. */
export function codigoDe(item = {}) {
  const propio = codigoBase(item?.codigo || '');
  const nombre = String(item?.nombre || '');
  if (propio) {
    for (const [re, codigo] of POR_NOMBRE_DENTRO[propio] || []) if (re.test(nombre)) return codigo;
    return propio;
  }
  for (const [re, codigo] of POR_NOMBRE) if (re.test(nombre)) return codigo;
  return '';
}

// Renglones de factura que no son producto (no van al pedido).
const NO_PRODUCTO = /^(IMP|FLETE|AJUSTE|CHEQUE|CHQ|GASTO|INTERES|RECARGO|DESCUENTO|PERCEP|ENVIO|SEGURO)/;
const titulo = (t = '') => String(t).toLowerCase().replace(/\s+/g, ' ').trim().replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase());

/**
 * Lista de productos y sistemas para la pantalla, desde los renglones de las facturas 0003 (codigo, nombre, cantidad,
 * comprobante_id). Lo conocido usa sus kilos; lo nuevo, la cantidad que más se repite por renglón. Ordenado por
 * cuántas facturas lo llevan. Sin renglones devuelve lo de fábrica.
 */
export function catalogoDeVentas(items = [], config = null) {
  const cfg = productosConfig(config);
  const por = new Map();
  for (const it of items || []) {
    const codigo = codigoDe(it);
    if (!codigo || NO_PRODUCTO.test(codigo)) continue;
    const cant = Number(it?.cantidad) || 0;
    if (!(cant > 0)) continue;
    const prev = por.get(codigo) || { codigo, nombreCtb: it?.nombre || codigo, facturas: new Set(), cantidades: new Map() };
    prev.facturas.add(String(it?.comprobante_id ?? ''));
    prev.cantidades.set(cant, (prev.cantidades.get(cant) || 0) + 1);
    por.set(codigo, prev);
  }
  const ventas = new Map([...por.values()].map((p) => [p.codigo, p.facturas.size]));
  // 9/12 (Felipe): si el tambor cambia de peso se nota en lo que factura Nicolás: la cantidad más repetida de los
  // últimos 120 días distinta de la que tenemos cargada (con 3+ renglones) se avisa en la pantalla.
  const recientes = new Map();
  const corte = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
  for (const it of items || []) {
    const codigo = codigoDe(it);
    const cant = Number(it?.cantidad) || 0;
    if (!codigo || !(cant > 0) || !it?.fecha || String(it.fecha) < corte) continue;
    const m = recientes.get(codigo) || new Map();
    m.set(cant, (m.get(cant) || 0) + 1);
    recientes.set(codigo, m);
  }
  const pesoReciente = (codigo, kgUnidad) => {
    const m = recientes.get(codigo);
    if (!m || !kgUnidad) return null;
    const [cant, veces] = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    // Múltiplos del tambor (2 tambores = 440) no son cambio de peso.
    if (veces < 3 || cant % kgUnidad === 0) return null;
    return { kg: cant, veces };
  };
  const conocidos = new Map(cfg.productos.map((p) => [p.codigo, p]));
  const productos = [];
  for (const p of cfg.productos) productos.push({ ...p, ventas: ventas.get(p.codigo) || 0, pesoReciente: pesoReciente(p.codigo, p.kgUnidad) });
  for (const p of por.values()) {
    if (conocidos.has(p.codigo)) continue;
    const kgUnidad = [...p.cantidades.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] || 0;
    productos.push({ codigo: p.codigo, nombre: titulo(p.nombreCtb), tipo: /ISO|^IF-/.test(p.codigo) ? 'iso' : 'otro', kgUnidad, ventas: p.facturas.size, nuevo: true });
  }
  productos.sort((a, b) => b.ventas - a.ventas || a.nombre.localeCompare(b.nombre, 'es'));
  const sistemas = cfg.sistemas.map((s) => ({ ...s, ventas: ventas.get(s.partes[0].codigo) || 0 }))
    .sort((a, b) => b.ventas - a.ventas || a.nombre.localeCompare(b.nombre, 'es'));
  return { productos, sistemas };
}

// 9/12 (Felipe): los productos y sistemas los editan los administradores (crm_system_status 'mastin-productos').
// Sin nada guardado se usan los de arriba (valores de fábrica). La rendición a MAS TIN por kilo también va acá.
export const PRODUCTOS_KEY = 'mastin-productos';
const CODIGO_OK = /^[A-Z0-9-]{2,20}$/;
const TIPOS = ['poliol', 'iso', 'otro'];

/** Valida y completa lo guardado. Devuelve { productos, sistemas } listos (si algo no sirve, se usan los de fábrica). */
export function productosConfig(config = null) {
  const prods = Array.isArray(config?.productos) ? config.productos : null;
  const sis = Array.isArray(config?.sistemas) ? config.sistemas : null;
  const productos = [];
  const vistos = new Set();
  for (const p of prods || PRODUCTOS) {
    const codigo = String(p?.codigo || '').trim().toUpperCase();
    const kgUnidad = Number(p?.kgUnidad);
    if (!CODIGO_OK.test(codigo) || vistos.has(codigo) || !(kgUnidad > 0 && kgUnidad <= 2000)) continue;
    vistos.add(codigo);
    const rend = Number(p?.rendicion);
    productos.push({ codigo, nombre: String(p?.nombre || codigo).trim().slice(0, 80) || codigo, tipo: TIPOS.includes(p?.tipo) ? p.tipo : 'otro', kgUnidad, ...(rend > 0 && rend < 100 ? { rendicion: rend } : {}) });
  }
  const sistemas = [];
  for (const s of sis || SISTEMAS) {
    const partes = (Array.isArray(s?.partes) ? s.partes : []).map((x) => ({ codigo: String(x?.codigo || '').trim().toUpperCase(), kg: Number(x?.kg) }))
      .filter((x) => vistos.has(x.codigo) && x.kg > 0 && x.kg <= 5000);
    const id = String(s?.id || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20);
    if (!id || partes.length < 1 || sistemas.some((x) => x.id === id)) continue;
    sistemas.push({ id, nombre: String(s?.nombre || id).trim().slice(0, 80), partes, ...(s?.aConfirmar ? { aConfirmar: true } : {}) });
  }
  if (!productos.length) return { productos: PRODUCTOS.map((p) => ({ ...p })), sistemas: SISTEMAS.map((s) => ({ ...s })) };
  return { productos, sistemas };
}

/** Rendición por kilo de lo cargado en los productos (código → USD). */
export function rendicionDe(config = null) {
  return Object.fromEntries(productosConfig(config).productos.filter((p) => p.rendicion > 0).map((p) => [p.codigo, p.rendicion]));
}

export const CATALOGO = catalogoDeVentas([]);
export const productoDe = (codigo, catalogo = CATALOGO) => catalogo.productos.find((p) => p.codigo === codigoBase(codigo)) || null;
export const sistemaDe = (id, catalogo = CATALOGO) => catalogo.sistemas.find((s) => s.id === id) || null;

const entero = (n) => Math.max(0, Math.floor(Number(n) || 0));
const kgs = (n) => Math.max(0, Math.round((Number(n) || 0) * 100) / 100);

/** Sistemas + sueltos → renglones por producto con los kilos totales. sueltos: [{ codigo, unidades }] (tambores). */
export function armarRenglones({ sistemas = [], sueltos = [] } = {}, catalogo = CATALOGO) {
  const por = new Map();
  const sumar = (codigo, kg, origen) => {
    const prod = productoDe(codigo, catalogo);
    if (!prod || !(kg > 0)) return;
    const prev = por.get(prod.codigo) || { codigo: prod.codigo, nombre: prod.nombre, tipo: prod.tipo, kg: 0, origen: [] };
    prev.kg = kgs(prev.kg + kg);
    if (!prev.origen.includes(origen)) prev.origen.push(origen);
    por.set(prod.codigo, prev);
  };
  for (const item of sistemas) {
    const sis = sistemaDe(item?.id, catalogo);
    const cant = entero(item?.cantidad);
    if (!sis || !cant) continue;
    for (const parte of sis.partes) sumar(parte.codigo, parte.kg * cant, `${cant} × ${sis.nombre}`);
  }
  for (const item of sueltos) {
    const prod = productoDe(item?.codigo, catalogo);
    const uni = entero(item?.unidades);
    if (!prod || !uni || !prod.kgUnidad) continue;
    sumar(prod.codigo, prod.kgUnidad * uni, `${uni} tambor${uni === 1 ? '' : 'es'}`);
  }
  return [...por.values()].map((r) => {
    const prod = productoDe(r.codigo, catalogo);
    const tambores = prod?.kgUnidad ? r.kg / prod.kgUnidad : 0;
    return { ...r, tambores: Number.isInteger(tambores) ? tambores : Math.round(tambores * 100) / 100, origen: r.origen.join(' + ') };
  });
}

export const totalKg = (renglones = []) => kgs(renglones.reduce((s, r) => s + (Number(r.kg) || 0), 0));

/** Texto corto del pedido para listas y para copiar: «2 × Sistema 618 SP + 1 tambor suelto ISO PM». */
export function resumenPedido({ sistemas = [], sueltos = [] } = {}, catalogo = CATALOGO) {
  const partes = [];
  for (const item of sistemas) { const s = sistemaDe(item?.id, catalogo); const c = entero(item?.cantidad); if (s && c) partes.push(`${c} × ${s.nombre}`); }
  if (!sistemas.length && sueltos.length) {
    // Pedido por tambores (9/12): se describe con los sistemas que arma y los tambores que sobran.
    const eq = equivalencias({ sueltos }, catalogo);
    for (const s of eq.sistemas) partes.push(`${s.cantidad} × ${s.nombre}`);
    for (const x of eq.sueltos) partes.push(`${x.unidades} tambor${x.unidades === 1 ? '' : 'es'} ${x.nombre}`);
    return partes.join(' + ');
  }
  for (const item of sueltos) { const p = productoDe(item?.codigo, catalogo); const u = entero(item?.unidades); if (p && u) partes.push(`${u} tambor${u === 1 ? '' : 'es'} ${p.nombre}`); }
  return partes.join(' + ');
}

/** Qué falta para poder guardar el pedido. Devuelve el texto del error o ''. */
export function validarPedido(form = {}, catalogo = CATALOGO) {
  if (!vendedorDe(form.vendedorId)) return 'Elegí quién hizo la venta (Juan, David o Felipe).';
  if (!String(form.clienteNombre || '').trim()) return 'Elegí o escribí el cliente.';
  if (!armarRenglones(form, catalogo).length) return 'Sumá al menos un sistema o un tambor.';
  const desc = Number(form.descuento);
  if (!Number.isFinite(desc) || desc < 0 || desc > 50) return 'El descuento tiene que ser de 0 a 50 %.';
  if (form.destino === 'otro' && !String(form.destinoTexto || '').trim()) return 'Escribí a dónde va.';
  if (form.entrega === 'expreso' && form.destino === 'cliente' && !String(form.expreso || '').trim()) return 'Falta el expreso (o marcá que lo retira).';
  const mail = String(form.mail || '').trim();
  if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return 'El mail no es válido.';
  return '';
}

/** Fila para guardar en mastin_pedidos. */
export function filaPedido(form = {}, creadoPor = '', catalogo = CATALOGO) {
  const v = vendedorDe(form.vendedorId);
  return {
    created_by: creadoPor,
    vendedor_id: v?.id || '',
    vendedor_nombre: v?.nombre || '',
    cliente_nombre: String(form.clienteNombre || '').trim(),
    cliente_cuit: String(form.clienteCuit || '').replace(/\D/g, ''),
    cliente_ficha: String(form.clienteFicha || ''),
    renglones: armarRenglones(form, catalogo),
    descuento: Number(form.descuento) || 0,
    destino: ['cliente', 'villa-dominico', 'otro'].includes(form.destino) ? form.destino : 'cliente',
    destino_texto: String(form.destinoTexto || '').trim(),
    entrega: form.entrega === 'retira' ? 'retira' : 'expreso',
    expreso: form.entrega === 'retira' ? '' : String(form.expreso || '').trim(),
    mail: String(form.mail || '').trim().toLowerCase(),
    nota: [resumenPedido(form, catalogo), String(form.nota || '').trim()].filter(Boolean).join(' · '),
    // 9/12: para cuándo lo necesita el cliente (columna nueva; si la base todavía no la tiene, se guarda sin ella).
    ...(/^\d{4}-\d{2}-\d{2}$/.test(String(form.entregaFecha || '')) ? { entrega_fecha: form.entregaFecha } : {}),
  };
}

export const DESTINOS = { cliente: 'Al cliente', 'villa-dominico': 'A Villa Domínico', otro: 'Otro lugar' };
export const ESTADOS = { 'para-facturar': 'Para facturar', devuelto: 'Devueltos para editar', facturado: 'Facturado', cancelado: 'Cancelado' };

/** Lo que pidió el comercial contra lo que se facturó (renglones de contabilium_items), por producto, en kilos. */
export function diferencias(renglones = [], items = [], catalogo = CATALOGO) {
  const pedido = new Map();
  for (const r of renglones) pedido.set(codigoBase(r.codigo), (pedido.get(codigoBase(r.codigo)) || 0) + (Number(r.kg) || 0));
  const facturado = new Map();
  for (const it of items) {
    const codigo = codigoDe(it);
    if (!codigo) continue;
    facturado.set(codigo, (facturado.get(codigo) || 0) + (Number(it.cantidad) || 0) * (Number(it.signo) || 1));
  }
  const out = [];
  for (const codigo of new Set([...pedido.keys(), ...facturado.keys()])) {
    if (NO_PRODUCTO.test(codigo) && !pedido.has(codigo)) continue; // impuestos internos, fletes, etc.
    const p = kgs(pedido.get(codigo) || 0);
    const f = kgs(facturado.get(codigo) || 0);
    if (Math.abs(p - f) > 0.01) out.push({ codigo, nombre: productoDe(codigo, catalogo)?.nombre || codigo, pedido: p, facturado: f });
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

// ── 9/12 (Felipe): pedido por tambores. Los sistemas son atajos («sugeridos») que suman sus tambores; después cada
// producto se ajusta con − / + por tambor y los kilos se recalculan solos. Todo queda en form.sueltos.

/** Sistemas para los botones «Sugeridos»: los que más se facturan (sin los que nunca se vendieron), hasta `max`. */
export function sugeridos(catalogo = CATALOGO, max = 6) {
  const vendidos = catalogo.sistemas.filter((s) => s.ventas > 0);
  return (vendidos.length ? vendidos : catalogo.sistemas.filter((s) => !s.aConfirmar)).slice(0, max);
}

/** Suma un sistema como tambores de cada parte (visco: 400 kg de PF-426 = 2 tambores de 200). */
export function agregarSistema(form = {}, id, catalogo = CATALOGO, veces = 1) {
  const sis = sistemaDe(id, catalogo);
  if (!sis) return form;
  const sueltos = [...(form.sueltos || [])].map((x) => ({ ...x }));
  for (const parte of sis.partes) {
    const prod = productoDe(parte.codigo, catalogo);
    if (!prod?.kgUnidad) continue;
    const tambores = Math.max(1, Math.round(parte.kg / prod.kgUnidad)) * veces;
    const fila = sueltos.find((x) => x.codigo === prod.codigo);
    if (fila) fila.unidades = entero(fila.unidades) + tambores;
    else sueltos.push({ codigo: prod.codigo, unidades: tambores });
  }
  return { ...form, sueltos: sueltos.filter((x) => entero(x.unidades) > 0) };
}

/** Cambia los tambores de un producto (0 lo saca). */
export function ponerTambores(form = {}, codigo, unidades) {
  const n = entero(unidades);
  const sueltos = (form.sueltos || []).map((x) => (x.codigo === codigo ? { ...x, unidades: n } : x));
  if (!sueltos.some((x) => x.codigo === codigo) && n > 0) sueltos.push({ codigo, unidades: n });
  return { ...form, sueltos: sueltos.filter((x) => entero(x.unidades) > 0) };
}

/** Cuántos sistemas completos arman los tambores elegidos (para mostrar «= 2 × Sistema 618 SP + 1 tambor suelto»). */
export function equivalencias(form = {}, catalogo = CATALOGO) {
  const quedan = new Map((form.sueltos || []).map((x) => [codigoBase(x.codigo), entero(x.unidades)]));
  const sistemas = [];
  for (const s of catalogo.sistemas) {
    const pide = s.partes.map((p) => { const prod = productoDe(p.codigo, catalogo); return [prod?.codigo, prod?.kgUnidad ? Math.max(1, Math.round(p.kg / prod.kgUnidad)) : 0]; });
    if (pide.some(([c, n]) => !c || !n)) continue;
    const veces = Math.min(...pide.map(([c, n]) => Math.floor((quedan.get(c) || 0) / n)));
    if (veces > 0) {
      sistemas.push({ id: s.id, nombre: s.nombre, cantidad: veces });
      for (const [c, n] of pide) quedan.set(c, quedan.get(c) - n * veces);
    }
  }
  const sueltos = [...quedan.entries()].filter(([, n]) => n > 0).map(([codigo, unidades]) => ({ codigo, nombre: productoDe(codigo, catalogo)?.nombre || codigo, unidades }));
  return { sistemas, sueltos };
}

/** Todo lo que falta para mandar el pedido (para mostrarlo arriba del botón, no recién al tocarlo). */
export function faltantes(form = {}, catalogo = CATALOGO) {
  const out = [];
  if (!String(form.clienteNombre || '').trim()) out.push('el cliente');
  if (!vendedorDe(form.vendedorId)) out.push('quién hizo la venta');
  if (!armarRenglones(form, catalogo).length) out.push('al menos un tambor (tocá un sugerido o sumá un producto)');
  if (form.destino === 'otro' && !String(form.destinoTexto || '').trim()) out.push('a dónde va');
  if (form.entrega === 'expreso' && form.destino === 'cliente' && !String(form.expreso || '').trim()) out.push('el expreso (o marcá que lo retira)');
  return out;
}

/** Para editar un pedido devuelto: el formulario desde la fila guardada. */
export function formDesdePedido(p = {}, catalogo = CATALOGO) {
  const sueltos = [];
  for (const r of p.renglones || []) {
    const prod = productoDe(r.codigo, catalogo);
    const unidades = prod?.kgUnidad ? Math.round((Number(r.kg) || 0) / prod.kgUnidad) : 0;
    if (prod && unidades > 0) sueltos.push({ codigo: prod.codigo, unidades });
  }
  return {
    vendedorId: p.vendedor_id || '', clienteNombre: p.cliente_nombre || '', clienteCuit: p.cliente_cuit || '', clienteFicha: p.cliente_ficha || '', fichaMail: '',
    sistemas: [], sueltos, descuento: Number(p.descuento) || 0, destino: p.destino || 'cliente', destinoTexto: p.destino_texto || '',
    entrega: p.entrega || 'expreso', expreso: p.expreso || '', mail: p.mail || '', nota: notaLibre(p.nota), entregaFecha: p.entrega_fecha || '',
  };
}
// La nota guardada empieza con el resumen automático («3 tambores … · nota»): al editar queda solo lo escrito a mano.
const notaLibre = (nota = '') => { const partes = String(nota || '').split(' · '); return partes.length > 1 ? partes.slice(1).join(' · ') : (/tambor|Sistema/i.test(partes[0]) ? '' : partes[0]); };

/** Mensaje para pedirle a Nicolás que devuelva el pedido. */
export function mensajeDevolucion(p = {}, motivo = '') {
  return `Nico, ¿me devolvés el pedido MAS TIN #${p.numero} de ${p.cliente_nombre}? ${motivo ? `Tengo que ${motivo}.` : 'Tengo que editarlo.'} Si ya lo facturaste avisame. Gracias.`;
}
