// Hora en vivo y clima de lugares (Open-Meteo: gratis y sin clave). Solo lógica; la red va en el componente.
export const HOME_TZ = 'America/Argentina/Buenos_Aires';
export const DEFAULT_PLACES = [
  { name: 'Mar del Plata', latitude: -38.0055, longitude: -57.5426, timezone: HOME_TZ },
  { name: 'Villa Domínico', latitude: -34.6930, longitude: -58.3290, timezone: HOME_TZ },
];

export function timeIn(timezone = HOME_TZ, now = new Date()) {
  return new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: timezone }).format(now);
}

// Códigos WMO de Open-Meteo -> [texto, ícono]
export function describeWeather(code) {
  const c = Number(code);
  if (c === 0) return ['Despejado', '☀️'];
  if (c <= 2) return ['Algo nublado', '🌤️'];
  if (c === 3) return ['Nublado', '☁️'];
  if (c === 45 || c === 48) return ['Niebla', '🌫️'];
  if (c >= 51 && c <= 57) return ['Llovizna', '🌦️'];
  if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return ['Lluvia', '🌧️'];
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return ['Nieve', '🌨️'];
  if (c >= 95) return ['Tormenta', '⛈️'];
  return ['Variable', '🌡️'];
}

export const weatherUrl = (place) => `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code&timezone=auto`;
export const geocodeUrl = (text, count = 1) => `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(String(text).trim())}&count=${count}&language=es&format=json`;

export function parseWeather(json) {
  const cur = json?.current;
  if (!cur || typeof cur.temperature_2m !== 'number') return null;
  const [label, icon] = describeWeather(cur.weather_code);
  return { temp: Math.round(cur.temperature_2m), label, icon, timezone: json.timezone || HOME_TZ };
}

export function parseGeocode(json) {
  const hit = json?.results?.[0];
  if (!hit) return null;
  return { name: [hit.name, hit.admin1].filter(Boolean).join(', '), latitude: hit.latitude, longitude: hit.longitude, timezone: hit.timezone || HOME_TZ };
}

// Varias sugerencias para el buscador de ciudades (mientras se escribe).
export function parseGeocodeList(json) {
  return (json?.results || []).map((hit) => ({
    name: [hit.name, hit.admin1, hit.country].filter(Boolean).join(', '),
    latitude: hit.latitude,
    longitude: hit.longitude,
    timezone: hit.timezone || HOME_TZ,
  }));
}

// Píldora «Dólar BNA» (Felipe 1/12): billete vendedor del Banco Nación, el mismo que usan el cotizador y Productos.
export const DOLLAR_URL = '/api/dolar';
export function parseDollar(json) {
  const rate = Number(json?.rate);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return { rate, date: json.quotationDate || '', fetchedAt: json.fetchedAt || '' };
}
export function formatPesos(value) {
  const number = Number(value);
  const decimals = Number.isInteger(number) ? 0 : 2;
  return `$${number.toLocaleString('es-AR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

// Dólar de un día (4/12): al tocar la píldora se elige una fecha y se lee el historial guardado (BNA billete vendedor).
export const DOLLAR_FIRST_DAY = '2025-12-29';
export const dollarDayUrl = (fecha) => `${DOLLAR_URL}?fecha=${encodeURIComponent(fecha)}`;
const ddmm = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(String(iso || '')) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
/** Texto para mostrar: el dato del día, o que no hay dato (y cuál es el último anterior guardado). Nunca inventa. */
export function describeDollarDay(json, fecha) {
  if (!json || json.error) return { ok: false, title: json?.error || 'No se pudo consultar.', note: '' };
  const day = ddmm(json.fecha || fecha);
  const rate = Number(json.rate);
  if (json.found && Number.isFinite(rate) && rate > 0) return { ok: true, title: formatPesos(rate), note: `Dólar BNA billete vendedor del ${day}.` };
  const prev = json.previous && Number(json.previous.rate) > 0 ? `El último anterior guardado es del ${ddmm(json.previous.fecha)}: ${formatPesos(json.previous.rate)}.` : '';
  return { ok: false, title: `No tenemos el dólar del ${day}.`, note: prev || 'No hay ningún dato guardado cerca de esa fecha (fines de semana y feriados no cotiza).' };
}
