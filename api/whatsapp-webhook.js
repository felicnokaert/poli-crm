import { buildPhoneMap, fetchChannelRows } from '../lib/channels.mjs';
import { normalizeWebhook, verifyMetaSignature, verifyMetaVerifyToken } from '../lib/whatsapp.mjs';
import { SOCIAL_OBJECTS, normalizeSocialWebhook, socialEnabled } from '../lib/social-webhook.mjs';
import { persistEvents } from '../lib/storage.mjs';
import { autoReplyEvents } from '../lib/whatsapp-autoreply.mjs';
import { logError } from '../lib/log.mjs';
import { logWebhookCall, summarizePayload } from '../lib/webhook-log.mjs';
import { handleShopifyWebhook } from '../lib/shopify-orders.mjs';
import { db } from '../lib/mercadolibre.mjs';
import { handleMlNotification } from '../lib/ml-notifications.mjs';

export const config = { api: { bodyParser: false } };

// Meta documenta payloads de webhook de unos pocos KB. 5MB es un margen
// generoso para lotes grandes de mensajes/status sin dejar el endpoint
// abierto a que una request (maliciosa o rota) fuerce a acumular un body
// arbitrariamente grande en memoria antes de validar la firma.
const MAX_BODY_BYTES = 5 * 1024 * 1024;

class PayloadTooLargeError extends Error {}

