import { useEffect, useState } from "react";

// 5/12 (Felipe: «Braian cuando recibe un pedido de Mostrador»): pedidos de Mostrador esperando respuesta del depósito,
// para la campanita (y su sonido, si la persona lo eligió). Cada 45 s mientras la pestaña está visible. Qué filas ve
// cada uno lo decide la base (puede_usar_mostrador): sin permiso o sin tabla, sin avisos.
export function useMostradorPending(supabase, enabled) {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    if (!supabase || !enabled) { setRows([]); return undefined; }
    let alive = true;
    const load = async () => {
      try {
        if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
        const { data, error } = await supabase.from("mostrador_pedidos").select("id,numero,created_at,cliente,vendedor_nombre,deposito,estado,lineas").eq("estado", "pendiente").order("created_at", { ascending: false }).limit(30);
        if (alive && !error) setRows(data || []);
      } catch { /* sin tabla o sin conexión */ }
    };
    const first = setTimeout(load, 3500);
    const every = setInterval(load, 45000);
    return () => { alive = false; clearTimeout(first); clearInterval(every); };
  }, [supabase, enabled]);
  return rows;
}
