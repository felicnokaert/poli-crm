// Sonido y vibración de los avisos (5/12, Felipe: «que cada uno elija el tono: el comercial cuando llega una pregunta
// nueva de Mercado Libre, Braian cuando recibe un pedido de Mostrador, expedición cuando se carga un remito»).
// Sin archivos de audio: los tonos se arman con WebAudio. Solo suenan después de que la persona tocó algo en la página
// (los navegadores no dejan sonar antes) y vibran solo en celulares que lo permiten.
// Lo que elige cada uno vive en data.notificationPrefs.sounds = { <tipo>: { tone, vibrate } } (notification-prefs.mjs).

// Tipos de aviso que pueden sonar. `match(item)` dice si un aviso de la campanita es de ese tipo.
export const SOUND_KINDS = [
  { key: 'ml-pregunta', label: 'Pregunta nueva de Mercado Libre', match: (item) => item?.sound === 'ml-pregunta' || String(item?.id || '').startsWith('ml-pregunta:') },
  { key: 'mostrador', label: 'Pedido nuevo de Mostrador', match: (item) => item?.sound === 'mostrador' || String(item?.id || '').startsWith('mostrador:') },
  { key: 'remito', label: 'Se cargó un remito en Entregas', match: (item) => item?.sound === 'remito' },
];

export const TONES = [
  ['ninguno', 'Sin sonido'],
  ['suave', 'Suave'],
  ['normal', 'Normal'],
  ['fuerte', 'Fuerte'],
];

// Cada tono: notas (frecuencia en Hz, duración en s), volumen y forma de onda. «Fuerte» repite y es más agudo.
export const TONE_SPECS = {
  suave: { gain: 0.08, wave: 'sine', notes: [[660, 0.18], [880, 0.22]] },
  normal: { gain: 0.18, wave: 'triangle', notes: [[740, 0.14], [988, 0.14], [1318, 0.2]] },
  fuerte: { gain: 0.32, wave: 'square', notes: [[880, 0.12], [1175, 0.12], [880, 0.12], [1175, 0.12], [1568, 0.24]] },
};

export const VIBRATION = { suave: [80], normal: [120, 80, 120], fuerte: [200, 100, 200, 100, 300], ninguno: [160, 80, 160] };

const TONE_KEYS = new Set(TONES.map(([key]) => key));

/** Preferencias limpias: { <tipo>: { tone, vibrate } } solo con tipos conocidos. Por defecto sin sonido ni vibración. */
export function cleanSounds(sounds = {}) {
  const out = {};
  for (const { key } of SOUND_KINDS) {
    const entry = sounds && typeof sounds === 'object' ? sounds[key] : null;
    if (!entry || typeof entry !== 'object') continue;
    const tone = TONE_KEYS.has(entry.tone) ? entry.tone : 'ninguno';
    const vibrate = entry.vibrate === true;
    if (tone !== 'ninguno' || vibrate) out[key] = { tone, vibrate };
  }
  return out;
}

export const soundFor = (sounds = {}, kind = '') => cleanSounds(sounds)[kind] || { tone: 'ninguno', vibrate: false };

const STRENGTH = { ninguno: 0, suave: 1, normal: 2, fuerte: 3 };

/**
 * Qué hay que hacer sonar entre los avisos que llegaron recién. seen = ids ya vistos (antes de esta vuelta), read = ids
 * leídos. Devuelve el más fuerte { kind, tone, vibrate, count } o null. Nunca suena por un aviso ya leído.
 */
export function pickAlert(items = [], { seen = new Set(), read = [], sounds = {} } = {}) {
  const readSet = new Set(read || []);
  const prefs = cleanSounds(sounds);
  let best = null;
  let count = 0;
  for (const item of items || []) {
    if (!item?.id || seen.has(item.id) || readSet.has(item.id)) continue;
    const kind = SOUND_KINDS.find((entry) => entry.match(item));
    if (!kind) continue;
    const pref = prefs[kind.key];
    if (!pref) continue;
    count += 1;
    if (!best || STRENGTH[pref.tone] > STRENGTH[best.tone] || (pref.vibrate && !best.vibrate && STRENGTH[pref.tone] === STRENGTH[best.tone])) best = { kind: kind.key, ...pref };
  }
  return best ? { ...best, count } : null;
}

// ── Navegador ──────────────────────────────────────────────────────────────────────────────────────────────────
let context = null;
let unlocked = false;

function audioContext() {
  if (context) return context;
  try {
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    context = Ctor ? new Ctor() : null;
  } catch { context = null; }
  return context;
}

/** Se llama con el primer toque o tecla: recién ahí el navegador deja sonar. */
export function unlockAudio() {
  unlocked = true;
  const ctx = audioContext();
  try { if (ctx && ctx.state === 'suspended') ctx.resume(); } catch { /* sin audio */ }
}

export const audioUnlocked = () => unlocked;

/** Escucha el primer gesto de la persona (una sola vez) para destrabar el audio. Devuelve la función para soltarlo. */
export function listenForUnlock(target = globalThis.window) {
  if (!target?.addEventListener) return () => {};
  const events = ['pointerdown', 'keydown', 'touchstart'];
  const handler = () => { unlockAudio(); events.forEach((name) => target.removeEventListener(name, handler, true)); };
  events.forEach((name) => target.addEventListener(name, handler, true));
  return () => events.forEach((name) => target.removeEventListener(name, handler, true));
}

/** Toca el tono (si el audio ya se destrabó). Devuelve true si sonó. */
export function playTone(tone = 'normal', { force = false } = {}) {
  const spec = TONE_SPECS[tone];
  if (!spec || (!unlocked && !force)) return false;
  const ctx = audioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') ctx.resume();
    let at = ctx.currentTime + 0.02;
    for (const [frequency, duration] of spec.notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = spec.wave;
      osc.frequency.setValueAtTime(frequency, at);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(spec.gain, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + duration + 0.02);
      at += duration + 0.03;
    }
    return true;
  } catch { return false; }
}

/** Vibra en celulares que lo permiten (navigator.vibrate). Devuelve true si se pidió. */
export function vibrate(tone = 'normal') {
  try {
    const nav = globalThis.navigator;
    if (!nav || typeof nav.vibrate !== 'function') return false;
    return nav.vibrate(VIBRATION[tone] || VIBRATION.normal) !== false;
  } catch { return false; }
}

export const canVibrate = () => typeof globalThis.navigator?.vibrate === 'function';

/** Suena y/o vibra según la preferencia. */
export function ring(pref = {}, options = {}) {
  const played = pref.tone && pref.tone !== 'ninguno' ? playTone(pref.tone, options) : false;
  const shook = pref.vibrate ? vibrate(pref.tone) : false;
  return played || shook;
}
