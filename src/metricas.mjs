// Métricas primero (7/12, Felipe: «Todos —personas y agentes— tienen que ser expertos en métricas y en público objetivo;
// para entender el negocio y el mercado hay que regirse por métricas. Así vamos a vender mejor.»).
// Lógica pura (sin red): la DOCTRINA que se suma al rol de cada área de la mesa chica, el ÁRBOL DE MÉTRICAS por área
// (qué es, cómo se calcula, dónde se ve, qué hacer si baja), el cálculo de los valores de hoy con datos que la app ya
// tiene, y el PÚBLICO OBJETIVO por línea de negocio (quién compra: zona, tamaño, frecuencia, ticket, canal, rubros).
// Lo usan: la mesa chica (tablero de cada área y reglas de las propuestas), Academia → «Métricas del negocio» y Poli.
// Nunca inventa: si falta el dato, el valor queda null y dice qué falta y quién lo tiene.
import { compNetUsd, isGerenciaExcluded } from './gerencia-vendedores.mjs';
import { clientBalances } from './client-balances.mjs';
import { presupuestoConversion, quotesFromStore } from './quote-conversion.mjs';
import { contabiliumByCode } from './stock-model.mjs';
import { detectIntent } from './assistant-answer.mjs';
import { PROSPECT_FAMILIES } from './prospect-model.mjs';
import { integrationRowProblem, liveIntegrationRows } from './integrations-status.mjs';

export const METRICAS_KEY = 'metricas-negocio';
export const PUBLICOS_KEY = 'publicos-objetivo';
/** Horas que vale la foto guardada (después se vuelve a calcular). */
export const FRESH_HOURS = 20;

