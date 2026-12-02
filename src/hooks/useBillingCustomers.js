import { useEffect, useState } from "react";
import { customerKeys } from "../prospect-customers.mjs";
import { readPages, remember } from "../read-pages.mjs";

const PAGE = 1000;

// Claves (nombre, CUIT, teléfono) de los clientes que ya facturaron según Contabilium. Se piden una sola vez, cuando hay cuenta en línea;
// sin cuenta o si falla, queda vacío y la cola funciona como siempre.
export function useBillingCustomers(supabase) {
  const [keys, setKeys] = useState(null);
  useEffect(() => {
    if (!supabase) return undefined;
    let cancelled = false;
    // 02/12 (velocidad): son ~10.000 fichas; se leen una sola vez por pestaña (Prospección las pedía dos veces) y de a varias páginas.
    remember("contabilium-clientes-claves", () => readPages(() => supabase.from("contabilium_clientes").select("razon_social,cuit,telefono").order("id"), { size: PAGE, max: 50000 }).then(customerKeys), { ttlMs: 30 * 60 * 1000 })
      .then((loaded) => { if (!cancelled) setKeys(loaded); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [supabase]);
  return keys;
}
