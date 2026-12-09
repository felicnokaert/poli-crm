// 7/12 (Felipe: «MAS TIN es un apartado diferente de Entregas»): módulo propio para los sistemas de Poliocho que
// despacha MAS TIN. Pedidos (el comercial) → Facturas 0003 (Nicolás factura; vendedor de cada factura) → Remitos y MAS
// TIN (Juan Manuel arma el remito; Abigail marca la salida desde su link). Antes los remitos estaban en Entregas.
import { Suspense, lazy, useState } from "react";
import { MASTIN_TABS, visibleTabs } from "./screen-tabs.mjs";
import { MastinFacturas, MastinPedidos } from "./MastinPedidos.jsx";

const MastinRemitos = lazy(() => import("./MastinRemitos.jsx"));
const LinkMastin = lazy(() => import("./MastinRemitos.jsx").then((m) => ({ default: m.LinkMastin })));

export default function Mastin({ supabase = null, email = "", esAdmin = false, allowsTab = null, clients = [] }) {
  const tabs = visibleTabs(MASTIN_TABS, allowsTab);
  const [tab, setTab] = useState(() => tabs[0]?.id || "pedidos");
  if (!supabase) return <p className="muted">MAS TIN necesita conexión con la base.</p>;
  if (!tabs.length) return <p className="muted">No tenés habilitada ninguna pestaña de MAS TIN.</p>;
  return (
    <section className="mastin-mod" aria-label="MAS TIN">
      {tabs.length > 1 && (
        <div className="segmented" role="tablist" aria-label="MAS TIN">
          {tabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? "selected" : ""} onClick={() => setTab(item.id)}>{item.label}</button>)}
        </div>
      )}
      {tab === "pedidos" && <MastinPedidos supabase={supabase} email={email} clients={clients} />}
      {tab === "facturas" && (
        <>
          <Suspense fallback={null}><LinkMastin esAdmin={esAdmin} quien="nicolas" /></Suspense>
          <MastinFacturas supabase={supabase} />
        </>
      )}
      {tab === "remitos" && <Suspense fallback={<p className="muted">Cargando…</p>}><MastinRemitos supabase={supabase} esAdmin={esAdmin} /></Suspense>}
    </section>
  );
}
