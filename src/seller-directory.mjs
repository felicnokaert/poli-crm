// Datos → Contabilium → Vendedores (1/12): un renglón por IDVendedor con cuántos comprobantes tuvo en el período,
// en qué empresas y sus puntos de venta principales, para que un administrador le ponga nombre. Solo cuenta.
export function sellerDirectory(rows = [], names = {}) {
  const map = new Map();
  for (const row of rows) {
    const id = String(row?.vendedor ?? '').replace(/\D/g, '') || '0';
    const entry = map.get(id) || { id, count: 0, companies: new Map(), points: new Map() };
    entry.count += 1;
    if (row.company) entry.companies.set(row.company, (entry.companies.get(row.company) || 0) + 1);
    const pv = String(row.pv ?? '').trim();
    if (pv) entry.points.set(pv, (entry.points.get(pv) || 0) + 1);
    map.set(id, entry);
  }
  const top = (counts, size) => [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, size).map(([key, count]) => ({ key, count }));
  return [...map.values()]
    .map((entry) => ({ id: entry.id, count: entry.count, name: names[entry.id] || '', companies: top(entry.companies, 4), points: top(entry.points, 3) }))
    .sort((a, b) => (a.id === '0') - (b.id === '0') || b.count - a.count);
}
