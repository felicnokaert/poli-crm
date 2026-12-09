// 9/12 (Felipe): uso de la app por persona y módulo (tabla app_uso, un renglón por persona, módulo y día).
// Lógica pura: resumen de los últimos N días y módulos que nadie abrió.

/** rows: [{ email, dia, modulo, veces }]. modulos: [{ id, label }] (los del menú). Devuelve personas y módulos sin uso. */
export function resumenUso(rows = [], modulos = [], { nombres = {}, dias = 30, hoy = new Date().toISOString().slice(0, 10) } = {}) {
  const desde = new Date(Date.parse(`${hoy}T12:00:00Z`) - (dias - 1) * 86400000).toISOString().slice(0, 10);
  const label = new Map(modulos.map((m) => [m.id, m.label]));
  const porPersona = new Map();
  const usados = new Map();
  for (const r of rows || []) {
    if (!r?.email || !r?.modulo || String(r.dia) < desde || String(r.dia) > hoy) continue;
    const email = String(r.email).toLowerCase();
    const p = porPersona.get(email) || { email, nombre: nombres[email] || email.split('@')[0], dias: new Set(), modulos: new Map(), ultima: '' };
    p.dias.add(String(r.dia));
    p.modulos.set(r.modulo, (p.modulos.get(r.modulo) || new Set()).add(String(r.dia)));
    if (String(r.dia) > p.ultima) p.ultima = String(r.dia);
    porPersona.set(email, p);
    usados.set(r.modulo, (usados.get(r.modulo) || new Set()).add(email));
  }
  const personas = [...porPersona.values()].map((p) => ({
    email: p.email, nombre: p.nombre, diasActivo: p.dias.size, ultima: p.ultima,
    modulos: [...p.modulos.entries()].map(([id, set]) => ({ id, label: label.get(id) || id, dias: set.size })).sort((a, b) => b.dias - a.dias || a.label.localeCompare(b.label, 'es')),
  })).sort((a, b) => b.diasActivo - a.diasActivo || a.nombre.localeCompare(b.nombre, 'es'));
  const sinUso = modulos.filter((m) => !usados.has(m.id)).map((m) => m.label);
  const masUsados = [...usados.entries()].map(([id, set]) => ({ id, label: label.get(id) || id, personas: set.size })).sort((a, b) => b.personas - a.personas).slice(0, 8);
  return { desde, personas, sinUso, masUsados };
}
