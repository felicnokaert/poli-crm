// 02/12: lo que ve cada perfil (fábrica + cambios del administrador). Un solo estado para toda la app: lo usan el
// menú (App), Configuración → Equipo y cuentas y Datos → Equipo y cuentas. Leer: directo de crm_system_status
// key «role-access» (lo lee el equipo). Guardar: el servidor (action 'role-access', solo administradores).
// Sin base (prueba): en este navegador.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { ROLE_ACCESS_KEY, getRoleChanges, setRoleChanges } from "./poliplast-app-plan.mjs";
import { adminFetch } from "./admin-api.mjs";
import { friendlyError } from "./friendly-error.mjs";

const LOCAL_KEY = "poliplast-role-access";
const listeners = new Set();
let snapshot = getRoleChanges();
let loadedFor = "";

function publish(changes) {
  snapshot = setRoleChanges(changes);
  for (const listener of listeners) listener();
}
const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
const read = () => snapshot;

function readLocal() {
  try { return JSON.parse(globalThis.localStorage?.getItem(LOCAL_KEY) || "{}"); } catch { return {}; }
}

export function useRoleAccess({ online = false, supabase = null, email = "" } = {}) {
  const changes = useSyncExternalStore(subscribe, read, read);
  useEffect(() => {
    const key = online ? `online:${String(email).toLowerCase()}` : "local";
    if (loadedFor === key) return undefined;
    if (!online) { loadedFor = key; publish(readLocal()); return undefined; }
    if (!supabase?.from || !email) return undefined;
    let alive = true;
    (async () => {
      try {
        const { data, error } = await supabase.from("crm_system_status").select("detail").eq("key", ROLE_ACCESS_KEY).maybeSingle();
        if (!alive || error) return;
        loadedFor = key;
        publish(data?.detail || {});
      } catch { /* sin conexión: queda lo de fábrica */ }
    })();
    return () => { alive = false; };
  }, [online, supabase, email]);

  const save = useCallback(async (next) => {
    const before = snapshot;
    publish(next);
    if (!online) {
      try { globalThis.localStorage?.setItem(LOCAL_KEY, JSON.stringify(snapshot)); } catch { /* sin almacenamiento */ }
      return { ok: true };
    }
    try {
      const response = await adminFetch({ action: "role-access", op: "save", changes: snapshot });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "No se pudo guardar.");
      publish(body.changes || {});
      return { ok: true };
    } catch (error) {
      publish(before);
      return { ok: false, error: friendlyError(error?.message || "No se pudo guardar.") };
    }
  }, [online]);

  return { changes, save };
}

// Solo para pruebas.
export function resetRoleAccessStore() { loadedFor = ""; publish({}); }
