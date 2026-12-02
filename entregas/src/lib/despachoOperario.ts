// 02/12: quién despachó un pedido marcado desde una cuenta con nombre. Se sugiere el operario del dispositivo o,
// si la persona logueada es de la lista (p. ej. «Juan Pérez» → Juan), ella misma; si no, se elige a mano.
const norm = (t: string | null | undefined) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

export function operarioPorDefecto(operadores: string[], delDispositivo: string | null, nombre: string | null | undefined): string {
  const lista = operadores ?? []
  const disp = lista.find((o) => norm(o) === norm(delDispositivo))
  if (disp) return disp
  const primero = norm(nombre).split(/\s+/)[0]
  const mismos = lista.filter((o) => norm(o) === primero)
  return mismos.length === 1 ? mismos[0] : ''
}
