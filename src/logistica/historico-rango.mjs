// Etiquetas → Histórico (01/12, Felipe: «mejoralo al 100 %»): períodos con atajos y desde/hasta. Lógica pura.
export const masDiasISO = (iso, n) => { const d = new Date(iso + 'T12:00:00-03:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };

export const ATAJOS_HIST = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['semana', 'Esta semana'], ['pasada', 'Semana pasada'], ['mes', 'Este mes'], ['mespasado', 'Mes pasado'], ['3meses', '3 meses']];
export const MAX_DIAS_HIST = 186;

/** [desde, hasta] (AAAA-MM-DD, inclusive) del atajo, con «hoy» en hora argentina. */
export function rangoHist(id, hoy) {
  const dow = new Date(hoy + 'T12:00:00-03:00').getDay();
  const lunes = masDiasISO(hoy, -((dow + 6) % 7));
  const primero = hoy.slice(0, 8) + '01';
  if (id === 'hoy') return [hoy, hoy];
  if (id === 'ayer') { const a = masDiasISO(hoy, -1); return [a, a]; }
  if (id === 'semana') return [lunes, hoy];
  if (id === 'pasada') return [masDiasISO(lunes, -7), masDiasISO(lunes, -1)];
  if (id === 'mes') return [primero, hoy];
  if (id === '3meses') return [masDiasISO(hoy, -90), hoy];
  // mes pasado
  const ini = new Date(primero + 'T12:00:00-03:00'); ini.setMonth(ini.getMonth() - 1);
  return [ini.toLocaleDateString('en-CA'), masDiasISO(primero, -1)];
}

/** Desde/hasta elegidos a mano: ordenados, nunca después de hoy y como mucho MAX_DIAS_HIST días. */
export function rangoValido(desde, hasta, hoy) {
  let [a, b] = [desde || hoy, hasta || hoy].sort();
  if (b > hoy) b = hoy;
  if (a > b) a = b;
  const tope = masDiasISO(b, -(MAX_DIAS_HIST - 1));
  return { desde: a < tope ? tope : a, hasta: b, recortado: a < tope };
}

/** Totales del período: etiquetas, unidades, días con escaneos y promedio por día. */
export function totalesHist(dias = []) {
  const etiquetas = dias.reduce((n, d) => n + (d.total?.envios || 0), 0);
  const unidades = dias.reduce((n, d) => n + (d.total?.unidades || 0), 0);
  const conDatos = dias.filter((d) => (d.total?.envios || 0) > 0).length;
  return { etiquetas, unidades, dias: conDatos, promedio: conDatos ? Math.round((etiquetas / conDatos) * 10) / 10 : 0 };
}
