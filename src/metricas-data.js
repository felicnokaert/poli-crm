// 07/12: lee la foto diaria de métricas y público objetivo (crm_system_status 'metricas-negocio' y 'publicos-objetivo').
// La lee la oficina (RLS de crm_system_status); sin permiso o sin foto devuelve nulls y nadie se rompe.
import { METRICAS_KEY, PUBLICOS_KEY } from "./metricas.mjs";

export async function loadMetricas(supabase) {
  if (!supabase?.from) return { metricas: null, publicos: null };
  try {
    const { data, error } = await supabase.from("crm_system_status").select("key,detail").in("key", [METRICAS_KEY, PUBLICOS_KEY]);
    if (error) return { metricas: null, publicos: null, error: error.message };
    const byKey = Object.fromEntries((data || []).map((row) => [row.key, row.detail || null]));
    return { metricas: byKey[METRICAS_KEY] || null, publicos: byKey[PUBLICOS_KEY] || null };
  } catch (error) {
    return { metricas: null, publicos: null, error: String(error?.message || error) };
  }
}
