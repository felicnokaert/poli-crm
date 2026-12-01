// Control de precios (Felipe, 01/12): «mismo SKU, mismo precio» en todas las empresas (son unidades de negocio, no
// productos distintos). La referencia es el precio minorista de la app (lista vigente, v_precio_minorista). Contabilium
// se revisa contra ella: si no coincide hay que corregirlo allá. Más tranquilo: la app más cara que Mercado Libre o
// Shopify (puede ser una promo). Lógica pura; la pantalla está en Stock → Precios y condiciones → Control de precios.

export const normSku = (sku) => String(sku || '').trim().toUpperCase();
export const TOLERANCIA = 0.05; // ±5 % se considera el mismo precio (redondeos y el dólar del día)
export const RARO = { bajo: 0.5, alto: 2.5 }; // misma regla que «⚠ Precio raro» de Presupuestos y Productos

const ratio = (a, b) => (a > 0 && b > 0 ? a / b : null);
const pct = (r) => (r == null ? null : Math.round((r - 1) * 1000) / 10);
const pctTxt = (r) => `${pct(r) > 0 ? '+' : ''}${pct(r).toLocaleString('es-AR')} %`;

/**
 * lista: [{sku, precio_final_usd, nombre}] (v_precio_minorista) · contabilium: [{sku, company, precio_final}] en pesos
 * ml: [{sku, price, status}] (activas) · shopify: [{sku, price}] · rate: dólar BNA del día.
 * → { filas: [{sku, nombre, app, empresas, problemas:[{tipo, nivel, texto}]}], resumen }
 */
export function controlPrecios({ lista = [], contabilium = [], ml = [], shopify = [], rate = 0 } = {}) {
  const app = new Map(lista.filter((r) => Number(r.precio_final_usd) > 0).map((r) => [normSku(r.sku), r]));
  const porSku = new Map();
  const add = (map, sku, value) => { const k = normSku(sku); if (!k) return; if (!map.has(k)) map.set(k, []); map.get(k).push(value); };
  for (const r of contabilium) if (Number(r.precio_final) > 0) add(porSku, r.sku, { company: r.company || '', ars: Number(r.precio_final) });
  const mlPor = new Map();
  for (const r of ml) if (Number(r.price) > 0 && (!r.status || r.status === 'active')) add(mlPor, r.sku, Number(r.price));
  const shPor = new Map();
  for (const r of shopify) if (Number(r.price) > 0) add(shPor, r.sku, Number(r.price));

  const skus = new Set([...app.keys(), ...porSku.keys()]);
  const filas = [];
  for (const sku of skus) {
    const ref = app.get(sku);
    const appArs = ref && rate > 0 ? Number(ref.precio_final_usd) * rate : null;
    const empresas = porSku.get(sku) || [];
    const problemas = [];
    // 1) mismo SKU con precio distinto entre empresas de Contabilium
    if (empresas.length > 1) {
      const min = Math.min(...empresas.map((e) => e.ars));
      const max = Math.max(...empresas.map((e) => e.ars));
      if (max / min - 1 > TOLERANCIA) problemas.push({ tipo: 'empresas', nivel: 'media', texto: `Distinto entre empresas: ${empresas.map((e) => `${e.company} $ ${Math.round(e.ars).toLocaleString('es-AR')}`).join(' · ')}` });
    }
    // 2) Contabilium contra la app
    if (appArs) {
      for (const e of empresas) {
        const r = ratio(e.ars, appArs);
        if (r == null) continue;
        if (r < RARO.bajo || r > RARO.alto) problemas.push({ tipo: 'raro', nivel: 'alta', company: e.company, texto: `⚠ Precio raro en Contabilium (${e.company}): $ ${Math.round(e.ars).toLocaleString('es-AR')} contra $ ${Math.round(appArs).toLocaleString('es-AR')} de la app (${pctTxt(r)})` });
        else if (Math.abs(r - 1) > TOLERANCIA) problemas.push({ tipo: 'contabilium', nivel: 'media', company: e.company, texto: `Contabilium (${e.company}) no coincide: $ ${Math.round(e.ars).toLocaleString('es-AR')} contra $ ${Math.round(appArs).toLocaleString('es-AR')} de la app (${pctTxt(r)})` });
      }
      // 3) la app más cara que Mercado Libre o Shopify (puede ser promo): aviso tranquilo
      const mlMin = mlPor.has(sku) ? Math.min(...mlPor.get(sku)) : null;
      const shMin = shPor.has(sku) ? Math.min(...shPor.get(sku)) : null;
      if (mlMin && appArs / mlMin - 1 > TOLERANCIA) problemas.push({ tipo: 'canal', nivel: 'baja', texto: `La app está más cara que Mercado Libre: $ ${Math.round(appArs).toLocaleString('es-AR')} contra $ ${Math.round(mlMin).toLocaleString('es-AR')} (¿promo?)` });
      if (shMin && appArs / shMin - 1 > TOLERANCIA) problemas.push({ tipo: 'canal', nivel: 'baja', texto: `La app está más cara que Shopify: $ ${Math.round(appArs).toLocaleString('es-AR')} contra $ ${Math.round(shMin).toLocaleString('es-AR')} (¿promo?)` });
    } else if (empresas.length && !ref) {
      problemas.push({ tipo: 'sin-lista', nivel: 'baja', texto: 'Está en Contabilium pero no tiene precio minorista en la app' });
    }
    if (problemas.length) filas.push({ sku, nombre: ref?.nombre || '', app: appArs, appUsd: ref ? Number(ref.precio_final_usd) : null, empresas, problemas });
  }
  const orden = { alta: 0, media: 1, baja: 2 };
  const peor = (f) => Math.min(...f.problemas.map((p) => orden[p.nivel]));
  filas.sort((a, b) => peor(a) - peor(b) || a.sku.localeCompare(b.sku));
  const cuenta = (tipo) => filas.filter((f) => f.problemas.some((p) => p.tipo === tipo)).length;
  return { filas, resumen: { raro: cuenta('raro'), contabilium: cuenta('contabilium'), empresas: cuenta('empresas'), canal: cuenta('canal'), sinLista: cuenta('sin-lista') } };
}

