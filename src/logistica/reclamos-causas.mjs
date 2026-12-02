// 02/12 (Felipe, para Gerencia: «que vincule etiqueta + reclamo + publicación y diga POR QUÉ: ¿el SKU está mal?, ¿el título
// no es claro?, ¿se preparó mal? Aunque el reclamo esté resuelto, saber cuáles son los inconvenientes y qué hacer»).
// La app SUGIERE la causa sola (diagnosticar) con lo que ya tiene; Diego / Gerencia la confirman o corrigen (motivo_real).
// Lógica pura: la usan Reclamos.jsx (casos y reporte por publicación) y los tests.

export const MOTIVOS_REALES = [
  ['titulo_confuso', 'Título confuso'],
  ['sku_mal_cargado', 'SKU mal cargado'],
  ['error_venta', 'Error de la venta (pedido o remito cargado mal)'],
  ['mal_preparado', 'Mal preparado'],
  ['embalaje', 'Embalaje'],
  ['transporte', 'Transporte / demora'],
  ['falla_producto', 'Falla del producto'],
  ['arrepentido', 'Arrepentido / error del cliente'],
  ['otro', 'Otro'],
];
// Los valores de la primera versión (por si ya se cargó alguno).
const MOTIVOS_VIEJOS = { producto_equivocado: 'mal_preparado', variante_equivocada: 'mal_preparado', cantidad: 'mal_preparado', faltante: 'mal_preparado', error_cliente: 'arrepentido' };
export const causaNormal = (c) => MOTIVOS_VIEJOS[c] || c || '';
// 02/12 (Felipe: Diego, Jefe de Logística, «ve si el error fue del preparador o del vendedor»): de quién fue, por causa.
// Vendedor = la publicación o la venta (título, SKU, pedido o remito cargado mal); Preparador = el depósito (contenido,
// cantidad, embalaje).
export const RESPONSABLES = [
  ['vendedor', 'Vendedor / publicación'],
  ['preparador', 'Preparador / depósito'],
  ['transporte', 'Transporte'],
  ['proveedor', 'Producto / proveedor'],
  ['cliente', 'Cliente'],
  ['otro', 'Sin definir'],
];
const RESPONSABLE_DE = { titulo_confuso: 'vendedor', sku_mal_cargado: 'vendedor', error_venta: 'vendedor', mal_preparado: 'preparador', embalaje: 'preparador', transporte: 'transporte', falla_producto: 'proveedor', arrepentido: 'cliente', otro: 'otro' };
export const responsableDe = (causa) => RESPONSABLE_DE[causaNormal(causa)] || 'otro';
export const nombreResponsable = (id) => (RESPONSABLES.find(([k]) => k === id) || RESPONSABLES[RESPONSABLES.length - 1])[1];
export const nombreCausa = (c) => (MOTIVOS_REALES.find(([id]) => id === causaNormal(c)) || [])[1] || 'Sin causa';

const QUE_HACER = {
  titulo_confuso: 'Corregir el título de la publicación para que no nombre otra variante.',
  sku_mal_cargado: 'Corregir el SKU de la publicación o de la variación.',
  error_venta: 'Hablar con el vendedor: revisar cómo se cargó el pedido o el remito.',
  mal_preparado: 'Revisar el contenido contra la etiqueta antes de cerrar la caja.',
  embalaje: 'Reforzar el embalaje de este producto.',
  transporte: 'Revisar con el transporte o la colecta.',
  falla_producto: 'Revisar el lote o el proveedor.',
  arrepentido: 'Nada que corregir en el depósito.',
  otro: '',
};

const sinTilde = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const COLORES = ['blanco', 'negro', 'rojo', 'azul', 'verde', 'amarillo', 'gris', 'celeste', 'naranja', 'marron', 'rosa', 'violeta', 'transparente', 'natural', 'beige', 'plateado', 'dorado', 'bordo'];
// Código de color al final del primer tramo del SKU (BLRO = balde rojo, BLBL = balde blanco, BLNE = balde negro).
const COD_COLOR = { BL: 'blanco', NE: 'negro', RO: 'rojo', AZ: 'azul', VE: 'verde', AM: 'amarillo', GR: 'gris', CE: 'celeste', NA: 'naranja' };
const raiz = (c) => c.replace(/o$/, '');
export const coloresEn = (t) => { const s = ` ${sinTilde(t)} `; return COLORES.filter((c) => new RegExp(`[^a-z]${raiz(c)}(o|a|os|as|es|e)?[^a-z]`).test(s)); };
const valorVariacion = (v = '') => String(v).split('·').map((x) => x.split(':').slice(1).join(':').trim()).filter(Boolean).join(' / ');
const cap = (t) => String(t).charAt(0).toUpperCase() + String(t).slice(1);

