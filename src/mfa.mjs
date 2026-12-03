// Verificación en dos pasos (3/12, seguridad): contraseña + código de 6 números de una app como Google Authenticator.
// Es opcional por persona; para los administradores se recomienda. Quien la activa y entra solo con la contraseña
// (sesión «aal1») no tiene poderes de administrador hasta poner el código (la base y el servidor lo exigen).

// La sesión necesita el segundo paso: la persona tiene un factor verificado y todavía no lo completó.
export function mfaNeeded(aal) {
  return Boolean(aal && aal.currentLevel === 'aal1' && aal.nextLevel === 'aal2');
}

export function verifiedTotp(factors) {
  const list = Array.isArray(factors?.totp) ? factors.totp : Array.isArray(factors?.all) ? factors.all : [];
  return list.filter((factor) => factor?.status === 'verified' && (factor.factor_type || 'totp') === 'totp');
}

export function pendingTotp(factors) {
  const list = Array.isArray(factors?.all) ? factors.all : [];
  return list.filter((factor) => factor?.status !== 'verified' && factor?.factor_type === 'totp');
}

// Solo los 6 números (la gente pega «123 456» o con guiones).
export function cleanCode(text = '') {
  return String(text).replace(/\D/g, '').slice(0, 6);
}

export function mfaErrorEs(error) {
  const text = String(error?.message || '');
  if (/invalid.*code|invalid totp|code.*invalid/i.test(text) || error?.code === 'mfa_verification_failed') return 'El código no es correcto o ya venció. Mirá la app y probá con el número nuevo.';
  if (/expired/i.test(text)) return 'El código venció. Probá con el número nuevo de la app.';
  if (/aal2/i.test(text) || error?.code === 'insufficient_aal') return 'Para cambiar esto primero entrá con el código de 6 números.';
  if (/disabled|not enabled/i.test(text)) return 'La verificación en dos pasos no está activada en Supabase (Authentication → Multi-Factor). Avisale a Felipe.';
  return text || 'No se pudo completar. Probá de nuevo.';
}
