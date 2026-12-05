import { useCallback, useEffect, useState } from "react";
import { FALLBACK as FERIADOS_RESPALDO } from "../lib/feriados.mjs";

// RRHH · datos (3/12). Todo pasa por la base con la sesión de quien mira: las políticas (puede_ver_rrhh) dejan leer y
// escribir solo a Felipe y a los lectores de RRHH. Acá no se decide quién ve: solo se pregunta a la base.
const OWNER = "felipe@grupopoliplast.com.ar";
const SIN_TABLA = /does not exist|schema cache|Could not find the function|PGRST202|PGRST205|42P01|42883/i;

// ¿Puede ver RRHH? Lo contesta la base (función puede_ver_rrhh). Sin la migración aplicada solo Felipe ve la pantalla
// (con el aviso de que falta aplicarla).
export function useRrhhAccess(supabase, email = "") {
  const [state, setState] = useState({ ok: false, loading: Boolean(supabase), missing: false });
  useEffect(() => {
    if (!supabase?.rpc) { setState({ ok: false, loading: false, missing: false }); return undefined; }
    let alive = true;
    (async () => {
      try {
        const { data, error } = await supabase.rpc("puede_ver_rrhh");
        if (!alive) return;
        if (error) {
          const missing = SIN_TABLA.test(`${error.code || ""} ${error.message || ""}`);
          setState({ ok: missing && String(email).toLowerCase() === OWNER, loading: false, missing });
        } else setState({ ok: data === true, loading: false, missing: false });
      } catch {
        if (alive) setState({ ok: false, loading: false, missing: false });
      }
    })();
    return () => { alive = false; };
  }, [supabase, email]);
  return state;
}

// Feriados de los años pedidos (servidor; si no responde, el respaldo de lib/feriados.mjs).
export function useFeriados(years = []) {
  const key = [...new Set(years.map(Number).filter(Boolean))].sort().join(",");
  const [list, setList] = useState([]);
  useEffect(() => {
    let alive = true;
    (async () => {
      const all = [];
      for (const year of key.split(",").filter(Boolean)) {
        try {
          const response = await fetch(`/api/feriados/${year}`);
          if (!response.ok) throw new Error(String(response.status));
          const body = await response.json();
          all.push(...(body?.holidays || []));
        } catch {
          all.push(...(FERIADOS_RESPALDO[year] || []));
        }
      }
      if (alive) setList(all);
    })();
    return () => { alive = false; };
  }, [key]);
  return list;
}

const TABLES = {
  legajos: ["rrhh_legajos", "*", "orden"],
  vacaciones: ["rrhh_vacaciones", "*", "desde"],
  saldos: ["rrhh_vac_saldos", "*", "periodo"],
  indumentaria: ["rrhh_indumentaria", "id, legajo_id, prenda, talle, cantidad, entregada, proxima, recibio, estado, nota, created_at, created_by, firma", "entregada"],
};

