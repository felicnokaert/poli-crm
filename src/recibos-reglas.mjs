// Entrenamiento del lector de comprobantes de pago (5/12, Felipe: «dale con el entrenamiento en lo que es recibos, que lo
// necesitamos»). Lógica pura (servidor y pantalla): los TEMAS que estudian los expertos (e-cheq, cheque físico,
// transferencias de cada banco, órdenes de pago con retenciones, depósitos, lo que NO es un pago, formatos), cómo se
// eligen las REGLAS que van en cada lectura (pocas y cortas: solo las generales y las que coinciden con lo que se sabe del
// archivo) y cómo se resume la prueba contra los pagos ya confirmados.
// Las reglas viven en crm_system_status key 'recibos-reglas' (detail.rules); las escribe SOLO el servidor
// (lib/ai-recibos.mjs) después de que un segundo experto las aprueba. El lector (lib/recibos-lector.mjs) las suma al pedido.

export const RECIBOS_RULES_KEY = 'recibos-reglas';

const t = (id, name, brief, { general = false, docs = [], tipos = [], bancos = [], hints = [] } = {}) => ({ id, name, brief, general, docs, tipos, bancos, hints });

// Temas que estudian los expertos. `general`: van en todas las lecturas. `hints`: palabras del nombre del archivo que los
// activan. `bancos`: claves de BANKS.
export const RECIBOS_TOPICS = [
  t('importes-fechas', 'Importes, fechas y formatos', 'importes argentinos (punto de miles y coma decimal, centavos, «$», «ARS», «U$S»), fechas día/mes/año y años de 2 cifras, CUIT (11 dígitos, con o sin guiones) y CBU (22 dígitos) y alias; qué hacer si se lee a medias', { general: true }),
  t('no-pagos', 'Lo que NO es un pago', 'cómo reconocer una COT (venta sin factura, NO es un pago), facturas, notas de crédito y débito, presupuestos, órdenes de compra, recibos ya emitidos por una empresa del grupo y resúmenes de cuenta corriente', { general: true }),
  t('transferencia', 'Transferencias en general', 'quién ordena y quién recibe en un comprobante de transferencia, número de operación o de comprobante (cuál usar como referencia), concepto, fecha de la operación contra fecha de acreditación, transferencias programadas o pendientes', { tipos: ['transferencia'], hints: ['transf', 'comprobante', 'captura', 'screenshot'] }),
  t('echeq', 'E-cheq', 'capturas de «Detalle de cheque electrónico» y e-cheq: fecha de emisión (es la fecha del comprobante) contra fecha de pago diferida, ID del e-cheq como referencia, endosos (quién endosa y quién libró), varios e-cheq en un PDF', { tipos: ['echeq'], hints: ['echeq', 'e-cheq', 'cheque electr'] }),
  t('cheque-fisico', 'Cheque físico (foto)', 'fotos de cheques en papel: número, banco, librador y CUIT del librador, fecha de pago, importe en números contra importe en letras, cheques cruzados, varios cheques en una foto; el recibo es del día en que se recibe', { tipos: ['cheque'], hints: ['cheque', 'whatsapp image', 'img_', 'foto'] }),
  t('deposito', 'Depósitos y boletas', 'boletas de depósito en efectivo o en cheque (total depositado y cada cheque), depósitos por ATM o terminal de autoservicio, varias boletas en una misma foto', { tipos: ['deposito'], hints: ['deposito', 'boleta'] }),
  t('orden-pago', 'Órdenes de pago con retenciones', 'órdenes de pago de clientes: facturas que cancela, importe bruto contra neto pagado, retenciones (IIBB ARBA y AGIP, Ganancias, IVA, SUSS) donde bruto = neto + retenciones; la orden y la transferencia que la paga son UN solo cobro', { docs: ['orden_pago'], hints: ['orden de pago', 'orden_de_pago', 'op ', 'op-', 'op_', 'retenc'] }),
  t('certificado', 'Certificados de retención', 'certificados de retención y percepción: número de certificado, impuesto, jurisdicción, base imponible, alícuota e importe; un certificado no es un pago de dinero', { docs: ['certificado_retencion'], hints: ['certificado', 'retencion', 'retención', 'sicore', 'arba', 'agip'] }),
  t('varios-pagos', 'Varios pagos en un archivo', 'cuando un archivo trae varias transferencias o boletas independientes: cómo separarlas, no sumarlas y cuál va primero', { hints: ['varios', 'lote', 'pagos'] }),
  t('banco-galicia', 'Banco Galicia', 'cómo son los comprobantes de transferencia y de e-cheq de Galicia (Office Banking y app): dónde está el importe, la fecha, el número de operación, el CUIT del ordenante y el destinatario', { bancos: ['galicia'] }),
  t('banco-santander', 'Banco Santander', 'cómo son los comprobantes de transferencia de Santander (Online Banking empresas y app): importe, fecha, número de comprobante, cuenta y CUIT de origen y destino', { bancos: ['santander'] }),
  t('banco-bbva', 'BBVA', 'cómo son los comprobantes de transferencia de BBVA (net cash y app): importe, fecha, número de referencia, ordenante y beneficiario', { bancos: ['bbva'] }),
  t('banco-macro', 'Banco Macro', 'cómo son los comprobantes de transferencia de Macro (Banca Internet Empresas y app): importe, fecha, número de transacción, CUIT y CBU', { bancos: ['macro'] }),
  t('banco-nacion', 'Banco Nación', 'cómo son los comprobantes de transferencia de Banco Nación (BNA+ y Nación Empresa 24): importe, fecha, número de operación, ordenante y destinatario', { bancos: ['nacion'] }),
  t('banco-provincia', 'Banco Provincia', 'cómo son los comprobantes de transferencia de Banco Provincia (BIP y Cuenta DNI): importe, fecha, número de operación, ordenante y destinatario', { bancos: ['provincia'] }),
  t('mercado-pago', 'Mercado Pago', 'comprobantes de Mercado Pago: transferencia a CVU o CBU, número de operación, quién paga y quién recibe, «dinero disponible» contra transferencia, pagos con QR', { bancos: ['mercadopago'] }),
  t('billeteras', 'Brubank, Ualá y otras billeteras', 'comprobantes de Brubank, Ualá, Naranja X, Personal Pay y bancos digitales: importe, fecha, número de operación o coelsa ID, CVU y CBU', { bancos: ['brubank', 'uala', 'naranja'] }),
  t('otros-bancos', 'ICBC, Credicoop, Patagonia, Supervielle, Ciudad y otros', 'comprobantes de transferencia de ICBC, Credicoop, Patagonia, Supervielle, Ciudad, HSBC y otros bancos: importe, fecha, número de operación, ordenante y destinatario', { bancos: ['icbc', 'credicoop', 'patagonia', 'supervielle', 'ciudad', 'hsbc'] }),
];
export const RECIBOS_TOPIC_BY_ID = Object.fromEntries(RECIBOS_TOPICS.map((topic) => [topic.id, topic]));
// Tema dinámico: reglas sacadas de los errores medidos al probar el lector contra los pagos confirmados.
export const ERRORS_TOPIC = t('errores-medidos', 'Errores medidos en la prueba', 'errores reales del lector contra lo que confirmó administración', { general: true });

