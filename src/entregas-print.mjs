// 5/12 (lanzamiento): quién imprime remitos dentro de Poliplast App (Entregas → Expedición hoy).
// Antes solo se imprimía desde la app de conteo de Netlify. Imprimen Expedición, Depósito y los administradores;
// los comerciales no (Felipe 25/11: «ninguno de los comerciales imprime»). Además Entregas pide que su propio rol
// (entregas_roles) pueda pasar un pedido a «impreso»: si no, el botón no aparece igual.
export const PRINT_ROLES = new Set(["expedicion", "deposito", "admin"]);

export function canPrintRemitos(access, esAdmin = false) {
  if (access && access.role) return PRINT_ROLES.has(access.role);
  return Boolean(esAdmin);
}
