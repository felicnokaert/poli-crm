// Presupuesto de obra (7/12, Felipe): un TIPO dentro de Presupuestos para los servicios de Imperpur (obras de poliurea,
// espuma proyectada, carrozados y frigoríficos/cámaras). Reemplaza la planilla «Presupuesto Imperpur» de Ezequiel.
// Lógica pura (sin red): materiales con las calculadoras que ya existen (Krypton, spray 618-SP, receta de carrozado de
// Producción), renglones de mano de obra, traslado y otros, margen %, IVA 21 % o 10,5 % por renglón, total en USD y en
// pesos al dólar BNA, alcance y condiciones, texto para WhatsApp y renglones para guardar en sales_quotes (así suma
// en el Embudo). TODOS los consumos, rendimientos y tarifas de fábrica son ESTIMADOS a validar con Ezequiel.
import { kryptonQuote } from './assistant-krypton.mjs';
import { sprayQuote, SUBSTRATES } from './assistant-spray.mjs';
import { pickRow, usd, ars } from './quote-model.mjs';
import { DEFAULT_CONFIG, computeRecipe, estimatedHours, presetById, promiseDate, dmy, FRIO } from './produccion.mjs';
import { carrozadoPrecio, espumaPrecioM2, espumaVolumen, mergeObraPrecios } from './obra-precios.mjs';

export const OBRA_TYPES = [
  ['poliurea', 'Obra de poliurea (Krypton)'],
  ['espuma', 'Espuma de poliuretano proyectada'],
  ['carrozado', 'Carrozado'],
  ['frigorifico', 'Frigorífico o cámara (paneles)'],
];
export const obraTypeLabel = (id) => OBRA_TYPES.find(([key]) => key === id)?.[1] || 'Obra';

export const LINE_KINDS = [
  ['servicio', 'Trabajo'],
  ['material', 'Materiales'],
  ['mano_obra', 'Mano de obra'],
  ['traslado', 'Traslado y viáticos'],
  ['otros', 'Otros'],
];
export const kindLabel = (id) => LINE_KINDS.find(([key]) => key === id)?.[1] || 'Otros';
export const IVA_OPTIONS = [[0.21, '21 %'], [0.105, '10,5 %']];

// Valores de fábrica (a confirmar con Ezequiel). Sin tarifa de mano de obra cargada no se inventa: queda en 0 con aviso.
export const OBRA_DEFAULTS = {
  margenPct: 30,
  desperdicioPct: 10,
  tarifaHora: 0,
  tarifaMoneda: 'ARS',
  personas: 2,
  poliureaM2Hora: 8, // m² por hora de una cuadrilla (imprimación + poliurea + top)
  frigorificoM2Hora: 2, // m² de panel colocados por hora de una cuadrilla
  validezDias: 15,
  formaPago: '50 % de anticipo para reservar el turno y 50 % contra entrega.',
};

// Productos del catálogo que usa cada cálculo (SKU del cotizador). Precios por kit o por kg según la lista.
export const OBRA_SKUS = {
  imprimacion: 'KR-IMPRIMACIONGC-15KG-1',
  poliureaA: 'KR-COLDPOLIU-A-1',
  poliureaB: 'KR-COLDPOLIU-B-1',
  top: 'KR-IMPERMAX-22.5KG-1',
  espuma: 'SP-618',
  smallKit: (m2, conTop) => `KT-KRYPTON-PUFRIA-${m2}M2-${conTop ? 'C' : 'S'}/MEM-1`,
};

// Ficha 618-SP (relación en peso y tambores) tal como la usa el cálculo de spray del asistente.
export const FICHA_618 = { title: '618-SP', ratio: { poliol: 100, iso: 110 }, drumPoliol: 220, drumIso: 250 };

const num = (value) => {
  const parsed = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
};
const round = (value, digits = 2) => Math.round(Number(value || 0) * 10 ** digits) / 10 ** digits;
const fmt = (value, digits = 1) => Number(round(value, digits)).toLocaleString('es-AR', { maximumFractionDigits: digits });
let seq = 0;
const lineKey = (prefix = 'l') => { seq += 1; return `${prefix}-${Date.now().toString(36)}-${seq}`; };

export function newLine(kind = 'otros', patch = {}) {
  const margen = kind === 'mano_obra' || kind === 'otros';
  return { key: lineKey(kind), kind, name: '', sku: '', unit: kind === 'mano_obra' ? 'h' : 'u', quantity: 1, base: 0, baseSource: 'a mano', currency: 'USD', margen, iva: 0.21, note: '', ...patch };
}

