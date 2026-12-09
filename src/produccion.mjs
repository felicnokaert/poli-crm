// Producción (7/12, Felipe: «que los carrozados salgan en ~10 días y no en 1 o 2 meses»). Lógica pura del módulo
// Producción (src/Produccion.jsx): etapas configurables, tiempos estándar por tamaño, límite de trabajos en paralelo,
// «kit completo» antes de arrancar, fecha prometida calculada por capacidad (no a ojo), políticas ante imprevistos y
// números (a tiempo, días por etapa, motivos de demora). Sirve para cualquier empresa: nada de Poliplast está fijo,
// todo sale de la configuración (crm_system_status key 'produccion-config'), con valores de fábrica para arrancar.
// Dos tipos de trabajo en el mismo tablero: «Carrozado» (caja isotérmica sobre un utilitario) y «Aplicación de espuma»
// (servicio de poliuretano proyectado con máquina: m² × espesor).
// Sin imports de red: lo leen la pantalla, la capa de datos y las pruebas (obra-precios.mjs también es puro).
import { OBRA_PRECIOS, mergeObraPrecios } from './obra-precios.mjs';

export const CONFIG_KEY = 'produccion-config';

export const TIPOS = [
  { id: 'carrozado', label: 'Carrozado' },
  { id: 'aplicacion', label: 'Aplicación de espuma' },
];
export const tipoLabel = (id) => TIPOS.find((tipo) => tipo.id === id)?.label || id || '';

export const ESTADOS = {
  espera: 'En espera',
  en_curso: 'En producción',
  terminado: 'Entregado',
  cancelado: 'Cancelado',
};

// Tamaños de vehículo (los tiempos estándar van por tamaño).
export const TAMANOS = [
  { id: 'chico', label: 'Utilitario chico' },
  { id: 'mediano', label: 'Furgón mediano' },
  { id: 'grande', label: 'Furgón grande' },
  { id: 'caja', label: 'Caja sobre chasis o pickup' },
];
export const tamanoLabel = (id) => TAMANOS.find((tamano) => tamano.id === id)?.label || id || '';

// Medidas INTERNAS típicas (metros). Son de referencia: siempre «a confirmar» hasta medir o escanear el vehículo.
export const VEHICLE_PRESETS = [
  { id: 'fiorino', label: 'Fiat Fiorino', tamano: 'chico', largo: 1.55, ancho: 1.2, alto: 1.1, carasPrfv: 1 },
  { id: 'kangoo', label: 'Renault Kangoo', tamano: 'chico', largo: 1.8, ancho: 1.2, alto: 1.2, carasPrfv: 1 },
  { id: 'partner', label: 'Peugeot Partner', tamano: 'chico', largo: 1.8, ancho: 1.2, alto: 1.2, carasPrfv: 1 },
  { id: 'berlingo', label: 'Citroën Berlingo', tamano: 'chico', largo: 1.8, ancho: 1.2, alto: 1.2, carasPrfv: 1 },
  { id: 'sprinter-corta', label: 'Sprinter corta (techo normal)', tamano: 'mediano', largo: 2.6, ancho: 1.7, alto: 1.6, carasPrfv: 1 },
  { id: 'sprinter-media', label: 'Sprinter media (techo alto)', tamano: 'grande', largo: 3.25, ancho: 1.7, alto: 1.85, carasPrfv: 1 },
  { id: 'sprinter-larga', label: 'Sprinter larga (techo alto)', tamano: 'grande', largo: 4.3, ancho: 1.7, alto: 1.85, carasPrfv: 1 },
  { id: 'pickup', label: 'Pickup con caja', tamano: 'caja', largo: 2.4, ancho: 1.7, alto: 1.6, carasPrfv: 2 },
  { id: 'otro', label: 'Otro (cargar medidas)', tamano: 'mediano', largo: 0, ancho: 0, alto: 0, carasPrfv: 1 },
];
export const presetById = (id, config = null) => (config?.vehiculos || VEHICLE_PRESETS).find((preset) => preset.id === id) || null;

export const FRIO = [
  { id: 'fresco', label: 'Fresco (refrigerado)' },
  { id: 'congelado', label: 'Congelado' },
];

// Motivos de demora (códigos fijos: con ellos se arma el Pareto de Números).
export const DELAY_REASONS = [
  { id: 'falta-material', label: 'Faltó material' },
  { id: 'vehiculo-tarde', label: 'El cliente trajo el vehículo tarde' },
  { id: 'retrabajo', label: 'Retrabajo (hubo que rehacer)' },
  { id: 'cnc-parada', label: 'Máquina CNC parada' },
  { id: 'falta-personal', label: 'Faltó personal' },
  { id: 'cambio-cliente', label: 'El cliente cambió lo pedido' },
  { id: 'espera-aprobacion', label: 'Esperando aprobación del cliente' },
  { id: 'urgente-otro', label: 'Se metió un trabajo urgente' },
  { id: 'curado', label: 'Tiempo de curado (resina, gelcoat)' },
  { id: 'otro', label: 'Otro' },
];
export const reasonLabel = (id) => DELAY_REASONS.find((reason) => reason.id === id)?.label || id || 'Sin motivo';

