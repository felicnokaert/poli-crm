// 02/12 (Felipe: «Cargá tus clientes, Tareas, Metas… si es Expedición no lo tienen»): los primeros pasos de la
// bienvenida salen de los módulos que la persona ve. Se eligen hasta 3, en este orden (lo de vender primero si lo tiene).
export const WELCOME_STEPS = [
  { module: 'clients', title: 'Cargá tus clientes', text: 'Sumá las empresas con las que trabajás.', action: 'Ir a Clientes', go: 'clients' },
  { module: 'tasks', title: 'Anotá tu próximo paso', text: 'Cargá una tarea con fecha: un llamado, un presupuesto o una visita.', action: 'Ir a Tareas', go: 'tasks' },
  { module: 'sales', title: 'Poné tus metas', text: 'Definí cuántos contactos y propuestas querés lograr por semana.', action: 'Ir a Perfil', go: 'profile' },
  { module: 'etiquetas', title: 'Escaneá las etiquetas', text: 'En Etiquetas → Escanear, con la cámara o la pistola. En Pendientes ves lo que falta de cada corte.', action: 'Ir a Etiquetas', go: 'etiquetas' },
  { module: 'entregas', title: 'Mirá qué sale hoy', text: 'En Entregas están los pedidos para despachar, las guías y los remitos firmados.', action: 'Ir a Entregas', go: 'entregas' },
  { module: 'conteo', title: 'Cargá el conteo', text: 'Cuando te toca contar, cargalo en Conteo: queda guardado con tu nombre.', action: 'Ir a Conteo', go: 'conteo' },
  { module: 'dosificado', title: 'Dosificá los kits', text: 'En Dosificado elegís el kit y la cantidad; la planilla queda registrada.', action: 'Ir a Dosificado', go: 'dosificado' },
];

export function welcomeSteps(allows = () => true, max = 3) {
  return WELCOME_STEPS.filter((step) => allows(step.module)).slice(0, max);
}

// Lo que dice arriba: quien vende tiene «su espacio personal»; en el depósito lo que se carga es del equipo.
export function welcomeIntro(allows = () => true) {
  return allows('sales') || allows('clients')
    ? 'Este es tu espacio personal: lo que cargues acá lo ves solo vos.'
    : 'Esta es tu app del depósito: lo que cargues queda con tu nombre para todo el equipo.';
}
