// 01/12 (Felipe): Stock es el centro de control de Logística: adentro van el ranking de ventas, costos y kits, y
// precios y condiciones (con el motor de precios). Productos queda con catálogo, fotos y mejoras; Presupuestos, solo
// con presupuestos e historial.
import { StockView } from "./StockView.jsx";
import { ProductRanking } from "./ProductRanking.jsx";
import { ProductCosts } from "./ProductCosts.jsx";
import { PriceAdmin } from "./PriceAdmin.jsx";

export function StockHub({ supabase = null, isAdmin = false, canPrices = false, runningOut = null, who = "", clients = [] }) {
  const extraTabs = supabase ? [
    { id: "ranking", label: "Ranking de ventas", node: <ProductRanking supabase={supabase} isAdmin={isAdmin} /> },
    { id: "costos", label: "Costos y kits", node: <ProductCosts supabase={supabase} isAdmin={isAdmin} /> },
    ...(canPrices ? [{ id: "precios", label: "Precios y condiciones", node: <PriceAdmin supabase={supabase} who={who} clients={clients} /> }] : []),
  ] : [];
  return <StockView supabase={supabase} isAdmin={isAdmin} runningOut={runningOut} extraTabs={extraTabs} />;
}
