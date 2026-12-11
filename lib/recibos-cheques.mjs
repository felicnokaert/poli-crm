// Cheques físicos en foto (11/12, Felipe: «mejorar la lectura de comprobantes, sobre todo cheques físicos»). Caso real:
// una foto con 6 cheques sobre una mesa (Nación, Galicia, Credicoop x2, Nación, Macro) salió como UN pago «Sin importe»,
// «Pagador sin leer», «falta la fecha de cobro» y «Lectura dudosa»: solo se leyeron los números.
// Lógica pura (sin red): qué pedirle a la IA en la segunda pasada (un cheque por vez), cómo juntar lo leído y cómo
// controlar cada cheque (importe en números contra letras, fecha de pago ≥ emisión, CUIT con dígito verificador). Un
// cheque que falla queda marcado SOLO a él (dudas[]); el resto del pago no se vuelve «dudoso» por eso.

const sinAcentos = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const digitos = (v) => String(v ?? '').replace(/\D/g, '');

const PALABRAS = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25,
  veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60,
  setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300,
  trescientas: 300, cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600,
  seiscientas: 600, setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900,
};

function palabrasAEntero(palabras) {
  let total = 0;
  let actual = 0;
  let vistos = 0;
  for (const p of palabras) {
    if (p in PALABRAS) { actual += PALABRAS[p]; vistos += 1; } else if (p === 'mil') { actual = (actual || 1) * 1000; vistos += 1; } else if (/^millon(es)?$/.test(p)) { total += (actual || 1) * 1e6; actual = 0; vistos += 1; } else if (/^\d+$/.test(p) && !vistos) { actual += Number(p); vistos += 1; }
  }
  return vistos ? total + actual : null;
}

/**
 * Importe escrito en letras → número. «Un millón cuatrocientos mil» → 1400000; «setecientos ochenta y siete mil sesenta
 * con 92/100» → 787060.92; «dos millones novecientos veintitrés mil trescientos sesenta» → 2923360. null si no se entiende.
 */
