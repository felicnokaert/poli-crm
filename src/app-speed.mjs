// 12/12: resumen del medidor de velocidad (tabla app_velocidad) para Equipo y cuentas → «Uso de la app».
// Por pantalla: promedio, la peor vez, % de veces que pasó de 2 s y qué pedido a la base fue el más lento.
export const META_MS = 2000;

export function resumenVelocidad(rows = [], modulos = [], { nombres = {} } = {}) {
  const label = Object.fromEntries(modulos.map((m) => [m.id, m.label]));
  label.guardado = "Guardar cambios";
  label.arranque = "Abrir la app";
  const por = new Map();
  const personas = new Map();
  for (const r of rows || []) {
    const id = String(r.pantalla || "");
    if (!id) continue;
    const p = por.get(id) || { id, label: label[id] || id, veces: 0, suma: 0, max: 0, lentas: 0, pedido: "", maxDe: "" };
    const veces = Number(r.veces) || 0;
    p.veces += veces;
    p.suma += Number(r.suma_ms) || 0;
    p.lentas += Number(r.lentas) || 0;
    if ((Number(r.max_ms) || 0) > p.max) {
      p.max = Number(r.max_ms) || 0;
      p.pedido = r.pedido_lento || p.pedido;
      p.maxDe = nombres[String(r.email || "").toLowerCase()] || String(r.email || "").split("@")[0];
    }
    por.set(id, p);
    const email = String(r.email || "").toLowerCase();
    const q = personas.get(email) || { email, nombre: nombres[email] || email.split("@")[0], veces: 0, lentas: 0 };
    q.veces += veces;
    q.lentas += Number(r.lentas) || 0;
    personas.set(email, q);
  }
  const pantallas = [...por.values()].map((p) => ({
    ...p,
    promedio: p.veces ? Math.round(p.suma / p.veces) : 0,
    pctLentas: p.veces ? Math.round((p.lentas / p.veces) * 100) : 0,
  })).sort((a, b) => b.promedio - a.promedio || b.veces - a.veces);
  const veces = pantallas.reduce((s, p) => s + p.veces, 0);
  const lentas = pantallas.reduce((s, p) => s + p.lentas, 0);
  return {
    pantallas,
    veces,
    pctRapidas: veces ? Math.round(((veces - lentas) / veces) * 100) : null,
    lentas: pantallas.filter((p) => p.promedio > META_MS),
    personas: [...personas.values()].map((q) => ({ ...q, pctLentas: q.veces ? Math.round((q.lentas / q.veces) * 100) : 0 })).sort((a, b) => b.pctLentas - a.pctLentas),
  };
}

export const segundos = (ms) => `${(Math.max(0, Number(ms) || 0) / 1000).toFixed(1).replace(".", ",")} s`;
