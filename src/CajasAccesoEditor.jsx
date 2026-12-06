import { useEffect, useState } from "react";
import { accesosDe, cajasParaAsignar, guardarAccesos } from "./cajas-acceso-data.js";
import { aplicarFilas, cambioAcceso, grupoNombre, resumenAccesos } from "./cajas-acceso.mjs";

// Equipo y cuentas → Qué ve → «Cajas» (06/12, Felipe: «seleccionamos qué cajas y cuál tiene predeterminada»). Solo
// administradores. Tilde instantáneo que vuelve atrás si la base no lo guarda. Pesos y dólares son cajas separadas.
export function CajasAccesoEditor({ supabase, email, por = "" }) {
  const [cajas, setCajas] = useState(null);
  const [filas, setFilas] = useState([]);
  const [aviso, setAviso] = useState("");
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const lista = await cajasParaAsignar(supabase);
        if (!vivo) return;
        if (!lista.ok) { setAviso(lista.aviso); setCajas([]); return; }
        const mias = await accesosDe(supabase, email);
        if (!vivo) return;
        if (!mias.ok) setAviso(mias.falta ? "Falta aplicar la migración de acceso por caja (20261207_cajas_acceso.sql)." : `No se pudo leer: ${mias.aviso}`);
        setFilas(mias.filas || []);
        setCajas(lista.cajas);
      } catch (error) { if (vivo) { setAviso(String(error?.message || error)); setCajas([]); } }
    })();
    return () => { vivo = false; };
  }, [supabase, email]);

  const cambiar = async (cajaId, cambio) => {
    const r = cambioAcceso(filas, email, cajaId, cambio, por);
    if (r.error) { setAviso(r.error); return; }
    const antes = filas;
    setFilas(aplicarFilas(filas, r.filas));
    setAviso("");
    try {
      const res = await guardarAccesos(supabase, r.filas);
      if (!res.ok) { setFilas(antes); setAviso(`No se guardó: ${res.aviso}`); }
    } catch (error) { setFilas(antes); setAviso(`No se guardó: ${error?.message || error}`); }
  };

  if (cajas === null) return <p className="muted small">Cargando cajas…</p>;
  const por_id = new Map(filas.map((f) => [f.caja_id, f]));
  return (
    <section className="cajas-acceso" aria-label={`Cajas de ${email}`}>
      <h4>Cajas <span className="muted small">· {resumenAccesos(filas, cajas)}</span></h4>
      <p className="muted small">Tildá las cajas que ve, si puede cargar movimientos y cerrarlas, y con cuál arranca. Administración y Gerencia ya ven las suyas por su perfil.</p>
      {aviso && <p className="form-notice small" role="status">{aviso}</p>}
      {cajas.length === 0 ? <p className="muted small">No hay cajas activas.</p> : (
        <ul className="cajas-acceso-lista">
          {cajas.map((c) => {
            const f = por_id.get(c.id);
            const ve = Boolean(f && f.activo !== false);
            return (
              <li key={c.id}>
                <label className="cobros-inline"><input type="checkbox" checked={ve} onChange={(e) => cambiar(c.id, { ver: e.target.checked })} /> <span>{c.nombre} <span className="muted small">({c.moneda === "USD" ? "dólares" : "pesos"}{grupoNombre(c) ? ` · ${grupoNombre(c)}` : ""})</span></span></label>
                <label className="cobros-inline small"><input type="checkbox" disabled={!ve} checked={ve && Boolean(f?.puede_mover)} onChange={(e) => cambiar(c.id, { mover: e.target.checked })} /> Puede mover</label>
                <label className="cobros-inline small"><input type="radio" name={`pred-${email}`} disabled={!ve} checked={ve && Boolean(f?.predeterminada)} onChange={() => cambiar(c.id, { predeterminada: true })} /> Predeterminada</label>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