/** Causa probable y qué hacer: { causa, porque, queHacer, confirmada }. Con motivo_real cargado, manda ese. */
export function diagnosticar(r = {}) {
  const d = diagnosticarCausa(r);
  return { ...d, responsable: responsableDe(d.causa) };
}
function diagnosticarCausa(r = {}) {
  const lineas = Array.isArray(r.lineas) ? r.lineas : [];
  const cod = String(r.motivo_codigo || '');
  const texto = sinTilde(`${r.motivo_cliente || ''} ${r.resumen || ''}`);
  const fin = (causa, porque, queHacer) => ({ causa, porque, queHacer, confirmada: false });
  let sug = null;
  if (r.categoria === 'envio') sug = fin('transporte', 'El paquete no llegó o llegó tarde.', 'Revisar con el transporte o la colecta; no es un error del depósito.');
  else if (r.categoria === 'producto') sug = fin('falla_producto', 'El cliente dice que el producto no funciona o tiene una falla.', 'Revisar el lote o el proveedor de este producto.');
  else if (r.categoria === 'arrepentido') sug = fin('arrepentido', 'Llegó bien pero el cliente no lo quiere.', 'Nada que corregir en el depósito; ver si la publicación explica bien el producto.');
  if (!sug) {
    for (const l of lineas) {
      const vendido = String(l.sku || '').toUpperCase().replace(/\s/g, '');
      // Se escaneó un SKU distinto al vendido
      if (l.sku_escaneado && vendido && String(l.sku_escaneado).toUpperCase().replace(/\s/g, '') !== vendido) {
        sug = fin('sku_mal_cargado', `Se vendió ${l.sku} y se escaneó ${l.sku_escaneado}.`, `Revisar el SKU de la publicación${l.item_id ? ` ${l.item_id}` : ''} y de su variación.`);
        break;
      }
      const elegidos = coloresEn(valorVariacion(l.variacion));
      if (!elegidos.length) continue;
      // El SKU dice otro color que la variación (variación Rojo con SKU BLBL…)
      const tramo = vendido.split('-')[0];
      const delSku = tramo.length === 4 ? COD_COLOR[tramo.slice(2)] : null;
      if (delSku && !elegidos.includes(delSku)) {
        sug = fin('sku_mal_cargado', `La variación elegida es ${cap(elegidos[0])} pero el SKU ${l.sku} es de ${delSku}.`, `Corregir el SKU de la variación ${cap(elegidos[0])}${l.item_id ? ` en ${l.item_id}` : ''}.`);
        break;
      }
      // El título nombra otro color que el elegido (caso baldes: título «Blanco», variación «Rojo»)
      const delTitulo = coloresEn(l.titulo);
      if (delTitulo.length && !delTitulo.some((c) => elegidos.includes(c))) {
        sug = fin('titulo_confuso', `El título dice «${cap(delTitulo[0])}» y el cliente eligió «${cap(elegidos[0])}».`, `Cambiar el título${l.item_id ? ` de ${l.item_id}` : ''}: sacar «${cap(delTitulo[0])}», se vende en varios colores. Mientras tanto, preparar mirando la variación.`);
        break;
      }
    }
  }
  if (!sug && (/broken|damaged|mensaje_roto/.test(cod) || /\b(roto|rota|rotos|danad|abiert|derram|se salio)/.test(texto))) sug = fin('embalaje', 'Llegó roto, abierto o derramado.', 'Reforzar el embalaje de este producto (protección interna, cinta, separadores).');
  if (!sug && /missing|incomplete|mensaje_faltante/.test(cod)) sug = fin('mal_preparado', 'Faltaron unidades, partes o accesorios.', 'Contar las unidades y revisar que el kit esté completo antes de cerrar la caja.');
  if (!sug && /different|mensaje_otro|mensaje_color/.test(cod)) sug = fin('mal_preparado', 'Le llegó otro producto o variante, con la etiqueta correcta.', 'Revisar el contenido contra la etiqueta (y la variación elegida) antes de cerrar la caja.');
  if (!sug && (r.tipo === 'manual' || r.tipo === 'mensaje' || r.categoria === 'preparacion')) sug = fin('mal_preparado', 'Problema avisado en la preparación.', 'Revisar con quien lo preparó.');
  if (!sug) sug = fin('otro', '', '');
  if (!r.motivo_real) return sug;
  const real = causaNormal(r.motivo_real);
  return real === sug.causa ? { ...sug, confirmada: true } : { causa: real, porque: '', queHacer: QUE_HACER[real] || '', confirmada: true };
}