// Configuración de fábrica. Los tiempos son ESTIMADOS (días hábiles de trabajo por etapa): se ajustan con lo que
// tarda de verdad (la pestaña Números muestra el promedio real de cada etapa).
export const DEFAULT_CONFIG = {
  version: 1,
  vehiculos: null, // se completa con VEHICLE_PRESETS (editable en Configuración)
  obra: OBRA_PRECIOS, // 9/12: precios de los presupuestos de obra (lista de carrozados, espuma como servicio)
  limiteParalelo: 3, // tope de trabajos en curso (investigación 05/12: 3 para un taller de 5 a 10 personas)
  colchonPct: 0.3, // colchón sobre el tiempo de trabajo al sugerir la fecha a prometer (30 %)
  diasLaborables: [1, 2, 3, 4, 5], // 0 = domingo … 6 = sábado
  feriados: [], // fechas sueltas AAAA-MM-DD (puentes, días cerrados)
  feriadosFijos: ['01-01', '03-24', '04-02', '05-01', '05-25', '06-20', '07-09', '12-08', '12-25'], // feriados nacionales de fecha fija
  avisoDemoraDias: 2, // demora mayor a esto en una etapa → aviso al responsable
  factorCongelado: 1.15, // congelado tarda un poco más (plancha más gruesa, puerta hermética)
  placa: { largo: 2, ancho: 1 }, // medida estándar de la plancha de poliuretano (m), a confirmar con el taller
  desperdicio: 0.1,
  horasDia: 8, // horas de taller por día
  personasPorTrabajo: 2, // personas trabajando en cada carrozado (para las horas estimadas)
  // Receta de materiales por tipo de frío (consumos por m², a confirmar con el taller). Ver computeRecipe.
  recetas: {
    fresco: { espesorMm: 50, prfvSolape: 0.1, adhesivoKgM2: 0.4, resinaKgM2: 1.2, fibraGm2: 450, capasFibra: 1, gelcoatKgM2: 0.6, separacionListonM: 0.4, burleteM: 1, herrajesPorPuerta: 1 },
    congelado: { espesorMm: 100, prfvSolape: 0.1, adhesivoKgM2: 0.4, resinaKgM2: 1.2, fibraGm2: 450, capasFibra: 2, gelcoatKgM2: 0.6, separacionListonM: 0.4, burleteM: 1, herrajesPorPuerta: 1 },
  },
  fenolico: { largo: 2.44, ancho: 1.22 }, // placa de fenólico del piso (m)
  // Material → SKU para buscar su costo (v_costo_sku / product_costs). Vacío = se carga el costo a mano en cada trabajo.
  materialSkus: { planchas: '', prfv: '', adhesivo: '', resina: '', fibra: '', gelcoat: '', fenolico: '', madera: '', burlete: '', herrajes: '', puerta: '' },
  tipoCambio: 0, // pesos por dólar para costos en ARS (0 = usar el dólar BNA del día si la app lo trae)
  pisoResinaKgM2: 1.2,
  pisoGelcoatKgM2: 0.6,
  aplicacion: { cuadrillas: 1, rendimientoKgDia: 500, densidadKgM3: 40, perdidas: 0.1 }, // cuadrilla: ~450 a 680 kg/día (sin verificar)
  etapas: [
    { id: 'recepcion', nombre: 'Recepción', tipo: 'carrozado', responsable: '' },
    { id: 'medicion', nombre: 'Medición / escaneo', tipo: 'carrozado', responsable: '' },
    { id: 'corte', nombre: 'Corte (CNC o manual)', tipo: 'carrozado', responsable: '' },
    { id: 'estructura', nombre: 'Estructura de madera', tipo: 'carrozado', responsable: '' },
    { id: 'paneles', nombre: 'Paneles (plancha + PRFV)', tipo: 'carrozado', responsable: '' },
    { id: 'montaje', nombre: 'Montaje', tipo: 'carrozado', responsable: '' },
    { id: 'piso', nombre: 'Piso (fenólico + fibra + resina + gelcoat)', tipo: 'carrozado', responsable: '' },
    { id: 'puertas', nombre: 'Puertas', tipo: 'carrozado', responsable: '' },
    { id: 'frio', nombre: 'Equipo de frío', tipo: 'carrozado', responsable: '', soloSi: 'equipo_frio' },
    { id: 'terminacion', nombre: 'Terminación y control', tipo: 'carrozado', responsable: '' },
    { id: 'entrega', nombre: 'Entrega', tipo: 'carrozado', responsable: '' },
    { id: 'coordinacion', nombre: 'Coordinación y visita', tipo: 'aplicacion', responsable: '' },
    { id: 'preparacion', nombre: 'Preparación de la superficie', tipo: 'aplicacion', responsable: '' },
    { id: 'aplicacion', nombre: 'Aplicación', tipo: 'aplicacion', responsable: '' },
    { id: 'control', nombre: 'Control y entrega', tipo: 'aplicacion', responsable: '' },
  ],
  tiempos: {
    // Kangoo/Partner según la investigación del 05/12 (~7 a 10 días hábiles); mediano ×1,5 y grande ×2 (a medir).
    chico: { recepcion: 0.5, medicion: 0.5, corte: 0.5, estructura: 1, paneles: 1.5, montaje: 1.25, piso: 1.5, puertas: 1, frio: 1, terminacion: 0.5, entrega: 0.25 },
    mediano: { recepcion: 0.5, medicion: 0.75, corte: 0.75, estructura: 1.5, paneles: 2.25, montaje: 2, piso: 2.25, puertas: 1.5, frio: 1, terminacion: 0.75, entrega: 0.25 },
    grande: { recepcion: 0.5, medicion: 1, corte: 1, estructura: 2, paneles: 3, montaje: 2.5, piso: 3, puertas: 2, frio: 1, terminacion: 1, entrega: 0.25 },
    caja: { recepcion: 0.5, medicion: 0.75, corte: 1, estructura: 1.5, paneles: 2.25, montaje: 2, piso: 2.25, puertas: 1.5, frio: 1, terminacion: 0.75, entrega: 0.25 },
    aplicacion: { coordinacion: 1, preparacion: 0.5, aplicacion: 1, control: 0.5 },
  },
  kit: {
    carrozado: [
      { id: 'materiales', label: 'Materiales en el depósito (planchas, PRFV, madera, resina, gelcoat, fenólico, puerta, herrajes)' },
      { id: 'vehiculo', label: 'Vehículo recibido' },
      { id: 'medidas', label: 'Medidas tomadas o escaneo hecho' },
      { id: 'diseno', label: 'Plano o diseño aprobado por el cliente' },
      { id: 'sena', label: 'Seña cobrada' },
    ],
    aplicacion: [
      { id: 'materiales', label: 'Sistemas (poliol + isocianato) y máquina listos' },
      { id: 'obra', label: 'Visita hecha; superficie, acceso y energía listos' },
      { id: 'medidas', label: 'm² y espesor confirmados' },
      { id: 'diseno', label: 'Presupuesto aprobado por el cliente' },
      { id: 'sena', label: 'Seña cobrada' },
    ],
  },
  // Propuesta de la investigación del 05/12 (docs/CARROZADOS_INVESTIGACION_2026-12-05.md): a charlar con Felipe.
  politicas: [
    { id: 'falta-material', si: 'Falta un material del kit', hacemos: 'El vehículo no entra al taller. Se le avisa al cliente la fecha nueva el mismo día.', activa: true },
    { id: 'falta-material-adentro', si: 'Falta material con el vehículo ya adentro', hacemos: 'Se pasa a otro trabajo: nadie espera parado. Compras tiene 24 h para resolverlo o se reprograma.', activa: true },
    { id: 'vehiculo-tarde', si: 'El cliente trae el vehículo tarde', hacemos: 'La fecha de entrega se corre lo mismo que se atrasó (o más, si perdió el turno). Se le dice al tomar el pedido.', activa: true },
    { id: 'urgente', si: 'Entra un trabajo urgente', hacemos: 'Solo con el OK de gerencia y si hay lugar en el tope (o con recargo express). Antes se mira en Plan a quién atrasa y se les avisa a esos clientes.', activa: true },
    { id: 'retrabajo', si: 'Hay que rehacer algo (retrabajo)', hacemos: 'Se anota el motivo y quién; va primero en la cola de su etapa y se revisa en la reunión semanal.', activa: true },
    { id: 'cambio-cliente', si: 'El cliente pide un cambio después de aprobar el plano', hacemos: 'Se cotiza aparte y se da la fecha nueva por escrito antes de hacerlo.', activa: true },
    { id: 'demora-etapa', si: 'Una etapa lleva más de 2 días sobre su tiempo estándar (semáforo en rojo)', hacemos: 'Aviso al responsable de la etapa, prioridad a ese trabajo (horas extra si hace falta) y aviso al cliente ese mismo día.', activa: true },
    { id: 'limite', si: 'Se llenó el tope de trabajos en curso', hacemos: 'No se arranca otro. Las fechas nuevas se prometen desde el primer lugar libre, no desde hoy.', activa: true },
    { id: 'falta-personal', si: 'Falta gente (enfermedad, vacaciones)', hacemos: 'Se recalculan las fechas de toda la fila ese día y se avisa a los afectados.', activa: true },
    { id: 'cnc-parada', si: 'La máquina CNC está parada', hacemos: 'Se corta a mano con las plantillas y se avisa al responsable. Si son más de 2 días, se recalculan las fechas.', activa: true },
    { id: 'modelo-nuevo', si: 'Llega un modelo de vehículo que nunca se hizo', hacemos: 'Se agenda un día extra de medición y armado del kit, y queda guardado para la próxima.', activa: true },
    { id: 'sin-kit', si: 'El trabajo no tiene el kit completo', hacemos: 'No entra a producción. Solo un administrador puede hacer una excepción, con el motivo escrito.', activa: true },
    { id: 'promesa', si: 'Ventas va a prometer una fecha', hacemos: 'Primero mira la fecha sugerida en Plan (cola + tiempo estándar + colchón). Nunca promete una fecha más corta.', activa: true },
    { id: 'no-retira', si: 'El cliente no retira el vehículo terminado en 3 días hábiles', hacemos: 'Ocupa lugar: se acuerda dónde se guarda o se cobra estadía.', activa: true },
  ],
};

const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
const num = (value) => {
  const parsed = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
};
const round = (value, digits = 2) => Math.round(Number(value || 0) * 10 ** digits) / 10 ** digits;

