// 7/12 (Felipe: «MAS TIN es un apartado diferente de Entregas»): módulo propio para los sistemas de Poliocho que
// despacha MAS TIN. Pedidos (el comercial) → Facturas 0003 (Nicolás factura; vendedor de cada factura) → Remitos y MAS
// TIN (un remito por pedido; Abigail marca la salida desde su link) → LP (cuenta de venta y líquido producto, semanal)
// → Calendario. Antes los remitos estaban en Entregas.
// 9/12: arriba, aviso si el talonario de remitos o de LP (o su CAI) está por terminarse o vencer.
import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { MASTIN_TABS, visibleTabs } from "./screen-tabs.mjs";
import { MastinFacturas, MastinPedidos } from "./MastinPedidos.jsx";
import { loadMastinConfig } from "./mastin-pedidos-data.js";
import { loadDolaresHoy } from "./mastin-dolar.js";
import { everyVisible } from "./visible-interval.mjs";

const pesosTc = (n) => `$ ${Number(n).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const diaCorto = (f) => { const iso = String(f || "").match(/^\d{4}-(\d{2})-(\d{2})/); if (iso) return `${iso[2]}/${iso[1]}`; const ar = String(f || "").match(/^(\d{1,2})\/(\d{1,2})/); return ar ? `${ar[1].padStart(2, "0")}/${ar[2].padStart(2, "0")}` : ""; };

// 9/12 (Felipe): arriba del módulo, el dólar DIVISA BNA de hoy (el de las LP: es al que pagamos a MAS TIN) y, chico, el
// billete (al que vendemos). Se renueva cada 15 minutos; si el BNA no responde, el último guardado y lo dice.
export function DolarMastin() {
  const [dolar, setDolar] = useState(null);
  useEffect(() => {
    let vivo = true;
    const leer = () => loadDolaresHoy().then((d) => { if (vivo) setDolar(d); }).catch(() => {});
    leer();
    const stop = everyVisible(leer, 15 * 60 * 1000);
    return () => { vivo = false; stop(); };
  }, []);
  if (!dolar) return null;
  const { divisa, billete } = dolar;
  const nota = (d) => (d?.guardado ? ` (guardado el ${diaCorto(d.fecha)})` : d?.fecha ? ` · ${diaCorto(d.fecha)}` : "");
  return (
    <div className="mastin-dolar" role="status" title="Banco Nación, vendedor. Las LP y cuentas de venta de MAS TIN van al dólar divisa; vendemos al billete.">
      <span className="mastin-dolar-divisa">Dólar divisa BNA hoy <strong>{divisa ? pesosTc(divisa.rate) : "sin dato"}</strong><span className="muted small">{nota(divisa)}</span></span>
      <span className="muted small mastin-dolar-billete">Billete {billete ? pesosTc(billete.rate) : "sin dato"}{nota(billete)}</span>
    </div>
  );
}

const MastinRemitos = lazy(() => import("./MastinRemitos.jsx"));
const LinkMastin = lazy(() => import("./MastinRemitos.jsx").then((m) => ({ default: m.LinkMastin })));
const MastinLp = lazy(() => import("./MastinDocs.jsx").then((m) => ({ default: m.MastinLp })));
const Talonarios = lazy(() => import("./MastinDocs.jsx").then((m) => ({ default: m.Talonarios })));
const TalonarioAviso = lazy(() => import("./MastinDocs.jsx").then((m) => ({ default: m.TalonarioAviso })));
const MastinCalendario = lazy(() => import("./MastinCalendario.jsx"));

export default function Mastin({ supabase = null, email = "", esAdmin = false, allowsTab = null, clients = [] }) {
  const tabs = visibleTabs(MASTIN_TABS, allowsTab);
  const [tab, setTab] = useState(() => tabs[0]?.id || "pedidos");
  const [config, setConfig] = useState({ docs: {}, productos: null });
  const recargar = useCallback(() => { if (supabase) loadMastinConfig(supabase).then(setConfig).catch(() => {}); }, [supabase]);
  useEffect(() => { recargar(); }, [recargar]);
  const setDocs = (docs) => { if (docs) setConfig((c) => ({ ...c, docs })); };
  if (!supabase) return <p className="muted">MAS TIN necesita conexión con la base.</p>;
  if (!tabs.length) return <p className="muted">No tenés habilitada ninguna pestaña de MAS TIN.</p>;
  const cargando = <p className="muted">Cargando…</p>;
  return (
    <section className="mastin-mod" aria-label="MAS TIN">
      <DolarMastin />
      <Suspense fallback={null}><TalonarioAviso docs={config.docs} /></Suspense>
      {tabs.length > 1 && (
        <div className="segmented mastin-tabs" role="tablist" aria-label="MAS TIN">
          {tabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? "selected" : ""} onClick={() => setTab(item.id)}>{item.label}</button>)}
        </div>
      )}
      {tab === "pedidos" && <MastinPedidos supabase={supabase} email={email} clients={clients} esAdmin={esAdmin} productosConfig={config.productos} onProductos={(productos) => setConfig((c) => ({ ...c, productos }))} />}
      {tab === "facturas" && (
        <>
          <Suspense fallback={null}><LinkMastin esAdmin={esAdmin} quien="nicolas" /></Suspense>
          <MastinFacturas supabase={supabase} docs={config.docs} />
        </>
      )}
      {tab === "remitos" && <Suspense fallback={cargando}><MastinRemitos supabase={supabase} esAdmin={esAdmin} docs={config.docs} onDocs={setDocs} /></Suspense>}
      {tab === "lp" && (
        <Suspense fallback={cargando}>
          <MastinLp supabase={supabase} docs={config.docs} productos={config.productos} onCambio={setDocs} />
          <Talonarios docs={config.docs} esAdmin={esAdmin} onCambio={setDocs} />
        </Suspense>
      )}
      {tab === "calendario" && <Suspense fallback={cargando}><MastinCalendario supabase={supabase} docs={config.docs} /></Suspense>}
    </section>
  );
}
