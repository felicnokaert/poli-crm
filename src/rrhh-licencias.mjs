// RRHH · licencias (3/12, Felipe: «Karen tiene licencia por maternidad + vacaciones, así que tenés que sumar licencias»).
// BORRADOR A VALIDAR CON EL CONTADOR. Los días son SUGERENCIAS de la Ley de Contrato de Trabajo (LCT 20.744): se pueden
// cambiar en cada licencia. El Convenio del Plástico (CCT 797/22) puede dar más días en alguna: no lo pudimos leer
// completo, por eso cada tipo dice «revisar convenio» donde corresponde.
//
// - Especiales (LCT 158): nacimiento de hijo 2 días corridos; matrimonio 10; fallecimiento de cónyuge o conviviente,
//   hijos o padres 3; de hermano 1; examen 2 por examen, hasta 10 por año calendario. Son pagas. Si caen enteras en
//   domingo o feriado, al menos un día tiene que ser hábil (LCT 160).
// - Maternidad (LCT 177): 90 días corridos, 45 antes y 45 después del parto; puede pedir que los de antes sean 30 (no
//   menos) y los que faltan pasan al posparto. La paga ANSES como asignación (no es sueldo).
// - Enfermedad inculpable (LCT 208): paga hasta 3 meses al año (menos de 5 años de antigüedad, sin cargas de familia),
//   6 meses (5 años o más sin cargas, o menos de 5 con cargas) o 12 meses (5 años o más con cargas).
// - Accidente o enfermedad de trabajo (Ley 24.557): los primeros 10 días los paga el empleador, después la ART. Sin
//   días sugeridos (depende del alta médica).
// - Excedencia (LCT 183): después de la maternidad, sin goce, de 3 a 6 meses (la trabajadora elige).
// - Sin goce de sueldo y Otra: acordadas, sin días sugeridos.
import { addDays, contarDias, fechaCorta, habil, isoDate } from './rrhh-vacaciones.mjs';

const validIso = (value) => /^\d{4}-\d{2}-\d{2}$/.test(isoDate(value));

// unidad: 'corridos' | 'meses' | 'abierta'. conGoce: lo habitual (se puede cambiar). revisar: texto para el contador.
export const TIPOS = {
  maternidad: { label: 'Maternidad', dias: 90, unidad: 'corridos', conGoce: true, ley: 'LCT art. 177', paga: 'ANSES (asignación por maternidad)', nota: '45 días antes y 45 después del parto; puede reducir los de antes a 30 y pasar el resto al posparto.' },
  nacimiento: { label: 'Nacimiento de hijo (paternidad)', dias: 2, unidad: 'corridos', conGoce: true, ley: 'LCT art. 158 a', revisar: 'Revisar convenio: el CCT 797/22 o un acuerdo puede dar más días.' },
  matrimonio: { label: 'Matrimonio', dias: 10, unidad: 'corridos', conGoce: true, ley: 'LCT art. 158 b' },
  fallecimiento: { label: 'Fallecimiento de cónyuge, hijo o padres', dias: 3, unidad: 'corridos', conGoce: true, ley: 'LCT art. 158 c', revisar: 'Incluye conviviente (unión de hecho). Revisar convenio por otros familiares.' },
  fallecimiento_hermano: { label: 'Fallecimiento de hermano', dias: 1, unidad: 'corridos', conGoce: true, ley: 'LCT art. 158 d' },
  examen: { label: 'Examen', dias: 2, unidad: 'corridos', conGoce: true, ley: 'LCT art. 158 e', topeAnual: 10, nota: '2 días por examen, hasta 10 por año. Estudios secundarios, terciarios o universitarios reconocidos; pedir constancia.' },
  enfermedad: { label: 'Enfermedad inculpable', dias: null, unidad: 'meses', conGoce: true, ley: 'LCT art. 208', nota: 'Pagas hasta 3, 6 o 12 meses por año según antigüedad y cargas de familia. Pedir certificado médico.' },
  accidente: { label: 'Accidente o enfermedad de trabajo (ART)', dias: null, unidad: 'abierta', conGoce: true, ley: 'Ley 24.557', paga: 'Empleador los primeros 10 días, después la ART', nota: 'Hasta el alta médica de la ART. Hacer la denuncia a la ART.' },
  excedencia: { label: 'Excedencia (después de maternidad)', dias: 90, unidad: 'corridos', conGoce: false, ley: 'LCT art. 183', nota: 'Sin goce. De 3 a 6 meses, la elige la trabajadora al terminar la licencia por maternidad (con 1 año de antigüedad).' },
  sin_goce: { label: 'Sin goce de sueldo', dias: null, unidad: 'abierta', conGoce: false, ley: 'Acuerdo con la empresa', nota: 'Conviene dejarla por escrito y firmada.' },
  otra: { label: 'Otra', dias: null, unidad: 'abierta', conGoce: true, ley: '', nota: 'Escribí en la nota de qué se trata.' },
};
export const TIPO_IDS = Object.keys(TIPOS);
export const ESTADOS_LICENCIA = { pedida: 'Pedida', aprobada: 'Aprobada', rechazada: 'Rechazada', cancelada: 'Cancelada' };
const ESPECIALES = new Set(['nacimiento', 'matrimonio', 'fallecimiento', 'fallecimiento_hermano', 'examen']);

