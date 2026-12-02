// 02/12 (Brenda, opción 3): en Pedidos, el vendedor y el depósito elegidos quedan recordados POR PERSONA (cada uno en su
// equipo, con su usuario). Si elige «Todos los vendedores», queda así la próxima vez. Un link con ?mios= manda sobre lo guardado.
const claveVendedor = (yoId: string) => `entregas-filtro-vendedor:${yoId}`
const claveDeposito = (yoId: string) => `entregas-filtro-deposito:${yoId}`
const CLAVE_DEPOSITO_VIEJA = 'entregas-filtro-deposito'

function leer(clave: string): string | null {
  try { return localStorage.getItem(clave) } catch { return null }
}
function guardar(clave: string, valor: string) {
  try { localStorage.setItem(clave, valor) } catch { /* sin storage: no se recuerda */ }
}

/** Vendedor recordado: null si nunca eligió (se usa el de siempre), '' = todos, o el id. Solo vale si ese vendedor existe. */
export function vendedorRecordado(yoId: string, existe: (id: string) => boolean = () => true): string | null {
  if (!yoId) return null
  const v = leer(claveVendedor(yoId))
  if (v === null) return null
  if (v === '' || v === '*') return ''
  return existe(v) ? v : null
}
export function recordarVendedor(yoId: string, vendedorId: string) {
  if (yoId) guardar(claveVendedor(yoId), vendedorId || '*')
}

export type Dep = '' | 'vd' | 'mdp'
const sano = (v: string | null): Dep | null => (v === 'vd' || v === 'mdp' ? v : v === '' || v === '*' ? '' : null)
/** Depósito recordado por persona; si nunca eligió, lo que había en el equipo (como antes). */
export function depositoRecordado(yoId = ''): Dep {
  return (yoId ? sano(leer(claveDeposito(yoId))) : null) ?? sano(leer(CLAVE_DEPOSITO_VIEJA)) ?? ''
}
export function recordarDeposito(yoId: string, dep: Dep) {
  if (yoId) guardar(claveDeposito(yoId), dep || '*')
  guardar(CLAVE_DEPOSITO_VIEJA, dep)
}