async function readBody(request, maxBytes = MAX_BODY_BYTES) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > maxBytes) throw new PayloadTooLargeError('Webhook body excede el tamaño máximo permitido.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export default async function handler(request, response) {
  if (request.method === 'GET') {
    const mode = request.query['hub.mode'];
    const token = request.query['hub.verify_token'];
    const challenge = request.query['hub.challenge'];
    if (mode === 'subscribe' && verifyMetaVerifyToken(token, process.env.WHATSAPP_VERIFY_TOKEN)) {
      await logWebhookCall({ method: 'GET', outcome: 'verify_ok', statusCode: 200 });
      return response.status(200).send(challenge);
    }
    await logWebhookCall({ method: 'GET', outcome: 'verify_rejected', statusCode: 403 });
    return response.status(403).json({ ok: false });
  }

  if (request.method !== 'POST') return response.status(405).json({ ok: false });

  let rawBody;
  try {
    rawBody = await readBody(request);
  } catch (error) {
    await logWebhookCall({ method: 'POST', outcome: 'body_error', statusCode: error instanceof PayloadTooLargeError ? 413 : 400 });
    if (error instanceof PayloadTooLargeError) return response.status(413).json({ ok: false, error: 'payload_too_large' });
    logError('whatsapp-webhook', 'failed reading request body', {}, error);
    return response.status(400).json({ ok: false, error: 'invalid_body' });
  }

  // 02/12: notificaciones de Mercado Libre (/api/ml-notificaciones se reescribe acá con ?ml=1). Solo se encolan
  // (una escritura) y se responde enseguida; el procesador (pg_cron cada minuto) lee el dato. Ver lib/ml-notifications.mjs.
  if (request.query?.ml) {
    try {
      const result = await handleMlNotification({ rawBody }, db(process.env, fetch));
      return response.status(result.status).json(result.body);
    } catch (error) {
      logError('ml-notificaciones', 'failed queueing notification', {}, error);
      return response.status(500).json({ ok: false });
    }
  }

  // 28/11: avisos de pedidos nuevos de Shopify (/api/shopify-webhook se reescribe acá: el plan de Vercel limita las funciones
  // y la firma de Shopify también necesita el cuerpo crudo). Ver lib/shopify-orders.mjs.
  if (request.query?.shopify) {
    try {
      const result = await handleShopifyWebhook({ rawBody, headers: request.headers }, db(process.env, fetch));
      return response.status(result.status).json(result.body);
    } catch (error) {
      logError('shopify-webhook', 'failed handling order', {}, error);
      return response.status(500).json({ ok: false });
    }
  }

  const signature = request.headers['x-hub-signature-256'];
  // 27/10: la app de Meta de prueba («Poliplast CRM Prueba») firma con su propio secreto: se acepta también META_APP_SECRET_TEST,
  // así se prueba sin tocar la configuración de la app anterior.
  const secrets = [process.env.META_APP_SECRET, process.env.META_APP_SECRET_TEST].filter(Boolean);
  if (!secrets.some((secret) => verifyMetaSignature(rawBody, signature, secret))) {
    // Sin esto un rechazo es invisible: queda constancia (sin datos del mensaje) para poder diagnosticar.
    logError('whatsapp-webhook', 'rejected: invalid or missing signature', { hasSignature: Boolean(signature), hasSecret: Boolean(process.env.META_APP_SECRET), bytes: rawBody.length });
    await logWebhookCall({ method: 'POST', outcome: 'bad_signature', statusCode: 401, bodyBytes: rawBody.length, hasSignature: Boolean(signature) });
    return response.status(401).json({ ok: false });
  }

  let payload;
  try {
    payload = JSON.parse(rawBody.toString('utf8'));
  } catch (error) {
    logError('whatsapp-webhook', 'received a body with an invalid signature-verified JSON payload', {}, error);
    await logWebhookCall({ method: 'POST', outcome: 'invalid_json', statusCode: 400, bodyBytes: rawBody.length, hasSignature: true });
    return response.status(400).json({ ok: false, error: 'invalid_json' });
  }
  // Forma mínima esperada de un webhook real de WhatsApp Business - protege
  // normalizeWebhook (que asume `entry`/`changes` con optional chaining, así
  // que no explota, pero tampoco tiene sentido seguir si esto no es ni
  // remotamente un webhook de Meta) de payloads con la firma válida pero de
  // otro producto/versión de la API.
  // 2/11: Instagram y Facebook entran por la misma URL. Con META_SOCIAL_ENABLED apagado se confirma (200, para que Meta no reintente) y no se guarda nada.
  const isSocial = SOCIAL_OBJECTS.includes(payload?.object) && Array.isArray(payload?.entry);
  if (isSocial && !socialEnabled()) {
    await logWebhookCall({ method: 'POST', outcome: 'social_disabled', statusCode: 200, bodyBytes: rawBody.length, hasSignature: true, summary: summarizePayload(payload) });
    return response.status(200).json({ ok: true, accepted: 0, ignored: 'social_disabled' });
  }
  if (!isSocial && (payload?.object !== 'whatsapp_business_account' || !Array.isArray(payload?.entry))) {
    await logWebhookCall({ method: 'POST', outcome: 'unexpected_shape', statusCode: 400, bodyBytes: rawBody.length, hasSignature: true, summary: summarizePayload(payload) });
    return response.status(400).json({ ok: false, error: 'unexpected_payload_shape' });
  }

  const phoneMap = buildPhoneMap(process.env, await fetchChannelRows(process.env));
  const events = isSocial ? normalizeSocialWebhook(payload, phoneMap) : normalizeWebhook(payload, phoneMap);
  try {
    const result = await persistEvents(events);
    await logWebhookCall({ method: 'POST', outcome: 'stored', statusCode: 200, bodyBytes: rawBody.length, hasSignature: true, summary: { ...summarizePayload(payload), accepted: events.length, stored: result.stored } });
    // 3/11: respuesta automática SOLO a los contactos habilitados (apagada por defecto). Nunca frena ni rompe la recepción.
    if (!isSocial) { try { await Promise.race([autoReplyEvents(Array.isArray(result.inserted) ? events.filter((event) => result.inserted.includes(String(event.event_id))) : events), new Promise((resolve) => setTimeout(resolve, 45000))]); } catch (error) { logError('whatsapp-webhook', 'auto reply failed', {}, error); } }
    return response.status(200).json({ ok: true, accepted: events.length, stored: result.stored });
  } catch (error) {
    logError('whatsapp-webhook', 'failed persisting events', { eventCount: events.length }, error);
    await logWebhookCall({ method: 'POST', outcome: 'persist_failed', statusCode: 502, bodyBytes: rawBody.length, hasSignature: true, summary: summarizePayload(payload) });
    return response.status(502).json({ ok: false, error: 'persist_failed' });
  }
}