// Config guardada (puede ser parcial o vieja) + valores de fábrica. Lo guardado manda.
export function mergeConfig(saved) {
  const base = structuredClone({ ...DEFAULT_CONFIG, vehiculos: VEHICLE_PRESETS });
  if (!isObject(saved)) return base;
  const out = { ...base };
  for (const key of ['limiteParalelo', 'colchonPct', 'avisoDemoraDias', 'factorCongelado', 'desperdicio', 'pisoResinaKgM2', 'pisoGelcoatKgM2']) {
    if (Number.isFinite(Number(saved[key])) && Number(saved[key]) > 0) out[key] = Number(saved[key]);
  }
  if (Array.isArray(saved.diasLaborables) && saved.diasLaborables.length) out.diasLaborables = saved.diasLaborables.map(Number).filter((day) => day >= 0 && day <= 6);
  if (Array.isArray(saved.feriadosFijos)) out.feriadosFijos = saved.feriadosFijos.filter((day) => /^\d{2}-\d{2}$/.test(String(day)));
  if (Array.isArray(saved.feriados)) out.feriados = saved.feriados.filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(String(day)));
  const numbers = (obj) => Object.fromEntries(Object.entries(obj).map(([key, value]) => [key, num(value)]).filter(([, value]) => value > 0));
  if (isObject(saved.placa)) out.placa = { ...base.placa, ...numbers(saved.placa) };
  if (isObject(saved.fenolico)) out.fenolico = { ...base.fenolico, ...numbers(saved.fenolico) };
  // Espesor de plancha: en la receta (mm a confirmar: ~50 fresco; 75 a 100 congelado, ATP IR).
  if (isObject(saved.recetas)) out.recetas = Object.fromEntries(Object.entries(base.recetas).map(([id, recipe]) => [id, { ...recipe, ...(isObject(saved.recetas[id]) ? numbers(saved.recetas[id]) : {}) }]));
  if (isObject(saved.materialSkus)) out.materialSkus = { ...base.materialSkus, ...Object.fromEntries(Object.entries(saved.materialSkus).map(([key, value]) => [key, String(value || '').trim().toUpperCase()])) };
  for (const key of ['horasDia', 'personasPorTrabajo', 'tipoCambio']) if (Number.isFinite(Number(saved[key])) && Number(saved[key]) >= 0) out[key] = Number(saved[key]);
  if (Array.isArray(saved.vehiculos) && saved.vehiculos.length) out.vehiculos = saved.vehiculos.filter((item) => item && item.id && item.label).map((item) => ({ ...item, largo: num(item.largo), ancho: num(item.ancho), alto: num(item.alto), carasPrfv: num(item.carasPrfv) || 1 }));
  if (isObject(saved.aplicacion)) out.aplicacion = { ...base.aplicacion, ...numbers(saved.aplicacion) };
  if (Array.isArray(saved.etapas) && saved.etapas.length) out.etapas = saved.etapas.filter((stage) => stage && stage.id && stage.nombre && TIPOS.some((tipo) => tipo.id === stage.tipo));
  if (isObject(saved.tiempos)) {
    out.tiempos = { ...base.tiempos };
    for (const [size, times] of Object.entries(saved.tiempos)) if (isObject(times)) out.tiempos[size] = { ...(base.tiempos[size] || {}), ...times };
  }
  if (isObject(saved.kit)) out.kit = { ...base.kit, ...Object.fromEntries(Object.entries(saved.kit).filter(([, list]) => Array.isArray(list))) };
  if (Array.isArray(saved.politicas)) out.politicas = saved.politicas.filter((policy) => policy && policy.id && policy.si);
  out.obra = mergeObraPrecios(saved.obra);
  return out;
}

export const stagesFor = (config, tipo = 'carrozado') => (config?.etapas || []).filter((stage) => stage.tipo === tipo);
// Etapas de UN trabajo: las opcionales (soloSi) solo si el trabajo las lleva (ej. «Equipo de frío»).
export const stagesOf = (config, orden = {}) => stagesFor(config, orden.tipo || 'carrozado').filter((stage) => !stage.soloSi || Boolean(orden[stage.soloSi]));
export const stageName = (config, id) => (config?.etapas || []).find((stage) => stage.id === id)?.nombre || id || '';
export const kitFor = (config, tipo = 'carrozado') => config?.kit?.[tipo] || [];

// ---- Fechas en días hábiles --------------------------------------------------------------------------------------
const toDate = (day) => new Date(`${String(day).slice(0, 10)}T12:00:00Z`);
const toDay = (date) => date.toISOString().slice(0, 10);
export const addDays = (day, n) => { const date = toDate(day); date.setUTCDate(date.getUTCDate() + n); return toDay(date); };
export function isWorkday(day, config = DEFAULT_CONFIG) {
  const weekday = toDate(day).getUTCDay();
  const iso = String(day).slice(0, 10);
  return (config.diasLaborables || DEFAULT_CONFIG.diasLaborables).includes(weekday) && !(config.feriados || []).includes(iso) && !(config.feriadosFijos || []).includes(iso.slice(5));
}
export function nextWorkday(day, config = DEFAULT_CONFIG) {
  let current = String(day).slice(0, 10);
  for (let guard = 0; guard < 30 && !isWorkday(current, config); guard += 1) current = addDays(current, 1);
  return current;
}
// k-ésimo día hábil desde `base` (0 = el primer día hábil desde base, incluido).
export function workdayAt(base, k, config = DEFAULT_CONFIG) {
  let current = nextWorkday(base, config);
  for (let i = 0; i < k; i += 1) current = nextWorkday(addDays(current, 1), config);
  return current;
}
// Índice de día hábil de `day` contando desde `base` (negativo si es anterior).
export function workdayIndex(base, day, config = DEFAULT_CONFIG) {
  const from = String(base).slice(0, 10);
  const to = String(day || '').slice(0, 10);
  if (!to || to <= from) return 0;
  let count = 0;
  let current = from;
  for (let guard = 0; guard < 2000 && current < to; guard += 1) {
    if (isWorkday(current, config)) count += 1;
    current = addDays(current, 1);
  }
  return isWorkday(from, config) ? count : Math.max(0, count);
}
// Días hábiles enteros entre dos fechas (sin contar el primero).
export function workdaysBetween(from, to, config = DEFAULT_CONFIG) {
  const a = String(from || '').slice(0, 10);
  const b = String(to || '').slice(0, 10);
  if (!a || !b || b <= a) return 0;
  let count = 0;
  for (let current = addDays(a, 1), guard = 0; current <= b && guard < 2000; current = addDays(current, 1), guard += 1) if (isWorkday(current, config)) count += 1;
  return count;
}
export const dmy = (day) => (day ? String(day).slice(0, 10).split('-').reverse().join('/') : '');

// Config con el espesor de un trabajo (si se cargó otro) para ese tipo de frío.
export const withEspesor = (config, frio, espesorMm) => (num(espesorMm) > 0 ? { ...config, recetas: { ...config.recetas, [frio]: { ...(config.recetas?.[frio] || {}), espesorMm: num(espesorMm) } } } : config);
export const espesorFor = (config, frio = 'fresco') => num(config?.recetas?.[frio]?.espesorMm) || DEFAULT_CONFIG.recetas[frio]?.espesorMm || 50;

// ---- Estimación de materiales ------------------------------------------------------------------------------------
// Medidas internas (m) → m² de paredes, techo, piso y puertas, y planchas por espesor. Todo ESTIMADO y editable.
export function estimateCarrozado({ largo, ancho, alto, frio = 'fresco', carasPrfv = 1, puertaLateral = false } = {}, config = DEFAULT_CONFIG) {
  const L = num(largo); const W = num(ancho); const H = num(alto);
  if (!(L > 0 && W > 0 && H > 0)) return null;
  const waste = 1 + num(config.desperdicio ?? DEFAULT_CONFIG.desperdicio);
  const paredes = 2 * L * H + W * H; // laterales + frente
  const techo = L * W;
  const piso = L * W;
  const puertaTrasera = W * H;
  const puertaLat = puertaLateral ? Math.min(1, L / 2) * H : 0;
  const puertas = puertaTrasera + puertaLat;
  const congelado = frio === 'congelado';
  // Fresco: las puertas se hacen con plancha + PRFV. Congelado: puerta hermética (aparte).
  const superficiePaneles = paredes + techo + (congelado ? 0 : puertas);
  const placa = config.placa || DEFAULT_CONFIG.placa;
  const placaM2 = num(placa.largo) * num(placa.ancho) || 2.88;
  const espesorMm = espesorFor(config, frio);
  return {
    paredes: round(paredes), techo: round(techo), piso: round(piso), puertas: round(puertas),
    superficiePaneles: round(superficiePaneles),
    espesorMm,
    planchas: Math.ceil((superficiePaneles * waste) / placaM2),
    prfvM2: round(superficiePaneles * Math.max(1, num(carasPrfv) || 1) * waste, 1),
    fenolicoM2: round(piso * waste, 1),
    fibraM2: round(piso * waste, 1),
    resinaKg: round(piso * num(config.pisoResinaKgM2 ?? DEFAULT_CONFIG.pisoResinaKgM2), 1),
    gelcoatKg: round(piso * num(config.pisoGelcoatKgM2 ?? DEFAULT_CONFIG.pisoGelcoatKgM2), 1),
    puerta: congelado ? 'Puerta hermética (1)' : 'Puertas de plancha + PRFV',
  };
}