// ---- Materiales por tipo de obra ----------------------------------------------------------------------------------
// Devuelve { materials: [renglones], horas, resumen: [texto], warnings: [texto], plan: {tipo, ...} para la fecha }.
export function obraMaterials(tipo, input = {}, { config = DEFAULT_CONFIG, costs = {}, rate = 0, defaults = OBRA_DEFAULTS } = {}) {
  const d = { ...OBRA_DEFAULTS, ...defaults };
  const personas = Math.max(1, num(input.personas) || d.personas);
  const desperdicio = Math.max(0, num(input.desperdicioPct ?? d.desperdicioPct)) / 100;
  const warnings = [];
  const resumen = [];
  const materials = [];
  const mat = (patch) => materials.push(newLine('material', { margen: false, baseSource: 'sin precio', ...patch }));

  if (tipo === 'poliurea') {
    const m2 = num(input.m2);
    if (!(m2 > 0)) return { materials, horas: 0, resumen, warnings: ['Cargá los m² de la obra.'], plan: null };
    const system = input.system || 'con_top';
    const m2Eff = round(m2 * (1 + desperdicio), 2);
    const q = kryptonQuote({ m2: m2Eff, system });
    resumen.push(`${fmt(m2)} m² + ${fmt(desperdicio * 100, 0)} % de desperdicio = ${fmt(m2Eff)} m². ${q.label}.`);
    for (const row of q.rows) resumen.push(`${row.step} ${row.name}: ${fmt(row.kgToUse)} kg a usar → ${row.kitLabel} (sobran ${fmt(row.leftoverKg)} kg).`);
    if (q.small && (system === 'con_top' || system === 'sin_top')) {
      mat({ name: `Kit Krypton ${q.smallM2} m² ${system === 'con_top' ? 'con top' : 'sin top'}`, sku: OBRA_SKUS.smallKit(q.smallM2, system === 'con_top'), unit: 'kit', quantity: 1 });
    } else {
      for (const row of q.rows) {
        if (row.key === 'imprimacion') mat({ name: 'Imprimación GC (epoxi) kit 15 kg', sku: OBRA_SKUS.imprimacion, unit: 'kit', quantity: q.small ? Math.ceil(row.closedKg / 15) || 1 : row.kits });
        if (row.key === 'poliurea') {
          const kits = q.small ? 1 : row.kits;
          mat({ name: 'Cold Poliurea parte A', sku: OBRA_SKUS.poliureaA, unit: 'kg', quantity: round(kits * 25, 2) });
          mat({ name: 'Cold Poliurea parte B', sku: OBRA_SKUS.poliureaB, unit: 'kg', quantity: round(kits * 1.5, 2) });
        }
        if (row.key === 'top') mat({ name: 'Impermax Aqua (top) 22,5 kg', sku: OBRA_SKUS.top, unit: 'balde', quantity: q.small ? 1 : row.kits });
      }
    }
    const horas = round((m2 / Math.max(0.5, num(input.m2Hora) || d.poliureaM2Hora)) * personas, 1);
    resumen.push(`Mano de obra: ${fmt(m2)} m² ÷ ${fmt(num(input.m2Hora) || d.poliureaM2Hora)} m²/h × ${personas} personas = ${fmt(horas)} h.`);
    return { materials, horas, resumen, warnings, plan: null };
  }

  if (tipo === 'espuma') {
    const precios = mergeObraPrecios(config.obra);
    const porVolumen = input.medida === 'volumen';
    // 9/12 (Felipe): SERVICIO para el vendedor (precio por m² o por m³ cobrado + desarrollo + grupo electrógeno +
    // traslado; el total sale directo, sin consumos) o CÁLCULO DE MATERIAL (interno). Nunca se nombra el código del
    // sistema en lo que ve el cliente: «Trabajo de espuma de poliuretano proyectada».
    if ((input.modoEspuma || 'servicio') === 'servicio') {
      const desarrollo = Math.max(0, num(input.desarrolloPct)) / 100;
      const cantidad = porVolumen ? espumaVolumen(input) : num(input.m2);
      if (!(cantidad > 0)) return { materials, horas: 0, resumen, warnings: [porVolumen ? 'Cargá los m³, o los m² y el espesor en mm.' : 'Cargá los m² de la obra.'], plan: null, servicio: true };
      const unidad = porVolumen ? 'm³' : 'm²';
      const tramo = porVolumen ? null : espumaPrecioM2(cantidad, precios);
      const precio = num(input.precioServicio) > 0 ? num(input.precioServicio) : (porVolumen ? precios.espumaPrecioM3 : tramo.precio);
      const lines = [];
      const line = (kind, patch) => lines.push(newLine(kind, { margen: false, iva: 0.21, currency: 'USD', ...patch }));
      line('servicio', { name: 'Trabajo de espuma de poliuretano proyectada', unit: unidad, quantity: round(cantidad, 3), base: precio, baseSource: precio > 0 ? 'tarifa' : 'sin precio' });
      if (desarrollo > 0) line('servicio', { name: `Desarrollo por superficie irregular (${fmt(desarrollo * 100, 0)} %)`, unit: unidad, quantity: round(cantidad * desarrollo, 3), base: precio, baseSource: precio > 0 ? 'tarifa' : 'sin precio' });
      if (input.trifasica === 'no') {
        const grupo = num(input.grupoMonto) > 0 ? num(input.grupoMonto) : precios.grupoElectrogeno;
        line('otros', { name: 'Grupo electrógeno (el lugar no tiene trifásica; combustible aparte)', unit: 'obra', quantity: 1, base: grupo, currency: (input.grupoMoneda || precios.grupoMoneda) === 'ARS' ? 'ARS' : 'USD', baseSource: grupo > 0 ? 'tarifa' : 'sin precio' });
        if (!(grupo > 0)) warnings.push('Cargá el monto del grupo electrógeno.');
        warnings.push('El combustible del grupo electrógeno va aparte: depende de lo que consuma la obra (sumalo en «Otros» si ya lo sabés).');
      }
      line('traslado', { name: 'Traslado y viáticos', unit: 'viaje', quantity: 1, base: num(input.trasladoMonto), currency: input.trasladoMoneda === 'USD' ? 'USD' : 'ARS', baseSource: num(input.trasladoMonto) > 0 ? 'a mano' : 'sin precio' });
      if (!(precio > 0)) warnings.push(`Cargá el precio por ${unidad}.`);
      resumen.push(`${fmt(cantidad, 3)} ${unidad} × USD ${fmt(precio, 2)} sin IVA${desarrollo > 0 ? ` + ${fmt(desarrollo * 100, 0)} % de desarrollo` : ''}. No muestra consumos de material.`);
      if (!porVolumen && !(num(input.precioServicio) > 0)) {
        resumen.push(`Precio por m² para ${fmt(precios.espumaEspesorBaseMm, 0)} mm de espesor${tramo.mayor ? ` (más de ${fmt(tramo.umbral, 0)} m²: USD ${fmt(tramo.precio, 2)})` : ''}.`);
        if (!(tramo.umbral > 0)) warnings.push(`Desde cuántos m² baja a USD ${fmt(precios.espumaPrecioM2Mayor, 2)} + IVA: a confirmar (se carga en Producción → Políticas y ajustes).`);
      }
      if (input.trifasica !== 'no' && input.trifasica !== 'si') warnings.push('¿El lugar tiene trifásica? Si no tiene, va el grupo electrógeno.');
      return { materials: lines, horas: 0, resumen, warnings, plan: null, servicio: true };
    }
    const volumen = porVolumen ? espumaVolumen(input) : 0;
    const m2 = num(input.m2);
    if (porVolumen ? !(volumen > 0) : !(m2 > 0)) return { materials, horas: 0, resumen, warnings: [porVolumen ? 'Cargá los m³, o los m² y el espesor en mm.' : 'Cargá los m² de la obra.'], plan: null };
    const substrate = SUBSTRATES.find((item) => item.key === input.sustrato) || null;
    const density = num(input.densidad) || num(config.aplicacion?.densidadKgM3) || DEFAULT_CONFIG.aplicacion.densidadKgM3;
    const kgPerM2 = !porVolumen && num(input.kgM2) > 0 ? num(input.kgM2) : null;
    const espesorMm = num(input.espesorMm) > 0 ? num(input.espesorMm) : null;
    // Por volumen: kg = m³ × densidad (misma cuenta de sistemas cerrados: «m²» de 1.000 mm de espesor).
    const ask = porVolumen
      ? { m2: volumen, substrate: null, extraPct: input.extraPct === '' || input.extraPct == null ? 0 : num(input.extraPct), kgPerM2: null, thicknessMm: 1000, density, drums: null, lossPct: desperdicio * 100 }
      : { m2, substrate, extraPct: input.extraPct === '' || input.extraPct == null ? null : num(input.extraPct), kgPerM2, thicknessMm: kgPerM2 ? null : espesorMm, density, drums: null, lossPct: desperdicio * 100 };
    const q = sprayQuote(ask, FICHA_618);
    if (!porVolumen) warnings.push(...q.notes);
    if (porVolumen && q.totalKg) resumen.push(`${fmt(volumen, 3)} m³${q.extraPct ? ` + ${fmt(q.extraPct, 0)} % de desarrollo` : ''} × ${fmt(density, 0)} kg/m³ = ${fmt(q.totalKg)} kg; con ${fmt(desperdicio * 100, 0)} % de pérdidas ${fmt(q.withLossKg)} kg.`);
    else if (q.kgPerM2) resumen.push(`${fmt(m2)} m²${q.extraPct ? ` + ${fmt(q.extraPct, 0)} % de ${substrate?.label || 'desarrollo'} = ${fmt(q.effM2)} m²` : ''} × ${fmt(q.kgPerM2, 2)} kg/m² (${q.rateSource}) = ${fmt(q.totalKg)} kg; con ${fmt(desperdicio * 100, 0)} % de pérdidas ${fmt(q.withLossKg)} kg.`);
    if (q.systems) {
      resumen.push(`Uso interno: sistemas 618-SP cerrados (220 kg poliol + 250 kg iso): ${q.systems.count} = ${fmt(q.systems.closedKg, 0)} kg${porVolumen ? '' : `; cubren hasta ${fmt(q.systems.coversM2, 0)} m² reales`}.`);
      mat({ name: 'Espuma de poliuretano proyectada (poliol + isocianato)', sku: OBRA_SKUS.espuma, unit: 'kg', quantity: q.systems.closedKg });
    }
    const esp = porVolumen ? (m2 > 0 ? round((volumen / m2) * 1000, 0) : 0) : (espesorMm || (kgPerM2 ? round((kgPerM2 / density) * 1000, 0) : 0));
    const orden = { tipo: 'aplicacion', m2, espesor_mm: esp };
    const horas = esp > 0 && m2 > 0 ? estimatedHours({ ...config, personasPorTrabajo: personas }, orden) : 0;
    if (horas) resumen.push(`Mano de obra según Producción (coordinación, preparación, aplicación y control): ${fmt(horas)} h con ${personas} personas.`);
    else if (porVolumen) warnings.push('Para calcular las horas y la fecha, cargá también los m² (con los m³ solos no se sabe el espesor).');
    return { materials, horas, resumen, warnings, plan: esp > 0 && m2 > 0 ? orden : null };
  }

  if (tipo === 'carrozado' && (input.modoCarrozado || 'lista') === 'lista') {
    // 9/12 (Felipe): lista de precios FINALES con IVA en USD (al dólar oficial billete BNA). La base del renglón es
    // sin IVA (precio ÷ 1,21) para que el total con IVA dé exactamente el de la lista.
    const precios = mergeObraPrecios(config.obra);
    const frio = FRIO.some((item) => item.id === input.frio) ? input.frio : 'fresco';
    const lista = carrozadoPrecio({ vehiculo: input.vehiculoLista || 'kangoo', largo: input.largo, ancho: input.ancho, alto: input.alto }, precios);
    if (lista.error) return { materials, horas: 0, resumen, warnings: [lista.error], plan: null, servicio: true };
    const lines = [];
    const sinIva = (final) => round(num(final) / 1.21, 4);
    lines.push(newLine('servicio', { name: `Carrozado isotérmico ${lista.label} (${frio === 'congelado' ? 'congelado' : 'fresco'})`, unit: 'u', quantity: 1, base: sinIva(lista.precio), currency: 'USD', margen: false, iva: 0.21, baseSource: lista.estimado ? 'estimado' : 'lista', note: lista.detalle }));
    const galv = Math.max(0, Math.round(num(input.puertasGalvanizado)));
    const inox = Math.max(0, Math.round(num(input.puertasInoxidable)));
    // 10/12 (Felipe): en congelado lo que se cobra aparte es la PUERTA (herraje galvanizado o inoxidable, con el módulo
    // para que cierre hermético); el resto de la caja es casi igual que en fresco.
    const hermetica = frio === 'congelado' ? ' y módulo de cierre hermético' : '';
    if (galv > 0) lines.push(newLine('otros', { name: `Puerta${frio === 'congelado' ? '' : ' adicional'} con herraje galvanizado${hermetica}`, unit: 'u', quantity: galv, base: sinIva(precios.puertaGalvanizado), currency: 'USD', margen: false, iva: 0.21, baseSource: 'lista' }));
    if (inox > 0) lines.push(newLine('otros', { name: `Puerta${frio === 'congelado' ? '' : ' adicional'} con herraje de acero inoxidable${hermetica}`, unit: 'u', quantity: inox, base: sinIva(precios.puertaInoxidable), currency: 'USD', margen: false, iva: 0.21, baseSource: 'lista' }));
    if (frio === 'congelado') {
      // Otro adicional solo si se cargó en Producción → Políticas y ajustes (de fábrica 0 = no va).
      if (precios.congeladoAdicional > 0) lines.push(newLine('otros', { name: 'Adicional por congelado', unit: 'u', quantity: 1, base: sinIva(precios.congeladoAdicional), currency: 'USD', margen: false, iva: 0.21, baseSource: 'lista' }));
      if (!galv && !inox) warnings.push('Congelado: lo que se cobra aparte es la puerta con herraje (galvanizado o inoxidable) y módulo de cierre hermético. Elegí cuántas puertas lleva.');
    }
    if (lista.warning) warnings.push(lista.warning);
    resumen.push(`${lista.label}: USD ${fmt(lista.precio, 0)} final con IVA (${lista.detalle}).`);
    return { materials: lines, horas: 0, resumen, warnings, plan: { tipo: 'carrozado', tamano: lista.tamano || 'mediano', frio, equipo_frio: Boolean(input.equipoFrio) }, servicio: true };
  }

  if (tipo === 'carrozado') {
    const preset = presetById(input.preset, config);
    const medidas = { largo: num(input.largo) || preset?.largo, ancho: num(input.ancho) || preset?.ancho, alto: num(input.alto) || preset?.alto, puertaLateral: Boolean(input.puertaLateral) };
    const frio = FRIO.some((item) => item.id === input.frio) ? input.frio : 'fresco';
    const recipe = computeRecipe(medidas, frio, config, { costs, rate, carasPrfv: num(input.carasPrfv) || preset?.carasPrfv || 1 });
    if (!recipe) return { materials, horas: 0, resumen, warnings: ['Elegí el vehículo o cargá las medidas internas (largo, ancho y alto).'], plan: null };
    resumen.push(`${preset?.label || 'Vehículo'} · ${frio === 'congelado' ? 'congelado' : 'fresco'} · medidas internas ${fmt(medidas.largo, 2)} × ${fmt(medidas.ancho, 2)} × ${fmt(medidas.alto, 2)} m (a confirmar midiendo el vehículo).`);
    resumen.push(`${fmt(recipe.total)} m² de caja, ${recipe.planchas} planchas de ${fmt(recipe.espesorMm, 0)} mm (receta de Producción).`);
    for (const item of recipe.items) {
      mat({ name: item.label, sku: item.sku, unit: item.unidad, quantity: item.cantidad, base: item.unitario || 0, baseSource: item.unitario != null ? (/lista/.test(item.fuente) ? 'lista' : 'costo') : 'sin precio', margen: item.unitario != null && !/lista/.test(item.fuente), note: item.fuente });
    }
    if (recipe.sinCosto) warnings.push(`${recipe.sinCosto} material(es) sin costo: cargá el precio a mano o el SKU en Producción → Políticas y ajustes.`);
    const tamano = preset?.tamano || 'mediano';
    const orden = { tipo: 'carrozado', tamano, frio, equipo_frio: Boolean(input.equipoFrio) };
    const horas = estimatedHours({ ...config, personasPorTrabajo: personas }, orden);
    resumen.push(`Mano de obra según los tiempos de Producción: ${fmt(horas)} h con ${personas} personas.`);
    return { materials, horas, resumen, warnings, plan: orden };
  }

  if (tipo === 'frigorifico') {
    const m2 = num(input.m2);
    if (!(m2 > 0)) return { materials, horas: 0, resumen, warnings: ['Cargá los m² de paneles (paredes + techo + piso si lleva).'], plan: null };
    const placa = config.placa || DEFAULT_CONFIG.placa;
    const placaM2 = (num(placa.largo) * num(placa.ancho)) || 2;
    const espesor = num(input.espesorMm) || 100;
    const caras = Math.max(0, Math.min(2, Math.round(num(input.carasPrfv ?? 1))));
    const recipe = { ...DEFAULT_CONFIG.recetas.congelado, ...(config.recetas?.congelado || {}) };
    const skus = config.materialSkus || {};
    const costed = (id, patch) => {
      const sku = String(skus[id] || '').toUpperCase();
      const row = sku ? costs[sku] : null;
      const cost = row ? num(row.cost ?? row.costo) : 0;
      const usdCost = cost > 0 ? (String(row.currency ?? row.moneda ?? 'USD').toUpperCase() === 'USD' ? cost : rate > 0 ? cost / rate : 0) : 0;
      const lista = /lista/.test(String(row?.source || ''));
      mat({ sku, base: round(usdCost, 4), baseSource: usdCost > 0 ? (lista ? 'lista' : 'costo') : 'sin precio', margen: usdCost > 0 && !lista, ...patch });
    };
    const planchas = Math.ceil((m2 * (1 + desperdicio)) / placaM2 - 1e-9);
    costed('planchas', { name: `Planchas de poliuretano ${fmt(espesor, 0)} mm`, unit: 'u', quantity: planchas });
    if (caras > 0) {
      costed('prfv', { name: `PRFV (${caras} cara${caras > 1 ? 's' : ''}, con solape)`, unit: 'm²', quantity: round(m2 * caras * (1 + num(recipe.prfvSolape)), 1) });
      costed('adhesivo', { name: 'Adhesivo (plancha a PRFV)', unit: 'kg', quantity: round(m2 * caras * num(recipe.adhesivoKgM2), 1) });
    }
    resumen.push(`${fmt(m2)} m² de paneles + ${fmt(desperdicio * 100, 0)} % = ${planchas} planchas de ${fmt(placa.largo, 2)} × ${fmt(placa.ancho, 2)} m y ${fmt(espesor, 0)} mm.`);
    const horas = round((m2 / Math.max(0.2, num(input.m2Hora) || d.frigorificoM2Hora)) * personas, 1);
    resumen.push(`Mano de obra: ${fmt(m2)} m² ÷ ${fmt(num(input.m2Hora) || d.frigorificoM2Hora)} m²/h × ${personas} personas = ${fmt(horas)} h.`);
    return { materials, horas, resumen, warnings, plan: null };
  }
  return { materials, horas: 0, resumen, warnings: ['Elegí el tipo de obra.'], plan: null };
}