const DAY = 86400000;
const day = (value) => String(value || '').slice(0, 10);
const addDays = (today, n) => new Date(Date.parse(`${today}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(`${day(to)}T12:00:00Z`) - Date.parse(`${day(from)}T12:00:00Z`)) / DAY);
const norm = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const round = (n, d = 0) => { const f = 10 ** d; return Math.round((Number(n) || 0) * f) / f; };
const pctOf = (a, b) => (b ? round((a / b) * 100, 1) : null);
const median = (list) => { const s = list.filter((n) => Number.isFinite(n)).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const usd = (n) => `US$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;
const ars = (n) => `$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;
const isSale = (tipo) => /^(FC[A-Z]?|COT)$/i.test(String(tipo || '').trim());

// --- Doctrina (va en el rol de TODAS las áreas; corta para no sumar tokens) ---

export const METRICS_RULE = 'MÉTRICAS PRIMERO: cada propuesta dice «Métrica que mueve → valor de hoy (fuente y período) → objetivo → cómo y cuándo se mide» y a qué PÚBLICO OBJETIVO apunta (usá el árbol de métricas y el público del tablero). Sin métrica no hay propuesta: si falta el dato, pedilo (cuál y quién lo tiene) y la propuesta queda en estudio. Nunca inventes un valor.';
/** Lo que se le pide a cada propuesta en el JSON (se suma al esquema del área). */
export const METRIC_JSON = '"metrica":{"nombre":"…","actual":"valor de hoy con fuente y período, o vacío si falta","objetivo":"…","medicion":"cómo y cuándo se mide","publico":"línea o público objetivo"}';
/** Regla del CEO para ordenar el top 5. */
export const CEO_METRICS_RULE = 'Ordená el top 5 por IMPACTO ESPERADO EN LA MÉTRICA (cuánto la mueve, qué tan grande es esa métrica para la empresa y qué tan rápido se mide). Una propuesta «SIN MÉTRICA» no sube al top 5.';
/** Regla de Poli (una línea en su prompt). */
export const POLI_METRICS_RULE = 'Justificá cada recomendación con una métrica (cuál, valor de hoy si está en el contexto, objetivo y cómo se mide); si el contexto trae MÉTRICAS DEL NEGOCIO, usalas para «cómo venimos» y nombrá el período y la fuente.';

/** Normaliza la métrica que devuelve la IA. null si no vino nada usable. */
export function parseMetric(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const clip = (value, max) => String(value || '').trim().slice(0, max);
  const out = { nombre: clip(raw.nombre, 120), actual: clip(raw.actual, 200), objetivo: clip(raw.objetivo, 160), medicion: clip(raw.medicion, 200), publico: clip(raw.publico, 160) };
  return out.nombre ? out : null;
}
/** Tiene métrica de verdad: nombre, valor de hoy y objetivo. */
export const hasMetric = (metric) => Boolean(metric?.nombre && metric?.actual && metric?.objetivo && !/^(s\/d|sin dato|-|—|n\/a)$/i.test(metric.actual));
/** El renglón que se suma al detalle de la propuesta (lo ve la gente y el CEO). */
export function metricLine(metric) {
  if (!metric) return 'SIN MÉTRICA: falta decir qué métrica mueve y su valor de hoy.';
  const parts = [`Métrica: ${metric.nombre}`, `hoy ${metric.actual || 'SIN DATO'}`, `objetivo ${metric.objetivo || 'sin definir'}`];
  return `${parts.join(' → ')}${metric.medicion ? ` · se mide: ${metric.medicion}` : ''}${metric.publico ? ` · público: ${metric.publico}` : ''}${hasMetric(metric) ? '' : ' (SIN MÉTRICA COMPLETA: queda en estudio hasta tener el dato)'}`;
}

// --- Árbol de métricas ---
// Cada métrica: id, nombre, que (qué es), calculo (cómo se calcula), donde (dónde verlo en la app), siBaja (qué hacer).
const k = (id, nombre, que, calculo, donde, siBaja) => ({ id, nombre, que, calculo, donde, siBaja });

export const KPI_GROUPS = {
  ventas: { name: 'Ventas', kpis: [
    k('facturacion', 'Facturación', 'Lo vendido en venta directa, en dólares sin IVA.', 'Neto de facturas y COT menos notas de crédito, cada una a su dólar; últimos 30 días contra los 30 anteriores.', 'Gerencia → Ventas', 'Mirar qué clientes grandes no compraron este mes y llamarlos (Cola del día → Reactivar).'),
    k('clientes_activos', 'Clientes activos (6 meses)', 'Clientes que compraron al menos una vez en los últimos 6 meses.', 'Fichas de Contabilium con compras en 6 meses (las 4 empresas).', 'Empresas → filtro «Compras (Contabilium)»', 'Reactivar dormidos y sumar prospectos nuevos.'),
    k('ticket_medio', 'Ticket medio', 'Cuánto compra un cliente cada vez.', 'Facturación de 30 días ÷ cantidad de comprobantes de venta.', 'Gerencia → Ventas', 'Ofrecer lo que se compra junto (kits, accesorios) y presentaciones más grandes.'),
    k('frecuencia', 'Frecuencia de compra', 'Cuántas veces por año compra un cliente activo.', 'Promedio de compras en 12 meses de los clientes que compraron en ese período.', 'Ficha del cliente → Facturación', 'Seguimiento según su frecuencia (Cola del día → Se pasaron de su frecuencia).'),
    k('presupuesto_venta', 'Presupuestos que terminan en venta', 'De cada 10 presupuestos, cuántos se facturan en 60 días.', 'Presupuestos guardados cruzados por CUIT o nombre con la primera factura o COT en 60 días.', 'Prospección → Cola del día → Qué aprendimos', 'Seguir cada presupuesto a los 2 días hábiles y preguntar qué falta para decidir.'),
    k('cumplimiento', '% de cumplimiento del objetivo', 'Lo vendido contra el objetivo del mes de cada vendedor.', 'Vendido ÷ objetivo cargado (por vendedor, razón social, unidad o familia).', 'Gerencia → Ventas → Por vendedor', 'Ver qué unidad está lejos y armar la semana de llamados con esa cartera.'),
    k('perdidos', 'Clientes perdidos', 'Clientes que compraban (2+ compras) y llevan más de 12 meses sin comprar.', 'Fichas de Contabilium con última compra hace más de 365 días.', 'Empresas → filtro «Perdidos»', 'Llamar con una pregunta («¿qué cambió?»), nunca con descuento primero.'),
  ] },
  canales: { name: 'Mercado Libre y Shopify', kpis: [
    k('visitas_ml', 'Visitas', 'Visitas a las publicaciones de Mercado Libre.', 'Suma de las cuentas, últimos 30 días.', 'Productos y canales → Mercado Libre → Resumen', 'Revisar títulos, fotos, clips y publicidad de lo que más vende.'),
    k('conversion_ml', 'Conversión', 'De cada 100 visitas, cuántas compran.', 'Órdenes ÷ visitas, 30 días, todas las cuentas.', 'Mercado Libre → Resumen', 'Precio, fotos, descripción y preguntas sin responder de las publicaciones con más visitas.'),
    k('unidades_ml', 'Unidades vendidas', 'Unidades vendidas en Mercado Libre.', 'Suma de las cuentas, 30 días.', 'Mercado Libre → Resumen', 'Ver publicaciones pausadas por falta de stock.'),
    k('cancelaciones_ml', 'Cancelaciones', '% de órdenes canceladas.', 'Canceladas ÷ órdenes, 30 días.', 'Mercado Libre → Resumen', 'Stock real y tiempos de despacho: cada cancelación baja la reputación.'),
    k('tacos', 'TACoS', 'Cuánto de lo vendido se va en publicidad.', 'Inversión de Product Ads ÷ ventas TOTALES de las cuentas, 30 días (objetivo menos de 17 %).', 'Mercado Libre → Dinero → Publicidad', 'Bajar presupuesto a campañas con ACOS alto y subir gradual a las que superan su objetivo.'),
    k('calidad_ml', 'Calidad de publicaciones', '% de publicaciones revisadas en nivel Profesional.', 'Publicaciones con calidad Profesional ÷ revisadas.', 'Productos → Mejoras', 'Completar fotos, clips, atributos y descripción.'),
    k('experiencia_ml', 'Experiencia de compra en rojo/naranja', 'Publicaciones con problemas de experiencia de compra.', 'Publicaciones en rojo o naranja.', 'Productos → Mejoras', 'Ver los problemas de cada una (demoras, reclamos, devoluciones).'),
    k('reputacion', 'Reputación', 'Color de reputación de cada cuenta.', 'Lo que informa Mercado Libre por cuenta.', 'Mercado Libre → Resumen', 'Reclamos, demoras y cancelaciones: atacar la causa más alta.'),
    k('respuesta_preguntas', 'Preguntas respondidas a tiempo', 'Qué tan rápido respondemos en Mercado Libre.', 'Mediana de horas entre pregunta y respuesta y % respondidas en menos de 12 h, 30 días.', 'Mercado Libre → Resumen', 'Respuestas sugeridas y turnos para que nadie espere de noche ni el fin de semana.'),
    k('pedidos_shopify', 'Pedidos de la tienda web', 'Pedidos de Shopify (sin cancelados).', 'Cantidad en 30 días.', 'Productos y canales → Shopify', 'Precio (regla ML − 10 %), envío y confianza en el checkout.'),
  ] },
  marketing: { name: 'Marketing y redes (Genio CM)', kpis: [
    k('alcance', 'Alcance', 'Cuántas personas distintas vieron el contenido.', 'Estadísticas de Meta Business Suite / TikTok Studio por semana.', 'Sin conectar (falta acceso o exportación de redes)', 'Más Reels cortos con gancho en los primeros 2 segundos.'),
    k('retencion_3s', 'Retención a 3 segundos', 'Qué % de quienes empiezan un video lo siguen mirando a los 3 s.', 'Reproducciones de 3 s ÷ reproducciones.', 'Sin conectar', 'Cambiar el gancho: problema o resultado en el primer cuadro.'),
    k('guardados', 'Guardados', 'Cuántas veces guardaron una pieza (interés real).', 'Estadísticas de cada publicación.', 'Sin conectar', 'Más contenido útil (cómo se aplica, cuánto rinde).'),
    k('compartidos', 'Compartidos', 'Cuántas veces la pasaron a otro.', 'Estadísticas de cada publicación.', 'Sin conectar', 'Contenido para compartir con el que hace la obra.'),
    k('ctr_ads_ml', 'CTR de la publicidad de ML', 'De cada 100 veces que se mostró el anuncio, cuántos hicieron clic.', 'Clics ÷ impresiones de Product Ads, 30 días.', 'Mercado Libre → Dinero → Publicidad', 'Primera foto y título de lo que se anuncia.'),
    k('seguidores', 'Seguidores nuevos', 'Seguidores ganados en la semana.', 'Estadísticas de cada cuenta.', 'Sin conectar', 'Constancia: 3 a 5 piezas por semana por cuenta.'),
    k('consultas_canal', 'Consultas generadas por canal', 'Cuántas consultas llegan por cada canal.', 'Preguntas de ML, mensajes entrantes de WhatsApp y pedidos de Shopify, 30 días.', 'Mercado Libre → Resumen; Por revisar (en pausa)', 'Ver qué canal trae consultas y poner el contenido ahí.'),
    k('costo_consulta', 'Costo por consulta (ML)', 'Cuánto invertimos en publicidad de ML por cada pregunta recibida.', 'Inversión de Product Ads ÷ preguntas de ML, 30 días (en pesos).', 'Mercado Libre → Dinero → Publicidad', 'Pausar lo que gasta sin generar preguntas ni ventas.'),
  ] },
  finanzas: { name: 'Administración y finanzas', kpis: [
    k('dias_cobro', 'Días de cobro (DSO)', 'Cuántos días tarda en entrar la plata de lo vendido.', 'Deuda de clientes en US$ ÷ facturación de 60 días × 60.', 'Facturación → Saldos', 'Cobrar lo más viejo primero y revisar condiciones de pago de los que más deben.'),
    k('deuda_vencida', 'Deuda vencida', '% de la deuda con más de 30 días.', 'Deuda de más de 30 días ÷ deuda total (en US$, misma cuenta que Saldos).', 'Facturación → Saldos', 'Aviso quincenal a comerciales y despacho bloqueado a más de 30 días.'),
    k('caja_13', 'Caja a 13 semanas', 'Si alcanza la plata las próximas 13 semanas.', 'Disponible + lo que entra − lo comprometido, semana a semana.', 'Gerencia → Administración → Tesorería', 'Adelantar cobros o mover pagos antes de la semana en rojo.'),
    k('margen', 'Margen', 'Cuánto queda de cada venta después del costo del producto.', '(Venta − costo) ÷ venta por producto; necesita costos cargados.', 'Stock → Costos; Productos y canales → Productos (ML)', 'Revisar precio o costo de los productos con margen bajo.'),
  ] },
  cobranzas: { name: 'Cobranzas', kpis: [
    k('dso', 'Días de cobro (DSO)', 'Cuántos días tarda en entrar la plata.', 'Deuda ÷ facturación de 60 días × 60.', 'Facturación → Saldos', 'Llamar primero a los que más deben con lo más viejo.'),
    k('deuda_mas60', 'Deuda de más de 60 días', 'Lo que se debe hace más de 60 días (lo más difícil de cobrar).', 'Suma en US$ y % de la deuda total.', 'Facturación → Saldos', 'Plan de pago con fecha y seguimiento semanal.'),
    k('por_revisar', 'Comprobantes de pago por revisar', 'Pagos que mandaron los clientes y nadie confirmó.', 'Cobros en estado pendiente (90 días).', 'Administración → Cobros → Por revisar', 'Revisarlos en el día: un pago sin confirmar es un cliente que «debe» sin deber.'),
    k('recuperado', '% recuperado', 'De lo que estaba vencido, cuánto se cobró en el mes.', 'Cobrado de facturas vencidas ÷ vencido al inicio del mes.', 'Sin dato (Contabilium no da los recibos por API)', 'Anotar el motivo de cada no pago (Ventas → Deudores).'),
  ] },
  compras: { name: 'Compras y stock', kpis: [
    k('quiebres', 'Quiebres de stock', 'Productos que se venden y hoy no tienen stock.', 'SKU con ventas en 3 meses y stock total de Contabilium ≤ 0.', 'Stock → Se termina', 'Pedir ya lo que más vende y revisar el punto de pedido.'),
    k('dias_stock', 'Días de stock', 'Para cuántos días alcanza el stock al ritmo de venta.', 'Mediana de stock ÷ (unidades de 3 meses ÷ 90) de los SKU vendidos.', 'Stock → Se termina', 'Menos de 15 días: reponer; más de 180: frenar compras.'),
    k('rotacion', 'Rotación', 'Cuántas veces por año se vende el stock.', 'Mediana de (unidades de 3 meses × 4) ÷ stock.', 'Stock', 'Rotación baja: no recomprar y empujar la venta.'),
    k('exactitud_inventario', 'Exactitud de inventario', 'Qué parte del stock de la app coincide con Contabilium, por SKU y depósito.', 'SKU y depósito donde app y Contabilium coinciden (tolerancia 1 unidad o 2 %) ÷ los comparados; foto semanal.', 'Stock → Conciliar', 'Atacar primero lo de más USD en juego: pedir reconteo o cargar el ajuste en Contabilium.'),
    k('ordenes_atrasadas', 'Órdenes de compra atrasadas', 'Órdenes abiertas con la fecha de llegada vencida.', 'Atrasadas ÷ abiertas.', 'Compras → Órdenes', 'Llamar al proveedor y avisar a ventas.'),
    k('costo_vs_lista', 'Costo contra lista', 'Si lo que facturó el proveedor coincide con lo pactado.', 'Diferencias al comparar orden y factura.', 'Compras → orden → Comparar con la factura', 'Reclamar la diferencia antes de pagar.'),
  ] },
  produccion: { name: 'Producción y entregas', kpis: [
    k('on_time', 'Entregas a tiempo (on-time)', 'Trabajos entregados en la fecha prometida.', 'Órdenes de producción entregadas a tiempo ÷ entregadas, 90 días.', 'Producción → Números', 'Ver en qué etapa se atrasa y si la fecha prometida es realista.'),
    k('lead_time', 'Lead time', 'Días desde que entra un trabajo hasta que se entrega.', 'Mediana de días ingreso → entrega, 90 días.', 'Producción → Números', 'Atacar la etapa más lenta (cuello de botella).'),
    k('dias_etapa', 'Días por etapa', 'Cuánto tarda cada etapa contra su estándar.', 'Promedio de días por etapa de los eventos de producción.', 'Producción → Tablero', 'La etapa que más se pasa del estándar es la primera a mejorar.'),
    k('retrabajos', 'Retrabajos', 'Trabajos que hubo que rehacer.', 'Eventos marcados como retrabajo, 90 días.', 'Producción', 'Buscar la causa (Ishikawa) y el control que la evita.'),
    k('despacho', 'Días hasta despachar (Entregas)', 'Días desde que se carga el remito hasta que sale.', 'Mediana de días carga → despacho, 60 días.', 'Ventas → Entregas', 'Destrabar bloqueados e incidencias el mismo día.'),
    k('trabados', 'Pedidos trabados', 'Pedidos bloqueados, con incidencia o 3+ días en el mismo estado.', 'Trabados ÷ pendientes.', 'Ventas → Entregas', 'Revisar cada mañana y asignar un responsable.'),
  ] },
  rrhh: { name: 'RRHH', kpis: [
    k('dotacion', 'Personas activas', 'Cuántas personas trabajan hoy.', 'Legajos activos.', 'Administración → RRHH → Personas', '—'),
    k('rotacion_personal', 'Rotación de personal', '% de bajas sobre la dotación.', 'Bajas de 90 días ÷ activos.', 'RRHH → Dados de baja', 'Entrevista de salida y revisar qué sector pierde gente.'),
    k('ausentismo', 'Ausentismo', '% de días hábiles sin fichar sin licencia ni vacaciones.', 'Días sin fichar ÷ días hábiles esperados.', 'RRHH → Fichero (Calendario del mes)', 'Hablar en privado, entender la causa.'),
    k('horas_extra', 'Horas extra', 'Horas trabajadas fuera del horario.', 'Fichero: salida después del horario.', 'RRHH → Fichero', 'Si son siempre las mismas personas, repartir o sumar gente.'),
    k('vacaciones_pendientes', 'Vacaciones por aprobar', 'Pedidos de vacaciones esperando respuesta.', 'Pedidos en estado pedido.', 'RRHH → Vacaciones', 'Responder en la semana.'),
  ] },
  coach: { name: 'Hábitos del equipo (Coach)', kpis: [
    k('anotaciones', 'Anotaciones por semana', 'Cuántos contactos con clientes deja anotados el equipo.', 'Anotaciones compartidas de 14 días ÷ 2.', 'Prospección → Cola del día', 'Anotar en el momento: lo que no se anota no se aprende.'),
    k('sin_resultado', 'Contactos sin resultado marcado', '% de anotaciones sin resultado.', 'Anotaciones sin resultado ÷ anotaciones, 14 días.', 'Prospección → Cola del día', 'Cerrar cada contacto con un resultado (un toque).'),
    k('pendientes_viejos', 'Pendientes de más de 7 días', 'Propuestas y tareas de la mesa que nadie resolvió en una semana.', 'Pendientes con más de 7 días.', 'Mesa de agentes', 'Decidir: hacer, delegar o descartar (Eisenhower).'),
  ] },
  sistemas: { name: 'Sistemas y procesos', kpis: [
    k('crons_ok', 'Actualizaciones automáticas al día', '% de actualizaciones que terminaron bien la última vez.', 'Integraciones con ok ÷ integraciones registradas.', 'Configuración → Datos → Conexiones', 'Mirar la que falló y su error.'),
    k('crons_viejos', 'Actualizaciones sin correr hace 26 h', 'Integraciones que no corrieron en el último día.', 'Última corrida hace más de 26 h.', 'Conexiones', 'Correrla a mano y revisar el horario.'),
  ] },
};

/** Umbrales que YA figuran en las definiciones (TACoS < 17 %; días de stock: < 15 reponer, > 180 frenar compras).
 * Devuelve 'bien' | 'atencion' | 'mal' o null (sin objetivo definido o sin valor): solo es para mostrar, no cambia ningún cálculo. */
export const KPI_TARGETS = {
  tacos: (n) => (n < 17 ? 'bien' : 'mal'),
  dias_stock: (n) => (n < 15 ? 'mal' : n > 180 ? 'atencion' : 'bien'),
};
export function kpiStatus(id, value) {
  const rule = KPI_TARGETS[id];
  const n = value?.valor;
  if (!rule || n == null || !Number.isFinite(Number(n))) return null;
  return rule(Number(n));
}

/** Qué grupos de métricas ve cada área de la mesa chica (el CEO ve los de la empresa). */
export const AREA_KPI_GROUPS = {
  lider: ['ventas', 'canales', 'finanzas', 'produccion'],
  ventas: ['ventas'],
  cobranzas: ['cobranzas'],
  compras: ['compras'],
  marketing: ['marketing', 'canales'],
  tesorero: ['finanzas', 'cobranzas'],
  rrhh: ['rrhh'],
  coach: ['coach'],
  produccion: ['produccion'],
  sistemas: ['sistemas'],
  ideas: ['canales', 'marketing'],
};
/** Grupos que NO se guardan en la foto compartida (RRHH es privado: solo lo ve el área en su tablero). */
export const PRIVATE_GROUPS = new Set(['rrhh']);
/** Áreas que reciben el público objetivo en su tablero. */
export const PUBLIC_AREAS = new Set(['lider', 'ventas', 'marketing', 'ideas']);

// --- Cálculo de valores (cada uno tolerante: sin datos, valor null y el motivo) ---

const v = (valor, texto, fuente, periodo = '') => ({ valor, texto, fuente, periodo });
const missing = (motivo) => ({ valor: null, texto: `sin dato: ${motivo}`, fuente: '', periodo: '' });

function ventasValues(d, today) {
  const out = {};
  const comps = d.comps;
  if (comps) {
    const cut = addDays(today, -30); const from = addDays(today, -60);
    let now = 0; let before = 0; let sales = 0; const buyers = new Set();
    for (const comp of comps) {
      const date = day(comp.fecha);
      if (date < from || date > today) continue;
      const value = compNetUsd(comp) || 0;
      if (date >= cut) { now += value; if (isSale(comp.tipo) && value > 0) { sales += 1; buyers.add(`${comp.company}|${comp.cliente_id || comp.cliente}`); } } else before += value;
    }
    const change = before ? `${now >= before ? '+' : ''}${Math.round(((now - before) / before) * 100)} % contra los 30 anteriores` : '';
    out.facturacion = v(round(now), `${usd(now)}${change ? ` (${change})` : ''}`, 'Contabilium (comprobantes)', '30 días');
    out.ticket_medio = sales ? v(round(now / sales), `${usd(now / sales)} por comprobante (${sales} ventas, ${buyers.size} clientes)`, 'Contabilium', '30 días') : missing('no hubo ventas en 30 días');
  } else { out.facturacion = missing('no se pudieron leer los comprobantes'); out.ticket_medio = out.facturacion; }
  const clients = d.clientes;
  if (clients) {
    const active6 = clients.filter((row) => Number(row.compras_6m) > 0).length;
    const year = clients.filter((row) => Number(row.compras_12m) > 0);
    const lost = clients.filter((row) => Number(row.compras_total) >= 2 && row.ultima_compra && daysBetween(row.ultima_compra, today) > 365).length;
    out.clientes_activos = v(active6, `${active6} clientes`, 'Contabilium (clientes que compraron)', '6 meses');
    out.frecuencia = year.length ? v(round(year.reduce((sum, row) => sum + Number(row.compras_12m), 0) / year.length, 1), `${round(year.reduce((sum, row) => sum + Number(row.compras_12m), 0) / year.length, 1)} compras por año por cliente activo`, 'Contabilium', '12 meses') : missing('sin compras en 12 meses');
    out.perdidos = v(lost, `${lost} clientes (2+ compras y más de 12 meses sin comprar)`, 'Contabilium', 'hoy');
  } else ['clientes_activos', 'frecuencia', 'perdidos'].forEach((id) => { out[id] = missing('no se pudieron leer los clientes de Contabilium'); });
  if (d.quotes && d.quotes.length && comps) {
    const result = presupuestoConversion({ quotes: quotesFromStore(d.quotes, []), comprobantes: comps, today, months: 4 });
    out.presupuesto_venta = result.enough ? v(result.rate, `${result.rate} % (${result.closed} de ${result.decided} decididos)`, 'Presupuestos + Contabilium', '4 meses') : missing(`pocos presupuestos decididos (${result.decided}); hacen falta 5`);
  } else out.presupuesto_venta = missing('todavía no hay presupuestos guardados en Ventas → Presupuestos');
  out.cumplimiento = missing('se ve por vendedor en Gerencia → Ventas → Por vendedor (no se resume acá)');
  return out;
}

function canalesValues(d) {
  const out = {};
  const accounts = d.mlMetrics || [];
  if (accounts.length) {
    const sum = (fn) => accounts.reduce((total, row) => total + (Number(fn(row.data || {})) || 0), 0);
    const visits = sum((x) => x.visits); const orders = sum((x) => x.sales?.orders); const units = sum((x) => x.sales?.units);
    const cancelled = sum((x) => x.sales?.cancelled); const amount = sum((x) => x.sales?.amount); const pending = sum((x) => x.questionsPending);
    out.visitas_ml = v(visits, `${visits.toLocaleString('es-AR')} visitas (${accounts.length} cuentas)`, 'Mercado Libre (resumen diario)', '30 días');
    out.conversion_ml = visits ? v(pctOf(orders, visits), `${pctOf(orders, visits)} % (${orders} órdenes)`, 'Mercado Libre', '30 días') : missing('sin visitas leídas');
    out.unidades_ml = v(units, `${units.toLocaleString('es-AR')} unidades`, 'Mercado Libre', '30 días');
    out.cancelaciones_ml = orders ? v(pctOf(cancelled, orders), `${pctOf(cancelled, orders)} % (${cancelled} canceladas)`, 'Mercado Libre', '30 días') : missing('sin órdenes');
    const reps = accounts.map((row) => `${row.nickname || row.seller_id}: ${String(row.data?.reputation?.level || 'sin dato').replace(/^\d_/, '')}`);
    out.reputacion = v(null, reps.join(' · '), 'Mercado Libre', 'hoy');
    out.pendientes_ml = pending;
    const spend = (d.mlAds || []).reduce((total, row) => total + (Number(row.spend) || 0), 0);
    out.tacos = d.mlAds?.length && amount ? v(pctOf(spend, amount), `${pctOf(spend, amount)} % (${ars(spend)} invertidos sobre ${ars(amount)} vendidos; objetivo menos de 17 %)`, 'Product Ads + Mercado Libre', '30 días') : missing('falta la lectura de Publicidad de ML');
    out._amount = amount; out._spend = spend;
  } else ['visitas_ml', 'conversion_ml', 'unidades_ml', 'cancelaciones_ml', 'reputacion', 'tacos'].forEach((id) => { out[id] = missing('no hay resumen de Mercado Libre de los últimos 3 días'); });
  const health = d.mlHealth;
  if (health?.length) {
    const reviewed = health.filter((row) => row.quality_level);
    const pro = reviewed.filter((row) => /profesional/i.test(row.quality_level)).length;
    const bad = health.filter((row) => ['red', 'orange'].includes(row.px_color)).length;
    out.calidad_ml = reviewed.length ? v(pctOf(pro, reviewed.length), `${pctOf(pro, reviewed.length)} % en Profesional (${pro} de ${reviewed.length} revisadas)`, 'Calidad de ML', 'última revisión') : missing('sin publicaciones revisadas');
    out.experiencia_ml = v(bad, `${bad} publicaciones en rojo o naranja`, 'Experiencia de compra de ML', 'última revisión');
  } else { out.calidad_ml = missing('sin revisión de calidad de ML'); out.experiencia_ml = out.calidad_ml; }
  const questions = (d.mlQuestions || []).filter((row) => row.answered_at && row.asked_at);
  if (questions.length) {
    const hours = questions.map((row) => (Date.parse(row.answered_at) - Date.parse(row.asked_at)) / 3600000).filter((h) => h >= 0);
    const fast = hours.filter((h) => h <= 12).length;
    out.respuesta_preguntas = v(pctOf(fast, hours.length), `mediana ${round(median(hours), 1)} h; ${pctOf(fast, hours.length)} % en menos de 12 h (${hours.length} respondidas${out.pendientes_ml ? `, ${out.pendientes_ml} sin responder hoy` : ''})`, 'Preguntas de ML', '30 días');
  } else out.respuesta_preguntas = missing('sin preguntas respondidas leídas');
  out.pedidos_shopify = d.shopify ? v(d.shopify.filter((row) => !row.cancelado).length, `${d.shopify.filter((row) => !row.cancelado).length} pedidos`, 'Shopify', '30 días') : missing('no se pudieron leer los pedidos de Shopify');
  return out;
}

const SOCIAL_MISSING = 'falta conectar las redes (Meta Business Suite / TikTok): ver la pregunta del Genio CM';
function marketingValues(d, canales) {
  const out = Object.fromEntries(['alcance', 'retencion_3s', 'guardados', 'compartidos', 'seguidores'].map((id) => [id, missing(SOCIAL_MISSING)]));
  const ads = d.mlAds || [];
  const clicks = ads.reduce((t, row) => t + (Number(row.clicks) || 0), 0); const prints = ads.reduce((t, row) => t + (Number(row.prints) || 0), 0);
  out.ctr_ads_ml = prints ? v(round((clicks / prints) * 100, 2), `${round((clicks / prints) * 100, 2)} % (${clicks.toLocaleString('es-AR')} clics)`, 'Product Ads de ML', '30 días') : missing('falta la lectura de Publicidad de ML');
  const asked = d.mlQuestions ? d.mlQuestions.length : null;
  const wa = d.waInbound; const shop = d.shopify ? d.shopify.filter((row) => !row.cancelado).length : null;
  out.consultas_canal = asked == null && wa == null ? missing('no se pudieron leer preguntas ni mensajes') : v(asked, [asked != null ? `ML ${asked} preguntas` : '', wa != null ? `WhatsApp ${wa} contactos (recepción en pausa)` : '', shop != null ? `Shopify ${shop} pedidos` : ''].filter(Boolean).join(' · '), 'ML + WhatsApp + Shopify', '30 días');
  const spend = canales._spend || ads.reduce((t, row) => t + (Number(row.spend) || 0), 0);
  out.costo_consulta = asked && spend ? v(round(spend / asked), `${ars(spend / asked)} de publicidad por pregunta`, 'Product Ads ÷ preguntas de ML', '30 días') : missing('falta inversión de publicidad o preguntas de ML');
  return out;
}

function deudaValues(d, today, comps) {
  if (!d.debts) return null;
  const { totals } = clientBalances(d.debts, { today });
  const debt = totals.debenUsd || {};
  const cut = addDays(today, -60);
  const sales60 = (comps || []).filter((comp) => day(comp.fecha) >= cut).reduce((sum, comp) => sum + (compNetUsd(comp) || 0), 0);
  return { total: Number(debt.total) || 0, b30: Number(debt.b30) || 0, mas60: Number(debt.mas) || 0, sales60, partial: Boolean(debt.partial) };
}
function finanzasValues(d, today) {
  const debt = deudaValues(d, today, d.comps);
  const out = {};
  if (debt) {
    out.dias_cobro = debt.sales60 > 0 ? v(Math.round((debt.total / debt.sales60) * 60), `${Math.round((debt.total / debt.sales60) * 60)} días (deben ${usd(debt.total)})`, 'Saldos de Contabilium + facturación', 'hoy / 60 días') : missing('sin facturación de 60 días');
    out.deuda_vencida = debt.total ? v(pctOf(debt.total - debt.b30, debt.total), `${pctOf(debt.total - debt.b30, debt.total)} % con más de 30 días (${usd(debt.total - debt.b30)})${debt.partial ? ' (parcial)' : ''}`, 'Saldos de Contabilium', 'hoy') : v(0, 'sin deuda', 'Saldos', 'hoy');
  } else { out.dias_cobro = missing('no se pudieron leer los saldos'); out.deuda_vencida = out.dias_cobro; }
  out.caja_13 = missing('se arma en Gerencia → Administración → Tesorería (cajas + compromisos)');
  out.margen = missing('faltan costos por producto completos (Stock → Costos)');
  return out;
}
function cobranzasValues(d, today, fin) {
  const debt = deudaValues(d, today, d.comps);
  const out = { dso: fin.dias_cobro };
  out.deuda_mas60 = debt ? v(round(debt.mas60), `${usd(debt.mas60)} (${pctOf(debt.mas60, debt.total) ?? 0} % de la deuda)`, 'Saldos de Contabilium', 'hoy') : missing('no se pudieron leer los saldos');
  out.por_revisar = d.pagos ? v(d.pagos.filter((row) => !/confirm|descart/i.test(String(row.estado || ''))).length, `${d.pagos.filter((row) => !/confirm|descart/i.test(String(row.estado || ''))).length} comprobantes`, 'Cobros', '90 días') : missing('no se pudo leer Cobros');
  out.recuperado = missing('Contabilium no da los recibos por API');
  return out;
}

/** Exactitud de inventario: la última foto semanal de Stock → Conciliar (crm_system_status 'stock-conciliacion'). */
export function inventoryAccuracy(conciliacion) {
  const weeks = Object.values(conciliacion?.accuracy || {}).filter((snap) => snap && snap.pct != null).sort((a, b) => String(a.week).localeCompare(String(b.week)));
  const last = weeks[weeks.length - 1];
  if (!last) return missing('nadie abrió todavía Stock → Conciliar');
  const prev = weeks[weeks.length - 2];
  const trend = prev ? ` (semana anterior ${prev.pct} %)` : '';
  return v(last.pct, `${last.pct} % (${last.matching} de ${last.checked} SKU por depósito coinciden)${trend}`, 'Stock → Conciliar', `semana del ${String(last.week).split('-').reverse().join('/')}`);
}

const CLOSED_PO = /recib|cancel|anul|cerrad/i;
function comprasValues(d, today) {
  const out = {};
  if (d.stock && d.ventasCodigo) {
    const stock = contabiliumByCode(d.stock);
    let breaks = 0; const days = []; const turns = [];
    for (const row of d.ventasCodigo) {
      const code = String(row.codigo || '').trim().toUpperCase().replace(/\s+/g, '');
      const units = Number(row.unidades_3m) || 0;
      if (!units || !stock.has(code)) continue;
      const total = stock.get(code).total;
      if (total == null) continue;
      if (total <= 0) { breaks += 1; continue; }
      days.push(total / (units / 90)); turns.push((units * 4) / total);
    }
    out.quiebres = v(breaks, `${breaks} productos vendidos en 3 meses sin stock`, 'Stock de Contabilium + ventas por código', 'hoy');
    out.dias_stock = days.length ? v(Math.round(median(days)), `${Math.round(median(days))} días (mediana de ${days.length} productos)`, 'Stock de Contabilium', 'hoy') : missing('sin productos con stock y ventas');
    out.rotacion = turns.length ? v(round(median(turns), 1), `${round(median(turns), 1)} veces por año (mediana)`, 'Stock de Contabilium', '3 meses anualizado') : missing('sin productos con stock y ventas');
  } else ['quiebres', 'dias_stock', 'rotacion'].forEach((id) => { out[id] = missing('no se pudo leer el stock de Contabilium'); });
  if (d.orders) {
    const open = d.orders.filter((row) => !row.is_test && !CLOSED_PO.test(String(row.status || '')));
    const late = open.filter((row) => row.eta && day(row.eta) < today).length;
    out.ordenes_atrasadas = open.length ? v(pctOf(late, open.length), `${late} de ${open.length} abiertas`, 'Compras → Órdenes', 'hoy') : v(0, 'ninguna orden abierta', 'Compras', 'hoy');
  } else out.ordenes_atrasadas = missing('no se pudieron leer las órdenes');
  out.costo_vs_lista = missing('se ve orden por orden al comparar con la factura; no se resume todavía');
  out.exactitud_inventario = inventoryAccuracy(d.conciliacion);
  return out;
}

const OPEN_ENTREGAS = ['cargado', 'impreso', 'bloqueado', 'incidencia'];
function produccionValues(d, today) {
  const out = {};
  const orders = (d.produccion || []).filter((row) => row.entregado_at && day(row.entregado_at) >= addDays(today, -90));
  if (orders.length) {
    const onTime = orders.filter((row) => row.fecha_prometida && day(row.entregado_at) <= day(row.fecha_prometida)).length;
    out.on_time = v(pctOf(onTime, orders.length), `${pctOf(onTime, orders.length)} % (${onTime} de ${orders.length})`, 'Producción', '90 días');
    const lead = orders.filter((row) => row.fecha_ingreso).map((row) => daysBetween(row.fecha_ingreso, row.entregado_at));
    out.lead_time = lead.length ? v(median(lead), `${median(lead)} días (mediana)`, 'Producción', '90 días') : missing('sin fecha de ingreso');
  } else { out.on_time = missing('todavía no hay trabajos entregados cargados en Producción'); out.lead_time = out.on_time; }
  const events = d.produccionEventos || [];
  if (events.length) {
    const byStage = new Map();
    for (const row of events) if (row.etapa && Number.isFinite(Number(row.dias))) { const s = byStage.get(row.etapa) || { dias: 0, n: 0, std: 0 }; s.dias += Number(row.dias); s.n += 1; s.std += Number(row.estandar) || 0; byStage.set(row.etapa, s); }
    const list = [...byStage.entries()].map(([etapa, s]) => ({ etapa, dias: round(s.dias / s.n, 1), std: round(s.std / s.n, 1) })).sort((a, b) => (b.dias - b.std) - (a.dias - a.std));
    out.dias_etapa = list.length ? v(null, list.slice(0, 3).map((row) => `${row.etapa} ${row.dias} d (estándar ${row.std})`).join(' · '), 'Producción', 'eventos cargados') : missing('sin días por etapa');
    const re = events.filter((row) => /retrabaj|rehac/i.test(`${row.tipo} ${row.motivo || ''}`)).length;
    out.retrabajos = v(re, `${re} retrabajos`, 'Producción', 'eventos cargados');
  } else { out.dias_etapa = missing('todavía no hay eventos de producción cargados'); out.retrabajos = out.dias_etapa; }
  if (d.entregas) {
    const dispatched = d.entregas.filter((row) => row.fecha_despacho && row.created_at).map((row) => daysBetween(row.created_at, row.fecha_despacho)).filter((n) => n >= 0);
    out.despacho = dispatched.length ? v(median(dispatched), `${median(dispatched)} días (mediana de ${dispatched.length} despachos)`, 'Entregas', '60 días') : missing('sin despachos con fecha en 60 días');
    const open = d.entregas.filter((row) => OPEN_ENTREGAS.includes(row.estado));
    const stuck = open.filter((row) => row.estado === 'bloqueado' || row.estado === 'incidencia' || daysBetween(row.estado_desde || row.created_at, today) >= 3).length;
    out.trabados = v(pctOf(stuck, open.length) ?? 0, `${stuck} de ${open.length} pendientes`, 'Entregas', 'hoy');
  } else { out.despacho = missing('no se pudo leer Entregas'); out.trabados = out.despacho; }
  return out;
}

function rrhhValues(d, today) {
  if (!d.legajos) return Object.fromEntries(KPI_GROUPS.rrhh.kpis.map((kpi) => [kpi.id, missing('no se pudieron leer los legajos')]));
  const active = d.legajos.filter((row) => row.estado === 'activo').length;
  const bajas = d.legajos.filter((row) => row.estado === 'baja' && row.baja_fecha && day(row.baja_fecha) >= addDays(today, -90)).length;
  const pending = (d.vacaciones || []).filter((row) => /pend|pedid/i.test(String(row.estado || ''))).length;
  return {
    dotacion: v(active, `${active} personas`, 'Legajos', 'hoy'),
    rotacion_personal: v(pctOf(bajas, active) ?? 0, `${pctOf(bajas, active) ?? 0} % (${bajas} bajas)`, 'Legajos', '90 días'),
    ausentismo: missing('el fichero vive en una planilla de Google: se ve en RRHH → Fichero, no se resume acá'),
    horas_extra: missing('se ven en RRHH → Fichero (azul = hora extra), no se resumen acá'),
    vacaciones_pendientes: v(pending, `${pending} pedidos`, 'RRHH → Vacaciones', 'hoy'),
  };
}

function coachValues(d, today) {
  const out = {};
  if (d.notes) {
    const recent = d.notes.filter((row) => day(row.noted_at) >= addDays(today, -14));
    out.anotaciones = v(round(recent.length / 2, 1), `${round(recent.length / 2, 1)} por semana`, 'Anotaciones compartidas del equipo', '14 días');
    out.sin_resultado = recent.length ? v(pctOf(recent.filter((row) => !row.outcome).length, recent.length), `${pctOf(recent.filter((row) => !row.outcome).length, recent.length)} % sin resultado`, 'Anotaciones', '14 días') : missing('sin anotaciones en 14 días');
  } else { out.anotaciones = missing('no se pudieron leer las anotaciones'); out.sin_resultado = out.anotaciones; }
  out.pendientes_viejos = d.desk ? v(d.desk.filter((row) => row.estado === 'pendiente' && row.creado && daysBetween(row.creado, today) > 7).length, `${d.desk.filter((row) => row.estado === 'pendiente' && row.creado && daysBetween(row.creado, today) > 7).length} pendientes`, 'Mesa de agentes', 'hoy') : missing('no se pudo leer la Mesa');
  return out;
}

function sistemasValues(d, now) {
  if (!d.integraciones) return { crons_ok: missing('no se pudieron leer las conexiones'), crons_viejos: missing('no se pudieron leer las conexiones') };
  // 11/12: sin las tareas dadas de baja ni las que se corren a mano (src/integrations-status.mjs).
  const rows = liveIntegrationRows(d.integraciones);
  const ok = rows.filter((row) => !integrationRowProblem(row, now)).length;
  const old = rows.filter((row) => /26 h|nunca/.test(integrationRowProblem(row, now))).length;
  return { crons_ok: v(pctOf(ok, rows.length), `${ok} de ${rows.length} terminaron bien`, 'Conexiones', 'última corrida'), crons_viejos: v(old, `${old} sin correr hace 26 h`, 'Conexiones', 'hoy') };
}

/** Los valores de hoy de los grupos pedidos. data = lo que se leyó (lib/metricas.mjs loadKpiData). */
export function kpiValues(groups = Object.keys(KPI_GROUPS), data = {}, today = '', now = Date.parse(`${today}T15:00:00Z`)) {
  const out = {};
  const want = new Set(groups);
  const canales = want.has('canales') || want.has('marketing') ? canalesValues(data) : null;
  const finanzas = want.has('finanzas') || want.has('cobranzas') ? finanzasValues(data, today) : null;
  const safe = (fn) => { try { return fn(); } catch (error) { return { _error: missing(`error al calcular (${error?.message || error})`) }; } };
  if (want.has('ventas')) out.ventas = safe(() => ventasValues(data, today));
  if (canales && want.has('canales')) out.canales = canales;
  if (want.has('marketing')) out.marketing = safe(() => marketingValues(data, canales || {}));
  if (finanzas && want.has('finanzas')) out.finanzas = finanzas;
  if (want.has('cobranzas')) out.cobranzas = safe(() => cobranzasValues(data, today, finanzas));
  if (want.has('compras')) out.compras = safe(() => comprasValues(data, today));
  if (want.has('produccion')) out.produccion = safe(() => produccionValues(data, today));
  if (want.has('rrhh')) out.rrhh = safe(() => rrhhValues(data, today));
  if (want.has('coach')) out.coach = safe(() => coachValues(data, today));
  if (want.has('sistemas')) out.sistemas = safe(() => sistemasValues(data, now));
  // Solo lo que tiene definición en el árbol (sin auxiliares internos).
  for (const [group, values] of Object.entries(out)) out[group] = Object.fromEntries(KPI_GROUPS[group].kpis.map((kpi) => [kpi.id, values[kpi.id] || values._error || missing('sin cálculo')]));
  return out;
}

/** Sección del tablero de un área: su árbol con el valor de hoy (o qué falta). */
export function metricsSection(area, values = {}) {
  const groups = AREA_KPI_GROUPS[area] || [];
  if (!groups.length) return '';
  const lines = [];
  for (const group of groups) {
    const def = KPI_GROUPS[group];
    const vals = values[group] || {};
    lines.push(`${def.name}:`);
    for (const kpi of def.kpis) lines.push(`- ${kpi.nombre}: ${vals[kpi.id]?.texto || 'sin dato'}${vals[kpi.id]?.periodo ? ` [${vals[kpi.id].periodo}${vals[kpi.id].fuente ? `, ${vals[kpi.id].fuente}` : ''}]` : ''}`);
  }
  return `## Árbol de métricas del área (valores de hoy; «sin dato» = pedilo antes de proponer)\n${lines.join('\n')}`;
}

// --- Público objetivo por línea de negocio ---

// Las 7 líneas. match = renglón de Contabilium (código o nombre) o título de ML. families = familias de Prospección.
export const LINES = [
  { id: 'penosil', name: 'Penosil (espumas en pomo, selladores, adhesivos)', families: ['Penosil'], match: /penosil|easy ?spray|easy ?pega|\bpu-?4\d|silicon|sellador|anclaje|^ps-/ },
  { id: 'purmac', name: 'PURMAC (máquinas, pistolas y repuestos)', families: ['PURMAC', 'Poliurea'], match: /m[aá]quina|pistola|graco|fusion|purmac|\bpma?-?\d|boquilla|manguera|camara de mezcla|repuesto|proporcionador|reactor/ },
  { id: 'imperpur', name: 'Imperpur / carrozados (cajas térmicas, aplicación)', families: ['Carrozados', 'Carrozados Imperpur'], match: /carrozad|ca-ter|aplicaci[oó]n (x m3 )?(de )?poliuretano|mano de obra|imperpur|furg[oó]n|caja t[eé]rmica/ },
  { id: 'resinplast', name: 'Resinplast (resinas, fibra, gelcoat, epoxi)', families: ['Resinplast'], match: /resin|^re-|fibra|gelcoat|prfv|catalizador|epox|poli[eé]ster|tejido|manta de vidrio|poxi|mek|cobalto/ },
  { id: 'poliuretano', name: 'Poliplast · poliuretano (sistemas, poliol, iso, espumas, planchas)', families: ['Poliuretano', 'Planchas', 'Química', 'Adheplast'], match: /\biso|isocian|poliol|7[0-9]{2} ?i[rm]|61[89]|\bsp\b|^sp-|espuma|poliuretano|plancha/ },
  { id: 'hogar', name: 'Foam Factory · hogar (Mercado Libre COMARG/FOAMHOME/HOMEARG1)', families: [], match: /robot|manta|taza|esponja|timbre|plancha vertical|bandeja|riel|cutter|almohada|hogar/ },
  { id: 'rapyp', name: 'RAPYP (aplicadores de poliuretano y poliurea)', families: ['PURMAC', 'Poliurea'], match: /\bsp\b|^sp-|61[89]|proyect|poliurea|krypton|isopm/, overlap: 'se superpone con Poliuretano y PURMAC: son los aplicadores (compran sistemas proyectados o máquinas)' },
];
const LINE_BY_ID = Object.fromEntries(LINES.map((line) => [line.id, line]));
/** Línea principal de un renglón (primera que coincide, sin RAPYP que es transversal). */
export function lineOf(text = '', company = '') {
  const value = norm(text);
  if (/^(COMARG|FOAMHOME|HOMEARG1)$/i.test(String(company))) return 'hogar';
  for (const line of LINES) if (line.id !== 'rapyp' && line.id !== 'hogar' && line.match.test(value)) return line.id;
  return '';
}
export const isRapyp = (text = '') => LINE_BY_ID.rapyp.match.test(norm(text));

const sizeOf = (usdYear) => (usdYear >= 10000 ? 'grande (más de US$ 10.000/año)' : usdYear >= 1000 ? 'mediano (US$ 1.000 a 10.000)' : 'chico (menos de US$ 1.000)');
const top = (map, n = 4) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);