// Aplicación de espuma: kg de mezcla y días de aplicación de una cuadrilla.
export function estimateAplicacion({ m2, espesorMm } = {}, config = DEFAULT_CONFIG) {
  const area = num(m2); const espesor = num(espesorMm);
  if (!(area > 0 && espesor > 0)) return null;
  const ap = { ...DEFAULT_CONFIG.aplicacion, ...(config.aplicacion || {}) };
  return {
    m2: round(area, 1), espesorMm: espesor,
    kg: Math.ceil(area * (espesor / 1000) * num(ap.densidadKgM3) * (1 + num(ap.perdidas))),
    diasAplicacion: Math.max(0.5, Math.ceil(((area * (espesor / 1000) * num(ap.densidadKgM3) * (1 + num(ap.perdidas))) / Math.max(1, num(ap.rendimientoKgDia) || 500)) * 2) / 2),
  };
}

// ---- Kit completo -------------------------------------------------------------------------------------------------
export function kitStatus(orden = {}, config = DEFAULT_CONFIG) {
  const items = kitFor(config, orden.tipo || 'carrozado');
  const kit = isObject(orden.kit) ? orden.kit : {};
  const faltan = items.filter((item) => !kit[item.id]);
  return { ok: faltan.length === 0, faltan, total: items.length, hechos: items.length - faltan.length };
}

// ¿Se puede arrancar? (kit completo y lugar libre). Un administrador puede pasar por encima, con motivo.
export function canStart(orden, ordenes = [], config = DEFAULT_CONFIG, { isAdmin = false, motivo = '' } = {}) {
  const kit = kitStatus(orden, config);
  const tipo = orden.tipo === 'aplicacion' ? 'aplicacion' : 'carrozado';
  const enCurso = ordenes.filter((item) => item.estado === 'en_curso' && item.id !== orden.id && (item.tipo === 'aplicacion' ? 'aplicacion' : 'carrozado') === tipo).length;
  const limite = capacityFor(config, tipo);
  const problemas = [];
  if (!kit.ok) problemas.push(`Falta el kit completo: ${kit.faltan.map((item) => item.label.split(' (')[0].toLowerCase()).join(', ')}.`);
  if (enCurso >= limite) problemas.push(tipo === 'aplicacion' ? `Las ${limite} cuadrilla(s) ya están ocupadas.` : `Ya hay ${enCurso} trabajos en producción (el tope es ${limite}).`);
  if (!problemas.length) return { ok: true, override: false, problemas };
  if (isAdmin && String(motivo).trim().length >= 5) return { ok: true, override: true, problemas };
  return { ok: false, override: false, problemas, puedeExcepcion: isAdmin };
}

// ---- Tiempos -------------------------------------------------------------------------------------------------------
export function stageDays(config, orden = {}, stageId) {
  const tipo = orden.tipo || 'carrozado';
  if (tipo === 'aplicacion') {
    if (stageId === 'aplicacion') {
      const est = estimateAplicacion({ m2: orden.m2, espesorMm: orden.espesor_mm }, config);
      if (est) return est.diasAplicacion;
    }
    return num(config.tiempos?.aplicacion?.[stageId]) || 0.5;
  }
  const size = config.tiempos?.[orden.tamano] ? orden.tamano : 'mediano';
  const base = num(config.tiempos?.[size]?.[stageId]) || 0.5;
  const factor = orden.frio === 'congelado' ? num(config.factorCongelado) || 1 : 1;
  return round(base * factor);
}
export const totalDays = (config, orden = {}) => round(stagesOf(config, orden).reduce((sum, stage) => sum + stageDays(config, orden, stage.id), 0));

// Días hábiles que lleva en la etapa actual.
export const daysInStage = (orden, today, config = DEFAULT_CONFIG) => (orden?.etapa_desde ? workdaysBetween(String(orden.etapa_desde).slice(0, 10), today, config) : 0);

// Lo que le falta (días hábiles) a un trabajo: si está en curso, lo que resta de la etapa actual + las siguientes.
export function remainingDays(config, orden = {}, today) {
  const stages = stagesOf(config, orden);
  if (orden.estado !== 'en_curso') return totalDays(config, orden);
  const index = Math.max(0, stages.findIndex((stage) => stage.id === orden.etapa));
  let remaining = Math.max(0.25, stageDays(config, orden, stages[index]?.id) - daysInStage(orden, today, config));
  for (const stage of stages.slice(index + 1)) remaining += stageDays(config, orden, stage.id);
  return round(remaining);
}

// ---- Plan por capacidad ------------------------------------------------------------------------------------------
const PRIORITY = { urgente: 0, normal: 1 };
// Orden de la fila: primero lo que ya está en producción (por cuánto lleva), después urgentes, después por llegada.
export function queueOrder(ordenes = []) {
  return ordenes
    .filter((orden) => orden.estado === 'en_curso' || orden.estado === 'espera')
    .slice()
    .sort((a, b) => {
      const running = (a.estado === 'en_curso' ? 0 : 1) - (b.estado === 'en_curso' ? 0 : 1);
      if (running) return running;
      if (a.estado === 'en_curso') return String(a.arrancado_at || a.etapa_desde || '').localeCompare(String(b.arrancado_at || b.etapa_desde || ''));
      const priority = (PRIORITY[a.prioridad] ?? 1) - (PRIORITY[b.prioridad] ?? 1);
      if (priority) return priority;
      return String(a.created_at || a.fecha_ingreso || '').localeCompare(String(b.created_at || b.fecha_ingreso || '')) || String(a.id).localeCompare(String(b.id));
    });
}

// Simula la planta con tantos puestos como el límite de trabajos en paralelo. Cada trabajo ocupa un puesto desde que
// arranca hasta que se entrega; un trabajo no arranca antes de que llegue el vehículo. Devuelve inicio y fin
// (día hábil) de cada uno y si llega a la fecha prometida.
// Cupo de trabajos en paralelo por tipo: carrozados = tope de la planta; aplicación = cuadrillas (no se mezclan).
export const capacityFor = (config, tipo = 'carrozado') => Math.max(1, Math.round(tipo === 'aplicacion'
  ? num(config.aplicacion?.cuadrillas) || DEFAULT_CONFIG.aplicacion.cuadrillas
  : num(config.limiteParalelo) || DEFAULT_CONFIG.limiteParalelo));