/** Reporte para Gerencia: por publicación (MLA + título + SKU), cuántos problemas y de qué causa, y qué hacer. mes = 'AAAA-MM' o ''. */
export function porPublicacion(filas = [], mes = '') {
  const grupos = new Map();
  for (const r of filas) {
    if (mes && String(r.fecha || '').slice(0, 7) !== mes) continue;
    const d = diagnosticar(r);
    const lineas = (r.lineas || []).length ? r.lineas : [{ item_id: '', titulo: 'Sin publicación', sku: '' }];
    for (const l of lineas.slice(0, 3)) {
      const k = l.item_id || l.sku || l.titulo;
      if (!grupos.has(k)) grupos.set(k, { item_id: l.item_id || '', titulo: l.titulo || '', sku: l.sku || '', cuenta: r.cuenta || '', total: 0, causas: {}, acciones: new Map(), ultimo: '', casos: [] });
      const g = grupos.get(k);
      g.total += 1;
      g.casos.push({ r, l, d, escaneo: filaEscaneo(r, l) });
      g.causas[d.causa] = (g.causas[d.causa] || 0) + 1;
      if (d.queHacer) g.acciones.set(d.queHacer, (g.acciones.get(d.queHacer) || 0) + 1);
      if (String(r.fecha || '') > g.ultimo) g.ultimo = String(r.fecha || '');
    }
  }
  return [...grupos.values()].map(({ acciones, ...g }) => ({
    ...g,
    principal: Object.entries(g.causas).sort((a, b) => b[1] - a[1])[0]?.[0] || 'otro',
    accion: [...acciones.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '',
  })).sort((a, b) => b.total - a.total || b.ultimo.localeCompare(a.ultimo));
}

/** 02/12 (Felipe): la misma fila que la pestaña «Etiquetas escaneadas» del archivo en vivo (Fecha, Hora, Envío, Escaneó,
 *  Depósito, Empresa, SKU, Título, Publicación, Link, Cant., Estado), para ver escaneo + reclamo + publicación juntos. */
export function filaEscaneo(r = {}, l = {}) {
  const t = r.preparado_at ? new Date(r.preparado_at) : null;
  const zona = { timeZone: 'America/Argentina/Buenos_Aires' };
  return {
    fecha: t ? t.toLocaleDateString('es-AR', { ...zona, day: '2-digit', month: '2-digit', year: 'numeric' }) : '',
    hora: t ? t.toLocaleTimeString('es-AR', { ...zona, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) : '',
    envio: r.shipment_id || '', escaneo: r.preparo || '', deposito: r.deposito || '', empresa: r.cuenta || '',
    sku: l.sku_escaneado || l.sku || '', titulo: l.titulo || '', publicacion: l.item_id || '',
    link: l.item_id ? `https://articulo.mercadolibre.com.ar/${String(l.item_id).replace(/^MLA/, 'MLA-')}` : '',
    cant: l.qty ?? '', estado: r.preparo ? 'Preparado' : 'Sin escaneo',
  };
}

/** Totales por responsable en el período: [[id, nombre, n]]. */
export function porResponsable(filas = [], mes = '') {
  const out = {};
  for (const r of filas) { if (mes && String(r.fecha || '').slice(0, 7) !== mes) continue; const k = diagnosticar(r).responsable; out[k] = (out[k] || 0) + 1; }
  return RESPONSABLES.map(([id, t]) => [id, t, out[id] || 0]).filter(([, , n]) => n);
}

/** Totales por causa en el período. */
export function porCausa(filas = [], mes = '') {
  const out = {};
  for (const r of filas) { if (mes && String(r.fecha || '').slice(0, 7) !== mes) continue; const c = diagnosticar(r).causa; out[c] = (out[c] || 0) + 1; }
  return MOTIVOS_REALES.map(([id, t]) => [id, t, out[id] || 0]).filter(([, , n]) => n);
}

/** Meses con casos, el más nuevo primero ('AAAA-MM'). */
export const mesesDe = (filas = []) => [...new Set(filas.map((r) => String(r.fecha || '').slice(0, 7)).filter(Boolean))].sort().reverse();