// Renglones completos del presupuesto: materiales + mano de obra + traslado + otros (vacío para completar).
export function obraLines(calc, { tarifaHora = OBRA_DEFAULTS.tarifaHora, tarifaMoneda = OBRA_DEFAULTS.tarifaMoneda, personas = OBRA_DEFAULTS.personas, ivaManoObra = 0.21 } = {}) {
  // Servicio o lista de precios (espuma por m², carrozado de lista): los renglones ya vienen completos.
  if (calc?.servicio) return [...(calc.materials || [])];
  const out = [...(calc?.materials || [])];
  if (calc?.horas > 0) out.push(newLine('mano_obra', { name: `Mano de obra (${personas} persona${Number(personas) === 1 ? '' : 's'})`, unit: 'h', quantity: calc.horas, base: num(tarifaHora), currency: tarifaMoneda === 'USD' ? 'USD' : 'ARS', baseSource: num(tarifaHora) > 0 ? 'tarifa' : 'sin precio', iva: ivaManoObra }));
  out.push(newLine('traslado', { name: 'Traslado y viáticos', unit: 'viaje', quantity: 1, base: 0, currency: 'ARS', margen: false, baseSource: 'sin precio' }));
  return out;
}

// Precio de un material desde la lista (las filas de currentListPrices): neto sin IVA del tramo que corresponde.
export function priceFromList(line, rows = [], mode = 'minorista') {
  const row = pickRow(rows, mode, line.quantity);
  if (!row) return line;
  return { ...line, base: round(row.net, 4), baseSource: 'lista', currency: row.currency === 'ARS' ? 'ARS' : 'USD', margen: false, iva: Number.isFinite(row.vat) && (row.vat === 0.105 || row.vat === 0.21) ? row.vat : line.iva, note: row.list || line.note };
}

