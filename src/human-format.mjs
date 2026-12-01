// Fechas y números para personas (1/12, revisión de UX): «2026-11-30» → «30/11», «2026-12» → «Diciembre 2026»,
// decimales con coma y «0.1 semanas» → «menos de 1 semana».
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

export function dayMonth(iso = '', withYear = false) {
  const match = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(iso || '');
  const [, year, month, day] = match;
  return withYear ? `${day}/${month}/${year}` : `${day}/${month}`;
}

export function monthLabel(period = '') {
  const match = String(period || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) return String(period || '');
  return `${MONTHS[Number(match[2]) - 1] || match[2]} ${match[1]}`;
}

export function decimal(value, digits = 1) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return number.toLocaleString('es-AR', { maximumFractionDigits: digits });
}

export function weeksLabel(weeks) {
  const number = Number(weeks);
  if (weeks === null || weeks === undefined || !Number.isFinite(number)) return '—';
  if (number < 1) return 'menos de 1 semana';
  const rounded = Math.round(number * 10) / 10;
  return `${decimal(rounded)} ${rounded === 1 ? 'semana' : 'semanas'}`;
}
