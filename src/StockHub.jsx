// 01/12 (Felipe): Stock es el centro de control de Logística. Boceto de Stock unificado (01/12): pestañas Hoja ·
// Condiciones · Se termina · Ajustar/Revisar · Productos y kits. «Costos y kits» y «Precios por producto» dejan de ser
// pestañas: precios y costo son columnas de la hoja y se editan desde el panel de cada fila. El Ranking queda como orden
// de la hoja (más vendidos arriba).
// Quién ve qué: Condiciones y las columnas de precios con el permiso de precios; costo y margen solo administradores;
// Productos y kits solo administradores. Expedición (cuenta compartida) no ve nada de eso.
import { StockView } from "./StockView.jsx";
import { PriceAdmin, VariantPriceEditor } from "./PriceAdmin.jsx";
import { adminFetch } from "./admin-api.mjs";

export function stockExtraTabIds({ isAdmin = false, canPrices = false, productosKits = false, deposito3d = false } = {}) {
  return [
    ...(deposito3d ? ["deposito3d"] : []),
    ...(canPrices ? ["condiciones"] : []),
    ...(isAdmin && productosKits ? ["productos"] : []),
  ];
}

// Costo a mano desde el panel de la fila: el mismo camino que «Costos a mano» del motor de precios (fuente «manual»;
// el costo de compra o de Contabilium manda sobre este).
async function saveCost(sku, usd) {
  const response = await adminFetch({ action: "pricing-engine", op: "save-costs", rows: [{ sku, usd }] });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data.error || `HTTP ${response.status}`);
  return { skipped: data.skipped?.[0]?.source || "" };
}

// productosKits (01/12, Felipe: «desde Stock se suman productos, se hacen kits»): alta y edición de productos de Conteo y
// kits de Dosificado, las mismas pantallas (ya avisan si el SKU existe). Solo administradores.
export function StockHub({ sectionLinks = [], supabase = null, isAdmin = false, canRanking = false, canPrices = false, runningOut = null, who = "", clients = [], productosKits = null, userEmail = "", getFirma = null, persona = "", deposito3d = null, canClasificar = false }) {
  const ids = supabase ? stockExtraTabIds({ isAdmin, canPrices, productosKits: Boolean(productosKits), deposito3d: Boolean(deposito3d) }) : [];
  const all = {
    condiciones: () => ({ id: "condiciones", label: "Condiciones", node: <PriceAdmin supabase={supabase} who={who} clients={clients} sections={["motor", "pagos", "minimos", "lote"]} initialSection="motor" /> }),
    productos: () => ({ id: "productos", label: "Productos y kits", node: productosKits }),
    // 02/12 (Felipe): el Depósito 3D es una pestaña de Stock (mismos permisos: el editor solo admin/depósito)
    deposito3d: () => ({ id: "deposito3d", label: "Depósito 3D", node: deposito3d }),
  };
  return (
    <StockView
      sectionLinks={sectionLinks}
      supabase={supabase}
      isAdmin={isAdmin}
      canClasificar={canClasificar}
      runningOut={runningOut}
      getFirma={getFirma}
      persona={persona}
      extraTabs={ids.map((id) => all[id]())}
      canPrices={Boolean(supabase) && canPrices}
      userEmail={userEmail || who}
      renderPriceEditor={canPrices && supabase ? (variant) => <VariantPriceEditor supabase={supabase} who={who} variant={variant} /> : null}
      saveCost={isAdmin && supabase ? saveCost : null}
    />
  );
}
