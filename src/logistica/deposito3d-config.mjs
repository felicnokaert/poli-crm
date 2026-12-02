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
// 02/12 (Felipe, videos de Villa Domínico): racks altos de ~6 m con 4 niveles y 3 m entre racks (autoelevador).
export const MEDIDAS_POR_DEPOSITO = {
  vd: { alto: 6, niveles: 4, pasillo: 3 },
  mdq: {},
};

// 02/12 (Felipe, dibujo + videos): el galpón de Villa Domínico. APROXIMADO hasta que lleguen el plano y las medidas
// exactas (cambiar los números acá). En metros. El frente (entrada) es el lado de la cámara; la pared del fondo, la de
// la losa. Las hileras de racks van a lo largo del galpón; cada hilera es una zona.
export const GALPONES = {
  vd: {
    ancho: 17, // de pared a pared (izquierda → derecha mirando desde el frente)
    largo: 45, // del frente al fondo
    frenteLibre: 4, // espacio libre adelante (entrada, maniobra)
    fondoLibre: 1, // separación de la pared del fondo
    margenPared: 0.3, // separación de los racks contra la pared
    losa: { largo: 11, fondo: 5, alto: 3, espesor: 0.25 }, // entrepiso contra la pared derecha
    escalera: { desdeFrente: 3, ancho: 1.2 }, // empieza a 3 m del frente, pegada a la losa
    // 02/12 (Felipe: «le estás sumando racks que no van… abajo hay solo una hilera con 2 racks»): SOLO los racks que hay
    // hoy (según los videos), desde la pared del fondo hacia el frente. modulos = cuántos racks (bastidores) tiene la
    // hilera; lados 2 = doble (espalda con espalda). Cuando llegue el plano, se ajusta acá.
    filas: [
      { zona: 'A', lados: 1, modulos: 3, contra: 'izquierda' },
      { zona: 'B', lados: 2, modulos: 3 },
      { zona: 'C', lados: 2, modulos: 3 },
    ],
    bajoLosa: { filas: 1, modulos: 2, alto: 2, niveles: 4, profundidad: 0.6 }, // una hilera con 2 racks abajo de la losa
    zonaLosa: 'P', // lo de la zona P va arriba de la losa
  },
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