const sumarMeses = (iso, meses) => {
  const [y, m, d] = isoDate(iso).split('-').map(Number);
  const fin = new Date(Date.UTC(y, m - 1 + Number(meses), d));
  return addDays(fin.toISOString().slice(0, 10), -1);
};

// Años cumplidos entre el ingreso y una fecha (para enfermedad inculpable).
export function aniosAl(ingreso, fecha) {
  if (!validIso(ingreso) || !validIso(fecha)) return null;
  const [y1, m1, d1] = isoDate(ingreso).split('-').map(Number);
  const [y2, m2, d2] = isoDate(fecha).split('-').map(Number);
  let anios = y2 - y1;
  if (m2 < m1 || (m2 === m1 && d2 < d1)) anios -= 1;
  return Math.max(0, anios);
}

// Meses pagos por enfermedad inculpable (LCT 208).
export function mesesEnfermedad(anios, cargas = false) {
  if (anios === null || anios === undefined) return cargas ? 6 : 3;
  if (anios >= 5) return cargas ? 12 : 6;
  return cargas ? 6 : 3;
}

// Sugerencia para el formulario: desde, hasta, días, con o sin goce, la regla y avisos. Nunca frena: se puede cambiar.
// datos: { desde, ingreso, cargas, fpp (fecha probable de parto), diasPre (30 a 45), meses (excedencia 3 a 6) }.
export function sugerir(tipo, datos = {}, feriados = new Set()) {
  const t = TIPOS[tipo] || TIPOS.otra;
  const avisos = [];
  let desde = validIso(datos.desde) ? isoDate(datos.desde) : '';
  let hasta = '';
  let regla = `${t.label}${t.ley ? ` (${t.ley})` : ''}`;
  if (tipo === 'maternidad') {
    let pre = Number(datos.diasPre ?? 45);
    if (!(pre >= 30)) { if (Number.isFinite(pre)) avisos.push('Antes del parto no pueden ser menos de 30 días: se toman 30'); pre = 30; }
    if (pre > 45) { avisos.push('Antes del parto son 45 días como máximo'); pre = 45; }
    const post = 90 - pre;
    if (validIso(datos.fpp)) {
      desde = addDays(datos.fpp, -pre);
      hasta = addDays(datos.fpp, post - 1);
    } else if (desde) hasta = addDays(desde, 89);
    regla = `Maternidad: ${pre} días antes del parto y ${post} después (90 corridos, LCT art. 177)`;
    if (!validIso(datos.fpp)) avisos.push('Cargá la fecha probable de parto: la licencia se arma desde ahí');
    avisos.push('Si el parto se adelanta, los días de antes que no se usaron se suman después del parto');
  } else if (tipo === 'enfermedad') {
    const anios = aniosAl(datos.ingreso, desde || datos.desde);
    const meses = mesesEnfermedad(anios, Boolean(datos.cargas));
    regla = `Enfermedad inculpable: hasta ${meses} meses pagos en el año (${anios === null ? 'sin fecha de ingreso' : `${anios} ${anios === 1 ? 'año' : 'años'} de antigüedad`}, ${datos.cargas ? 'con' : 'sin'} cargas de familia; LCT art. 208)`;
    if (anios === null) avisos.push('Falta la fecha de ingreso: se toma el tope más bajo');
    avisos.push('El «hasta» es el tope pago, no la fecha de alta: poné la fecha del certificado');
    if (desde) hasta = sumarMeses(desde, meses);
  } else if (tipo === 'excedencia') {
    const meses = Math.min(6, Math.max(3, Number(datos.meses) || 3));
    if (desde) hasta = sumarMeses(desde, meses);
    regla = `Excedencia sin goce de ${meses} meses (LCT art. 183)`;
  } else if (t.dias && desde) {
    hasta = addDays(desde, t.dias - 1);
  }
  if (t.unidad === 'abierta') avisos.push('Sin días fijos: poné la fecha de fin cuando se sepa');
  if (t.revisar) avisos.push(t.revisar);
  // LCT 160: en las especiales al menos un día tiene que ser hábil.
  if (ESPECIALES.has(tipo) && desde && hasta && !tieneHabil(desde, hasta, feriados)) {
    avisos.push('Cae entera en domingo o feriado: al menos un día tiene que ser hábil (LCT art. 160)');
  }
  const dias = desde && hasta ? contarDias(desde, hasta, 'corridos') : null;
  return { desde, hasta, dias, conGoce: t.conGoce, regla, avisos, unidad: t.unidad };
}

