import { useEffect, useState } from "react";
import { DOSIF_TABS as DOSIF_TAB_LIST } from "../screen-tabs.mjs";
import { accessAllows } from "../team-access.mjs";
import { conteoDb } from "./conteo-db.js";
import Dosificado from "./Dosificado.jsx";
import Conteo from "./Conteo.jsx";
import Etiquetas from "./Etiquetas.jsx";
import { etiquetasTabs } from "./etiquetas-tabs.mjs";
import { supabase as crm } from "../online.js";
import { filtroTildes } from "../tambores.mjs";

// 02/12 (Diego): los tildes Conteo / Dosificado de Stock → Clasificar (base del CRM). Se recuerdan en el equipo para que
// la lista salga bien al instante; si no se pueden leer, todo sigue como hoy.
function useFiltroTildes(campo) {
  const clave = `poliplast-tildes-${campo}`;
  const [filas, setFilas] = useState(() => { try { return JSON.parse(localStorage.getItem(clave) || "null"); } catch { return null; } });
  useEffect(() => {
    if (!crm?.from) return undefined;
    let vivo = true;
    crm.from("stock_sku_config").select(`sku,${campo}`).not(campo, "is", null).then(({ data, error }) => {
      if (!vivo || error) return;
      setFilas(data || []);
      try { localStorage.setItem(clave, JSON.stringify(data || [])); } catch { /* sin memoria */ }
    }, () => {});
    return () => { vivo = false; };
  }, [campo, clave]);
  return filas ? filtroTildes(new Map(filas.map((f) => [f.sku, f])), campo) : null;
}
import "./theme-dark.css";

// Logística nativa (28/11): las pantallas de la app de conteo, ya dentro de Poliplast App (sin iframes). Acá se resuelve lo
// que antes hacía el marco: quién sos y depósito (de la app) y si es administrador de Logística: la app firma
// (getFirma → action app-firma) y la base de conteo lo canjea por una sesión (función app-sesion), cuyo token sirve como PIN
// en las funciones de administrador. Sin sesión o sin firma, la pantalla anda igual, sin las opciones de administrador.
// 30/11 (Felipe): Expedición NUNCA es administrador de Logística (ni panel de admin de Conteo ni borrar/editar cortes),
// tampoco cuando un administrador mira la app «como Expedición».
export const esExpedicion = (access) => access?.role === "expedicion";
export function useAdminLogistica(getFirma, persona, deposito, access = null) {
  const [admin, setAdmin] = useState(null);
  const bloqueado = esExpedicion(access);
  useEffect(() => {
    if (!getFirma || bloqueado) { setAdmin(null); return undefined; }
    let vivo = true;
    (async () => {
      try {
        const firma = await getFirma({ persona, deposito });
        if (!firma) return;
        const { data } = await conteoDb().functions.invoke("app-sesion", { body: { firma } });
        if (vivo && data?.ok && data.admin && data.token) setAdmin({ nombre: data.persona || persona, pin: data.token });
      } catch { /* sin admin: la pantalla sigue igual */ }
    })();
    return () => { vivo = false; };
  }, [getFirma, persona, deposito, bloqueado]);
  return bloqueado ? null : admin;
}

// 03/12: pestañas y permisos en src/screen-tabs.mjs.
const DOSIF_TABS = Object.fromEntries(DOSIF_TAB_LIST.map((tab) => [tab.id, tab.que]));

export function DosificadoNativo({ access = null, who = null, me = "", getFirma = null, soloKits = false }) {
  const persona = who?.who || me || "";
  const deposito = who?.deposit || "";
  const admin = useAdminLogistica(getFirma, persona, deposito, access);
  // 02/12 (Felipe): Expedición no ve «Resumen» ni «Kits» de Dosificado (le alcanza con Cargar y Registros).
  const tabs = soloKits ? ["kits"] : Object.keys(DOSIF_TABS).filter((id) => (!access || accessAllows(access, "dosificado", DOSIF_TABS[id])) && !(esExpedicion(access) && (id === "resumen" || id === "kits" || id === "stock" || id === "cantidades")));
  const skuFiltro = useFiltroTildes("dosificado");
  return <Dosificado persona={persona} deposito={deposito} admin={admin} tabs={tabs} skuFiltro={skuFiltro} />;
}

export function ConteoNativo({ access = null, who = null, me = "", getFirma = null, pantalla = "" }) {
  const persona = who?.who || me || "";
  const deposito = who?.deposit || "";
  const admin = useAdminLogistica(getFirma, persona, deposito, access);
  const puedeAdmin = !esExpedicion(access) && (!access || accessAllows(access, "conteo", "Administración"));
  // en «Productos» (alta y edición del catálogo) se ve todo; para contar, solo lo tildado
  const skuFiltro = useFiltroTildes("conteo");
  return <Conteo persona={persona} deposito={deposito} admin={puedeAdmin ? admin : null} pantalla={pantalla} skuFiltro={pantalla === "productos" ? null : skuFiltro} operario={esExpedicion(access)} />;
}


// 28/11 (Felipe): «Mails enviados a Diego» solo en la sesión de Diego (los últimos 10).
const MAIL_DIEGO = "diegoraul@grupopoliplast.com.ar";

export function EtiquetasNativa({ access = null, who = null, me = "", getFirma = null, email = "" }) {
  const persona = who?.who || me || "";
  const deposito = who?.deposit || "";
  const admin = useAdminLogistica(getFirma, persona, deposito, access);
  const tabs = etiquetasTabs(access);
  // «Productividad del equipo»: permiso aparte que arranca apagado (OPT_IN); solo quien lo tiene tildado.
  const productividad = access ? accessAllows(access, "etiquetas", "Productividad del equipo") : false;
  const verMails = String(email || "").trim().toLowerCase() === MAIL_DIEGO;
  return <Etiquetas persona={persona} deposito={deposito} admin={admin} productividad={productividad} tabs={tabs} verMails={verMails} operario={esExpedicion(access)} />;
}
