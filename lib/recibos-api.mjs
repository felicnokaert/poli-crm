// Recibos dentro de Poliplast App (28/11, Felipe: «todo tiene que ser parte de Poliplast App»): el servidor de la app
// lee la API v1 de PoliRecibos (solo lectura: resumen, cheques, cajas, pagos) con la clave RECIBOS_API_KEY (o
// RECIBOS_API_KEY_NEXT para rotarla). La clave nunca llega al navegador. Solo pueden leer administradores y quien
// tenga un rol con el módulo «recibos» (y no se lo hayan quitado).
import { scopeFor, scopeHasChild, scopeHasModule } from './assistant-scope.mjs';
import { fileFromRequest } from './purchase-reader.mjs';
import { enviarRecibo, sugerirImputacion } from './cobros-server.mjs';
import { diagnosticoContabilium } from './cobros-diagnostico.mjs';
import { cargarEnContabilium, liberarIntento } from './cobros-contabilium.mjs';
import { borrarDescartados } from './recibos-borrar.mjs';
import { diarioOp } from './recibos-diario.mjs';
import { recibosLeerDirecto, recibosReleer } from './recibos-lector.mjs';

export const RECIBOS_API = 'https://poli-recibos.vercel.app/api/v1';
const VIEWS = {
  resumen: ['desde', 'hasta'],
  cheques: ['estado'],
  cajas: [],
  pagos: ['estado', 'desde', 'hasta', 'page', 'pageSize'],
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function recibosQuery(view, params = {}) {
  const allowed = VIEWS[view];
  if (!allowed) return null;
  const query = new URLSearchParams();
  for (const key of allowed) {
    const value = params[key];
    if (value == null || value === '') continue;
    const text = String(value).slice(0, 40);
    if ((key === 'desde' || key === 'hasta') && !DATE.test(text)) continue;
    if ((key === 'page' || key === 'pageSize') && !/^\d{1,4}$/.test(text)) continue;
    if ((key === 'estado') && !/^[a-z_]{1,30}$/.test(text)) continue;
    query.set(key, text);
  }
  const qs = query.toString();
  return `${RECIBOS_API}/${view}${qs ? `?${qs}` : ''}`;
}

// 03/12: Gerencia (Resumen, Tesorería, MASTIN/SERCOB) lee los saldos de las cajas y el resumen por empresa aunque a la
// persona se le haya sacado Recibos del menú (a David se le sacó para que use solo Gerencia). Solo esas dos vistas.
// 06/12 (QA permisos): con la pestaña Resumen o Administración de Gerencia, no con el módulo solo (el Jefe de depósito
// tiene Gerencia únicamente para Reclamos y no ve cajas ni saldos).
export const GERENCIA_RECIBOS_VIEWS = new Set(['cajas', 'resumen']);
export const GERENCIA_RECIBOS_TABS = ['gerencia.resumen', 'gerencia.administracion'];
export function canReadRecibos(scope, view = '') {
  if (scopeHasModule(scope, 'recibos')) return true;
  return GERENCIA_RECIBOS_VIEWS.has(String(view)) && GERENCIA_RECIBOS_TABS.some((key) => scopeHasChild(scope, key));
}

export async function recibosAdmin(request, environment = process.env, http = fetch, { authenticate, scope = scopeFor } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const op = String(request.body?.op || '');
  const view = op ? '' : String(request.body?.view || '');
  if (!canReadRecibos(await scope(caller.email, environment, http), view)) return { status: 403, body: { error: 'Tu usuario no tiene el módulo Recibos.' } };
  if (op === 'leer') return recibosLeer(request, environment, http, { caller });
  // «Volver a leer» un comprobante ya cargado (por revisar o descartado) con la lectura de la app.
  if (op === 'releer') return recibosReleer(request, environment, http, { caller });
  // 03/12: Cobros en la app — la IA propone a qué facturas va un pago; el recibo sale por el Gmail de quien lo manda.
  if (request.body?.op === 'sugerir-imputacion') return sugerirImputacion(request, environment, http);
  // 05/12: se guardó el cierre de una caja del Mostrador → si ya está todo cerrado, sale la rendición por mail (lib/cierre-mostrador.mjs).
  if (op === 'cierre-mostrador') return (await import('./cierre-mostrador.mjs')).avisoTrasCierre(environment, http);
  if (request.body?.op === 'enviar-recibo') return enviarRecibo(request, caller, environment, http);
  // Diagnóstico: Contabilium en vivo, solo lectura, para ver si un comprobante existe y no se copió.
  // 10/12: «Cargar en Contabilium» — por ahora solo muestra lo que se mandaría (no emite nada).
  if (op === 'cargar-contabilium') return cargarEnContabilium({ ...request, caller }, environment, http);
  // 10/12: borrar definitivamente lo descartado (uno o todos).
  if (op === 'borrar-descartados') return borrarDescartados({ ...request, caller }, environment, http);
  if (op === 'diario') return diarioOp(request, environment, http);
  // 10/12: ajuste a mano del puntaje del cliente por el trato (Historial de cobranzas).
  if (op === 'puntaje-ajustes' || op === 'puntaje-ajuste') return (await import('./puntaje-clientes.mjs')).puntajeOp(request, environment, http, { caller });
  // 10/12: qué Nº de banco usa Contabilium para cada cuenta (solo lectura; lo pone una persona con «Usar este número»).
  if (op === 'bancos-cb') return (await import('./contabilium-bancos.mjs')).bancosCbOp(request, environment, http);
  if (op === 'liberar-intento') return liberarIntento({ ...request, caller }, environment, http);
  if (request.body?.op === 'diagnostico') return diagnosticoContabilium(request, environment, http);
  const url = recibosQuery(String(request.body?.view || ''), request.body?.params || {});
  if (!url) return { status: 400, body: { error: 'Vista desconocida.' } };
  const keys = [environment.RECIBOS_API_KEY, environment.RECIBOS_API_KEY_NEXT].filter(Boolean);
  if (!keys.length) return { status: 503, body: { error: 'Falta cargar la clave de Recibos (RECIBOS_API_KEY) en Vercel.', code: 'sin_clave' } };
  let last = null;
  for (const key of keys) {
    try {
      const response = await http(url, { headers: { 'X-Api-Key': key, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      const data = await response.json().catch(() => null);
      if (response.status === 401 && keys.length > 1 && key !== keys[keys.length - 1]) { last = data; continue; }
      if (!response.ok) return { status: response.status === 401 ? 502 : response.status, body: { error: data?.error?.mensaje || `Recibos respondió ${response.status}.`, code: data?.error?.codigo || 'recibos' } };
      return { status: 200, body: { ok: true, data } };
    } catch (error) {
      last = { error: { mensaje: String(error?.message || error) } };
    }
  }
  return { status: 502, body: { error: `No se pudo leer Recibos: ${last?.error?.mensaje || 'sin respuesta'}.` } };
}

// 03/12 (Felipe: «apagar el link de PoliRecibos y hacer todo desde la app»): PoliRecibos queda como MOTOR de lectura.
// La app manda el comprobante (foto o PDF) a POST /api/v1/comprobantes con la clave; el motor lo lee (OCR gratis y, si
// hace falta, IA con su tope), lo guarda en el esquema «recibos» de esta misma base y devuelve el pago. Todo lo demás
// (asignar cliente, confirmar, descartar) lo hace la pantalla con la sesión de la persona (RLS recibos_puede()).
const NOMBRE_ARCHIVO = (name, mime) => {
  const base = String(name || 'comprobante').replace(/[^\w.\-]+/g, '_').slice(0, 80) || 'comprobante';
  if (/\.\w{2,4}$/.test(base)) return base;
  return `${base}.${mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'}`;
};

/** Lo que la pantalla necesita de la respuesta del motor (sin datos internos de la clave). */
export function resultadoLectura(data = {}) {
  const comprobante = data?.comprobante || {};
  return {
    pago_id: comprobante.id || null,
    archivo_repetido: !!data?.archivo_repetido,
    posible_duplicado: !!data?.posible_duplicado,
    aviso: data?.aviso || null,
    estado: comprobante.estado || null,
  };
}

// 03/12 (noche): la clave RECIBOS_API_KEY nunca se cargó en Vercel, así que «Subir comprobante» no andaba. Ahora la app
// lee DIRECTO con la IA (lib/recibos-lector.mjs) y guarda en el esquema «recibos». El motor de PoliRecibos queda solo si
// se pide a propósito con RECIBOS_LECTOR=motor (y hay clave).
export async function recibosLeer(request, environment = process.env, http = fetch, { caller = null } = {}) {
  const motor = environment.RECIBOS_LECTOR === 'motor' && (environment.RECIBOS_API_KEY || environment.RECIBOS_API_KEY_NEXT);
  if (!motor) return recibosLeerDirecto(request, environment, http, { caller });
  return recibosLeerMotor(request, environment, http);
}

export async function recibosLeerMotor(request, environment = process.env, http = fetch) {
  const file = fileFromRequest(request);
  if (file.error) return file.error;
  const keys = [environment.RECIBOS_API_KEY, environment.RECIBOS_API_KEY_NEXT].filter(Boolean);
  if (!keys.length) return { status: 503, body: { error: 'Falta cargar la clave de Recibos (RECIBOS_API_KEY) en Vercel.', code: 'sin_clave' } };
  const bytes = Buffer.from(file.data, 'base64');
  let last = null;
  for (const key of keys) {
    try {
      const form = new FormData();
      form.set('file', new Blob([bytes], { type: file.mime }), NOMBRE_ARCHIVO(request.body?.name, file.mime));
      // El motor tarda hasta ~50 s si la foto necesita IA; la función de la app corta a los 60.
      const response = await http(`${RECIBOS_API}/comprobantes`, { method: 'POST', headers: { 'X-Api-Key': key, Accept: 'application/json' }, body: form, signal: AbortSignal.timeout(55000) });
      const data = await response.json().catch(() => null);
      if (response.status === 401 && key !== keys[keys.length - 1]) { last = data; continue; }
      if (!response.ok) {
        const codigo = data?.error?.codigo || 'recibos';
        const mensaje = codigo === 'sin_permiso' ? 'La clave de Recibos no tiene el permiso «leer»: creala de nuevo con ese permiso.'
          : response.status === 401 ? 'La clave de Recibos no sirve (vencida o desactivada).'
            : data?.error?.mensaje || `Recibos respondió ${response.status}.`;
        return { status: response.status === 401 || response.status === 403 ? 502 : response.status, body: { error: mensaje, code: codigo } };
      }
      return { status: 200, body: { ok: true, ...resultadoLectura(data) } };
    } catch (error) {
      last = { error: { mensaje: /timeout|abort/i.test(String(error?.name || error)) ? 'la lectura tardó demasiado; probá de nuevo en un rato' : String(error?.message || error) } };
    }
  }
  return { status: 502, body: { error: `No se pudo leer el comprobante: ${last?.error?.mensaje || 'sin respuesta'}.` } };
}