export const BANKS = {
  galicia: /galicia/i, santander: /santander/i, bbva: /bbva|franc[eé]s/i, macro: /macro/i, nacion: /naci[oó]n|\bbna\b/i,
  provincia: /provincia|\bbapro\b|cuenta dni/i, mercadopago: /mercado ?pago|\bmp\b/i, brubank: /brubank/i, uala: /ual[aá]/i,
  naranja: /naranja/i, icbc: /icbc/i, credicoop: /credicoop/i, patagonia: /patagonia/i, supervielle: /supervielle/i, ciudad: /ciudad/i, hsbc: /hsbc/i,
};
export const bankOf = (text = '') => Object.entries(BANKS).find(([, pattern]) => pattern.test(String(text || '')))?.[0] || '';

const norm = (text = '') => String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Elige las reglas para UNA lectura: las generales siempre y, del resto, las del tema que coincide con lo que se sabe
 * antes de leer (nombre del archivo, tipo de archivo y, al volver a leer, lo leído antes). Pocas y cortas.
 * rules: [{ id, topic, text }]. hint: { documento, tipo, banco }.
 */
export function rulesForPrompt(rules = [], { nombre = '', mime = '', hint = {}, max = 14, maxChars = 2200 } = {}) {
  if (!rules.length) return [];
  const name = norm(nombre);
  const bank = hint.banco ? bankOf(hint.banco) : bankOf(nombre);
  const topicOf = (rule) => (rule.topic === ERRORS_TOPIC.id ? ERRORS_TOPIC : RECIBOS_TOPIC_BY_ID[rule.topic]);
  const score = (topic) => {
    if (!topic) return -1;
    if (topic.general) return 3;
    let points = 0;
    if (hint.documento && topic.docs.includes(hint.documento)) points += 4;
    if (hint.tipo && topic.tipos.includes(hint.tipo)) points += 4;
    if (bank && topic.bancos.includes(bank)) points += 4;
    if (topic.hints.some((word) => name.includes(norm(word)))) points += 2;
    // Fotos: lo más común es un cheque o una captura de transferencia.
    if (/^image\//.test(mime) && ['cheque-fisico', 'transferencia'].includes(topic.id) && !hint.tipo) points += 1;
    return points;
  };
  const ranked = rules.map((rule, index) => ({ rule, index, points: score(topicOf(rule)) }))
    .filter((row) => row.points > 0)
    .sort((a, b) => b.points - a.points || a.index - b.index);
  const out = [];
  let chars = 0;
  for (const { rule } of ranked) {
    if (out.length >= max) break;
    const text = String(rule.text || '').trim();
    if (!text || chars + text.length > maxChars) continue;
    out.push(rule);
    chars += text.length;
  }
  return out;
}

export function formatRules(rules = []) {
  if (!rules.length) return '';
  const name = (rule) => (rule.topic === ERRORS_TOPIC.id ? ERRORS_TOPIC.name : RECIBOS_TOPIC_BY_ID[rule.topic]?.name || rule.topic);
  return ['Reglas de lectura aprendidas (las escribió un experto y las aprobó un segundo experto; si alguna no coincide con lo que ves en el archivo, manda el archivo):', ...rules.map((rule) => `- [${name(rule)}] ${rule.text}`)].join('\n');
}

export const EVAL_FIELDS = [
  ['importe', 'Importe'], ['fecha', 'Fecha'], ['tipo', 'Forma de pago'], ['moneda', 'Moneda'], ['referencia', 'Nº de operación'], ['cuit', 'CUIT del cliente'],
];
export const EVAL_FIELD_NAME = Object.fromEntries(EVAL_FIELDS);

/** Acierto por campo: [{ campo, nombre, total, ok, pct }] (solo los campos que se pudieron comparar). */
export function accuracyByField(results = []) {
  return EVAL_FIELDS.map(([campo, nombre]) => {
    const rows = results.flatMap((row) => (row.fields || []).filter((field) => field.campo === campo));
    const ok = rows.filter((field) => field.ok).length;
    return { campo, nombre, total: rows.length, ok, pct: rows.length ? Math.round((ok / rows.length) * 100) : null };
  }).filter((row) => row.total);
}

/** Pagos leídos sin ningún error en los campos de lectura (importe, fecha, forma, moneda, número). */
export function perfectShare(results = []) {
  const read = results.filter((row) => (row.fields || []).length);
  if (!read.length) return null;
  const clean = read.filter((row) => row.fields.filter((field) => field.campo !== 'cuit').every((field) => field.ok)).length;
  return Math.round((clean / read.length) * 100);
}
