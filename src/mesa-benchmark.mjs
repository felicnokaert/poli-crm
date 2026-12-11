// 11/12 (Felipe, por voz): «quiero compararme con los mejores sistemas de cada sector (ERP, CRM, WMS, RRHH…) y ver qué
// de ellos podemos implementar, sin meter tanto: "che, este sistema tiene esto, ¿por qué no lo meterías acá?". Los
// agentes me tienen que aconsejar, y que sea recíproco todo el tiempo».
//
// Cómo entra sin inflar la Mesa: UNA vez por semana, cada área (en su día) mira a los líderes de su sector y trae como
// mucho UNA propuesta «Lo que tiene <líder>: …», apoyada en un dato de la app y con su métrica. Cuenta dentro de las 3
// propuestas de la vuelta, pasa por el filtro del CEO como cualquier otra y no se repite en la semana (clave por semana).
// Si lo que hace el líder ya lo tenemos igual o mejor, el área lo dice en el resumen y no propone nada.
import { weekOf } from './mesa-data-quality.mjs';

export const BENCHMARK_TEMA = 'benchmark';

/** Líderes por área (productos reales y conocidos) y qué conviene mirarles. */
export const LIDERES = {
  ventas: { lideres: ['Salesforce Sales Cloud', 'HubSpot CRM', 'Pipedrive'], mirar: 'embudo y pronóstico, seguimiento automático de presupuestos, actividad por comercial, alertas de cliente que se enfría' },
  cobranzas: { lideres: ['HighRadius', 'Upflow', 'Chaser'], mirar: 'recordatorios escalonados, promesas de pago, predicción de quién paga tarde, portal del cliente para pagar' },
  compras: { lideres: ['Odoo Compras y MRP', 'NetSuite', 'SAP Ariba'], mirar: 'reposición automática por punto de pedido, comparación de proveedores, control orden–recepción–factura (3 vías)' },
  tesorero: { lideres: ['Tango Gestión', 'NetSuite', 'SAP S/4HANA Finance', 'Xubio'], mirar: 'conciliación bancaria automática, flujo de caja proyectado, cierre de mes con checklist, imputación de cobros' },
  marketing: { lideres: ['HubSpot Marketing Hub', 'Klaviyo', 'Metricool', 'Sprout Social'], mirar: 'calendario de contenido, campañas segmentadas por cliente, medición por publicación, recuperar clientes dormidos' },
  rrhh: { lideres: ['Humand', 'Factorial', 'BambooHR', 'Workday'], mirar: 'autogestión del empleado (recibos, vacaciones, licencias), legajo digital, onboarding, encuestas de clima' },
  produccion: { lideres: ['Odoo MRP e Inventario', 'Katana MRP', 'Manhattan WMS', 'SAP EWM'], mirar: 'órdenes de producción con lista de materiales, ubicaciones y picking guiado en el depósito, lotes y vencimientos, exactitud de inventario' },
  sistemas: { lideres: ['Odoo', 'Tango', 'Zapier', 'Notion'], mirar: 'todo en un solo sistema, automatizaciones entre módulos sin código, permisos por rol, procesos documentados' },
  ideas: { lideres: ['Mercado Libre', 'Amazon', 'Shopify'], mirar: 'cómo simplifican la compra, la entrega y la posventa; qué copiaría un distribuidor como Poliplast' },
  coach: { lideres: ['15Five', 'Lattice', 'Culture Amp'], mirar: 'reuniones uno a uno, objetivos por persona, reconocimiento, hábitos de equipo' },
};

/** Día de la semana de cada área (1 = lunes … 5 = viernes): dos áreas por día, sin sábados. */
export const DIA_BENCHMARK = { ventas: 1, cobranzas: 1, compras: 2, tesorero: 2, marketing: 3, rrhh: 3, produccion: 4, sistemas: 4, ideas: 5, coach: 5 };

/** ¿A esta área le toca compararse hoy? (today = 'AAAA-MM-DD' argentino). */
export function benchmarkToday(area, today = '') {
  if (!LIDERES[area] || !today) return false;
  return new Date(`${today}T12:00:00Z`).getUTCDay() === DIA_BENCHMARK[area];
}

/** Clave única de la semana: una sola comparación por área y semana. */
export const benchmarkKey = (area, today) => `mesa:${area}:benchmark:${weekOf(today)}`;

/** Texto que se suma al pedido del área el día que le toca. */
export function benchmarkPrompt(area) {
  const row = LIDERES[area];
  if (!row) return '';
  return [
    `COMPARACIÓN SEMANAL CON LOS LÍDERES (hoy te toca): mirá cómo lo resuelven ${row.lideres.join(', ')} (${row.mirar}).`,
    'Si alguno tiene algo que nos falta y que serviría acá, UNA de tus propuestas (como mucho una) es eso: "tema":"benchmark", "lider":"<el sistema>", título «Lo que tiene <sistema>: …»;',
    'en el detalle: qué hace ese sistema, qué dato de nuestra app muestra que nos serviría, y la versión MÁS SIMPLE para Poliplast (optimizar, no agregar pantallas de más). Lleva métrica como cualquier propuesta.',
    'Si ya lo tenemos igual o mejor, decilo en el resumen («en X estamos a la par de <sistema>») y no propongas. No inventes funciones: si no estás seguro de que el líder lo tenga, no lo cites.',
  ].join(' ');
}

/** Lo que el área devolvió como comparación (solo si es de los líderes de su sector o de otro conocido). */
export function benchmarkFields(item = {}) {
  if (item?.tema !== BENCHMARK_TEMA) return {};
  const lider = String(item.lider || '').trim().slice(0, 80);
  return lider ? { tema: BENCHMARK_TEMA, lider } : {};
}

/** Título con el líder adelante, sin duplicarlo si el área ya lo puso. */
export function benchmarkTitle(titulo = '', lider = '') {
  const clean = String(titulo || '').replace(/^lo que tiene [^:]+:\s*/i, '').trim();
  return `Lo que tiene ${lider}: ${clean}`.slice(0, 300);
}
