import { faltaMigracion } from "./cobros-data.mjs";

// 06/12: lectura y escritura del acceso por caja (recibos.caja_accesos) para Equipo y cuentas. Solo administradores
// escriben (lo frena la base). Nunca se borra: sacar el tilde deja activo = false.

export async function cajasParaAsignar(client) {
  const db = client?.schema?.("recibos");
  if (!db) return { ok: false, aviso: "Sin conexión a la base." };
  let res = await db.from("cajas").select("id,nombre,moneda,tipo,activa,grupo").order("orden").order("nombre");
  if (faltaMigracion(res.error)) return { ok: false, falta: true, aviso: "Falta aplicar la migración de acceso por caja (20261207_cajas_acceso.sql)." };
  if (res.error) return { ok: false, aviso: res.error.message };
  return { ok: true, cajas: (res.data || []).filter((c) => c.activa !== false) };
}

export async function accesosDe(client, email) {
  const db = client?.schema?.("recibos");
  const { data, error } = await db.from("caja_accesos").select("email,caja_id,puede_mover,predeterminada,activo").eq("email", String(email || "").toLowerCase());
  if (error) return { ok: false, falta: faltaMigracion(error), aviso: error.message };
  return { ok: true, filas: data || [] };
}

/** Escribe las filas en orden (primero las que dejan de ser predeterminadas: la base admite una sola). */
export async function guardarAccesos(client, filas = []) {
  const db = client?.schema?.("recibos");
  for (const fila of filas) {
    const { error } = await db.from("caja_accesos").upsert(fila, { onConflict: "email,caja_id" });
    if (error) return { ok: false, aviso: error.message };
  }
  return { ok: true };
}