// ---- Cuentas ------------------------------------------------------------------------------------------------------
// base = precio unitario SIN IVA (costo si margen = true, precio de venta si false). ARS se pasa a USD con el dólar.
export function obraLineTotals(line, { margenPct = 0, rate = 0 } = {}) {
  const qty = num(line.quantity);
  const base = num(line.base);
  const toUsd = line.currency === 'ARS' ? (rate > 0 ? 1 / rate : null) : 1;
  const iva = num(line.iva) === 0.105 ? 0.105 : 0.21;
  if (toUsd == null) return { unitNet: 0, net: 0, iva: 0, gross: 0, cost: 0, rateMissing: base > 0, ivaRate: iva };
  const factor = line.margen ? 1 + num(margenPct) / 100 : 1;
  const unitNet = base * toUsd * factor;
  const net = unitNet * qty;
  return { unitNet: round(unitNet, 4), net: round(net), iva: round(net * iva), gross: round(net * (1 + iva)), cost: line.margen ? round(base * toUsd * qty) : 0, rateMissing: false, ivaRate: iva };
}

export function obraTotals(lines = [], { margenPct = 0, rate = 0 } = {}) {
  const t = { net: 0, base21: 0, base105: 0, iva21: 0, iva105: 0, gross: 0, cost: 0, margin: 0, sinPrecio: 0, rateMissing: 0, byKind: {} };
  for (const line of lines) {
    if (!(num(line.quantity) > 0)) continue;
    const r = obraLineTotals(line, { margenPct, rate });
    if (!(num(line.base) > 0)) t.sinPrecio += 1;
    if (r.rateMissing) t.rateMissing += 1;
    t.net += r.net; t.gross += r.gross; t.cost += r.cost;
    if (line.margen) t.margin += r.net - r.cost;
    if (r.ivaRate === 0.105) { t.base105 += r.net; t.iva105 += r.iva; } else { t.base21 += r.net; t.iva21 += r.iva; }
    t.byKind[line.kind] = round((t.byKind[line.kind] || 0) + r.net);
  }
  for (const key of ['net', 'base21', 'base105', 'iva21', 'iva105', 'gross', 'cost', 'margin']) t[key] = round(t[key]);
  t.ars = rate > 0 ? Math.round(t.gross * rate) : null;
  return t;
}

