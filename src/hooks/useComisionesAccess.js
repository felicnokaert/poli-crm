import { useEffect, useState } from "react";
import { isExpedicionEmail } from "../expedicion-accounts.mjs";

// ¿Puede ver Gerencia → Comisiones? (3/12) felipe@, juan@, david@, el perfil Gerencia y los lectores de RRHH. Nunca
// comerciales. La base decide (rpc comisiones_acceso); sin la función (migración sin aplicar) cuentan los tres mails.
// La protección real es la RLS de las tablas comision_*: esto solo esconde la pestaña.
export const COMISIONES_FIXED = ["felipe@grupopoliplast.com.ar", "juan@grupopoliplast.com.ar", "david@grupopoliplast.com.ar"];

export function useComisionesAccess(supabase, email = "", role = "") {
  const mail = String(email || "").toLowerCase();
  const initial = COMISIONES_FIXED.includes(mail) || role === "gerencia";
  const [allowed, setAllowed] = useState(initial);
  useEffect(() => {
    setAllowed(initial);
    if (!supabase || !mail || isExpedicionEmail(mail)) return undefined;
    let alive = true;
    (async () => {
      try {
        const { data, error } = await supabase.rpc("comisiones_acceso");
        if (alive && !error) setAllowed(Boolean(data));
      } catch { /* sin la función: queda lo de arriba */ }
    })();
    return () => { alive = false; };
  }, [supabase, mail, initial]);
  return allowed;
}
