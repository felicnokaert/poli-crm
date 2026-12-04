// RRHH → ropa de trabajo (4/12, Felipe): cada persona tiene su equipo (parte de arriba, abrigo y pantalón) con tipo,
// talle y bordado (Grupo Poliplast o Imperpur), y la empresa arma el pedido para el proveedor con todo junto.
// Se guarda dentro de rrhh_legajos.talles.equipo (sin tabla nueva). Las entregas siguen en rrhh_indumentaria.

export const PIEZAS = [
  { key: 'arriba', label: 'Parte de arriba', tipos: ['Remera', 'Chomba', 'Camisa'] },
  { key: 'abrigo', label: 'Abrigo', tipos: ['Buzo', 'Suéter', 'Saco', 'Campera'] },
  { key: 'pantalon', label: 'Pantalón', tipos: ['Cargo', 'De vestir'] },
];
export const BORDADOS = ['Grupo Poliplast', 'Imperpur', 'Sin bordado'];
export const FRECUENCIAS = [4, 6, 8, 12]; // meses entre entregas (a confirmar con el convenio)
export const FRECUENCIA_DEFAULT = 6;

const esDeposito = (legajo = {}) => /dep[oó]sito|operari/i.test(`${legajo.sector || ''} ${legajo.puesto || ''}`);
const esImperpur = (legajo = {}) => (legajo.unidades || []).some((u) => /imperpur/i.test(u)) && !(legajo.unidades || []).some((u) => /poliplast|resinplast|purmac|poliocho|penosil/i.test(u));

/** Bordado que le corresponde por defecto: Imperpur si trabaja solo para Imperpur; si no, Grupo Poliplast. */
export const bordadoSugerido = (legajo = {}) => (esImperpur(legajo) ? 'Imperpur' : 'Grupo Poliplast');

/** Equipo de la persona con los valores por defecto (depósito: remera, buzo y cargo; oficina: chomba, suéter y de vestir). */
export function equipoDe(legajo = {}) {
  const t = legajo.talles || {};
  const guardado = t.equipo && typeof t.equipo === 'object' ? t.equipo : {};
  const dep = esDeposito(legajo);
  const def = { arriba: dep ? 'Remera' : 'Chomba', abrigo: dep ? 'Buzo' : 'Suéter', pantalon: dep ? 'Cargo' : 'De vestir' };
  const viejo = { arriba: t.remera, abrigo: t.buzo, pantalon: t.pantalon };
  const bordado = bordadoSugerido(legajo);
  return Object.fromEntries(PIEZAS.map((p) => {
    const g = guardado[p.key] || {};
    return [p.key, {
      tipo: p.tipos.includes(g.tipo) ? g.tipo : def[p.key],
      talle: String(g.talle ?? viejo[p.key] ?? '').trim(),
      bordado: BORDADOS.includes(g.bordado) ? g.bordado : (p.key === 'pantalon' ? 'Sin bordado' : bordado),
    }];
  }));
}

/** talles del legajo con el equipo guardado (y los talles viejos al día, para lo que todavía los lee). */
export function tallesConEquipo(talles = {}, equipo = {}) {
  const limpio = Object.fromEntries(PIEZAS.map((p) => {
    const e = equipo[p.key] || {};
    return [p.key, { tipo: p.tipos.includes(e.tipo) ? e.tipo : p.tipos[0], talle: String(e.talle || '').trim(), bordado: BORDADOS.includes(e.bordado) ? e.bordado : 'Sin bordado' }];
  }));
  return { ...talles, equipo: limpio, remera: limpio.arriba.talle || talles.remera || '', buzo: limpio.abrigo.talle || talles.buzo || '', pantalon: limpio.pantalon.talle || talles.pantalon || '' };
}

const ordenTalle = (t = '') => {
  const s = String(t).toUpperCase().trim();
  const letras = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '4XL', '5XL'];
  const i = letras.indexOf(s.replace('2XL', 'XXL').replace('3XL', 'XXXL'));
  if (i >= 0) return i;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? 100 + n : 1000;
};

/** Pedido para el proveedor: una fila por prenda + tipo + bordado + talle con la cantidad y quiénes. personas sin talle aparte. */
export function pedidoProveedor(legajos = [], { piezas = PIEZAS.map((p) => p.key), cantidad = 1 } = {}) {
  const filas = new Map();
  const sinTalle = [];
  for (const l of legajos) {
    if (l.estado && l.estado !== 'activo') continue;
    const eq = equipoDe(l);
    for (const key of piezas) {
      const e = eq[key];
      const pieza = PIEZAS.find((p) => p.key === key);
      if (!e.talle) { sinTalle.push({ nombre: l.nombre, pieza: `${pieza.label} (${e.tipo})` }); continue; }
      const id = `${e.tipo}|${e.bordado}|${e.talle.toUpperCase()}`;
      const fila = filas.get(id) || { prenda: e.tipo, pieza: pieza.label, bordado: e.bordado, talle: e.talle.toUpperCase(), cantidad: 0, personas: [] };
      fila.cantidad += cantidad; fila.personas.push(l.nombre);
      filas.set(id, fila);
    }
  }
  const orden = PIEZAS.flatMap((p) => p.tipos);
  const lista = [...filas.values()].sort((a, b) => orden.indexOf(a.prenda) - orden.indexOf(b.prenda) || a.bordado.localeCompare(b.bordado, 'es') || ordenTalle(a.talle) - ordenTalle(b.talle));
  return { filas: lista, sinTalle, total: lista.reduce((s, f) => s + f.cantidad, 0) };
}

/** Texto para mandar al proveedor (WhatsApp o mail). */
export function textoPedido(pedido, { titulo = 'Pedido de ropa de trabajo · Grupo Poliplast' } = {}) {
  const out = [titulo, ''];
  let actual = '';
  for (const f of pedido.filas) {
    const grupo = `${f.prenda} · bordado ${f.bordado === 'Sin bordado' ? 'sin bordado' : f.bordado}`;
    if (grupo !== actual) { if (actual) out.push(''); out.push(`${grupo}:`); actual = grupo; }
    out.push(`- Talle ${f.talle}: ${f.cantidad}`);
  }
  out.push('', `Total: ${pedido.total} prendas.`);
  return out.join('\n');
}

export function csvPedido(pedido) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return ['Prenda;Bordado;Talle;Cantidad;Personas', ...pedido.filas.map((f) => [f.prenda, f.bordado, f.talle, f.cantidad, f.personas.join(', ')].map(q).join(';'))].join('\n');
}

/** Próxima entrega: la fecha de entrega + N meses (si el mes no tiene ese día, el último del mes). */
export function proximaEntrega(entregada, meses = FRECUENCIA_DEFAULT) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(entregada || ''))) return '';
  const [y, m, d] = entregada.split('-').map(Number);
  const ultimo = new Date(Date.UTC(y, m - 1 + Number(meses) + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + Number(meses), Math.min(d, ultimo))).toISOString().slice(0, 10);
}

/** Razones sociales del grupo (empleador). */
export const RAZONES_SOCIALES = [
  'Poliuretano y Plástico Proyectado (Poliplast)',
  'Foam Factory Latam (COMARG)',
  'David Alejandro Benosilio (Foam Factory)',
  'Poliocho',
];
