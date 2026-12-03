import { useCallback, useEffect, useState } from "react";
import { normalizarZonas, validarZonas } from "../logistica/zonas-deposito.mjs";

// 03/12 (Diego): las zonas de cada depósito (tabla deposito_zonas del CRM). Sin tabla todavía (migración sin aplicar)
// o sin conexión: vale la semilla (A-E y P en Villa Domínico) y se avisa. config = { vd: [...], mdq: [...] } solo con
// los depósitos que tienen fila; zonasDe() completa con la semilla.
export function useZonasDeposito(supabase) {
  const [config, setConfig] = useState(null);
  const [aviso, setAviso] = useState("");
  const leer = useCallback(async () => {
    if (!supabase?.from) { setConfig({}); return; }
    const { data, error } = await supabase.from("deposito_zonas").select("deposito,zonas,updated_at,updated_by");
    if (error) {
      setAviso(/deposito_zonas|does not exist|schema cache/i.test(error.message || "") ? "Zonas de fábrica: falta aplicar la migración de «Zonas del depósito» (20261203_deposito_zonas.sql)." : `No se pudieron leer las zonas (${error.message}).`);
      setConfig({});
      return;
    }
    setAviso("");
    setConfig(Object.fromEntries((data || []).map((f) => [f.deposito, Array.isArray(f.zonas) ? f.zonas : []])));
  }, [supabase]);
  useEffect(() => { leer().catch(() => setConfig({})); }, [leer]);
  const guardar = useCallback(async (dep, zonas, quien = "") => {
    const error = validarZonas(zonas);
    if (error) return error;
    const limpias = normalizarZonas(zonas);
    if (!supabase?.from) return "Sin conexión con la base.";
    const { error: e } = await supabase.from("deposito_zonas").upsert({ deposito: dep, zonas: limpias, updated_at: new Date().toISOString(), updated_by: quien || null }, { onConflict: "deposito" });
    if (e) return /does not exist|schema cache/i.test(e.message || "") ? "Falta aplicar la migración de «Zonas del depósito» (la aprueba Felipe)." : /row-level|policy|permission/i.test(e.message || "") ? "Solo un administrador o el Jefe de depósito pueden cambiar las zonas." : `No se guardó: ${e.message}`;
    setConfig((c) => ({ ...(c || {}), [dep]: limpias }));
    return "";
  }, [supabase]);
  return { config, aviso, guardar, releer: leer };
}
