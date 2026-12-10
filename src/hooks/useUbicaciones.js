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

export function useUbicaciones(getFirma, persona = "") {
  const [valor, setValor] = useState(null);
  const [admin, setAdmin] = useState(null);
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
  useEffect(() => {
    if (!getFirma) { setAdmin(false); return undefined; }
    let vivo = true;
    (async () => {
      try {
        const firma = await getFirma({ persona, deposito: FIRMA_DEPOSITO });
        if (!firma) { if (vivo) setAdmin(false); return; }
        const { data } = await conteoDb().functions.invoke("app-sesion", { body: { firma } });
        if (vivo) setAdmin(data?.ok && data.admin && data.token ? { nombre: data.persona || persona, pin: data.token } : false);
      } catch { if (vivo) setAdmin(false); /* sin permiso: se ve pero no se edita */ }
    })();
    return () => { vivo = false; };
  }, [getFirma, persona]);
  const guardar = useCallback(async (skus, cambio, dep = "vd") => {
    if (!admin) return "Para cambiar la ubicación hace falta ser administrador de Logística.";
    let fresco;
    try { fresco = await leer(); } catch { return "Sin conexión con la base de conteo."; }
    const nuevo = conUbicacion(fresco, skus, cambio, dep);
    const { data, error } = await conteoDb().rpc("etq_guardar_config", { p_nombre: admin.nombre, p_pin: admin.pin, p_key: "ubicaciones", p_value: nuevo });
    if (error || data !== true) return "No se pudo guardar la ubicación.";
    setValor(nuevo);
    return "";
  }, [admin, leer]);
  // 03/12: cambio general sobre lo último guardado (p. ej. renombrar una zona en todos los SKU y familias).
  const reemplazar = useCallback(async (fn) => {
    if (!admin) return "Para cambiar la ubicación hace falta ser administrador de Logística.";
    let fresco;
    try { fresco = await leer(); } catch { return "Sin conexión con la base de conteo."; }
    const nuevo = fn(fresco);
    if (nuevo === fresco) return "";
    const { data, error } = await conteoDb().rpc("etq_guardar_config", { p_nombre: admin.nombre, p_pin: admin.pin, p_key: "ubicaciones", p_value: nuevo });
    if (error || data !== true) return "No se pudo guardar la ubicación.";
    setValor(nuevo);
    return "";
  }, [admin, leer]);
  return { valor, puedeEditar: Boolean(admin), sinPermiso: admin === false, guardar, reemplazar };
}
