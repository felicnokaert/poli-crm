// 10/12 (Felipe): «este cheque ya está en el recibo tanto / en la cobranza tanto, aunque no esté subido a la app,
// si está en el DIARIO». Al revisar un pago se busca en la planilla del diario (la de prueba y el DIARIO real, que
// solo se LEE) por número de operación o de cheque (completo o los últimos 4+ números) y el mismo importe.
import { mismoNroParcial } from './pagos-duplicados.mjs';

const digitos = (v) => String(v ?? '').replace(/\D/g, '').replace(/^0+/, '');
const mismoImporte = (a, b) => Number.isFinite(Number(a)) && Number.isFinite(Number(b)) && Math.abs(Number(a) - Number(b)) <= 1;
const mismoNro = (a, b) => { const x = digitos(a); const y = digitos(b); return x.length >= 4 && y.length >= 4 && (x === y || mismoNroParcial(x, y)); };

/** Números a buscar de un pago: su referencia y el de cada cheque, con el importe que corresponde a cada uno. */
export function numerosDelPago(pago = {}) {
  const cheques = (pago.cheques || []).filter((c) => digitos(c.nro).length >= 4);
  const lista = cheques.map((c) => ({ nro: String(c.nro), importe: Number(c.importe) > 0 ? Number(c.importe) : (cheques.length === 1 ? Number(pago.importe) : null), cheque: true }));
  for (const parte of String(pago.referencia || '').split(/[,;/]+/)) {
    if (digitos(parte).length >= 4 && !lista.some((x) => digitos(x.nro) === digitos(parte))) lista.push({ nro: parte.trim(), importe: lista.length || /[,;/]/.test(pago.referencia) ? null : Number(pago.importe), cheque: false });
  }
  return lista;
}

/** Filas del diario que son este pago: mismo Nº (completo o los últimos 4+) y, si se sabe, el mismo importe (±$1). */
export function enDiario(pago = {}, filas = []) {
  const out = [];
  for (const n of numerosDelPago(pago)) {
    for (const f of filas) {
      if (!mismoNro(n.nro, f.ref)) continue;
      if (n.importe != null && !mismoImporte(n.importe, f.importe)) continue;
      if (!out.some((o) => o.fuente === f.fuente && o.fila === f.fila)) out.push({ ...f, nro: n.nro, cheque: n.cheque });
    }
  }
  // 11/12 (Felipe): si el mismo número ya está en el DIARIO real, no se avisa además por el diario de prueba (salía dos veces).
  const enReal = new Set(out.filter((o) => o.fuente === 'real').map((o) => digitos(o.nro)));
  return out.filter((o) => o.fuente === 'real' || !enReal.has(digitos(o.nro)));
}

/** Texto corto para la tarjeta: «En el DIARIO (fila 5501, 16/10, recibo 6069): E40983222 por $ 867.637,81». */
export function textoDiario(hit) {
  const dia = hit.fecha ? hit.fecha.split('-').reverse().slice(0, 2).join('/') : '';
  const donde = hit.fuente === 'real' ? 'el DIARIO' : 'el diario de prueba';
  const extra = [hit.recibo ? `recibo ${hit.recibo}` : 'sin recibo anotado', hit.op ? `orden de pago ${hit.op}` : ''].filter(Boolean).join(', ');
  const plata = Number(hit.importe).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `Ya está en ${donde}: fila ${hit.fila}${dia ? ` del ${dia}` : ''}, ${hit.cliente || 'sin cliente'}, Nº ${hit.ref} por $ ${plata} (${extra}).`;
}