// ---- Plazo, alcance y condiciones ---------------------------------------------------------------------------------
// Fecha realista desde la fila de Producción (carrozado y espuma). null si no aplica o no se puede calcular.
export function obraPlazo(plan, { ordenes = [], config = DEFAULT_CONFIG, today } = {}) {
  if (!plan || !today) return null;
  try {
    const result = promiseDate(ordenes, config, today, plan);
    return result ? { ...result, texto: `Entrega estimada ${dmy(result.sugerida)} (${fmt(result.dias)} días hábiles de trabajo${result.enFila ? `, ${result.enFila} trabajo(s) antes en la fila` : ''}).` } : null;
  } catch { return null; }
}

const SCOPE = {
  poliurea: 'Preparación de la superficie, imprimación, poliurea en frío y, si corresponde, top de protección UV, con materiales Krypton.',
  espuma: 'Trabajo de espuma rígida de poliuretano proyectada (aislación térmica) en la superficie indicada.',
  carrozado: 'Caja isotérmica sobre el vehículo: estructura, paneles de poliuretano con PRFV, piso con fenólico, fibra, resina y gelcoat, y puertas.',
  frigorifico: 'Paneles de poliuretano para la cámara o frigorífico, con revestimiento de PRFV según lo indicado.',
};

export function obraScope({ tipo, input = {}, plazo = null, validezDias = OBRA_DEFAULTS.validezDias, formaPago = OBRA_DEFAULTS.formaPago, alcance = '', dollar = null } = {}) {
  const lines = [];
  lines.push(`Alcance: ${String(alcance || '').trim() || SCOPE[tipo] || 'Según lo conversado.'}`);
  if (tipo === 'espuma' && input.medida === 'volumen' && espumaVolumen(input) > 0) lines.push(`Volumen: ${fmt(espumaVolumen(input), 2)} m³ (se confirma en la visita a obra).`);
  else if (tipo === 'poliurea' || tipo === 'espuma' || tipo === 'frigorifico') { if (num(input.m2) > 0) lines.push(`Superficie: ${fmt(input.m2)} m² (se confirma en la visita a obra).`); }
  if (tipo === 'carrozado' && (input.modoCarrozado || 'lista') === 'lista') lines.push('Precios finales con IVA en dólares; en pesos, al dólar oficial billete del Banco Nación del día de pago. El largo se mide del chapón de atrás hasta el final del carrozado.');
  else if (tipo === 'carrozado') lines.push('Medidas internas a confirmar con el vehículo en el taller.');
  lines.push(plazo?.texto ? `Plazo: ${plazo.texto.replace(/^Entrega estimada/, 'entrega estimada')} Se confirma al recibir la seña${tipo === 'carrozado' ? ' y el vehículo' : ''}.` : 'Plazo: a coordinar según la agenda de trabajo; se confirma al recibir la seña.');
  lines.push(`Validez: ${validezDias} días${dollar?.rate ? `; los importes en pesos van al dólar BNA del día de pago (hoy ${ars(dollar.rate)})` : ''}.`);
  lines.push(`Forma de pago: ${String(formaPago || '').trim() || OBRA_DEFAULTS.formaPago}`);
  if (tipo === 'espuma' && input.trifasica === 'no') lines.push('Grupo electrógeno incluido; el combustible se cobra aparte según el consumo de la obra.');
  lines.push('No incluye trabajos no detallados (albañilería, electricidad, andamios o permisos) salvo que figuren en el presupuesto.');
  return lines;
}

