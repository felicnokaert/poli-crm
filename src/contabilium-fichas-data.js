// 11/12 (velocidad): las ~10.000 fichas de clientes de Contabilium (solo lo liviano: empresa, id, razón social, CUIT,
// teléfono y mail) se leen UNA vez y las comparten la ficha del cliente, la Salud del cliente, los mails y Prospección.
// Antes cada una pedía la tabla entera con sus columnas (4 lecturas de ~11 páginas, 300 a 600 ms cada página).
import { readPages } from "./read-pages.mjs";

const TTL = 10 * 60 * 1000;

// Una lectura por conexión (las pruebas usan conexiones simuladas distintas); dura 10 minutos y si falla no queda guardada.
const cache = new WeakMap();
export function loadFichasBasicas(supabase) {
  const hit = cache.get(supabase);
  if (hit && Date.now() - hit.at < TTL) return hit.promise;
  const promise = readPages(
    () => supabase.from("contabilium_clientes").select("company,id,razon_social,cuit,telefono,email").order("company").order("id"),
    { max: 50000 },
  );
  cache.set(supabase, { at: Date.now(), promise });
  promise.catch(() => { if (cache.get(supabase)?.promise === promise) cache.delete(supabase); });
  return promise;
}
