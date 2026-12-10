import { useCallback, useEffect, useState } from "react";
import { conteoDb } from "../logistica/conteo-db.js";
import { conUbicacion } from "../logistica/ubicaciones-sku.mjs";

// 02/12: la ubicación (zona/pasillo) por SKU desde Stock → Clasificar. Lee etq_config.ubicaciones (base de conteo, la misma
// de Etiquetas y del 3D) y guarda con el permiso de administrador de Logística (firma de la app → app-sesion), como
// «Ubicación por familia» en Etiquetas. Antes de guardar vuelve a leer lo último, así no pisa lo que cambió otro.
// 10/12: el servidor firma solo con un depósito válido (lib/app-firma.mjs DEPOSITOS). Antes se mandaba "" y respondía
// «Elegí el depósito»: nadie podía editar preparador, zona ni pasillo desde Clasificar. La ubicación es de los dos
// depósitos; el depósito de la firma no cambia qué se puede editar.
export const FIRMA_DEPOSITO = "Villa Domínico";

// 10/12 (Felipe, con capturas: «elegí Zona A, dijo Guardando… y todas las filas quedaron como texto»): el permiso se
// pedía de nuevo cada vez que la pantalla se volvía a armar y, si ese segundo pedido fallaba, quedaba «sin permiso» para
// siempre. Ahora: el permiso se guarda acá (vale unos minutos, para toda la pantalla), se reintenta, nunca se pierde uno
// que ya andaba por un fallo pasajero, y si al guardar la base rechaza el token se pide uno nuevo y se reintenta una vez.
export const PERMISO_VIGENTE_MS = 4 * 60 * 1000;
let permiso = null; // { persona, admin: {nombre, pin} | false, at }
export const __resetPermisoUbicaciones = () => { permiso = null; };
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/** Pide el permiso (firma de la app → app-sesion). {nombre, pin} | false (no es admin) | null (no se pudo saber). */
export async function pedirPermiso(getFirma, persona, { intentos = 3, pausa = 800 } = {}) {
  for (let i = 0; i < intentos; i += 1) {
    try {
      const firma = await getFirma({ persona, deposito: FIRMA_DEPOSITO });
      if (firma) {
        const { data } = await conteoDb().functions.invoke("app-sesion", { body: { firma } });
        if (data?.ok) return data.admin && data.token ? { nombre: data.persona || persona, pin: data.token } : false;
      }
    } catch { /* se reintenta */ }
    if (i < intentos - 1) await esperar(pausa * (i + 1));
  }
  return null;
}

export function useUbicaciones(getFirma, persona = "") {
  const [valor, setValor] = useState(null);
  const enCache = permiso && permiso.persona === persona && Date.now() - permiso.at < PERMISO_VIGENTE_MS ? permiso.admin : null;
  const [admin, setAdmin] = useState(enCache);
  const leer = useCallback(async () => {
    const { data, error } = await conteoDb().from("etq_config").select("value").eq("key", "ubicaciones").limit(1);
    if (error) throw error;
    return data?.[0]?.value || {};
  }, []);
  useEffect(() => {
    let vivo = true;
    leer().then((v) => { if (vivo) setValor(v); }, () => { if (vivo) setValor({}); });
    return () => { vivo = false; };
  }, [leer]);
  const renovar = useCallback(async () => {
    if (!getFirma) return false;
    const nuevo = await pedirPermiso(getFirma, persona);
    if (nuevo === null) return permiso?.persona === persona ? permiso.admin : false; // fallo pasajero: se queda con lo que había
    permiso = { persona, admin: nuevo, at: Date.now() };
    return nuevo;
  }, [getFirma, persona]);
  useEffect(() => {
    if (!getFirma) { setAdmin(false); return undefined; }
    if (permiso && permiso.persona === persona && Date.now() - permiso.at < PERMISO_VIGENTE_MS) { setAdmin(permiso.admin); return undefined; }
    let vivo = true;
    renovar().then((a) => { if (vivo) setAdmin((antes) => (a || !antes ? a : antes)); });
    return () => { vivo = false; };
  }, [getFirma, persona, renovar]);
  const escribir = useCallback(async (armar) => {
    let a = admin;
    if (a && permiso && Date.now() - permiso.at >= PERMISO_VIGENTE_MS) { const n = await renovar(); if (n) { a = n; setAdmin(n); } }
    if (!a) return "Para cambiar la ubicación hace falta ser administrador de Logística.";
    let fresco;
    try { fresco = await leer(); } catch { return "Sin conexión con la base de conteo."; }
    const nuevo = armar(fresco);
    if (nuevo === fresco) return "";
    const intento = (quien) => conteoDb().rpc("etq_guardar_config", { p_nombre: quien.nombre, p_pin: quien.pin, p_key: "ubicaciones", p_value: nuevo });
    let { data, error } = await intento(a);
    if (error || data !== true) {
      permiso = null; // el token pudo vencer: uno nuevo y otra vez
      const n = await renovar();
      if (n) { setAdmin(n); ({ data, error } = await intento(n)); }
    }
    if (error || data !== true) return "No se pudo guardar la ubicación. Probá de nuevo en un momento.";
    setValor(nuevo);
    return "";
  }, [admin, leer, renovar]);
  const guardar = useCallback((skus, cambio, dep = "vd") => escribir((fresco) => conUbicacion(fresco, skus, cambio, dep)), [escribir]);
  // 03/12: cambio general sobre lo último guardado (p. ej. renombrar una zona en todos los SKU y familias).
  const reemplazar = useCallback((fn) => escribir(fn), [escribir]);
  return { valor, puedeEditar: Boolean(admin), sinPermiso: admin === false, verificando: admin === null && Boolean(getFirma), guardar, reemplazar };
}