// Texto para WhatsApp: por rubro (no se pasa el costo ni el margen al cliente), total y condiciones.
export function obraWhatsapp({ client = '', tipo = '', lines = [], totals, margenPct = 0, rate = 0, scope = [], seller = '', number = '' } = {}) {
  const head = [`*Presupuesto de obra Grupo Poliplast*${client ? ` · ${client}` : ''}`, obraTypeLabel(tipo) + (number ? ` · ${number}` : '')];
  const body = LINE_KINDS.map(([kind, label]) => {
    const mine = lines.filter((line) => line.kind === kind && num(line.quantity) > 0);
    if (!mine.length) return null;
    const net = mine.reduce((sum, line) => sum + obraLineTotals(line, { margenPct, rate }).net, 0);
    return net > 0 ? `• ${label}: ${usd(net)} + IVA` : null;
  }).filter(Boolean);
  const foot = [`Neto ${usd(totals.net)}${totals.iva21 ? ` · IVA 21 % ${usd(totals.iva21)}` : ''}${totals.iva105 ? ` · IVA 10,5 % ${usd(totals.iva105)}` : ''}`, `*Total: ${usd(totals.gross)}*${totals.ars ? ` (${ars(totals.ars)} al dólar BNA)` : ''}`];
  return [...head, '', ...body, '', ...foot, '', ...scope.map((line) => `- ${line}`), ...(seller ? ['', seller] : [])].join('\n');
}

