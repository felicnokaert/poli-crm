// 9/12 (Felipe): MAS TIN usa el dólar DIVISA vendedor del Banco Nación (al que le pagamos: cuentas de venta y LP); el
// BILLETE vendedor es al que vendemos. Los dos salen de /api/dolar (lib/bna-dollar.mjs): hoy en vivo de bna.com.ar y el
// historial de recibos.tipo_cambio (BNA_DIVISA / BNA_BILLETE, lo guarda el cron de alertas una vez por hora de día).
const json = async (url) => {
  const response = await globalThis.fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
};

/** { divisa: {rate, quotationDate} | null, billete: {…} | null } de hoy. Si el BNA falla, el último guardado. */
export async function loadDolaresHoy() {
  const uno = async (tipo) => {
    try {
      const body = await json(`/api/dolar?tipo=${tipo}`);
      if (Number(body?.rate) > 0) return { rate: Number(body.rate), fecha: body.quotationDate || "", guardado: false };
    } catch { /* sigue con el historial */ }
    try {
      const hoy = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
      const body = await json(`/api/dolar?tipo=${tipo}&fecha=${hoy}`);
      if (body?.found && body.rate > 0) return { rate: Number(body.rate), fecha: body.fecha, guardado: true };
      if (body?.previous?.rate > 0) return { rate: Number(body.previous.rate), fecha: body.previous.fecha, guardado: true };
    } catch { /* sin dato */ }
    return null;
  };
  const [divisa, billete] = await Promise.all([uno("divisa"), uno("billete")]);
  return { divisa, billete };
}

const menos = (iso, dias) => new Date(Date.parse(`${iso}T12:00:00Z`) - dias * 86400000).toISOString().slice(0, 10);

/** Historial del dólar divisa [{ fecha, venta }] que cubre las fechas de las facturas (10 días antes de la más vieja). */
export async function loadDivisas(fechas = []) {
  const dias = (fechas || []).map((f) => String(f || "").slice(0, 10)).filter((f) => /^\d{4}-\d{2}-\d{2}$/.test(f)).sort();
  if (!dias.length) return [];
  const desde = menos(dias[0], 10);
  const hasta = dias[dias.length - 1];
  try {
    const body = await json(`/api/dolar?tipo=divisa&desde=${desde}&hasta=${hasta}`);
    return (body?.rates || []).map((x) => ({ fecha: x.fecha, venta: Number(x.venta) })).filter((x) => x.venta > 0);
  } catch {
    return [];
  }
}
