// Cobros → Por revisar → «Ver descartados» → Borrar (10/12, Felipe: «poder borrar los descartados»).
// Borra DEFINITIVAMENTE pagos que ya están descartados: sus retenciones, cheques (cascada), correcciones (cascada),
// la orden de pago si quedó sola y el archivo del bucket. Solo descartados y sin recibo ni movimiento de caja.
// Va por el servidor porque el usuario no puede borrar pagos (RLS); queda en auditoría.
import { BUCKET, baseRecibos } from './recibos-lector.mjs';
import { serviceHeaders } from './corporate-auth.mjs';

const uuid = /^[0-9a-f-]{36}$/i;

export async function borrarDescartados(request, environment = process.env, http = fetch) {
  const todos = request.body?.todos === true;
  const ids = (Array.isArray(request.body?.ids) ? request.body.ids : []).filter((x) => uuid.test(String(x))).slice(0, 200);
  if (!todos && !ids.length) return { status: 400, body: { error: 'Elegí qué borrar.' } };
  const base = baseRecibos(environment, http);
  const filtro = todos ? 'estado=eq.descartado' : `estado=eq.descartado&id=in.(${ids.join(',')})`;
  const pagos = await base.get(`pagos?select=id,orden_pago_id,archivo_path&${filtro}&limit=500`);
  if (!pagos.length) return { status: 200, body: { ok: true, borrados: 0 } };
  const lista = pagos.map((p) => p.id);
  // No se borra lo que tiene un recibo o un movimiento de caja (por las dudas: no debería pasar en un descartado).
  const conRecibo = new Set((await base.get(`recibos?select=pago_id&pago_id=in.(${lista.join(',')})`)).map((r) => r.pago_id));
  const conCaja = new Set((await base.get(`movimientos_caja?select=pago_id&pago_id=in.(${lista.join(',')})`)).map((r) => r.pago_id));
  const borrar = pagos.filter((p) => !conRecibo.has(p.id) && !conCaja.has(p.id));
  if (!borrar.length) return { status: 200, body: { ok: true, borrados: 0, salteados: pagos.length } };
  const bIds = borrar.map((p) => p.id).join(',');
  const ops = [...new Set(borrar.map((p) => p.orden_pago_id).filter(Boolean))];
  await base.remove('retenciones', `pago_id=in.(${bIds})`);
  if (ops.length) {
    const otros = await base.get(`pagos?select=orden_pago_id&orden_pago_id=in.(${ops.join(',')})&id=not.in.(${bIds})`);
    const solas = ops.filter((o) => !otros.some((x) => x.orden_pago_id === o));
    if (solas.length) await base.remove('retenciones', `orden_pago_id=in.(${solas.join(',')})`);
    await base.remove('pagos', `id=in.(${bIds})`);
    if (solas.length) await base.remove('ordenes_pago', `id=in.(${solas.join(',')})`).catch(() => null);
  } else {
    await base.remove('pagos', `id=in.(${bIds})`);
  }
  // Archivos: si alguno queda, no molesta (no se ve en ningún lado); no frena el borrado.
  const paths = borrar.map((p) => p.archivo_path).filter(Boolean);
  if (paths.length) {
    await http(`${environment.SUPABASE_URL}/storage/v1/object/${BUCKET}`, { method: 'DELETE', headers: serviceHeaders(environment, { 'Content-Type': 'application/json' }), body: JSON.stringify({ prefixes: paths }) }).catch(() => null);
  }
  try { await base.insert('auditoria', [{ user_id: request.caller?.id || null, entidad: 'pagos', entidad_id: null, accion: 'borrar_descartados', detalle: { cantidad: borrar.length, por: request.caller?.email || '', ids: borrar.map((p) => p.id).slice(0, 100) } }], { devolver: false }); } catch { /* auditoría no frena */ }
  return { status: 200, body: { ok: true, borrados: borrar.length, salteados: pagos.length - borrar.length } };
}
