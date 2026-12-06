// 6/12 (QA): PostgREST rechaza con 400 un lote cuyas filas no tienen las mismas columnas («All object keys must
// match»). Completa con null las columnas que le faltan a cada fila (undefined no viaja en JSON).
export function sameKeys(rows = []) {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return rows.map((row) => Object.fromEntries(keys.map((key) => [key, row[key] === undefined ? null : row[key]])));
}