// ---- Guardar (sales_quotes) ---------------------------------------------------------------------------------------
// El estado completo del presupuesto de obra va en sales_quotes.notes con el prefijo «OBRA » (para volver a abrirlo).
export const OBRA_PREFIX = 'OBRA ';
export const isObraQuote = (quote = {}) => String(quote?.notes || '').startsWith(OBRA_PREFIX);
export const obraNotes = (state = {}) => `${OBRA_PREFIX}${JSON.stringify({ v: 1, ...state })}`;
export function parseObraNotes(notes = '') {
  if (!String(notes || '').startsWith(OBRA_PREFIX)) return null;
  try { const parsed = JSON.parse(String(notes).slice(OBRA_PREFIX.length)); return parsed && typeof parsed === 'object' ? parsed : null; } catch { return null; }
}

// Renglones con la forma que espera saveQuote/itemRows: precio final con IVA por unidad (USD) y el IVA de cada renglón.
// Así el Embudo y el historial (quoteSummary) ven el monto sin IVA = importe ÷ (1 + IVA), con el margen incluido.
export function obraSaveLines(lines = [], { margenPct = 0, rate = 0 } = {}) {
  return lines.filter((line) => num(line.quantity) > 0).map((line) => {
    const r = obraLineTotals(line, { margenPct, rate });
    const net = r.unitNet;
    return {
      id: null, product_id: null, key: line.key,
      name: line.name || kindLabel(line.kind), sku: line.sku || '', brand: 'Imperpur', family: `obra:${line.kind}`,
      unit: line.unit || 'u', quantity: num(line.quantity), mode: 'obra',
      row: { gross: round(net * (1 + r.ivaRate), 4), net, vat: r.ivaRate, currency: 'USD', list: `Presupuesto de obra · ${kindLabel(line.kind)}` },
      attributes: { obra: { kind: line.kind, base: num(line.base), currency: line.currency, margen: Boolean(line.margen), baseSource: line.baseSource } },
    };
  });
}

export function obraPrintRows(lines = [], { margenPct = 0, rate = 0 } = {}) {
  return lines.filter((line) => num(line.quantity) > 0).map((line) => ({ ...line, ...obraLineTotals(line, { margenPct, rate }) }));
}
