// 11/12 (Felipe: «MASTIN → Facturas, una vista mejor, sin esa lista eterna y filtros»). Lógica pura de la pestaña
// Facturas 0003: qué le falta a cada factura (vendedor, remito, LP), resumen arriba y lista agrupada por mes.
// 11/12 (Felipe: «de lo más reciente a lo más viejo y con filtros: fecha, mes»): siempre de la más nueva a la más vieja
// (también los meses), con filtro de mes y desde/hasta que se combinan con el estado y el buscador; el resumen de arriba
// cuenta solo el período elegido. La pantalla es MastinFacturas (src/MastinPedidos.jsx).
import { hechoEnPapel, renglonesFactura } from './mastin-docs.mjs';
import { esRemitoAnulado } from './mastin-anular.mjs';
import { vendedorDe } from './mastin-pedidos.mjs';

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

export const FILTROS = [
  ['pendientes', 'Para hacer'],
  ['vendedor', 'Sin vendedor'],
  ['remito', 'Sin remito'],
  ['lp', 'Sin LP'],
  ['completas', 'Completas'],
  ['todas', 'Todas'],
];

const sinAcento = (t = '') => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Remitos por factura: por el texto «Factura 0003-…» del remito, por su pedido (pedido_id o «Pedido #N») cuando el
 * pedido ya tiene la factura. Un remito «Entrega parcial» deja la factura como parcial.
 * Devuelve Map(número de factura → { numeros: [remitos], parcial }).
 */
export function remitosPorFactura(remitos = [], pedidos = [], facturas = []) {
  const numeroDeId = new Map((facturas || []).map((f) => [String(f.id), f.numero]));
  const facturaDePedido = new Map();
  for (const p of pedidos || []) {
    const num = p.factura_id ? numeroDeId.get(String(p.factura_id)) : null;
    if (!num) continue;
    facturaDePedido.set(`id:${p.id}`, num);
    if (p.numero != null) facturaDePedido.set(`n:${p.numero}`, num);
  }
  const out = new Map();
  const sumar = (factura, remito, parcial, anulado = false) => {
    const prev = out.get(factura) || { numeros: [], anulados: [], parcial: false, completo: false };
    if (anulado) { if (remito && !prev.anulados.includes(remito)) prev.anulados.push(remito); out.set(factura, prev); return; }
    if (remito && !prev.numeros.includes(remito)) prev.numeros.push(remito);
    if (parcial) prev.parcial = true; else prev.completo = true;
    out.set(factura, prev);
  };
  for (const r of remitos || []) {
    // 11/12: un remito ANULADO no cuenta como el remito de la factura (queda «Falta remito»), pero se informa.
    const anulado = esRemitoAnulado(r);
    const texto = String(r.sistemas || '');
    const parcial = /Entrega parcial/i.test(texto);
    const nums = new Set([...texto.matchAll(/0003-\d{8}/g)].map((m) => m[0]));
    if (r.pedido_id && facturaDePedido.has(`id:${r.pedido_id}`)) nums.add(facturaDePedido.get(`id:${r.pedido_id}`));
    for (const m of texto.matchAll(/Pedido #(\d+)/g)) if (facturaDePedido.has(`n:${m[1]}`)) nums.add(facturaDePedido.get(`n:${m[1]}`));
    for (const n of nums) sumar(n, r.numero, parcial && nums.size === 1, anulado);
  }
  return out;
}

/** LP por factura: Map(número de factura o id → número de LP). */
export function lpPorFactura(lps = []) {
  const out = new Map();
  for (const l of lps || []) for (const f of l.facturas || []) {
    if (f.numero) out.set(String(f.numero), l.numero);
    if (f.id != null) out.set(`id:${f.id}`, l.numero);
  }
  return out;
}

/**
 * Una fila por factura con lo que le falta. facturas: [{ id, numero, fecha, cliente, vendedor, items? }];
 * asignados: Map(id → { vendedor, origen }); anuladas: Set de ids anulados por NC (no se remiten ni van a LP).
 */
export function filasFacturas({ facturas = [], asignados = new Map(), remitos = [], pedidos = [], docs = {}, anuladas = new Set() } = {}) {
  const porRemito = remitosPorFactura(remitos, pedidos, facturas);
  const porLp = lpPorFactura(docs?.lps);
  return (facturas || []).map((f) => {
    const anulada = anuladas.has(String(f.id));
    const vendedor = vendedorDe(f.vendedor) ? String(f.vendedor) : '';
    const r = porRemito.get(f.numero);
    const remitoPapel = hechoEnPapel(docs, 'remito', f.numero);
    const remito = anulada ? 'no-va' : r?.completo || remitoPapel ? 'hecho' : r?.parcial ? 'parcial' : 'falta';
    const lpNumero = porLp.get(String(f.numero)) || porLp.get(`id:${f.id}`) || '';
    const lpPapel = hechoEnPapel(docs, 'lp', f.numero);
    const lp = anulada ? 'no-va' : lpNumero || lpPapel ? 'hecha' : 'falta';
    const kg = (f.items || []).length ? renglonesFactura(f.items).reduce((s, x) => s + x.cantidad, 0) : null;
    const falta = anulada ? [] : [!vendedor && 'vendedor', remito !== 'hecho' && 'remito', lp !== 'hecha' && 'lp'].filter(Boolean);
    return {
      ...f,
      anulada,
      vendedorId: vendedor,
      asignado: asignados.get?.(f.id) || null,
      remito, remitoNumeros: r?.numeros || [], remitoAnulados: r?.anulados || [], remitoPapel: remitoPapel && !r?.numeros?.length,
      lp, lpNumero, lpPapel: lpPapel && !lpNumero,
      kg,
      falta,
      completa: !anulada && !falta.length,
    };
  });
}

/** Cuántas hay de cada cosa (para las tarjetas de arriba). Las anuladas no cuentan. */
export function resumenFacturas(filas = []) {
  const vivas = filas.filter((f) => !f.anulada);
  return {
    total: vivas.length,
    pendientes: vivas.filter((f) => !f.completa).length,
    vendedor: vivas.filter((f) => f.falta.includes('vendedor')).length,
    remito: vivas.filter((f) => f.falta.includes('remito')).length,
    lp: vivas.filter((f) => f.falta.includes('lp')).length,
    completas: vivas.filter((f) => f.completa).length,
    anuladas: filas.length - vivas.length,
  };
}

const fechaDe = (f) => String(f.fecha || '').slice(0, 10);
const tituloMes = (clave) => {
  if (!/^\d{4}-\d{2}$/.test(String(clave))) return 'Sin fecha';
  const [y, m] = String(clave).split('-');
  return `${MESES[Number(m) - 1]} ${y}`;
};

/** Meses que hay en las facturas, del más nuevo al más viejo: [{ clave: '2026-12', titulo: 'Diciembre 2026', cantidad }]. */
export function mesesDisponibles(filas = []) {
  const cuenta = new Map();
  for (const f of filas) {
    const clave = fechaDe(f).slice(0, 7);
    if (clave) cuenta.set(clave, (cuenta.get(clave) || 0) + 1);
  }
  return [...cuenta.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([clave, cantidad]) => ({ clave, titulo: tituloMes(clave), cantidad }));
}

/** Facturas del período: mes ('2026-12') y/o desde/hasta ('2026-12-01'), inclusive. Se combinan (las tres a la vez). */
export function enPeriodo(filas = [], { mes = '', desde = '', hasta = '' } = {}) {
  if (!mes && !desde && !hasta) return filas;
  return filas.filter((f) => {
    const d = fechaDe(f);
    if (!d) return false;
    if (mes && d.slice(0, 7) !== mes) return false;
    if (desde && d < desde) return false;
    if (hasta && d > hasta) return false;
    return true;
  });
}

/**
 * Filtra por período (mes, desde, hasta), estado y texto (cliente o número). Siempre de la más reciente a la más vieja
 * (por fecha y, el mismo día, por número). «desde» después de «hasta» se toma al revés.
 */
export function filtrarFacturas(filas = [], { filtro = 'pendientes', texto = '', mes = '', desde = '', hasta = '' } = {}) {
  const q = sinAcento(texto).trim();
  const [d1, d2] = desde && hasta && desde > hasta ? [hasta, desde] : [desde, hasta];
  const pasa = (f) => {
    if (q && !sinAcento(`${f.cliente} ${f.numero}`).includes(q)) return false;
    if (filtro === 'todas') return true;
    if (f.anulada) return false;
    if (filtro === 'completas') return f.completa;
    if (filtro === 'pendientes') return !f.completa;
    return f.falta.includes(filtro);
  };
  return enPeriodo(filas, { mes, desde: d1, hasta: d2 }).filter(pasa)
    .sort((a, b) => fechaDe(b).localeCompare(fechaDe(a)) || String(b.numero).localeCompare(String(a.numero)));
}

/** Agrupa por mes de la factura: [{ clave: '2026-12', titulo: 'Diciembre 2026', filas }], en el orden en que vienen. */
export function porMes(filas = []) {
  const grupos = new Map();
  for (const f of filas) {
    const clave = String(f.fecha || '').slice(0, 7) || 'sin-fecha';
    if (!grupos.has(clave)) grupos.set(clave, { clave, titulo: tituloMes(clave), filas: [] });
    grupos.get(clave).filas.push(f);
  }
  return [...grupos.values()];
}