/**
 * Público objetivo por línea. Entradas:
 *  items: renglones de venta directa de 12 meses (company, comprobante_id, codigo, nombre, neto_usd, signo, canal)
 *  comps: comprobantes de 12 meses (company, id, cliente_id, cliente, fecha)
 *  clientes: clientes_compras (company, cliente_id, provincia, ciudad)
 *  mlItems: publicaciones activas (title, sold_quantity, seller_id?) · questions: preguntas de ML de 90 días (item_id, question)
 */
export function publicosObjetivo({ items = [], comps = [], clientes = [], mlItems = [], questions = [], today = '' } = {}) {
  const compOf = new Map(comps.map((row) => [`${row.company}|${row.id}`, row]));
  const placeOf = new Map(clientes.map((row) => [`${row.company}|${row.cliente_id}`, row]));
  const acc = Object.fromEntries(LINES.map((line) => [line.id, { usd: 0, comps: new Set(), clients: new Map(), byCompany: new Map(), provinces: new Map(), sizes: new Map(), mlUnits: 0, mlItems: 0, questions: 0, topics: new Map() }]));
  const add = (id, line, comp) => {
    const a = acc[id];
    const value = Number(line.neto_usd) || 0;
    a.usd += value;
    a.byCompany.set(line.company, (a.byCompany.get(line.company) || 0) + value);
    if (!comp) return;
    const key = `${comp.company}|${comp.cliente_id || comp.cliente}`;
    a.comps.add(`${comp.company}|${comp.id}`);
    const client = a.clients.get(key) || { usd: 0, comps: new Set() };
    client.usd += value; client.comps.add(comp.id);
    a.clients.set(key, client);
  };
  for (const line of items) {
    if (Number(line.signo) < 0 || isGerenciaExcluded(line)) continue;
    const text = `${line.codigo || ''} ${line.nombre || ''}`;
    const id = lineOf(text, line.canal === 'ml' ? line.company : '');
    const comp = compOf.get(`${line.company}|${line.comprobante_id}`);
    if (id) add(id, line, comp);
    if (isRapyp(text)) add('rapyp', line, comp);
  }
  for (const [id, a] of Object.entries(acc)) {
    for (const [key, client] of a.clients) {
      const place = placeOf.get(key);
      const prov = String(place?.provincia || '').trim() || 'sin provincia';
      a.provinces.set(prov, (a.provinces.get(prov) || 0) + 1);
      const size = sizeOf(client.usd); a.sizes.set(size, (a.sizes.get(size) || 0) + 1);
    }
    a.id = id;
  }
  const lineOfItem = new Map();
  for (const item of mlItems) {
    const id = lineOf(item.title || '', item.hogar ? 'COMARG' : '');
    if (id) { acc[id].mlUnits += Number(item.sold_quantity) || 0; acc[id].mlItems += 1; lineOfItem.set(item.id, id); }
    if (isRapyp(item.title)) { acc.rapyp.mlUnits += Number(item.sold_quantity) || 0; acc.rapyp.mlItems += 1; }
  }
  for (const row of questions) {
    const id = lineOfItem.get(row.item_id);
    if (!id) continue;
    acc[id].questions += 1;
    const topic = detectIntent(row.question)?.label || 'Otros';
    acc[id].topics.set(topic, (acc[id].topics.get(topic) || 0) + 1);
  }
  const lines = LINES.map((line) => {
    const a = acc[line.id];
    const clients = a.clients.size;
    const freq = clients ? round([...a.clients.values()].reduce((sum, c) => sum + c.comps.size, 0) / clients, 1) : null;
    const top10 = [...a.clients.values()].map((c) => c.usd).sort((x, y) => y - x);
    const share10 = a.usd > 0 && top10.length ? pctOf(top10.slice(0, Math.max(1, Math.ceil(top10.length / 10))).reduce((s, x) => s + x, 0), a.usd) : null;
    const rubros = [...new Set(PROSPECT_FAMILIES.filter((family) => line.families.includes(family.key)).flatMap((family) => family.rubros))].slice(0, 8);
    return {
      id: line.id, name: line.name, overlap: line.overlap || '',
      usd12m: round(a.usd), clientes: clients, comprobantes: a.comps.size,
      ticket: a.comps.size ? round(a.usd / a.comps.size) : null, frecuencia: freq, concentracion10: share10,
      zonas: top(a.provinces).map(([name, n]) => ({ name, n })), tamanos: top(a.sizes, 3).map(([name, n]) => ({ name, n })),
      empresas: top(a.byCompany).map(([name, value]) => ({ name, usd: round(value) })),
      ml: { publicaciones: a.mlItems, unidades: a.mlUnits, preguntas90: a.questions, temas: top(a.topics, 4).map(([name, n]) => ({ name, n })) },
      rubros,
    };
  });
  return { at: today, lines };
}

