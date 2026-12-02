// Qué código leyó la cámara (o se escribió) en una etiqueta de Mercado Libre. Lógica pura: test/etiquetas-codigo.test.mjs.

/* El QR trae {"id":"48485907441","t":"lm"}; el código de barras trae solo el número. */
export function extraerEnvio(texto) {
  const t = String(texto || '').trim();
  if (!t) return null;
  const valido = (x) => x.length >= 9 && x.length <= 14; // un envío de ML tiene ~11 dígitos; otros códigos de la etiqueta son más largos
  if (t.startsWith('{')) { try { const j = JSON.parse(t); if (j && j.id && /^\d+$/.test(String(j.id)) && valido(String(j.id))) return String(j.id); } catch (e) { /* sigue */ } }
  return (t.match(/\d+/g) || []).find(valido) || null;
}

/* 28/11: los 96 envíos reales escaneados tienen 11 dígitos. Si el sistema no conoce el número y no tiene esa forma,
   la cámara leyó otro código de la etiqueta (pasó dos veces el 27/11, con 9 y 12 dígitos): no se guarda y se avisa. */
export const pareceEnvioML = (envio) => /^\d{11}$/.test(String(envio || ''));

/* Lo que lee la cámara del buscador: el número de envío si es una etiqueta de ML; si no, el código tal cual (SKU, EAN). */
export function textoBuscado(txt) {
  const t = String(txt || '').trim();
  return extraerEnvio(t) || (t.startsWith('{') ? '' : t);
}