export function letrasANumero(texto) {
  const t = sinAcentos(texto).replace(/\b(la cantidad de|pesos?|son|m\/n|mn|solamente|ctvs?|centavos?)\b/g, ' ').replace(/[^a-z0-9/ ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const [entera, decimal = ''] = t.split(/\bcon\b/);
  const entero = palabrasAEntero(entera.split(' ').filter(Boolean));
  if (entero == null) return null;
  let centavos = 0;
  const fraccion = decimal.match(/(\d{1,2})\s*\/\s*100/);
  if (fraccion) centavos = Number(fraccion[1]);
  else if (decimal.trim()) centavos = palabrasAEntero(decimal.trim().split(' ').filter(Boolean)) ?? 0;
  if (centavos > 99) centavos = 0;
  return Math.round((entero + centavos / 100) * 100) / 100;
}

/** CUIT/CUIL válido: 11 dígitos, prefijo conocido y dígito verificador (módulo 11). */
export function cuitValido(cuit) {
  const d = digitos(cuit);
  if (d.length !== 11 || !['20', '23', '24', '25', '26', '27', '30', '33', '34'].includes(d.slice(0, 2))) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((acc, p, i) => acc + p * Number(d[i]), 0);
  const resto = 11 - (suma % 11);
  const verificador = resto === 11 ? 0 : resto === 10 ? 9 : resto;
  return verificador === Number(d[10]);
}

const diasEntre = (a, b) => (Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000;
const pesos = (n) => Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const esChequeFisico = (c) => c && c.es_electronico !== true;
export const nombreCheque = (c) => [`Nº ${c.nro || 's/n'}`, c.banco ? `(${c.banco})` : ''].filter(Boolean).join(' ');

/**
 * Controles de UN cheque físico. Devuelve { cheque, dudas }: el cheque puede volver con el importe completado desde las
 * letras (si la casilla $ no se leyó). Las dudas son frases cortas para la tarjeta de «Por revisar».
 */
export function controlarCheque(original, { hoy = '' } = {}) {
  const c = { ...original };
  const dudas = [];
  const letras = c.importe_letras ? letrasANumero(c.importe_letras) : null;
  if (c.importe == null && letras != null) {
    c.importe = letras;
    dudas.push('importe tomado de las letras (la casilla $ no se leyó)');
  } else if (c.importe != null && letras != null && Math.abs(c.importe - letras) > 1) {
    dudas.push(`en números dice $ ${pesos(c.importe)} y en letras $ ${pesos(letras)}`);
  }
  if (c.importe == null) dudas.push('sin importe');
  else if (!(c.importe > 0)) dudas.push('importe en cero');
  if (!c.nro) dudas.push('sin número');
  if (!c.fecha_pago) dudas.push('sin fecha de pago');
  if (c.fecha_emision && c.fecha_pago && DATE.test(c.fecha_emision) && DATE.test(c.fecha_pago)) {
    const dias = diasEntre(c.fecha_emision, c.fecha_pago);
    if (dias < 0) dudas.push('la fecha de pago es anterior a la de emisión');
    else if (dias > 366) dudas.push('la fecha de pago es más de un año después de la emisión');
  }
  if (hoy && c.fecha_emision && DATE.test(c.fecha_emision) && diasEntre(hoy, c.fecha_emision) > 1) dudas.push('la fecha de emisión quedó en el futuro');
  if (c.librador_cuit && !cuitValido(c.librador_cuit)) dudas.push(`el CUIT del librador (${c.librador_cuit}) no da el dígito verificador`);
  return { cheque: c, dudas };
}

/** Cheques físicos que conviene volver a leer de a uno: les falta importe, fecha de pago o librador, o no cierran. */
export function chequesParaReleer(d = {}, { hoy = '' } = {}) {
  if (d.documento && !['comprobante_pago', 'listado_cheques'].includes(d.documento)) return [];
  if (d.tipo && !['cheque', 'deposito'].includes(d.tipo)) return [];
  return (d.cheques || []).map((c, indice) => ({ c, indice })).filter(({ c }) => {
    if (!esChequeFisico(c)) return false;
    const { dudas } = controlarCheque(c, { hoy });
    return dudas.length > 0 || !c.librador_nombre || !c.fecha_emision || !c.banco;
  });
}

/** Junta la lectura de la segunda pasada (un cheque) con la primera: completa lo vacío y, si se contradicen, gana la que cierra con sus letras. */
export function unirCheque(primero = {}, segundo = {}) {
  const out = { ...primero };
  for (const campo of ['nro', 'banco', 'fecha_emision', 'fecha_pago', 'librador_nombre', 'librador_cuit', 'importe_letras', 'ubicacion']) {
    if (segundo[campo] != null && segundo[campo] !== '' && (out[campo] == null || out[campo] === '')) out[campo] = segundo[campo];
  }
  const cierra = (x) => x.importe != null && x.importe_letras && letrasANumero(x.importe_letras) != null && Math.abs(letrasANumero(x.importe_letras) - x.importe) <= 1;
  if (segundo.importe != null) {
    if (out.importe == null || (!cierra(out) && cierra(segundo))) { out.importe = segundo.importe; if (segundo.importe_letras) out.importe_letras = segundo.importe_letras; }
  }
  // La fecha de pago de un CPD suele estar a mano: si la primera lectura la dio anterior a la emisión y la segunda no, gana la segunda.
  if (segundo.fecha_pago && out.fecha_pago && out.fecha_emision && segundo.fecha_pago !== out.fecha_pago && diasEntre(out.fecha_emision, out.fecha_pago) < 0 && diasEntre(out.fecha_emision, segundo.fecha_pago) >= 0) out.fecha_pago = segundo.fecha_pago;
  if (segundo.librador_cuit && out.librador_cuit && !cuitValido(out.librador_cuit) && cuitValido(segundo.librador_cuit)) out.librador_cuit = segundo.librador_cuit;
  if (segundo.notas && !out.notas) out.notas = segundo.notas;
  return out;
}

/**
 * Revisa todos los cheques físicos de una lectura: controla cada uno, marca sus dudas, y si la foto es de cheques
 * (no una boleta de depósito) pone el importe del pago = la suma. La confianza deja de ser «dudosa» cuando todos los
 * cheques cierran (antes un solo número ilegible volvía dudoso todo el pago). Devuelve la lectura nueva.
 */
export function revisarCheques(d = {}, { hoy = '' } = {}) {
  const fisicos = (d.cheques || []).filter(esChequeFisico);
  if (!fisicos.length || (d.documento && d.documento !== 'comprobante_pago')) return d;
  const cheques = (d.cheques || []).map((c) => {
    if (!esChequeFisico(c)) return c;
    const { cheque, dudas } = controlarCheque(c, { hoy });
    return { ...cheque, dudas };
  });
  const out = { ...d, cheques };
  const esFotoDeCheques = (d.tipo ?? 'cheque') === 'cheque';
  const conImporte = cheques.filter((c) => c.importe != null && c.importe > 0);
  const suma = Math.round(conImporte.reduce((acc, c) => acc + c.importe, 0) * 100) / 100;
  if (esFotoDeCheques && conImporte.length) {
    if (!out.tipo) out.tipo = 'cheque';
    if (conImporte.length === cheques.length && (out.importe == null || Math.abs(out.importe - suma) > 1)) out.importe = suma;
    else if (out.importe == null) out.importe = suma; // parcial: la suma de los que se leyeron (el aviso dice cuáles faltan)
    if (!out.fecha_operacion) out.fecha_operacion = cheques.map((c) => c.fecha_emision).filter(Boolean).sort().pop() || null;
    if (cheques.length === 1 && !out.referencia && cheques[0].nro) out.referencia = cheques[0].nro;
    if (!out.banco_emisor && new Set(cheques.map((c) => c.banco).filter(Boolean)).size === 1) out.banco_emisor = cheques[0].banco;
    const libradores = new Set(cheques.map((c) => sinAcentos(c.librador_nombre)).filter(Boolean));
    if (libradores.size === 1 && !out.librador_nombre) { out.librador_nombre = cheques[0].librador_nombre; out.librador_cuit = out.librador_cuit || cheques[0].librador_cuit || null; }
  }
  const conDudas = cheques.filter((c) => c.dudas?.length);
  out._cheques_revisados = { total: cheques.length, con_dudas: conDudas.length, suma };
  if (esFotoDeCheques) out.confianza = conDudas.length ? Math.min(out.confianza ?? 0.5, 0.5) : Math.max(out.confianza ?? 0, 0.85);
  return out;
}

/** Avisos para la tarjeta: uno por cheque con dudas (no un «dudoso» para todo el pago). Máximo 6. */
export function avisosDeCheques(d = {}) {
  const malos = (d.cheques || []).filter((c) => c.dudas?.length);
  const avisos = malos.slice(0, 6).map((c) => `Revisá el cheque ${nombreCheque(c)}: ${c.dudas.join('; ')}.`);
  if (malos.length > 6) avisos.push(`Y ${malos.length - 6} cheques más con dudas.`);
  return avisos;
}

export const CHEQUE_PROMPT = [
  'Leés UN cheque físico argentino dentro de una foto (puede haber varios cheques en la mesa y la foto puede estar girada 90° o 180°: girá mentalmente el cheque y leelo derecho).',
  'Leé SOLO el cheque que se te indica y devolvé SOLO un objeto JSON, sin texto alrededor:',
  '{"nro":null,"banco":null,"importe":null,"importe_letras":null,"fecha_emision":"AAAA-MM-DD|null","fecha_pago":"AAAA-MM-DD|null","es_pago_diferido":null,"librador_nombre":null,"librador_cuit":null,"confianza":0.0,"notas":null}',
  'Dónde está cada dato en un cheque argentino: banco = logo arriba a la izquierda (Nación, Galicia, Credicoop, Macro, Santander, BBVA, Provincia…). nro = casilla «Nº» arriba a la derecha (serie + 8 dígitos; poné los 8 dígitos con sus ceros, ej. 00036361), repetido abajo en la banda numérica.',
  'importe = la casilla «$» a la derecha, en números (1.400.000,00 o «1.400.000.-» → 1400000; 787.060,92 → 787060.92). importe_letras = el texto escrito después de «La cantidad de pesos» (copialo tal cual, sin pasarlo a número). Si la casilla $ no se ve, igual copiá las letras.',
  'Fechas: arriba está el lugar y la fecha de EMISIÓN («Córdoba, 20 de agosto de 2026»). En un «Cheque de pago diferido» (CPD) la fecha de PAGO es la línea «El … de … de …» debajo (suele estar escrita a mano). En un cheque común (no CPD) la fecha de pago es la misma que la de emisión. Meses en letras: enero=01 … diciembre=12. Año de 2 cifras: 20AA.',
  'librador = la razón social o persona y su CUIT/CUIL IMPRESOS en el cuerpo del cheque (debajo de «Páguese a» o abajo a la izquierda, junto al domicilio); no es la firma ni el «Páguese a» (ese es el beneficiario). CUIT con 11 dígitos, solo números.',
  'Nunca inventes: lo que no se lee va null. confianza 0 a 1 sobre importe y fechas. notas: tachaduras, enmiendas, dudas.',
].join('\n');

/** Texto del pedido de la segunda pasada para el cheque `c` (de `total` en la foto). */
export function pedidoCheque(c = {}, total = 1) {
  const pistas = [c.nro ? `número ${c.nro}` : null, c.banco ? `banco ${c.banco}` : null, c.ubicacion ? `ubicación en la foto: ${c.ubicacion}` : null].filter(Boolean).join(', ');
  return `En la foto hay ${total} cheque${total === 1 ? '' : 's'}. Leé SOLO el cheque con ${pistas || 'los datos que se vean mejor'} y devolvé el JSON.`;
}