/** Texto corto de una línea (tablero de la mesa, Poli). */
export function publicoText(line) {
  if (!line) return '';
  const parts = [`${line.name}${line.overlap ? ` (${line.overlap})` : ''}:`];
  if (line.clientes) parts.push(`${line.clientes} clientes en 12 meses, ${usd(line.usd12m)} en venta directa; ticket ${usd(line.ticket)} por comprobante; ${line.frecuencia} compras por cliente al año${line.concentracion10 != null ? `; el 10 % que más compra hace el ${line.concentracion10} %` : ''}.`);
  else parts.push('sin ventas directas identificadas en 12 meses.');
  if (line.zonas?.length) parts.push(`Zonas: ${line.zonas.map((z) => `${z.name} ${z.n}`).join(', ')}.`);
  if (line.tamanos?.length) parts.push(`Tamaño: ${line.tamanos.map((s) => `${s.name.split(' (')[0]} ${s.n}`).join(', ')}.`);
  if (line.empresas?.length) parts.push(`Factura: ${line.empresas.map((e) => e.name).join(', ')}.`);
  if (line.ml?.publicaciones) parts.push(`Mercado Libre: ${line.ml.publicaciones} publicaciones activas, ${line.ml.unidades} unidades vendidas en su vida, ${line.ml.preguntas90} preguntas en 90 días${line.ml.temas?.length ? ` (preguntan por ${line.ml.temas.map((t) => t.name).join(', ')})` : ''}.`);
  if (line.rubros?.length) parts.push(`Rubros a buscar: ${line.rubros.join(', ')}.`);
  return parts.join(' ');
}
export function publicosSection(publicos) {
  if (!publicos?.lines?.length) return '## Público objetivo por línea\n(todavía no se calculó: Configuración → Mesa chica o Academia → Métricas del negocio → Actualizar)';
  return `## Público objetivo por línea (12 meses${publicos.at ? `, calculado el ${publicos.at}` : ''})\n${publicos.lines.map((line) => `- ${publicoText(line)}`).join('\n')}`;
}

