import { useEffect, useState } from "react";
import { cargarTamboresMaquinas } from "../tambores-datos.js";

// 02/12: tambores y máquinas/repuestos por debajo del stock mínimo (para la campanita de Gerencia, administradores y Diego).
// Solo lee lo que tiene mínimo cargado; cada 30 minutos.
export function useStockMinimo(supabase, enabled) {
  const [bajos, setBajos] = useState([]);
  useEffect(() => {
    if (!supabase || !enabled) { setBajos([]); return undefined; }
    let vivo = true;
    const load = async () => {
      try {
        const d = await cargarTamboresMaquinas(supabase, { soloConMinimo: true });
        if (vivo) setBajos([...d.tambores.map((f) => ({ ...f, grupo: "Tambores" })), ...d.maquinas.map((f) => ({ ...f, grupo: "Máquinas y repuestos" }))].filter((f) => f.bajo));
      } catch { /* sin datos: sin avisos */ }
    };
    const timer = setTimeout(load, 6000);
    const every = setInterval(load, 30 * 60000);
    return () => { vivo = false; clearTimeout(timer); clearInterval(every); };
  }, [supabase, enabled]);
  return bajos;
}
