// Precios de los presupuestos de obra (9/12, Felipe). Se editan en Producción → Políticas y ajustes → «Precios de los
// presupuestos de obra» (administradores y Gerencia) y se guardan dentro de la configuración de Producción
// (crm_system_status 'produccion-config', clave `obra`). Sin migración.
//
// - Carrozados: LISTA de precios FINALES con IVA, en USD al dólar oficial billete BNA (lista de Felipe del 9/12). Los
//   furgones grandes (Sprinter, Transit, Daily, Boxer) van por LARGO, medido del chapón de atrás hasta el final del
//   carrozado. Fuera de la lista: valor por m² de caja (si está cargado) o regla de tres por largo con la escala (estimado).
//   Puertas: adicional por puerta según el herraje. Congelado (10/12, Felipe): se cobra aparte la puerta con herraje y módulo de cierre hermético; el resto es casi igual que fresco.
//   11/12 (Felipe): la puerta hermética vale lo del herraje de la hoja de carrozados, por puerta (galvanizado / inoxidable).
// - Espuma proyectada como SERVICIO: precio por m² cobrado (de fábrica USD 13) o por m³, desarrollo por superficie
//   irregular, grupo electrógeno si el cliente no tiene trifásica y traslado.

export const CARROZADO_LISTA = [
  { id: 'kangoo', label: 'Renault Kangoo', precio: 2989, tamano: 'chico' },
  { id: 'fiorino', label: 'Fiat Fiorino', precio: 2989, tamano: 'chico' },
  { id: 'partner', label: 'Peugeot Partner', precio: 2989, tamano: 'chico' },
  { id: 'berlingo', label: 'Citroën Berlingo', precio: 2989, tamano: 'chico' },
  { id: 'partner-nueva', label: 'Peugeot Partner línea nueva', precio: 3580, tamano: 'chico' },
  { id: 'berlingo-nueva', label: 'Citroën Berlingo línea nueva', precio: 3580, tamano: 'chico' },
  { id: 'expert', label: 'Peugeot Expert', precio: 4089, tamano: 'mediano' },
  { id: 'jumpy', label: 'Citroën Jumpy', precio: 4089, tamano: 'mediano' },
  { id: 'jumper', label: 'Citroën Jumper', precio: 4089, tamano: 'mediano' },
  { id: 'vito', label: 'Mercedes Vito', precio: 4719, tamano: 'mediano' },
  { id: 'hiace', label: 'Toyota Hiace', precio: 5840, tamano: 'mediano' },
];
// Mercedes Sprinter, Ford Transit, Iveco Daily y Peugeot Boxer: por largo (m, del chapón de atrás al final del carrozado).
export const CARROZADO_LARGO_VEHICULOS = 'Mercedes Sprinter / Ford Transit / Iveco Daily / Peugeot Boxer';
export const CARROZADO_LARGOS = [
  { hasta: 2.5, precio: 5349 },
  { hasta: 3, precio: 6769 },
  { hasta: 3.3, precio: 7149 },
  { hasta: 3.6, precio: 7469 },
  { hasta: 4.2, precio: 8509 },
  { hasta: 4.7, precio: 9545 },
];

export const OBRA_PRECIOS = {
  carrozadoLista: CARROZADO_LISTA,
  carrozadoLargos: CARROZADO_LARGOS,
  puertaGalvanizado: 770, // por puerta, final con IVA
  puertaInoxidable: 1200,
  congeladoAdicional: 0, // otro adicional opcional; 0 = no va (lo que se cobra es la puerta hermética)
  cajaPrecioM2: 0, // para cajas fuera de la lista: USD por m² de caja (final con IVA). 0 = usar la regla de tres por largo
  espumaPrecioM2: 13, // USD por m² cobrado (sin IVA), en 25 mm de espesor (Felipe 10/12)
  espumaPrecioM2Mayor: 12, // USD por m² (sin IVA) cuando la obra pasa los m² de espumaUmbralM2
  espumaUmbralM2: 100, // Felipe 10/12: más de 100 m² (en 25 mm) baja a USD 12. 0 = no baja
  espumaEspesorBaseMm: 25, // el precio por m² es para este espesor
  espumaPrecioM3: 0, // USD por m³ (sin IVA). 0 = a cargar
  grupoElectrogeno: 200, // Felipe 11/12: USD 200 por obra (sin IVA) + combustible aparte (variable)
  grupoMoneda: 'USD',
};

const num = (value) => {
  const parsed = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
};
const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
const round = (value, digits = 2) => Math.round(Number(value || 0) * 10 ** digits) / 10 ** digits;

/** Mezcla lo guardado con los valores de fábrica (precios ≥ 0; listas válidas). */
export function mergeObraPrecios(saved) {
  const base = structuredClone(OBRA_PRECIOS);
  if (!isObject(saved)) return base;
  const out = { ...base };
  for (const key of ['puertaGalvanizado', 'puertaInoxidable', 'congeladoAdicional', 'cajaPrecioM2', 'espumaPrecioM2', 'espumaPrecioM2Mayor', 'espumaUmbralM2', 'espumaEspesorBaseMm', 'espumaPrecioM3', 'grupoElectrogeno']) {
    if (saved[key] !== undefined && saved[key] !== '' && num(saved[key]) >= 0) out[key] = num(saved[key]);
  }
  if (saved.grupoMoneda === 'ARS' || saved.grupoMoneda === 'USD') out.grupoMoneda = saved.grupoMoneda;
  if (Array.isArray(saved.carrozadoLista) && saved.carrozadoLista.length) {
    out.carrozadoLista = saved.carrozadoLista.filter((item) => item && item.id && item.label).map((item) => ({ id: String(item.id), label: String(item.label), precio: num(item.precio), tamano: ['chico', 'mediano', 'grande', 'caja'].includes(item.tamano) ? item.tamano : 'mediano' }));
  }
  if (Array.isArray(saved.carrozadoLargos) && saved.carrozadoLargos.length) {
    const tiers = saved.carrozadoLargos.map((item) => ({ hasta: num(item?.hasta), precio: num(item?.precio) })).filter((item) => item.hasta > 0).sort((a, b) => a.hasta - b.hasta);
    if (tiers.length) out.carrozadoLargos = tiers;
  }
  return out;
}

