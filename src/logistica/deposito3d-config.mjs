// Depósito 3D — MEDIDAS (02/12, Felipe). Estándar mientras Diego no pase las reales: cambiá los números acá (o desde la
// pantalla, en «Medidas», que guarda en este navegador). Todo en metros.
export const MEDIDAS_ESTANDAR = {
  alto: 4, // altura del rack
  niveles: 3, // piso + 2 en altura (después habrá racks de 2 y de 3)
  moduloLargo: 2.7, // largo útil de un módulo: 2 pallets Arlog de 1,00 × 1,20 por nivel
  columna: 0.1, // ancho de cada columna (se suma al módulo)
  profundidad: 1.0, // fondo del rack (un pallet de 1,00)
  pasillo: 1.5, // pasillo entre racks (zorra manual)
  palletsPorNivel: 2,
  separacionZonas: 2.5, // espacio extra entre una zona y la siguiente
};

// Por depósito, lo que sea distinto del estándar (cuando lleguen las medidas, racks y planos de cada uno).
export const MEDIDAS_POR_DEPOSITO = {
  vd: {},
  mdq: {},
};

export const COLORES_RACK = { columna: '#1d4ed8', larguero: '#f97316' };

const NUMERICOS = ['alto', 'niveles', 'moduloLargo', 'columna', 'profundidad', 'pasillo', 'palletsPorNivel', 'separacionZonas'];
/** Medidas finales: estándar + depósito + lo cambiado a mano, con valores sanos (nada en 0 o negativo). */
export function medidasDe(dep = 'vd', propias = {}) {
  const m = { ...MEDIDAS_ESTANDAR, ...(MEDIDAS_POR_DEPOSITO[dep] || {}), ...(propias || {}) };
  for (const k of NUMERICOS) {
    const v = Number(m[k]);
    m[k] = Number.isFinite(v) && v > 0 ? v : MEDIDAS_ESTANDAR[k];
  }
  m.niveles = Math.max(1, Math.min(6, Math.round(m.niveles)));
  m.palletsPorNivel = Math.max(1, Math.min(4, Math.round(m.palletsPorNivel)));
  return m;
}
