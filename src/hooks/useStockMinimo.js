import { useEffect, useState } from "react";
import { cargarBajoMinimo } from "../tambores-datos.js";
import { everyVisible } from "../visible-interval.mjs";

// 02/12 (Felipe): TODOS los productos con stock mínimo cargado que quedaron por debajo (campanita de Gerencia,
// administradores y Diego, y el número de Gerencia). Solo lee lo que tiene mínimo; cada 30 minutos.
export function useStockMinimo(supabase, enabled) {
  const [bajos, setBajos] = useState([]);
  useEffect(() => {
    if (!supabase || !enabled) { setBajos([]); return undefined; }
    let vivo = true;
    const load = async () => {
      try {
        const filas = await cargarBajoMinimo(supabase);
        if (vivo) setBajos(filas.filter((f) => f.bajo));
      } catch { /* sin datos: sin avisos */ }
    };
    const timer = setTimeout(load, 6000);
    const stop = everyVisible(load, 30 * 60000);
    return () => { vivo = false; clearTimeout(timer); stop(); };
  }, [supabase, enabled]);
  return bajos;
}
