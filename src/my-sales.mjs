// Ventas → Mis ventas (5/12, testeo de Felipe: «a los comerciales Ventas les sale vacío»). Lógica pura (sin red).
// Son las ventas REALES de Contabilium del comercial, con la MISMA cuenta que Gerencia → Ventas → Por vendedor
// (src/gerencia-vendedores.mjs): dólares sin IVA, cada factura en pesos al dólar de esa factura, sin impuesto interno,
// envíos ni intereses, y lo facturado por quien no es vendedor (POLIOCHO 0003) repartido por la ficha del cliente
// (cliente_vendedores). Las ventas cargadas a mano siguen en su pestaña: no se tocan.
import { addCompanyUnidad, attributeRows, complianceLines, sellerGoals } from './gerencia-vendedores.mjs';
import { sellerIdsFor } from './seller-balances.mjs';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Comerciales para elegir (solo administradores, Gerencia y Jefe de ventas): un renglón por persona (mail o
 * «cb:<IDVendedor>» si no tiene cuenta), con sus números de Contabilium. directory = sellerDirectory (gerencia-model).
 */
export function sellerOptions(directory = new Map()) {
  const map = new Map();
  for (const entry of directory.values()) {
    if (!entry || entry.isSeller === false) continue;
    const key = entry.key || `cb:${entry.id}`;
    const option = map.get(key) || { key, name: entry.name || key, ids: new Set() };
    option.ids.add(String(entry.id));
    map.set(key, option);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

/** Números de vendedor de la persona que entró (mail cargado en Datos → Contabilium → Vendedores, o mismo nombre). */
export function myIds(email = '', { names = {}, emails = {}, fullName = '' } = {}) {
  return sellerIdsFor(email, { names, emails, fullName });
}

/**
 * Las ventas de unos números de vendedor. rows: filas de gerencia_ventas_clientes (o su respaldo). directory: para saber
 * quién es vendedor; assignments: assignmentsMap(cliente_vendedores). Devuelve los totales en la forma que entiende
 * complianceLines (usd, byCompany, byUnidad, byFamilia) y la lista de clientes, mayor venta primero.
 */
export function salesOf(rows = [], { ids = new Set(), directory = new Map(), assignments = new Map() } = {}) {
  const isSeller = (id) => directory.get?.(String(id))?.isSeller === true;
  const attributed = attributeRows(rows, { isSeller, assignments });
  const out = { usd: 0, byCompany: {}, byUnidad: {}, byFamilia: {}, byCompanyUnidad: {}, comprobantes: 0, atribuido: 0, clients: [] };
  const clients = new Map();
  for (const row of attributed) {
    if (!ids.has(String(row.vendedor))) continue;
    const usd = Number(row.usd) || 0;
    out.usd += usd;
    out.byCompany[row.company] = (out.byCompany[row.company] || 0) + usd;
    const unidad = row.unidad || 'Sin clasificar'; const familia = row.familia || 'Sin clasificar';
    out.byUnidad[unidad] = (out.byUnidad[unidad] || 0) + usd;
    out.byFamilia[familia] = (out.byFamilia[familia] || 0) + usd;
    addCompanyUnidad(out.byCompanyUnidad, row.company, unidad, usd);
    if (row.atribuido) out.atribuido += usd;
    const key = row.cliente_key || `${row.company}|${row.cliente}`;
    const client = clients.get(key) || { key, cliente: row.cliente || 'Sin nombre', usd: 0, perCompany: new Map(), atribuido: false };
    client.usd += usd;
    client.perCompany.set(row.company, Math.max(client.perCompany.get(row.company) || 0, Number(row.comprobantes) || 0));
    if (row.atribuido) client.atribuido = true;
    if (!client.cliente || client.cliente === 'Sin nombre') client.cliente = row.cliente || client.cliente;
    clients.set(key, client);
  }
  // Un comprobante con varios renglones aparece en varias filas (una por unidad/familia): para contar comprobantes
  // se toma el mayor de cada cliente y empresa, que es lo que trae la fila más completa. Es un número orientativo.
  const countOf = (client) => [...client.perCompany.values()].reduce((sum, n) => sum + n, 0);
  out.comprobantes = [...clients.values()].reduce((sum, client) => sum + countOf(client), 0);
  const roundMap = (map) => Object.fromEntries(Object.entries(map).map(([k, v]) => [k, round2(v)]));
  out.usd = round2(out.usd); out.atribuido = round2(out.atribuido);
  out.byCompany = roundMap(out.byCompany); out.byUnidad = roundMap(out.byUnidad); out.byFamilia = roundMap(out.byFamilia);
  out.byCompanyUnidad = Object.fromEntries(Object.entries(out.byCompanyUnidad).map(([company, map]) => [company, roundMap(map)]));
  out.clients = [...clients.values()].map(({ perCompany, ...client }) => ({ ...client, usd: round2(client.usd), comprobantes: countOf({ perCompany }), companies: [...perCompany.keys()] }))
    .filter((client) => Math.abs(client.usd) >= 0.5)
    .sort((a, b) => b.usd - a.usd);
  return out;
}

/** Cumplimiento del objetivo del período (los meses se suman). sellerKey = mail o «cb:<id>». */
export function goalLines(summary, meses = {}, sellerKey = '', period = {}) {
  if (!sellerKey || !period?.from) return [];
  return complianceLines(summary, sellerGoals(meses, sellerKey, period.from, period.to));
}
