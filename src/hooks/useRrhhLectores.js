import { useEffect, useState } from "react";

// 03/12: lectores extra del agente RRHH (los marca Felipe en la Mesa de agentes). Los usa el Fichero.
export function useRrhhLectores(supabase) {
  const [lectores, setLectores] = useState([]);
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let vivo = true;
    (async () => {
      try {
        const { data } = await supabase.from("agent_profiles").select("lectores").eq("agente", "rrhh").maybeSingle();
        if (vivo) setLectores((data?.lectores || []).map((x) => String(x).toLowerCase()));
      } catch { /* sin lectores extra */ }
    })();
    return () => { vivo = false; };
  }, [supabase]);
  return lectores;
}
