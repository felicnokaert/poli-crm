// 01/12 (Felipe): Stock es el centro de control de Logística. Boceto de Stock unificado (01/12): pestañas Hoja ·
// Condiciones · Se termina · Ajustar/Revisar · Productos y kits. «Costos y kits» y «Precios por producto» dejan de ser
// pestañas: precios y costo son columnas de la hoja y se editan desde el panel de cada fila. El Ranking queda como orden
// de la hoja (más vendidos arriba).
// 02/12: Condiciones se mudó a Gerencia → Condiciones (mismo permiso de precios).
// Quién ve qué: las columnas de precios con el permiso de precios; costo y margen solo administradores;
// Productos y kits solo administradores. Expedición (cuenta compartida) no ve nada de eso.
import { StockView } from "./StockView.jsx";
import { VariantPriceEditor } from "./PriceAdmin.jsx";
import { adminFetch } from "./admin-api.mjs";
import StockFull from "./logistica/StockFull.jsx";
import { STOCK_TABS } from "./screen-tabs.mjs";
import { CostsEditor, usePricingState } from "./PricingEngine.jsx";

// Rótulo de una pestaña de Stock (la de «Qué ve» por defecto; "label" = la que se ve en la pantalla).
const stockLabel = (id, field = "que") => STOCK_TABS.find((tab) => tab.id === id)?.[field] || id;

// full (02/12): pestaña «FULL» (stock en Full de Mercado Libre). Módulo nuevo: solo administradores hasta que Felipe lo habilite.
// 03/12: «Full» es permiso de «Qué ve» (Stock → Full, arranca apagado): los administradores siempre; el resto si se lo tildan.
// 03/12 (sin candados): «Productos y kits» igual: administradores siempre; el resto si se lo tildan (canProductos).
export function stockExtraTabIds({ isAdmin = false, canPrices = false, productosKits = false, deposito3d = false, full = false, canFull = false, canProductos = false, canCostos = false } = {}) {
  return [
    ...(deposito3d ? ["deposito3d"] : []),
    ...(full && (isAdmin || canFull) ? ["full"] : []),
    ...((isAdmin || canProductos) && productosKits ? ["productos"] : []),
    ...(isAdmin || canCostos ? ["costos-a-mano"] : []),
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

// 4/12 (Felipe): «Costos a mano» en Stock. Lo cargan Diego, Juan y David (y administración); el servidor decide
// (pricing-engine «editor»). Los ve quien tenga Stock → Costos a mano (arranca oculto) o sea uno de ellos.
export const COSTOS_EDITORES = ["diegoraul@grupopoliplast.com.ar", "juan@grupopoliplast.com.ar", "david@grupopoliplast.com.ar"];
function CostosAMano() {
  const [state, setState] = usePricingState();
  if (!state) return <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div>;
  if (state.error && !state.editor) return <p className="form-notice">No se pudo leer: {state.error}</p>;
  if (!state.editor) return <p className="muted small">Los costos a mano los cargan Diego, Juan, David o administración.</p>;
  return <CostsEditor costs={state.costs || {}} onSaved={(costs) => setState((current) => ({ ...current, costs }))} />;
}

// productosKits (01/12, Felipe: «desde Stock se suman productos, se hacen kits»): alta y edición de productos de Conteo y
// kits de Dosificado, las mismas pantallas (ya avisan si el SKU existe). Solo administradores.
export function StockHub({ sectionLinks = [], supabase = null, isAdmin = false, canRanking = false, canPrices = false, runningOut = null, who = "", clients = [], productosKits = null, userEmail = "", getFirma = null, persona = "", deposito3d = null, canClasificar = false, allowsTab = null, onOpenCompras = null }) {
  const allows = (label) => !allowsTab || allowsTab(label) !== false;
  const ids = supabase ? stockExtraTabIds({ isAdmin, canPrices, productosKits: Boolean(productosKits), deposito3d: Boolean(deposito3d), full: true, canFull: allows(stockLabel("full")), canProductos: allows(stockLabel("productos")), canCostos: COSTOS_EDITORES.includes(String(userEmail || who).toLowerCase()) || allows(stockLabel("costos-a-mano")) }) : [];
  const all = {
    productos: () => ({ id: "productos", label: stockLabel("productos", "label"), node: productosKits }),
    // 02/12 (Felipe): el Depósito 3D es una pestaña de Stock (mismos permisos: el editor solo admin/depósito)
    deposito3d: () => ({ id: "deposito3d", label: stockLabel("deposito3d", "label"), node: deposito3d }),
    full: () => ({ id: "full", label: stockLabel("full", "label"), node: <StockFull supabase={supabase} canEdit={isAdmin} /> }),
    "costos-a-mano": () => ({ id: "costos-a-mano", label: stockLabel("costos-a-mano", "label"), node: <CostosAMano /> }),
  };
  return (
    <StockView
      sectionLinks={sectionLinks}
      supabase={supabase}
      isAdmin={isAdmin}
      canClasificar={canClasificar}
      canRevision={isAdmin || allows(stockLabel("revision"))}
      runningOut={runningOut}
      onOpenCompras={onOpenCompras}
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