/**
 * Precio de lista de un carrozado. input: { vehiculo: id | 'largo' | 'otro', largo, ancho, alto }.
 * Devuelve { precio (final con IVA, USD), label, tamano, estimado, detalle, warning } o { error }.
 */
export function carrozadoPrecio(input = {}, precios = OBRA_PRECIOS) {
  const p = mergeObraPrecios(precios);
  const vehiculo = String(input.vehiculo || '');
  const item = p.carrozadoLista.find((entry) => entry.id === vehiculo);
  if (item) {
    if (!(item.precio > 0)) return { error: `${item.label} no tiene precio cargado en la lista.` };
    return { precio: item.precio, label: item.label, tamano: item.tamano, estimado: false, detalle: 'precio de lista' };
  }
  const largo = num(input.largo);
  const tiers = p.carrozadoLargos;
  if (vehiculo === 'largo') {
    if (!(largo > 0)) return { error: 'Cargá el largo (del chapón de atrás hasta el final del carrozado).' };
    const tier = tiers.find((entry) => largo <= entry.hasta + 1e-9);
    const tamano = largo > 3 ? 'grande' : 'mediano';
    if (tier) return { precio: tier.precio, label: `${CARROZADO_LARGO_VEHICULOS} · hasta ${String(tier.hasta).replace('.', ',')} m`, tamano, estimado: false, detalle: `largo ${String(largo).replace('.', ',')} m → tramo «hasta ${String(tier.hasta).replace('.', ',')} m»` };
    const last = tiers[tiers.length - 1];
    const precio = round(last.precio * largo / last.hasta, 0);
    return { precio, label: `${CARROZADO_LARGO_VEHICULOS} · ${String(largo).replace('.', ',')} m`, tamano: 'grande', estimado: true, detalle: `más largo que la lista: regla de tres con el tramo de ${String(last.hasta).replace('.', ',')} m (USD ${last.precio})`, warning: 'Precio ESTIMADO (fuera de la lista): confirmalo con Ezequiel.' };
  }
  // Otra caja (no es de los vehículos de la lista).
  const ancho = num(input.ancho);
  const alto = num(input.alto);
  if (p.cajaPrecioM2 > 0 && largo > 0 && ancho > 0 && alto > 0) {
    const m2 = round(2 * (largo * ancho + largo * alto + ancho * alto), 2);
    return { precio: round(m2 * p.cajaPrecioM2, 0), label: `Caja de ${String(largo).replace('.', ',')} × ${String(ancho).replace('.', ',')} × ${String(alto).replace('.', ',')} m`, tamano: largo > 3 ? 'grande' : 'mediano', estimado: true, detalle: `${String(m2).replace('.', ',')} m² de caja × USD ${p.cajaPrecioM2} por m²`, warning: 'Precio ESTIMADO (caja fuera de la lista): confirmalo con Ezequiel.' };
  }
  if (!(largo > 0)) return { error: p.cajaPrecioM2 > 0 ? 'Cargá largo, ancho y alto de la caja.' : 'Cargá el largo de la caja (se estima con la escala de la lista).' };
  // Regla de tres con el tramo de la escala más cercano por arriba (o el último).
  const tier = tiers.find((entry) => largo <= entry.hasta + 1e-9) || tiers[tiers.length - 1];
  const precio = round(tier.precio * largo / tier.hasta, 0);
  return { precio, label: `Caja de ${String(largo).replace('.', ',')} m de largo`, tamano: largo > 3 ? 'grande' : largo > 2 ? 'mediano' : 'chico', estimado: true, detalle: `regla de tres con el tramo de ${String(tier.hasta).replace('.', ',')} m (USD ${tier.precio})`, warning: 'Precio ESTIMADO (caja fuera de la lista, regla de tres por largo): confirmalo con Ezequiel.' };
}

/**
 * Volumen de espuma: m³ directo o m² × espesor (mm). Devuelve m³ (0 si falta el dato).
 */
export function espumaVolumen(input = {}) {
  const m3 = num(input.m3);
  if (m3 > 0) return round(m3, 3);
  const m2 = num(input.m2);
  const mm = num(input.espesorMm);
  return m2 > 0 && mm > 0 ? round(m2 * mm / 1000, 3) : 0;
}

/** Precio por m² de la aplicación de espuma (10/12, Felipe): USD 13 + IVA en 25 mm; si la obra supera el umbral de m²,
 * USD 12 + IVA. Sin umbral cargado (0) no baja. */
export function espumaPrecioM2(m2, precios = OBRA_PRECIOS) {
  const umbral = num(precios.espumaUmbralM2);
  const mayor = num(precios.espumaPrecioM2Mayor);
  if (umbral > 0 && mayor > 0 && num(m2) > umbral) return { precio: mayor, mayor: true, umbral };
  return { precio: num(precios.espumaPrecioM2), mayor: false, umbral };
}
