// Entregas como módulo NATIVO de Poliplast App (28/11, Felipe: «no quiero que una app esté dentro de otra»).
// Mismo código que Poli-Entregas (carpeta entregas/), dibujado acá adentro con el cliente de Supabase y la sesión de la app:
// sin iframe, sin segundo login, sin mensajes de alto. Sus estilos se encierran debajo de `.ent-nativo` (scope-css.mjs).
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { EntregasNativa as Entregas, TableroNativo, estilosEntregas, estilosTablero } from "../entregas/src/nativo.tsx";
import { depositoActual, limpiarDeposito, operadorActual, setDeposito, setOperador } from "../entregas/src/lib/operador";
import { scopeCss } from "./scope-css.mjs";
const MastinRemitos = lazy(() => import("./MastinRemitos.jsx"));
import { canPrintRemitos } from "./entregas-print.mjs";
import { accessAllows, tabSubs } from "./team-access.mjs";
import EntregasParciales from "./EntregasParciales.jsx";
import PendientesDelCliente from "./PendientesDelCliente.jsx";
import { OfflineNotice } from "./StateNotice.jsx";

// Clases que Entregas ponía en <html>; acá van en el contenedor.
const ROOT_CLASSES = ["embebido", "marco-poliplast", "alto-auto", "en-app"];
const STYLE_ID = "entregas-nativa-estilos";
// Ajustes de convivencia: Entregas era la página entera (alto mínimo de pantalla, fondo propio).
const NATIVE_EXTRA = `
.ent-nativo.marco-poliplast { min-height: 0; background: transparent; }
.ent-nativo.ent-capa { min-height: 0; height: 0; }
@media (max-width: 760px) { .ent-nativo .bulk-bar { bottom: calc(76px + env(safe-area-inset-bottom)); } .ent-nativo .toasts { bottom: calc(80px + env(safe-area-inset-bottom)); } }
`;
const SUB_HASH = { Pedidos: "#/pedidos", "Expedición hoy": "#/expedicion", Calendario: "#/calendario", "Tablero del depósito": "#/pantalla", "Entregas parciales": "#/parciales", "MAS TIN": "#/mastin" };
const subOfHash = (hash) => {
  if (/^#\/(pedidos|p\/|nuevo)/.test(hash)) return "Pedidos";
  if (hash.startsWith("#/expedicion")) return "Expedición hoy";
  if (hash.startsWith("#/calendario")) return "Calendario";
  if (hash.startsWith("#/pantalla")) return "Tablero del depósito";
  if (hash.startsWith("#/parciales")) return "Entregas parciales";
  if (hash.startsWith("#/mastin")) return "MAS TIN";
  return "";
};

/** Estilos de Entregas encerrados, una sola vez por página. */
function useEntregasStyles() {
  useEffect(() => {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `${scopeCss(`${estilosEntregas}\n${estilosTablero}`, { rootClasses: ROOT_CLASSES })}\n${NATIVE_EXTRA}`;
    document.head.appendChild(style);
  }, []);
}

export default function EntregasNativa({ supabase, access = null, readOnly = false, demoApi = null, deposito = "", persona = "", email = "", esAdmin = false }) {
  useEntregasStyles();
  // 01/12 (Felipe): el depósito de la franja (Expedición) manda en Entregas: el Tablero muestra solo ese depósito.
  const [, setDepListo] = useState(() => {
    // Antes del primer dibujo (el Tablero lee el depósito al abrir).
    const dep = limpiarDeposito(String(deposito || ""));
    if (dep && dep !== depositoActual()) setDeposito(dep);
    // 7/12 (Felipe: «pregunta quién sos dos veces»): la persona elegida en la app (o Braian en la cuenta de Mar del Plata)
    // vale también para Entregas, que tenía su propio «¿Quién sos?».
    const quien = String(persona || "").trim();
    if (quien && quien !== operadorActual()) setOperador(quien);
    return 0;
  });
  useEffect(() => {
    const dep = limpiarDeposito(String(deposito || ""));
    if (dep && dep !== depositoActual()) { setDeposito(dep); setDepListo((n) => n + 1); }
  }, [deposito]);
  useEffect(() => {
    const quien = String(persona || "").trim();
    if (quien && quien !== operadorActual()) { setOperador(quien); setDepListo((n) => n + 1); }
  }, [persona]);
  const subs = useMemo(() => tabSubs("entregas").filter((sub) => !access || accessAllows(access, "entregas", sub)), [access]);
  // Al entrar sin pantalla de Entregas en la dirección, abre la del submódulo (antes del primer dibujo: Entregas lee la dirección).
  const [sub, setSub] = useState(() => {
    const current = subOfHash(window.location.hash);
    if (current) return current;
    const first = subs[0] || "Pedidos";
    if (SUB_HASH[first]) window.history.replaceState(null, "", SUB_HASH[first]);
    return first;
  });
  useEffect(() => {
    const onHash = () => { const next = subOfHash(window.location.hash); if (next) setSub(next); };
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("hashchange", onHash);
      // 01/12 (Felipe): al salir de Entregas se limpia «#/pedidos» de la dirección (si no, queda en todas las pantallas).
      if (subOfHash(window.location.hash)) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 01/12 (Felipe): dentro del pedido, las facturas pendientes de ese cliente (solo quien ve «Entregas parciales»)
  // 02/12 (seguridad): la cuenta compartida de Expedición ya no lee facturas de Contabilium (la base se lo niega).
  // Sin este corte, los pedidos aparecerían «sin factura» cuando no es así: mejor no mostrar nada.
  const sinFacturas = access?.role === "expedicion";
  const verParciales = subs.includes("Entregas parciales") && !sinFacturas;
  const extraPedido = useCallback((pedido) => <PendientesDelCliente supabase={supabase} pedido={pedido} soloLectura={readOnly || access?.role === "expedicion"} />, [supabase, readOnly, access]);
  const pick = (next) => { setSub(next); window.location.hash = SUB_HASH[next] || ""; window.scrollTo({ top: 0 }); };
  if (!supabase && !demoApi) return <OfflineNotice what="Entregas" />;
  return (
    <section className="entregas-nativa">
      {subs.length > 1 && (
        <div className="segmented demo-tabs" role="tablist" aria-label="Submódulos de Entregas">
          {subs.map((item) => <button key={item} type="button" role="tab" aria-selected={sub === item} className={sub === item ? "selected" : ""} onClick={() => pick(item)}>{item}</button>)}
        </div>
      )}
      {/* 30/11 (Felipe): Entregas parciales es de Entregas (no de Facturación). Expedición la ve para avisarle al comercial; confirma Ventas/Administración. */}
      {sub === "MAS TIN" ? (
        <Suspense fallback={<p className="muted">Cargando…</p>}><MastinRemitos supabase={supabase} esAdmin={esAdmin && access?.role !== "expedicion"} /></Suspense>
      ) : sub === "Entregas parciales" && sinFacturas ? (
        <p className="muted">Entregas parciales cruza los remitos con las facturas de Contabilium, que la cuenta de Expedición no ve. Lo controlan Ventas y Administración.</p>
      ) : sub === "Entregas parciales" ? (
        <EntregasParciales supabase={supabase} soloLectura={readOnly || access?.role === "expedicion"} rol={access?.role || ""} email={email} esAdmin={esAdmin && access?.role !== "expedicion"} />
      ) : (
        <div className="ent-nativo embebido marco-poliplast">
          <Entregas cliente={supabase} soloLectura={readOnly} apiPrueba={demoApi || undefined} extraPedido={verParciales && supabase ? extraPedido : undefined} imprimir={canPrintRemitos(access, esAdmin)} />
        </div>
      )}
    </section>
  );
}

// 02/12 (Felipe): el «Tablero del depósito» como tarjeta del Inicio de Expedición (claro, sigue el tema de la app).
export function TableroDeposito({ supabase, deposito = "", demoApi = null }) {
  useEntregasStyles();
  useState(() => { const dep = limpiarDeposito(String(deposito || "")); if (dep && dep !== depositoActual()) setDeposito(dep); return 0; });
  if (!supabase && !demoApi) return <OfflineNotice what="el tablero del depósito" />;
  return (
    <section className="panel tablero-inicio" aria-label="Tablero del depósito">
      <div className="ent-nativo embebido marco-poliplast">
        <TableroNativo cliente={supabase} apiPrueba={demoApi || undefined} />
      </div>
    </section>
  );
}
