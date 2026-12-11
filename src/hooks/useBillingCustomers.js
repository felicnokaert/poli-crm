import { useEffect, useState } from "react";
import { customerKeys } from "../prospect-customers.mjs";
import { remember } from "../read-pages.mjs";
import { loadFichasBasicas } from "../contabilium-fichas-data.js";


// Claves (nombre, CUIT, teléfono) de los clientes que ya facturaron según Contabilium. Se piden una sola vez, cuando hay cuenta en línea;
// sin cuenta o si falla, queda vacío y la cola funciona como siempre.
export function useBillingCustomers(supabase) {
  const [keys, setKeys] = useState(null);
  useEffect(() => {
    if (!supabase) return undefined;
    let cancelled = false;
    // 02/12 (velocidad): son ~10.000 fichas; se leen una sola vez por pestaña (Prospección las pedía dos veces) y de a varias páginas.
    remember("contabilium-clientes-claves", () => loadFichasBasicas(supabase).then(customerKeys), { ttlMs: 30 * 60 * 1000 })
      .then((loaded) => { if (!cancelled) setKeys(loaded); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [supabase]);
  return keys;
}
