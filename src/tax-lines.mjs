// 2/12 (Felipe): el renglón «IMPUESTO INTERNO» de las COT es un impuesto, no una venta ni un producto:
// no suma en ventas por vendedor, ranking ni consumo. Códigos vistos en Contabilium: IMP.INT e IMPINTERNO.
export function isInternalTaxLine(line = {}) {
  const code = String(line.codigo || '').toUpperCase().replace(/\s+/g, '');
  if (/^IMP\.?INT/.test(code)) return true;
  return /impuesto\s+interno/i.test(String(line.nombre || ''));
}
