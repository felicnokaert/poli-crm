// 11/12 (velocidad): las pestañas de Cobros en un archivo chico; el menú las necesita al arrancar y no hace falta
// bajar toda la lógica de cobros (src/cobros-logic.mjs) para eso.
export const COBROS_TABS = [
  ["hoy", "Hoy"], ["bandeja", "Por revisar"], ["cobranzas", "Cobranzas"], ["recibos", "Recibos y diario"], ["cheques", "Cheques"], ["cajas", "Cajas"],
  ["salidas", "Salidas de caja"], ["cierre", "Cierre de caja"], ["planilla", "Planilla de cajas"], ["terceros", "MAS TIN (incluye promo) y SERCOB"], ["cambio", "Diferencia de cambio"],
  ["resumen", "Resumen"], ["conciliacion", "Conciliación"], ["cuentas", "Cuentas"], ["pagos", "Pagos"],
];
export const COBROS_SOLO_DUENO = [["entrenamiento", "Entrenamiento"], ["diagnostico", "Diagnóstico"]];
/** Pestañas viejas que se juntaron en una nueva: quien veía cualquiera de ellas ve la nueva (salvo que se le saque a mano). */
export const COBROS_LEGADO = { recibos: ["Recibos emitidos", "Historial de cobranzas", "Cruce con el diario"] };
/** Pestañas viejas → la nueva (para lo guardado en el navegador: «poliplast-cobros-tab»). */
export const COBROS_TAB_NUEVA = { historial: "recibos", diario: "recibos", enlaces: "hoy" };
