import { useEffect, useState } from "react";

// 06/12: las cajas de la persona (recibos.mis_cajas(): qué ve, qué mueve, cuál es la predeterminada y si tiene Cobros
// completo). null = todavía no se sabe o la migración 20261207_cajas_acceso.sql no está aplicada (queda todo como antes).
export function useMisCajas(supabase, email = "") {
  const [mis, setMis] = useState(null);
  useEffect(() => {
    setMis(null);
    if (!supabase?.schema || !email) return undefined;
    let vivo = true;
    (async () => {
      try {
        const { data, error } = await supabase.schema("recibos").rpc("mis_cajas");
        if (vivo) setMis(error ? null : (data || []));
      } catch { /* sin la función: como antes */ }
    })();
    return () => { vivo = false; };
  }, [supabase, email]);
  return mis;
}
