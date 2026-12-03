// Semáforo de CUIT (3/12): cómo se muestra la caché de la Central de Deudores del BCRA (tabla bcra_deudores). Puro.
export const SITUACION_LABELS = {
  1: 'Normal',
  2: 'Riesgo bajo',
  3: 'Riesgo medio',
  4: 'Riesgo alto',
  5: 'Irrecuperable',
  6: 'Irrecuperable (disp. técnica)',
};

export const cuitDigits = (value) => String(value ?? '').replace(/\D/g, '');
export const isCuit11 = (value) => cuitDigits(value).length === 11;

// Color del semáforo: verde (1 o sin deudas), amarillo (2), rojo (3+ o cheques rechazados sin pagar), gris (sin dato).
export function bcraTone(row) {
  if (!row || row.estado === 'error') return 'none';
  if ((row.cheques_sin_pagar || 0) > 0) return 'bad';
  if (row.estado === 'sin-deudas') return 'ok';
  const s = Number(row.situacion_max) || 0;
  if (s >= 3) return 'bad';
  if (s === 2) return 'warn';
  return 'ok';
}

export function bcraHeadline(row) {
  if (!row) return 'Sin consultar';
  if (row.estado === 'error') return 'No se pudo consultar';
  if (row.estado === 'sin-deudas') return 'Sin deudas informadas';
  const s = Number(row.situacion_max) || 0;
  return s ? `Situación ${s} · ${SITUACION_LABELS[s] || ''}`.trim() : 'Sin deudas informadas';
}

// La deuda viene en MILES de pesos.
export function bcraDebt(row) {
  const miles = Number(row?.deuda_total);
  if (!Number.isFinite(miles) || miles <= 0) return '';
  return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(miles * 1000);
}

export function bcraPeriod(periodo = '') {
  const text = String(periodo || '');
  return /^\d{6}$/.test(text) ? `${text.slice(4, 6)}/${text.slice(0, 4)}` : '';
}

// Chip corto para listas (Saldos): «BCRA 1», «BCRA 3 · cheques», «BCRA —».
export function bcraChip(row) {
  if (!row || row.estado === 'error') return '';
  const s = row.estado === 'sin-deudas' ? 1 : Number(row.situacion_max) || 1;
  return `BCRA ${s}${(row.cheques_sin_pagar || 0) > 0 ? ' · cheques' : ''}`;
}