const tieneHabil = (desde, hasta, feriados) => {
  for (let day = isoDate(desde); day <= isoDate(hasta); day = addDays(day, 1)) if (habil(day, feriados) && new Date(`${day}T00:00:00Z`).getUTCDay() !== 6) return true;
  return false;
};

const vive = (item) => item && (item.estado === 'aprobada' || item.estado === 'pedida');
const finDe = (item) => (validIso(item.hasta) ? isoDate(item.hasta) : '9999-12-31');

// Días (corridos) en que se pisan dos tramos.
export function diasEnComun(a, b) {
  if (!validIso(a?.desde) || !validIso(b?.desde)) return 0;
  const ini = isoDate(a.desde) > isoDate(b.desde) ? isoDate(a.desde) : isoDate(b.desde);
  const finA = validIso(a.hasta) ? isoDate(a.hasta) : '9999-12-31';
  const finB = validIso(b.hasta) ? isoDate(b.hasta) : '9999-12-31';
  const fin = finA < finB ? finA : finB;
  if (fin < ini) return 0;
  if (fin === '9999-12-31') return Infinity;
  return contarDias(ini, fin, 'corridos');
}

// Vacaciones de la misma persona que se pisan con una licencia (pedidas o aprobadas). Avisa, no frena.
export function choquesConVacaciones(licencia, vacaciones = []) {
  if (!licencia || !validIso(licencia.desde)) return [];
  return vacaciones
    .filter((v) => vive(v) && v.legajo_id === licencia.legajo_id && validIso(v.desde))
    .map((v) => ({ vacacion: v, dias: diasEnComun(licencia, { desde: v.desde, hasta: v.hasta || v.desde }) }))
    .filter((c) => c.dias > 0)
    .map((c) => ({ ...c, texto: textoChoque(licencia.tipo, c) }));
}

function textoChoque(tipo, { vacacion, dias }) {
  const tramo = `vacaciones del ${fechaCorta(vacacion.desde)} al ${fechaCorta(vacacion.hasta || vacacion.desde)}`;
  const n = Number.isFinite(dias) ? `${dias} ${dias === 1 ? 'día' : 'días'}` : 'días';
  if (tipo === 'maternidad' || tipo === 'excedencia') return `Se pisa ${n} con ${tramo}: las vacaciones se corren y se toman al terminar la licencia (no se pierden). Confirmalo con el contador.`;
  if (tipo === 'enfermedad' || tipo === 'accidente') return `Se pisa ${n} con ${tramo}: si se enferma durante las vacaciones, consultá con el contador si esos días se recuperan.`;
  return `Se pisa ${n} con ${tramo}: revisá con el contador cuál se corre.`;
}

// Todos los avisos de una licencia (vacaciones que se pisan, otras licencias y tope anual de exámenes).
export function revisarLicencia(licencia, { vacaciones = [], licencias = [] } = {}) {
  const avisos = choquesConVacaciones(licencia, vacaciones).map((c) => c.texto);
  const otras = licencias.filter((l) => vive(l) && l.id !== licencia.id && l.legajo_id === licencia.legajo_id && diasEnComun(licencia, l) > 0);
  for (const l of otras) avisos.push(`Se pisa con otra licencia (${TIPOS[l.tipo]?.label || l.tipo}, desde el ${fechaCorta(l.desde)})`);
  if (licencia.tipo === 'examen' && validIso(licencia.desde)) {
    const year = isoDate(licencia.desde).slice(0, 4);
    const usados = licencias.filter((l) => vive(l) && l.id !== licencia.id && l.legajo_id === licencia.legajo_id && l.tipo === 'examen' && isoDate(l.desde).slice(0, 4) === year)
      .reduce((sum, l) => sum + Number(l.dias || 0), 0);
    const total = usados + Number(licencia.dias || 0);
    if (total > TIPOS.examen.topeAnual) avisos.push(`Exámenes en ${year}: ${total} días, el tope es ${TIPOS.examen.topeAnual} por año (LCT art. 158 e)`);
  }
  return avisos;
}

// ¿Está de licencia hoy? Devuelve la licencia aprobada que cubre «hoy» (la que termina más tarde).
export function licenciaActual(legajoId, licencias = [], hoy = '') {
  return licencias
    .filter((l) => l.legajo_id === legajoId && l.estado === 'aprobada' && validIso(l.desde) && isoDate(l.desde) <= hoy && finDe(l) >= hoy)
    .sort((a, b) => finDe(b).localeCompare(finDe(a)))[0] || null;
}

export function textoEstadoLicencia(licencia) {
  if (!licencia) return '';
  return licencia.hasta ? `De licencia hasta ${fechaCorta(licencia.hasta).slice(0, 5)}` : 'De licencia (sin fecha de fin)';
}