// --- Poli ---

const METRIC_ASK = /\b(c[oó]mo (venimos|vamos|estamos|viene)|m[eé]tric|kpi|indicador|ticket (medio|promedio)|conversi[oó]n|tacos|dso|d[ií]as de cobro|rotaci[oó]n|quiebre|p[uú]blico objetivo|qui[eé]n (nos )?compra|a qui[eé]n le vendemos|cliente ideal|facturaci[oó]n (del|de este) mes|clientes activos|frecuencia de compra|cuanto (nos )?deben|nos deben|deuda (total|vencida)|deudores|por revisar|cumplimiento|objetivo del mes|d[ií]as de stock|clientes perdidos|cuanto vendimos|vendimos en (mercado ?libre|ml)|visitas de (mercado ?libre|ml)|reputaci[oó]n|pedidos de (shopify|la tienda))/;
export const asksMetrics = (question = '') => METRIC_ASK.test(norm(question));

// 06/12 (pulido de Poli): cada grupo de métricas con los módulos que lo ven (alcanza con uno). Todas están en
// Academia → Métricas del negocio; además las ve quien tiene la pantalla de ese tema (ej. Administrativo, sin Academia,
// ve las de cobranzas porque tiene Cobros). Expedición (sin Academia) no recibe las de ventas ni las de finanzas.
export const METRIC_GROUP_MODULES = {
  ventas: ['academy', 'sales', 'gerencia'],
  canales: ['academy', 'mercadolibre', 'shopify'],
  marketing: ['academy', 'mercadolibre'],
  finanzas: ['academy', 'facturacion', 'recibos', 'gerencia'],
  cobranzas: ['academy', 'recibos', 'facturacion'],
  compras: ['academy', 'stock', 'compras'],
  produccion: ['academy', 'entregas', 'produccion'],
  coach: ['academy', 'tasks'],
  sistemas: ['academy', 'settings'],
};

