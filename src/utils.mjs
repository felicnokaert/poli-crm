export function formatDate(value) {
  if (!value) return 'Sin fecha';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  if (Number.isNaN(date.getTime())) return 'Fecha inválida';
  return new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: 'short' }).format(date);
}

// Fecha en formato argentino completo (dd/mm/aaaa). Lo que no parece fecha vuelve tal cual (4/12, QA por rol: «2026-07-17» a la vista).
export function formatDateAr(value) {
  const text = String(value || '').trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : text;
}

// «Las preguntas … necesitan» / «Facturación necesita»: el verbo concuerda con el sujeto (4/12, QA por rol).
export function needsVerb(what = "", plural = null) {
  const many = plural ?? /^(los|las|tus|sus|estos|estas|mis)\s/i.test(String(what).trim());
  return many ? "necesitan" : "necesita";
}