export function planSchedule(ordenes = [], config = DEFAULT_CONFIG, today) {
  const byTipo = new Map();
  for (const orden of ordenes) {
    const tipo = orden.tipo === 'aplicacion' ? 'aplicacion' : 'carrozado';
    if (!byTipo.has(tipo)) byTipo.set(tipo, []);
    byTipo.get(tipo).push(orden);
  }
  const rows = [];
  for (const [tipo, list] of byTipo) rows.push(...planLine(list, config, today, capacityFor(config, tipo)));
  const order = new Map(queueOrder(ordenes).map((orden, index) => [orden.id, index]));
  return rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

function planLine(ordenes, config, today, limite) {
  const queue = queueOrder(ordenes);
  const running = queue.filter((orden) => orden.estado === 'en_curso').length;
  const slots = new Array(Math.max(limite, running)).fill(0); // los que ya están adentro no se sacan
  const rows = [];
  for (const orden of queue) {
    const llega = orden.estado === 'en_curso' ? 0 : workdayIndex(today, orden.fecha_ingreso || today, config);
    let slot = 0;
    for (let i = 1; i < slots.length; i += 1) if (slots[i] < slots[slot]) slot = i;
    const start = Math.max(slots[slot], llega);
    const dias = remainingDays(config, orden, today);
    const end = start + dias;
    slots[slot] = end;
    const fin = workdayAt(today, Math.max(0, Math.ceil(end) - 1), config);
    const inicio = workdayAt(today, Math.floor(start), config);
    const prometida = orden.fecha_prometida || '';
    const atraso = prometida && fin > prometida ? workdaysBetween(prometida, fin, config) || 1 : 0;
    rows.push({ id: orden.id, orden, inicio, fin, dias, atraso, start, end });
  }
  return rows;
}

// Fecha realista para un trabajo NUEVO (antes de prometer): se suma al final de la fila (o adelante si es urgente).
export function promiseDate(ordenes = [], config = DEFAULT_CONFIG, today, nuevo = {}) {
  const job = { id: '__nuevo', estado: 'espera', prioridad: 'normal', created_at: '9999', ...nuevo };
  const rows = planSchedule([...ordenes, job], config, today);
  const row = rows.find((item) => item.id === job.id);
  if (!row) return null;
  // Fecha sugerida para prometer = fin calculado + colchón (un % del tiempo de trabajo).
  const colchon = Math.ceil(row.dias * (Number(config.colchonPct ?? DEFAULT_CONFIG.colchonPct) || 0));
  const sugerida = colchon > 0 ? workdayAt(row.fin, colchon, config) : row.fin;
  return { fecha: row.fin, sugerida, colchon, inicio: row.inicio, dias: row.dias, enFila: rows.filter((item) => item.start < row.start).length };
}

// Simular un urgente: a quién atrasa y cuántos días (contra el plan sin él).
export function simulateUrgent(ordenes = [], config = DEFAULT_CONFIG, today, urgente = {}) {
  const base = new Map(planSchedule(ordenes, config, today).map((row) => [row.id, row]));
  const job = { id: '__urgente', estado: 'espera', created_at: '0000', ...urgente, prioridad: 'urgente' };
  const withJob = planSchedule([...ordenes, job], config, today);
  const mine = withJob.find((row) => row.id === job.id);
  const atrasa = withJob
    .filter((row) => row.id !== job.id && base.has(row.id))
    .map((row) => ({ ...row, antes: base.get(row.id).fin, dias: workdaysBetween(base.get(row.id).fin, row.fin, config) }))
    .filter((row) => row.dias > 0);
  return { fecha: mine?.fin || '', atrasa, rompePromesa: atrasa.filter((row) => row.orden.fecha_prometida && row.fin > row.orden.fecha_prometida) };
}

// Semáforo de la fecha prometida: rojo = vencida o el plan dice que no llega; ámbar = faltan 3 días hábiles o menos;
// verde = viene bien. Sin fecha prometida: gris.
export function dueTone(orden, today, fechaCalculada = '', config = DEFAULT_CONFIG) {
  const prometida = orden?.fecha_prometida;
  if (!prometida || orden.estado === 'terminado' || orden.estado === 'cancelado') return 'neutral';
  if (prometida < today || (fechaCalculada && fechaCalculada > prometida)) return 'red';
  if (workdaysBetween(today, prometida, config) <= 3) return 'amber';
  return 'green';
}

// ---- Movimientos -------------------------------------------------------------------------------------------------
// Pasar a la etapa siguiente. Si la etapa se pasó del tiempo estándar, pide motivo de demora (needsReason).
export function advance(orden, config = DEFAULT_CONFIG, { now = new Date().toISOString(), today, quien = '', motivo = '', nota = '' } = {}) {
  const stages = stagesOf(config, orden);
  const index = stages.findIndex((stage) => stage.id === orden.etapa);
  if (orden.estado !== 'en_curso' || index < 0) return { error: 'El trabajo no está en producción.' };
  const day = today || String(now).slice(0, 10);
  const dias = daysInStage(orden, day, config);
  const estandar = stageDays(config, orden, orden.etapa);
  const pasado = dias > Math.ceil(estandar);
  if (pasado && !motivo) return { needsReason: true, dias, estandar };
  const evento = { orden_id: orden.id, tipo: 'etapa', etapa: orden.etapa, inicio: orden.etapa_desde || now, fin: now, quien, motivo: pasado ? motivo : null, nota: nota || null, dias, estandar };
  const next = stages[index + 1];
  const patch = next ? { etapa: next.id, etapa_desde: now } : { estado: 'terminado', etapa: null, etapa_desde: null, entregado_at: now };
  return { patch, evento };
}

// Arrancar (de «En espera» a la primera etapa).
export function startPatch(orden, config = DEFAULT_CONFIG, { now = new Date().toISOString(), quien = '', override = null } = {}) {
  const first = stagesOf(config, orden)[0];
  return {
    patch: { estado: 'en_curso', etapa: first?.id || null, etapa_desde: now, arrancado_at: now, ...(override ? { kit_override: { motivo: override, por: quien, at: now } } : {}) },
    evento: { orden_id: orden.id, tipo: 'arranque', etapa: first?.id || null, inicio: now, fin: null, quien, motivo: null, nota: override ? `Excepción: ${override}` : null },
  };
}

// Alertas del tablero (demora sobre el estándar, fecha en riesgo, límite pasado).
export function boardAlerts(ordenes = [], config = DEFAULT_CONFIG, today, plan = []) {
  const alerts = [];
  const enCurso = ordenes.filter((orden) => orden.estado === 'en_curso');
  const carrozados = enCurso.filter((orden) => orden.tipo !== 'aplicacion');
  const limite = capacityFor(config, 'carrozado');
  if (carrozados.length > limite) alerts.push({ tone: 'red', text: `Hay ${carrozados.length} carrozados en producción y el tope es ${limite}: terminá antes de empezar otro.` });
  else if (carrozados.length === limite) alerts.push({ tone: 'amber', text: `Planta llena: ${carrozados.length} de ${limite} carrozados en producción. El próximo arranca cuando salga uno.` });
  const margen = num(config.avisoDemoraDias) || 2;
  for (const orden of enCurso) {
    const extra = daysInStage(orden, today, config) - stageDays(config, orden, orden.etapa);
    if (extra > margen) {
      const responsable = (config.etapas || []).find((stage) => stage.id === orden.etapa)?.responsable;
      alerts.push({ tone: 'red', id: orden.id, text: `${jobTitle(orden)}: lleva ${Math.round(extra)} días de más en ${stageName(config, orden.etapa)}.${responsable ? ` Avisale a ${responsable}.` : ''}` });
    }
  }
  const byId = new Map(plan.map((row) => [row.id, row]));
  for (const orden of ordenes) {
    const row = byId.get(orden.id);
    if (row?.atraso > 0) alerts.push({ tone: 'amber', id: orden.id, text: `${jobTitle(orden)}: con la carga de hoy sale el ${dmy(row.fin)} y se prometió el ${dmy(orden.fecha_prometida)}.` });
  }
  return alerts;
}

export const jobTitle = (orden = {}) => [orden.numero ? `#${orden.numero}` : '', orden.tipo === 'aplicacion' ? 'Aplicación' : orden.vehiculo, orden.cliente].filter(Boolean).join(' · ');

// ---- Números -----------------------------------------------------------------------------------------------------
export function metrics(ordenes = [], eventos = [], config = DEFAULT_CONFIG) {
  const entregados = ordenes.filter((orden) => orden.estado === 'terminado' && orden.entregado_at);
  const conPromesa = entregados.filter((orden) => orden.fecha_prometida);
  const aTiempo = conPromesa.filter((orden) => String(orden.entregado_at).slice(0, 10) <= orden.fecha_prometida).length;
  const lead = new Map();
  for (const orden of entregados) {
    const from = String(orden.fecha_ingreso || orden.created_at || '').slice(0, 10);
    if (!from) continue;
    const key = orden.tipo === 'aplicacion' ? 'Aplicación de espuma' : `${tipoLabel(orden.tipo)} · ${tamanoLabel(orden.tamano)}`;
    const days = workdaysBetween(from, String(orden.entregado_at).slice(0, 10), config);
    const item = lead.get(key) || { key, total: 0, count: 0 };
    item.total += days; item.count += 1; lead.set(key, item);
  }
  const stageAgg = new Map();
  const reasons = new Map();
  for (const evento of eventos) {
    if (evento.tipo !== 'etapa' || !evento.etapa) continue;
    const days = Number.isFinite(Number(evento.dias)) ? Number(evento.dias) : workdaysBetween(String(evento.inicio || '').slice(0, 10), String(evento.fin || '').slice(0, 10), config);
    const item = stageAgg.get(evento.etapa) || { id: evento.etapa, nombre: stageName(config, evento.etapa), total: 0, count: 0, estandar: 0 };
    item.total += days; item.count += 1; stageAgg.set(evento.etapa, item);
    if (evento.motivo) reasons.set(evento.motivo, (reasons.get(evento.motivo) || 0) + 1);
  }
  const reasonTotal = [...reasons.values()].reduce((sum, value) => sum + value, 0);
  let cumulative = 0;
  const pareto = [...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([id, count]) => {
    cumulative += count;
    return { id, label: reasonLabel(id), count, pct: Math.round((count / reasonTotal) * 100), acumulado: Math.round((cumulative / reasonTotal) * 100) };
  });
  return {
    entregados: entregados.length,
    aTiempoPct: conPromesa.length ? Math.round((aTiempo / conPromesa.length) * 100) : null,
    conPromesa: conPromesa.length,
    enCurso: ordenes.filter((orden) => orden.estado === 'en_curso').length,
    enEspera: ordenes.filter((orden) => orden.estado === 'espera').length,
    leadTime: [...lead.values()].map((item) => ({ key: item.key, dias: round(item.total / item.count, 1), count: item.count })).sort((a, b) => a.key.localeCompare(b.key)),
    etapas: [...stageAgg.values()].map((item) => ({ ...item, promedio: round(item.total / item.count, 1) })),
    pareto,
  };
}

// ---- Mensaje para el cliente (solo para copiar: no se envía nada) ------------------------------------------------
export function clientMessage(orden = {}, config = DEFAULT_CONFIG, { fechaCalculada = '', firma = '', motivo = '' } = {}) {
  const nombre = String(orden.cliente || '').split(/\s+/)[0] || '';
  const que = orden.tipo === 'aplicacion' ? 'la aplicación de espuma' : `el carrozado de tu ${orden.vehiculo || 'vehículo'}`;
  const stages = stagesOf(config, orden);
  const lines = [`Hola${nombre ? ` ${nombre}` : ''}, te cuento cómo viene ${que}.`];
  if (orden.estado === 'terminado') lines.push('Está terminado y listo para entregar.');
  else if (orden.estado === 'en_curso') {
    const index = stages.findIndex((stage) => stage.id === orden.etapa);
    lines.push(`Ahora está en la etapa «${stageName(config, orden.etapa)}» (paso ${index + 1} de ${stages.length}).`);
  } else {
    const kit = kitStatus(orden, config);
    lines.push(kit.ok ? 'Está en la fila para entrar a producción.' : `Todavía no arrancó: falta ${kit.faltan.map((item) => item.label.split(' (')[0].toLowerCase()).join(', ')}.`);
  }
  if (orden.estado !== 'terminado') {
    const fecha = fechaCalculada || orden.fecha_prometida;
    if (fecha) {
      if (orden.fecha_prometida && fechaCalculada && fechaCalculada > orden.fecha_prometida) {
        lines.push(`Te tengo que avisar que la entrega se corre del ${dmy(orden.fecha_prometida)} al ${dmy(fechaCalculada)}${motivo ? ` (${reasonLabel(motivo).toLowerCase()})` : ''}. Te pido disculpas.`);
      } else lines.push(`La fecha estimada de entrega es el ${dmy(fecha)}.`);
    }
  }
  lines.push('Cualquier cambio te aviso yo.');
  if (firma) lines.push(firma);
  return lines.join(' ');
}

// ---- Nuevo trabajo -----------------------------------------------------------------------------------------------
// Formulario → fila para produccion_ordenes, o { error } con una línea en castellano.
export function ordenRow(form = {}, config = DEFAULT_CONFIG, { email = '', now = new Date().toISOString() } = {}) {
  const tipo = form.tipo === 'aplicacion' ? 'aplicacion' : 'carrozado';
  const cliente = String(form.cliente || '').trim();
  if (!cliente) return { error: 'Falta el cliente.' };
  const medidas = { largo: num(form.largo), ancho: num(form.ancho), alto: num(form.alto), confirmadas: Boolean(form.medidasConfirmadas), puertaLateral: Boolean(form.puertaLateral), carasPrfv: num(form.carasPrfv) || 1, preset: form.preset || null };
  if (tipo === 'carrozado') {
    if (!form.vehiculo) return { error: 'Falta el vehículo.' };
    if (!FRIO.some((item) => item.id === form.frio)) return { error: 'Elegí si es fresco o congelado.' };
  } else if (!(num(form.m2) > 0) || !(num(form.espesorMm) > 0)) return { error: 'Faltan los m² y el espesor de la aplicación.' };
  if (form.fecha_prometida && form.fecha_calculada && form.fecha_prometida < form.fecha_calculada && !String(form.motivoPromesa || '').trim()) {
    return { error: `La fecha prometida es antes de la realista (${dmy(form.fecha_calculada)}). Corregila o escribí por qué.` };
  }
  const estimacion = tipo === 'carrozado'
    ? estimateCarrozado({ ...medidas, frio: form.frio, carasPrfv: form.carasPrfv, puertaLateral: form.puertaLateral }, withEspesor(config, form.frio, form.espesorMm))
    : estimateAplicacion({ m2: form.m2, espesorMm: form.espesorMm }, config);
  const kit = Object.fromEntries(kitFor(config, tipo).map((item) => [item.id, Boolean(form.kit?.[item.id])]));
  // Receta: lo editado a mano en el trabajo (cantidades y costos) + el resultado del momento (para Números y el historial).
  const receta = tipo === 'carrozado' && isObject(form.receta) ? {
    cantidades: form.receta.cantidades || {}, costos: form.receta.costos || {},
    resultado: form.receta.resultado ? { costo: form.receta.resultado.costo, costoM2: form.receta.resultado.costoM2, sinCosto: form.receta.resultado.sinCosto, planchas: form.receta.resultado.planchas, horas: form.receta.resultado.horas, at: now } : null,
  } : null;
  return {
    row: {
      tipo, cliente, cliente_cuit: String(form.cliente_cuit || '').replace(/\D/g, '') || null, cliente_id: form.cliente_id || null,
      vehiculo: tipo === 'carrozado' ? String(form.vehiculo || '') : null,
      tamano: tipo === 'carrozado' ? form.tamano || presetById(form.preset)?.tamano || 'mediano' : null,
      frio: tipo === 'carrozado' ? form.frio : null,
      medidas: tipo === 'carrozado' ? medidas : null,
      espesor_mm: tipo === 'carrozado' ? num(form.espesorMm) || espesorFor(config, form.frio) : num(form.espesorMm),
      puerta: tipo === 'carrozado' ? (form.frio === 'congelado' ? 'hermetica' : 'plancha_prfv') : null,
      equipo_frio: tipo === 'carrozado' ? Boolean(form.equipo_frio) : false,
      m2: tipo === 'aplicacion' ? num(form.m2) : null,
      estimacion: estimacion || null,
      kit,
      receta,
      fecha_ingreso: form.fecha_ingreso || null,
      fecha_prometida: form.fecha_prometida || null,
      fecha_calculada: form.fecha_calculada || null,
      estado: 'espera', etapa: null, prioridad: 'normal',
      notas: [String(form.notas || '').trim(), form.motivoPromesa ? `Promesa antes de lo calculado: ${String(form.motivoPromesa).trim()}` : ''].filter(Boolean).join('\n') || null,
      monto: num(form.monto) || null,
      created_by: email || null, created_at: now, updated_at: now,
    },
  };
}

// ---- Datos de ejemplo (modo prueba, sin la base) -----------------------------------------------------------------
// Trabajos realistas rotulados «ejemplo» para que el dueño pruebe el tablero antes de aplicar la migración.
export function demoData(today, config = DEFAULT_CONFIG) {
  const at = (offsetWorkdays) => {
    let day = nextWorkday(today, config);
    for (let i = 0; i < Math.abs(offsetWorkdays); i += 1) {
      day = offsetWorkdays < 0 ? addDays(day, -1) : addDays(day, 1);
      while (!isWorkday(day, config)) day = offsetWorkdays < 0 ? addDays(day, -1) : addDays(day, 1);
    }
    return day;
  };
  const ts = (day) => `${day}T11:00:00.000Z`;
  const full = { materiales: true, vehiculo: true, medidas: true, diseno: true, sena: true };
  const base = (n, extra) => ({ id: `demo-${n}`, numero: n, ejemplo: true, prioridad: 'normal', created_by: 'ejemplo', created_at: ts(at(-20 + n)), updated_at: ts(at(-1)), ...extra });
  const kangoo = estimateCarrozado({ largo: 1.8, ancho: 1.2, alto: 1.2, frio: 'fresco' }, config);
  const sprinter = estimateCarrozado({ largo: 3.25, ancho: 1.7, alto: 1.85, frio: 'congelado' }, config);
  const ordenes = [
    base(1, { tipo: 'carrozado', cliente: 'Lácteos del Sur (ejemplo)', vehiculo: 'Renault Kangoo', tamano: 'chico', frio: 'fresco', medidas: { largo: 1.8, ancho: 1.2, alto: 1.2, confirmadas: true }, espesor_mm: 50, puerta: 'plancha_prfv', estimacion: kangoo, kit: full, fecha_ingreso: at(-9), fecha_prometida: at(1), estado: 'en_curso', etapa: 'puertas', etapa_desde: ts(at(-1)), arrancado_at: ts(at(-8)) }),
    base(2, { tipo: 'carrozado', cliente: 'Frigorífico La Pampa (ejemplo)', vehiculo: 'Sprinter media (techo alto)', tamano: 'grande', frio: 'congelado', equipo_frio: true, medidas: { largo: 3.25, ancho: 1.7, alto: 1.85, confirmadas: true }, espesor_mm: 100, puerta: 'hermetica', estimacion: sprinter, kit: full, fecha_ingreso: at(-7), fecha_prometida: at(9), estado: 'en_curso', etapa: 'paneles', etapa_desde: ts(at(-5)), arrancado_at: ts(at(-6)) }),
    base(3, { tipo: 'carrozado', cliente: 'Helados Ártico (ejemplo)', vehiculo: 'Fiat Fiorino', tamano: 'chico', frio: 'congelado', medidas: { largo: 1.55, ancho: 1.2, alto: 1.1, confirmadas: false }, espesor_mm: 100, puerta: 'hermetica', kit: full, fecha_ingreso: at(-3), fecha_prometida: at(9), estado: 'en_curso', etapa: 'corte', etapa_desde: ts(at(-1)), arrancado_at: ts(at(-2)) }),
    base(4, { tipo: 'aplicacion', cliente: 'Galpón Ruiz (ejemplo)', m2: 420, espesor_mm: 30, estimacion: estimateAplicacion({ m2: 420, espesorMm: 30 }, config), kit: full, fecha_ingreso: at(1), fecha_prometida: at(5), estado: 'espera', etapa: null }),
    base(5, { tipo: 'carrozado', cliente: 'Distribuidora Norte (ejemplo)', vehiculo: 'Peugeot Partner', tamano: 'chico', frio: 'fresco', medidas: { largo: 1.8, ancho: 1.2, alto: 1.2, confirmadas: false }, espesor_mm: 50, puerta: 'plancha_prfv', kit: { materiales: false, vehiculo: true, medidas: true, diseno: true, sena: true }, fecha_ingreso: at(-2), fecha_prometida: at(8), estado: 'espera', etapa: null }),
    base(6, { tipo: 'carrozado', cliente: 'Pescados Mar Azul (ejemplo)', vehiculo: 'Pickup con caja', tamano: 'caja', frio: 'fresco', medidas: { largo: 2.4, ancho: 1.7, alto: 1.6, confirmadas: false }, espesor_mm: 50, puerta: 'plancha_prfv', kit: { materiales: true, vehiculo: false, medidas: false, diseno: true, sena: true }, fecha_ingreso: at(4), fecha_prometida: '', estado: 'espera', etapa: null }),
    base(7, { tipo: 'carrozado', cliente: 'Verdulería Central (ejemplo)', vehiculo: 'Citroën Berlingo', tamano: 'chico', frio: 'fresco', kit: full, fecha_ingreso: at(-19), fecha_prometida: at(-10), estado: 'terminado', etapa: null, entregado_at: ts(at(-11)) }),
    base(8, { tipo: 'carrozado', cliente: 'Carnes Premium (ejemplo)', vehiculo: 'Sprinter corta (techo normal)', tamano: 'mediano', frio: 'congelado', kit: full, fecha_ingreso: at(-18), fecha_prometida: at(-8), estado: 'terminado', etapa: null, entregado_at: ts(at(-4)) }),
  ];
  const ev = (n, etapa, d0, d1, motivo = null, dias) => ({ id: `demo-ev-${n}-${etapa}`, orden_id: `demo-${n}`, tipo: 'etapa', etapa, inicio: ts(at(d0)), fin: ts(at(d1)), quien: 'ejemplo', motivo, dias });
  const eventos = [
    ev(7, 'corte', -17, -16, null, 1), ev(7, 'paneles', -15, -14, null, 1), ev(7, 'piso', -13, -12, null, 1),
    ev(8, 'corte', -16, -14, 'cnc-parada', 2), ev(8, 'paneles', -14, -11, 'falta-material', 3), ev(8, 'piso', -10, -7, 'curado', 3), ev(8, 'puertas', -7, -5, 'falta-material', 2),
    ev(1, 'corte', -8, -7, null, 1), ev(1, 'paneles', -6, -5, null, 1), ev(1, 'piso', -4, -2, 'retrabajo', 2),
  ];
  return { ordenes, eventos };
}

// ---- Receta de materiales con costo (7/12, Felipe) ---------------------------------------------------------------
// Con las medidas internas y el tipo (fresco/congelado): m² por cara, planchas con un acomodo simple por cara,
// los demás materiales por consumos editables y el costo de cada uno (por SKU, o a mano). Todo es ESTIMADO.
export const MATERIALS = [
  { id: 'planchas', label: 'Planchas de poliuretano', unidad: 'u' },
  { id: 'prfv', label: 'PRFV (con solape)', unidad: 'm²' },
  { id: 'adhesivo', label: 'Adhesivo (plancha a PRFV)', unidad: 'kg' },
  { id: 'resina', label: 'Resina (piso)', unidad: 'kg' },
  { id: 'fibra', label: 'Fibra de vidrio (piso)', unidad: 'kg' },
  { id: 'gelcoat', label: 'Gelcoat (piso)', unidad: 'kg' },
  { id: 'fenolico', label: 'Fenólico del piso', unidad: 'placas' },
  { id: 'madera', label: 'Madera de la estructura', unidad: 'm lineales' },
  { id: 'burlete', label: 'Burletes', unidad: 'm' },
  { id: 'herrajes', label: 'Herrajes (juegos)', unidad: 'juegos' },
  { id: 'puerta', label: 'Puerta hermética', unidad: 'u' },
];
export const materialLabel = (id) => MATERIALS.find((item) => item.id === id)?.label || id;

// Acomodo simple de una cara (w × h) con planchas a × b: prueba las dos orientaciones y se queda con la de menos piezas.
export function layoutFace(w, h, placa = DEFAULT_CONFIG.placa) {
  const a = num(placa.largo) || 2; const b = num(placa.ancho) || 1;
  const W = num(w); const H = num(h);
  if (!(W > 0 && H > 0)) return { enteras: 0, cortes: 0, piezas: 0 };
  const eps = 1e-9;
  const option = (x, y) => {
    const fullX = Math.floor(W / x + eps); const fullY = Math.floor(H / y + eps);
    const piecesX = Math.ceil(W / x - eps); const piecesY = Math.ceil(H / y - eps);
    const piezas = piecesX * piecesY;
    const enteras = fullX * fullY;
    return { enteras, cortes: piezas - enteras, piezas };
  };
  const one = option(a, b); const two = option(b, a);
  return two.piezas < one.piezas || (two.piezas === one.piezas && two.enteras > one.enteras) ? two : one;
}

// Caras de la caja (medidas internas). Las puertas van con plancha + PRFV solo en fresco (en congelado: puerta hermética).
export function boxFaces({ largo, ancho, alto, puertaLateral = false } = {}) {
  const L = num(largo); const W = num(ancho); const H = num(alto);
  if (!(L > 0 && W > 0 && H > 0)) return [];
  const lateral = puertaLateral ? round(Math.min(1, L / 2), 2) : 0;
  return [
    { id: 'lateral-1', label: 'Lateral izquierdo', grupo: 'paredes', w: L, h: H },
    { id: 'lateral-2', label: 'Lateral derecho', grupo: 'paredes', w: L, h: H },
    { id: 'frente', label: 'Frente', grupo: 'paredes', w: W, h: H },
    { id: 'techo', label: 'Techo', grupo: 'techo', w: L, h: W },
    { id: 'piso', label: 'Piso', grupo: 'piso', w: L, h: W },
    { id: 'puerta-trasera', label: 'Puerta trasera', grupo: 'puertas', w: W, h: H },
    ...(lateral ? [{ id: 'puerta-lateral', label: 'Puerta lateral', grupo: 'puertas', w: lateral, h: H }] : []),
  ].map((face) => ({ ...face, m2: round(face.w * face.h) }));
}

// Costo de un SKU en USD: v_costo_sku/product_costs (cost/costo, currency/moneda). ARS ÷ dólar. null si no hay.
export function costUsdOf(row, rate = 0) {
  if (!row) return null;
  const cost = num(row.cost ?? row.costo);
  if (!(cost > 0)) return null;
  const currency = String(row.currency ?? row.moneda ?? 'USD').toUpperCase();
  if (currency === 'USD') return cost;
  return rate > 0 ? cost / rate : null;
}

// Receta completa. `overrides` (por trabajo): { cantidades: {id: n}, costos: {id: USD por unidad} }.
// `costs`: mapa SKU → fila de costo. `rate`: pesos por dólar. `venta`: precio de venta USD (sin IVA) para el margen.
export function computeRecipe(medidas = {}, frio = 'fresco', config = DEFAULT_CONFIG, { costs = {}, rate = 0, overrides = {}, venta = 0, carasPrfv = 1, horas = null } = {}) {
  const faces = boxFaces(medidas);
  if (!faces.length) return null;
  const congelado = frio === 'congelado';
  const recipe = { ...(DEFAULT_CONFIG.recetas[frio] || DEFAULT_CONFIG.recetas.fresco), ...(config.recetas?.[frio] || {}) };
  const placa = config.placa || DEFAULT_CONFIG.placa;
  const placaM2 = (num(placa.largo) * num(placa.ancho)) || 2;
  const desperdicio = num(config.desperdicio ?? DEFAULT_CONFIG.desperdicio);
  const sum = (grupo) => round(faces.filter((face) => face.grupo === grupo).reduce((acc, face) => acc + face.m2, 0));
  const areas = { paredes: sum('paredes'), techo: sum('techo'), piso: sum('piso'), puertas: sum('puertas') };
  const total = round(areas.paredes + areas.techo + areas.piso + areas.puertas);
  // Lo que lleva plancha: paredes, techo y piso siempre; puertas solo en fresco.
  const conPlancha = faces.filter((face) => face.grupo !== 'puertas' || !congelado);
  const acomodo = conPlancha.map((face) => ({ ...face, ...layoutFace(face.w, face.h, placa) }));
  const areaPlancha = round(conPlancha.reduce((acc, face) => acc + face.m2, 0));
  const porCara = acomodo.reduce((acc, face) => acc + face.piezas, 0);
  // Planchas a comprar: área + desperdicio, aprovechando los cortes; nunca menos que las enteras del acomodo.
  const enteras = acomodo.reduce((acc, face) => acc + face.enteras, 0);
  const planchas = Math.max(enteras, Math.ceil((areaPlancha * (1 + desperdicio)) / placaM2 - 1e-9));
  const cortes = acomodo.reduce((acc, face) => acc + face.cortes, 0);
  const retazosM2 = round(planchas * placaM2 - areaPlancha);
  // PRFV: paredes y techo (y puertas en fresco), por cara interna (o dos en caja sobre chasis), con solape.
  const prfvBase = areas.paredes + areas.techo + (congelado ? 0 : areas.puertas);
  const caras = Math.max(1, num(carasPrfv) || 1);
  const fen = config.fenolico || DEFAULT_CONFIG.fenolico;
  const fenM2 = (num(fen.largo) * num(fen.ancho)) || 2.98;
  // Madera: por cada pared y el techo, el marco (perímetro) + listones cada `separacionListonM`.
  const sep = Math.max(0.1, num(recipe.separacionListonM) || 0.4);
  const madera = faces.filter((face) => face.grupo === 'paredes' || face.grupo === 'techo')
    .reduce((acc, face) => acc + 2 * (face.w + face.h) + Math.max(0, Math.ceil(face.w / sep) - 1) * face.h, 0);
  const puertas = faces.filter((face) => face.grupo === 'puertas');
  const burlete = puertas.reduce((acc, face) => acc + 2 * (face.w + face.h), 0) * (num(recipe.burleteM) || 1);
  const qty = {
    planchas,
    prfv: round(prfvBase * caras * (1 + num(recipe.prfvSolape)), 1),
    adhesivo: round(areaPlancha * num(recipe.adhesivoKgM2), 1),
    resina: round(areas.piso * num(recipe.resinaKgM2), 1),
    fibra: round((areas.piso * num(recipe.fibraGm2) * Math.max(1, num(recipe.capasFibra) || 1)) / 1000, 1),
    gelcoat: round(areas.piso * num(recipe.gelcoatKgM2), 1),
    fenolico: Math.ceil((areas.piso * (1 + desperdicio)) / fenM2 - 1e-9),
    madera: round(madera * (1 + desperdicio), 1),
    burlete: round(burlete, 1),
    herrajes: puertas.length * (num(recipe.herrajesPorPuerta) || 1),
    puerta: congelado ? puertas.length : 0,
  };
  const skus = config.materialSkus || {};
  const cantidades = isObject(overrides.cantidades) ? overrides.cantidades : {};
  const manual = isObject(overrides.costos) ? overrides.costos : {};
  const items = MATERIALS.map((material) => {
    const calculada = qty[material.id] || 0;
    const editada = cantidades[material.id] !== undefined && cantidades[material.id] !== '' && Number.isFinite(num(cantidades[material.id]));
    const cantidad = editada ? num(cantidades[material.id]) : calculada;
    const sku = String(skus[material.id] || '').toUpperCase();
    const fromSku = sku ? costUsdOf(costs[sku], rate) : null;
    const hasManual = manual[material.id] !== undefined && manual[material.id] !== '' && num(manual[material.id]) > 0;
    const unitario = hasManual ? num(manual[material.id]) : fromSku;
    const fuente = hasManual ? 'a mano' : fromSku != null ? (/lista/.test(String(costs[sku]?.source || '')) ? `precio de lista ${sku} (no es costo)` : `SKU ${sku}`) : sku && costs[sku] && !(rate > 0) ? 'en pesos: falta el dólar' : 'sin costo';
    return {
      ...material, cantidad: round(cantidad, 2), calculada, editada, sku,
      unitario: unitario == null ? null : round(unitario, 4),
      costo: unitario == null ? null : round(unitario * cantidad),
      fuente, sinCosto: unitario == null && cantidad > 0,
    };
  }).filter((item) => item.calculada > 0 || item.editada);
  const costo = round(items.reduce((acc, item) => acc + (item.costo || 0), 0));
  const precio = num(venta);
  return {
    frio, espesorMm: num(recipe.espesorMm), areas, total, placaM2, planchas, enteras, cortes, porCara, retazosM2, acomodo,
    items, costo, costoM2: total ? round(costo / total) : 0, sinCosto: items.filter((item) => item.sinCosto).length,
    horas: horas == null ? null : round(horas, 1),
    venta: precio > 0 ? precio : null,
    margen: precio > 0 ? round(precio - costo) : null,
    margenPct: precio > 0 ? Math.round(((precio - costo) / precio) * 100) : null,
  };
}

// Horas de taller estimadas de un trabajo = días estándar × horas por día × personas.
export const estimatedHours = (config, orden) => round(totalDays(config, orden) * (num(config.horasDia) || 8) * (num(config.personasPorTrabajo) || 1), 1);
// SKUs que hay que leer para costear (los configurados).
export const recipeSkus = (config) => [...new Set(Object.values(config?.materialSkus || {}).map((sku) => String(sku || '').trim().toUpperCase()).filter(Boolean))];
