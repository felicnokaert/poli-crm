// 01/12 (Felipe): Stock es el centro de control de Logística: adentro van el ranking de ventas, costos y kits, y
// precios y condiciones (con el motor de precios). Productos queda con catálogo, fotos y mejoras; Presupuestos, solo
// con presupuestos e historial.
// Quién ve cada pestaña: Costos y kits solo administradores (como en Productos, #370); el Ranking (facturación en USD)
// administradores o quien ve Productos; Precios y condiciones con el permiso de siempre. Expedición (cuenta compartida)
// no ve ninguna de las tres.
import { StockView } from "./StockView.jsx";
import { ProductRanking } from "./ProductRanking.jsx";
import { ProductCosts } from "./ProductCosts.jsx";
import { PriceAdmin } from "./PriceAdmin.jsx";

export function stockExtraTabIds({ isAdmin = false, canRanking = false, canPrices = false, productosKits = false } = {}) {
  return [
    ...(isAdmin && productosKits ? ["productos"] : []),
    ...(isAdmin || canRanking ? ["ranking"] : []),
    ...(isAdmin ? ["costos"] : []),
    ...(canPrices ? ["precios"] : []),
  ];
}

// productosKits (01/12, Felipe: «desde Stock se suman productos, se hacen kits»): alta y edición de productos de Conteo y
// kits de Dosificado, las mismas pantallas (ya avisan si el SKU existe). Solo administradores.
export function StockHub({ supabase = null, isAdmin = false, canRanking = false, canPrices = false, runningOut = null, who = "", clients = [], productosKits = null }) {
  const ids = supabase ? stockExtraTabIds({ isAdmin, canRanking, canPrices, productosKits: Boolean(productosKits) }) : [];
  const all = {
    productos: () => ({ id: "productos", label: "Productos y kits", node: productosKits }),
    ranking: () => ({ id: "ranking", label: "Ranking de ventas", node: <ProductRanking supabase={supabase} isAdmin={isAdmin} /> }),
    costos: () => ({ id: "costos", label: "Costos y kits", node: <ProductCosts supabase={supabase} isAdmin={isAdmin} /> }),
    precios: () => ({ id: "precios", label: "Precios y condiciones", node: <PriceAdmin supabase={supabase} who={who} clients={clients} /> }),
  };
  return <StockView supabase={supabase} isAdmin={isAdmin} runningOut={runningOut} extraTabs={ids.map((id) => all[id]())} />;
}