/** Avisos para «Qué atender hoy» (crm_alerts): uno por tipo, con los 5 primeros como ejemplo. */
export function alertasDePrecios(control) {
  const ej = (tipo) => control.filas.filter((f) => f.problemas.some((p) => p.tipo === tipo)).slice(0, 5).map((f) => f.sku).join(', ');
  const r = control.resumen;
  const out = [];
  if (r.raro) out.push({ type: 'precio-raro-contabilium', entity_id: 'todos', severity: 'alta', title: `${r.raro} producto${r.raro === 1 ? '' : 's'} con precio raro en Contabilium`, detail: `Corregirlo en Contabilium. Ej.: ${ej('raro')}`, link: { view: 'stock' } });
  if (r.contabilium) out.push({ type: 'precio-contabilium-distinto', entity_id: 'todos', severity: 'media', title: `${r.contabilium} precio${r.contabilium === 1 ? '' : 's'} de Contabilium no coinciden con la app`, detail: `Ej.: ${ej('contabilium')}`, link: { view: 'stock' } });
  if (r.empresas) out.push({ type: 'precio-entre-empresas', entity_id: 'todos', severity: 'media', title: `${r.empresas} SKU con precio distinto entre empresas`, detail: `Mismo SKU, mismo precio. Ej.: ${ej('empresas')}`, link: { view: 'stock' } });
  if (r.canal) out.push({ type: 'precio-app-mas-cara', entity_id: 'todos', severity: 'baja', title: `${r.canal} producto${r.canal === 1 ? '' : 's'} más caros en la app que en ML o Shopify`, detail: `Puede ser una promo. Ej.: ${ej('canal')}`, link: { view: 'stock' } });
  return out;
}

const celda = (v) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function csvControl(filas = []) {
  return '﻿' + [['SKU', 'Producto', 'App ($)', 'Contabilium por empresa', 'Problemas'], ...filas.map((f) => [f.sku, f.nombre, f.app ? Math.round(f.app) : '', f.empresas.map((e) => `${e.company} ${Math.round(e.ars)}`).join(' / '), f.problemas.map((p) => p.texto).join(' | ')])].map((r) => r.map(celda).join(';')).join('\n');
}