/** Lo mismo que metricsContext, partido por grupo con su módulo, para que el servidor recorte según quién pregunta. */
export function metricsParts({ metricas = null, publicos = null, question = '' } = {}) {
  if (!metricas && !publicos) return [];
  const head = 'MÉTRICAS DEL NEGOCIO (valores de hoy calculados por la app; nombrá período y fuente; si dice «sin dato», decí qué falta)';
  const at = metricas?.at ? ` · calculado el ${String(metricas.at).slice(0, 16).replace('T', ' ')}` : '';
  const values = metricas?.values || {};
  const parts = [];
  for (const [group, def] of Object.entries(KPI_GROUPS)) {
    if (PRIVATE_GROUPS.has(group) || !values[group]) continue;
    parts.push({ module: METRIC_GROUP_MODULES[group] || ['academy'], text: `${head}${at} · ${def.name}: ${def.kpis.map((kpi) => `${kpi.nombre} = ${values[group][kpi.id]?.texto || 'sin dato'} (se ve en ${kpi.donde})`).join('; ')}` });
  }
  if (publicos?.lines?.length && /p[uú]blico|qui[eé]n (nos )?compra|le vendemos|cliente ideal|l[ií]nea|resinplast|penosil|purmac|imperpur|rapyp|hogar|poliuretano|carrozad/.test(norm(question))) {
    parts.push({ module: ['academy', 'sales', 'gerencia'], text: ['PÚBLICO OBJETIVO POR LÍNEA:', ...publicos.lines.map((line) => `- ${publicoText(line)}`)].join('\n') });
  }
  return parts;
}

