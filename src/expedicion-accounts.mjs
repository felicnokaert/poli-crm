// 7/12 (Felipe): Expedición tiene DOS cuentas compartidas: expedicion@ (Villa Domínico, la usan 5: pregunta «¿quién sos?»)
// y la cuenta propia de Braian (Mar del Plata: arranca como Braian en Mar del Plata, se puede cambiar). Las dos tienen los mismos
// recortes (nunca ven datos de ventas, saldos ni costos). La base usa la misma lista (public.is_expedicion_email).
// 7/12 (Felipe): expedicion2@ se desactivó; Mar del Plata usa la cuenta propia de Braian, con lo mismo que tenía expedicion2@.
export const EXPEDICION_EMAILS = ['expedicion@grupopoliplast.com.ar', 'braian@grupopoliplast.com.ar'];
export const isExpedicionEmail = (email) => EXPEDICION_EMAILS.includes(String(email || '').trim().toLowerCase());

// Quién arranca en cada cuenta compartida. Sin entrada, la pantalla pregunta «¿quién sos?».
export const EXPEDICION_DEFAULT_WHO = {
  'braian@grupopoliplast.com.ar': { who: 'Braian', deposit: 'Mar del Plata' },
};
export const defaultExpeditionWho = (email) => EXPEDICION_DEFAULT_WHO[String(email || '').trim().toLowerCase()] || null;

// Fichar (Depósito → Fichar, la pantalla del fichero de Villa Domínico): de fábrica solo la cuenta de Villa Domínico;
// Mar del Plata tiene su propio fichero en el depósito. A otra cuenta se le tilda en «Qué ve».
export const FICHAR_EMAILS = ['expedicion@grupopoliplast.com.ar'];
