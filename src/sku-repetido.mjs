// SKU repetido al dar de alta (4/12, hoja de ruta prod-ocultar-servicios): al agregar un producto o un kit, si el SKU
// ya existe (sin distinguir mayúsculas ni espacios) se avisa «Ese SKU ya existe: <producto>» y no se deja guardar.
// Lo usan el alta de Conteo (Stock → Productos y kits) y Dosificado (producto simple nuevo y kit nuevo).
import { normSku } from './productos-eliminados.mjs';

/** Busca el SKU en la lista ({ sku, nombre | descripcion | name, eliminado? }). Devuelve { sku, nombre, eliminado } o null. */
export function skuRepetido(sku, productos = []) {
  const key = normSku(sku);
  if (!key) return null;
  const hit = (productos || []).find((item) => item && normSku(item.sku) === key);
  if (!hit) return null;
  return { sku: String(hit.sku), nombre: String(hit.nombre || hit.descripcion || hit.name || hit.sku), eliminado: Boolean(hit.eliminado) };
}

/** Texto del aviso (vacío si no está repetido). */
export function avisoSkuRepetido(hit) {
  if (!hit) return '';
  const cual = hit.nombre && hit.nombre !== hit.sku ? `${hit.sku} · ${hit.nombre}` : hit.sku;
  return `Ese SKU ya existe: ${cual}${hit.eliminado ? ' (está dado de baja: restauralo en vez de cargarlo de nuevo)' : ''}.`;
}