/** Contexto para Poli: el árbol con los valores de hoy (sin RRHH) y el público de cada línea. */
export function metricsContext({ metricas = null, publicos = null, question = '' } = {}) {
  if (!metricas && !publicos) return '';
  const lines = ['MÉTRICAS DEL NEGOCIO (valores de hoy calculados por la app; nombrá período y fuente; si dice «sin dato», decí qué falta):'];
  const values = metricas?.values || {};
  for (const [group, def] of Object.entries(KPI_GROUPS)) {
    if (PRIVATE_GROUPS.has(group) || !values[group]) continue;
    lines.push(`${def.name}: ${def.kpis.map((kpi) => `${kpi.nombre} = ${values[group][kpi.id]?.texto || 'sin dato'}`).join('; ')}`);
  }
  if (metricas?.at) lines.push(`(calculado el ${String(metricas.at).slice(0, 16).replace('T', ' ')})`);
  if (publicos?.lines?.length && /p[uú]blico|qui[eé]n (nos )?compra|le vendemos|cliente ideal|l[ií]nea|resinplast|penosil|purmac|imperpur|rapyp|hogar|poliuretano|carrozad/.test(norm(question))) {
    lines.push('PÚBLICO OBJETIVO POR LÍNEA:', ...publicos.lines.map((line) => `- ${publicoText(line)}`));
  }
  return lines.join('\n');
}
