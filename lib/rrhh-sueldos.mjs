// RRHH → Sueldos en el servidor (07/12). Lee con la clave del servidor la configuración de sueldos (escala del CCT 797/22,
// paritarias, cargas), los datos de sueldo de cada legajo, los legajos y los recibos, y le pasa a la proyección de caja
// SOLO los totales por empresa (las empresas con menos de 3 personas se juntan): nunca el sueldo de una persona. Lo que se
// ve por persona lo lee la pestaña de RRHH con la sesión de quien mira (RLS: puede_ver_rrhh).
// Sin la migración 20261207_rrhh_sueldos.sql devuelve { missing: true } y la proyección sigue sin sueldos.
import { holidaysFor } from './feriados.mjs';
import { SUELDOS_CONFIG_ID, cleanConfig, eventosSueldos, hayConQueCalcular, resumenParaCaja } from '../src/rrhh-sueldos.mjs';

const SIN_TABLA = /does not exist|schema cache|PGRST205|42P01/i;

/** Lee todo lo de sueldos. Lanza solo si falla algo que no sea «la tabla no existe». */
export async function readSueldos(store) {
  let configRows; let datosLista;
  try {
    configRows = await store.select(`rrhh_sueldos_config?select=id,datos&id=eq.${SUELDOS_CONFIG_ID}`);
    datosLista = await store.select('rrhh_sueldo_legajo?select=legajo_id,categoria,remunerativo_manual,no_remunerativo_manual,ultimo_bruto,ultimo_neto,ultimo_periodo&limit=2000');
  } catch (error) {
    if (SIN_TABLA.test(String(error?.message || error))) return { missing: true };
    throw error;
  }
  const [legajos, recibos] = await Promise.all([
    store.select('rrhh_legajos?select=id,razon_social,estado,baja_fecha,ingreso_real,ingreso_recibo&limit=2000'),
    store.select('rrhh_recibos?select=legajo_id,periodo,tipo,bruto,neto&tipo=eq.mensual&order=periodo.desc&limit=5000').catch(() => []),
  ]);
  return { missing: false, config: cleanConfig(configRows?.[0]?.datos || {}), datosLista: datosLista || [], legajos: legajos || [], recibos: recibos || [] };
}

/** Salidas por sueldos para la proyección (totales por empresa) y un resumen sin personas. */
export async function sueldosParaCaja(store, http = fetch, { today, hasta } = {}) {
  const data = await readSueldos(store);
  if (data.missing) return { eventos: [], resumen: resumenParaCaja({}, { missing: true }) };
  const configurada = hayConQueCalcular(data.config, data.datosLista);
  if (!configurada) return { eventos: [], resumen: resumenParaCaja({}, { configurada: false, legajos: data.legajos.filter((l) => l.estado !== 'baja').length }) };
  const years = [...new Set([today.slice(0, 4), hasta.slice(0, 4)])];
  const feriados = [];
  for (const year of years) {
    try { feriados.push(...(await holidaysFor(Number(year), http)).holidays); } catch { /* solo fines de semana */ }
  }
  const result = eventosSueldos({ ...data, today, hasta, feriados });
  return { eventos: result.eventos, resumen: resumenParaCaja(result, { configurada: true, legajos: data.legajos.filter((l) => l.estado !== 'baja').length }) };
}