export function useRrhhData(supabase, enabled = true) {
  const [data, setData] = useState({ legajos: [], vacaciones: [], saldos: [], indumentaria: [], licencias: [] });
  const [status, setStatus] = useState({ loading: Boolean(enabled), error: "", missing: false, licenciasMissing: false });
  const load = useCallback(async () => {
    if (!supabase?.from || !enabled) { setStatus({ loading: false, error: "", missing: false }); return; }
    setStatus((current) => ({ ...current, loading: true }));
    const next = {};
    for (const [name, [table, columns, order]] of Object.entries(TABLES)) {
      try {
        const { data: rows, error } = await supabase.from(table).select(columns).order(order, { ascending: true, nullsFirst: true }).limit(5000);
        if (error) {
          if (SIN_TABLA.test(`${error.code || ""} ${error.message || ""}`)) { setStatus({ loading: false, error: "", missing: true }); return; }
          throw error;
        }
        next[name] = rows || [];
      } catch (error) {
        setStatus({ loading: false, error: `No se pudo leer RRHH: ${error.message || error}`, missing: false });
        return;
      }
    }
    // Licencias van aparte (migración 20261203_rrhh_licencias.sql): si todavía no está, el resto de RRHH anda igual.
    let licenciasMissing = false;
    next.licencias = [];
    try {
      const { data: rows, error } = await supabase.from("rrhh_licencias").select("*").order("desde", { ascending: true }).limit(5000);
      if (error) {
        if (SIN_TABLA.test(`${error.code || ""} ${error.message || ""}`)) licenciasMissing = true;
        else throw error;
      } else next.licencias = rows || [];
    } catch (error) {
      setData(next);
      setStatus({ loading: false, error: `No se pudieron leer las licencias: ${error.message || error}`, missing: false, licenciasMissing: false });
      return;
    }
    // Catálogo de prendas (migración 20261204_rrhh_legajo_datos.sql): sin la tabla se usa el de fábrica.
    next.prendas = [];
    try {
      const { data: rows, error } = await supabase.from("rrhh_prendas").select("*").order("orden", { ascending: true, nullsFirst: false }).limit(500);
      if (!error) next.prendas = rows || [];
    } catch { /* sin catálogo: el de fábrica */ }
    // Colores del calendario (migración 20261205_rrhh_colores.sql): sin la tabla, los de fábrica por sector.
    next.colores = [];
    try {
      const { data: rows, error } = await supabase.from("rrhh_colores").select("clave,color").limit(500);
      if (!error) next.colores = rows || [];
    } catch { /* de fábrica */ }
    setData(next);
    setStatus({ loading: false, error: "", missing: false, licenciasMissing });
  }, [supabase, enabled]);
  useEffect(() => { load(); }, [load]);

  const run = useCallback(async (work, apply) => {
    try {
      const { data: rows, error } = await work();
      if (error) throw error;
      if (apply) setData((current) => apply(current, rows));
      return { ok: true, rows };
    } catch (error) {
      return { ok: false, error: error.message || String(error) };
    }
  }, []);

  const who = async () => {
    try { const { data: session } = await supabase.auth.getSession(); return session?.session?.user?.email || ""; } catch { return ""; }
  };

  const saveLegajo = useCallback(async (row) => {
    const by = await who();
    const clean = { ...row, updated_at: new Date().toISOString(), updated_by: by };
    // Con id: se cambia solo lo que vino (el organigrama manda solo «reporta a»). Sin id: alta.
    return run(() => (clean.id ? supabase.from("rrhh_legajos").update(clean).eq("id", clean.id).select() : supabase.from("rrhh_legajos").insert(clean).select()),
      (current, rows) => ({ ...current, legajos: upsertBy(current.legajos, rows || [clean], "id") }));
  }, [supabase, run]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveVacacion = useCallback(async (row) => {
    const by = await who();
    const clean = row.id ? row : { ...row, pedido_por: by };
    return run(() => (clean.id ? supabase.from("rrhh_vacaciones").update(clean).eq("id", clean.id).select() : supabase.from("rrhh_vacaciones").insert(clean).select()),
      (current, rows) => ({ ...current, vacaciones: upsertBy(current.vacaciones, rows || [clean], "id") }));
  }, [supabase, run]); // eslint-disable-line react-hooks/exhaustive-deps

  const resolverVacacion = useCallback(async (id, estado) => {
    const by = await who();
    const patch = { estado, resuelto_por: by, resuelto_at: new Date().toISOString() };
    return run(() => supabase.from("rrhh_vacaciones").update(patch).eq("id", id).select(),
      (current, rows) => ({ ...current, vacaciones: upsertBy(current.vacaciones, rows?.length ? rows : [{ id, ...patch }], "id") }));
  }, [supabase, run]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveSaldo = useCallback(async (row) => {
    const by = await who();
    const clean = { ...row, updated_at: new Date().toISOString(), updated_by: by };
    return run(() => supabase.from("rrhh_vac_saldos").upsert(clean, { onConflict: "legajo_id,periodo" }).select(),
      (current, rows) => ({ ...current, saldos: upsertBy(current.saldos, rows || [clean], (item) => `${item.legajo_id}|${item.periodo}`) }));
  }, [supabase, run]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveIndumentaria = useCallback(async (row) => {
    const by = await who();
    const clean = row.id ? row : { ...row, created_by: by };
    return run(() => (clean.id ? supabase.from("rrhh_indumentaria").update(clean).eq("id", clean.id).select() : supabase.from("rrhh_indumentaria").insert(clean).select()),
      (current, rows) => ({ ...current, indumentaria: upsertBy(current.indumentaria, rows || [clean], "id") }));
  }, [supabase, run]); // eslint-disable-line react-hooks/exhaustive-deps

  const savePrenda = useCallback(async (row) => {
    const by = await who();
    const clean = row.id ? row : { ...row, created_by: by };
    return run(() => (clean.id ? supabase.from("rrhh_prendas").update(clean).eq("id", clean.id).select() : supabase.from("rrhh_prendas").insert(clean).select()),
      (current, rows) => ({ ...current, prendas: upsertBy(current.prendas || [], rows || [clean], "id") }));
  }, [supabase, run]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveColor = useCallback(async (clave, color) => {
    const by = await who();
    const row = { clave, color: color || "", updated_at: new Date().toISOString(), updated_by: by };
    return run(() => supabase.from("rrhh_colores").upsert(row, { onConflict: "clave" }).select(),
      (current, rows) => ({ ...current, colores: upsertBy(current.colores || [], rows || [row], "clave") }));
  }, [supabase, run]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveLicencia = useCallback(async (row) => {
    const by = await who();
    const clean = row.id ? row : { ...row, created_by: by };
    return run(() => (clean.id ? supabase.from("rrhh_licencias").update(clean).eq("id", clean.id).select() : supabase.from("rrhh_licencias").insert(clean).select()),
      (current, rows) => ({ ...current, licencias: upsertBy(current.licencias, rows || [clean], "id") }));
  }, [supabase, run]); // eslint-disable-line react-hooks/exhaustive-deps

  const resolverLicencia = useCallback(async (id, estado) => {
    const by = await who();
    const patch = { estado, resuelto_por: by, resuelto_at: new Date().toISOString() };
    return run(() => supabase.from("rrhh_licencias").update(patch).eq("id", id).select(),
      (current, rows) => ({ ...current, licencias: upsertBy(current.licencias, rows?.length ? rows : [{ id, ...patch }], "id") }));
  }, [supabase, run]); // eslint-disable-line react-hooks/exhaustive-deps

  return { ...data, status, reload: load, saveLegajo, saveVacacion, resolverVacacion, saveSaldo, saveIndumentaria, savePrenda, saveColor, saveLicencia, resolverLicencia };
}

export function upsertBy(list = [], rows = [], key = "id") {
  const keyOf = typeof key === "function" ? key : (item) => item?.[key];
  const out = [...list];
  for (const row of rows) {
    const index = out.findIndex((item) => keyOf(item) === keyOf(row));
    if (index >= 0) out[index] = { ...out[index], ...row }; else out.push(row);
  }
  return out;
}

// RRHH → Sueldos (07/12). Configuración (escala, paritarias, cargas), datos de sueldo por persona y recibos cargados.
// Lo decide la base (puede_ver_rrhh). Sin la migración 20261207_rrhh_sueldos.sql devuelve missing: la pantalla ofrece
// ver un ejemplo local (no se guarda nada).
export function useSueldosData(supabase, enabled = true) {
  const [data, setData] = useState({ config: null, datos: [], recibos: [] });
  const [status, setStatus] = useState({ loading: Boolean(enabled && supabase), error: "", missing: false });
  const load = useCallback(async () => {
    if (!supabase?.from || !enabled) { setStatus({ loading: false, error: "", missing: !supabase }); return; }
    setStatus((current) => ({ ...current, loading: true }));
    try {
      const cfg = await supabase.from("rrhh_sueldos_config").select("id,datos,updated_at,updated_by").eq("id", "principal").limit(1);
      if (cfg.error) {
        if (SIN_TABLA.test(`${cfg.error.code || ""} ${cfg.error.message || ""}`)) { setStatus({ loading: false, error: "", missing: true }); return; }
        throw cfg.error;
      }
      const datos = await supabase.from("rrhh_sueldo_legajo").select("*").limit(2000);
      if (datos.error) throw datos.error;
      let recibos = [];
      try {
        const res = await supabase.from("rrhh_recibos").select("legajo_id,periodo,tipo,bruto,neto").eq("tipo", "mensual").order("periodo", { ascending: false }).limit(5000);
        if (!res.error) recibos = res.data || [];
      } catch { /* sin recibos: se estima solo con la escala */ }
      setData({ config: cfg.data?.[0] || null, datos: datos.data || [], recibos });
      setStatus({ loading: false, error: "", missing: false });
    } catch (error) {
      setStatus({ loading: false, error: `No se pudo leer sueldos: ${error.message || error}`, missing: false });
    }
  }, [supabase, enabled]);
  useEffect(() => { load(); }, [load]);

  const who = async () => {
    try { const { data: session } = await supabase.auth.getSession(); return session?.session?.user?.email || ""; } catch { return ""; }
  };
  const saveConfig = useCallback(async (datos) => {
    try {
      const row = { id: "principal", datos, updated_at: new Date().toISOString(), updated_by: await who() };
      const { data: rows, error } = await supabase.from("rrhh_sueldos_config").upsert(row, { onConflict: "id" }).select();
      if (error) throw error;
      setData((current) => ({ ...current, config: rows?.[0] || row }));
      return { ok: true };
    } catch (error) { return { ok: false, error: error.message || String(error) }; }
  }, [supabase]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveDatos = useCallback(async (row) => {
    try {
      const clean = { ...row, updated_at: new Date().toISOString(), updated_by: await who() };
      const { data: rows, error } = await supabase.from("rrhh_sueldo_legajo").upsert(clean, { onConflict: "legajo_id" }).select();
      if (error) throw error;
      setData((current) => ({ ...current, datos: upsertBy(current.datos, rows || [clean], "legajo_id") }));
      return { ok: true };
    } catch (error) { return { ok: false, error: error.message || String(error) }; }
  }, [supabase]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...data, status, reload: load, saveConfig, saveDatos };
}
