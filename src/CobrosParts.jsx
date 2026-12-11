// Piezas comunes de las pestañas de Cobros (03/12): formato de plata y fechas, la base «recibos» con la sesión de la persona,
// quién está usando la app, un aviso y un botón de copiar.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";
import { supabase as defaultClient } from "./online.js";
import { buscarEnDiario, pagosParaBuscar, relacionDiario } from "./cobros-diario-link.mjs";

export const ars = (n) => `$ ${(Number(n) || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const arsCorto = (n) => `$ ${Math.round(Number(n) || 0).toLocaleString("es-AR")}`;
// 09/12 (Felipe): los dólares se escriben «U$S», como en Contabilium (nunca «$», que es pesos).
export const usd = (n) => `U$S ${(Number(n) || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const plata = (n, moneda) => (moneda === "USD" ? usd(n) : ars(n));
export const dia = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(2, 4)}` : "—");
export const TIPO_PAGO = { transferencia: "Transferencia", deposito: "Depósito", cheque: "Cheque", echeq: "E-cheq", efectivo: "Efectivo", otro: "Otro" };

/** La base «recibos» y quién la usa. Sin conexión devuelve db = null (cada pestaña lo avisa). */
export function useCobros(client = defaultClient) {
  const db = useMemo(() => (typeof client?.schema === "function" ? client.schema("recibos") : null), [client]);
  const [who, setWho] = useState({ user: null, por: "" });
  useEffect(() => {
    if (!client?.auth?.getUser) return undefined;
    let alive = true;
    (async () => {
      try {
        const { data } = await client.auth.getUser();
        const user = data?.user || null;
        if (alive) setWho({ user, por: user?.user_metadata?.full_name || user?.email || "" });
      } catch { /* sin usuario: la base frena */ }
    })();
    return () => { alive = false; };
  }, [client]);
  return { db, storage: client?.storage || null, client, ...who };
}

/** Carga algo de la base: { loading, data, error, reload }. Vuelve a cargar cuando cambia `key`. */
export function useLoad(fn, key, enabled = true) {
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) { setState({ loading: false, data: null, error: "" }); return undefined; }
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: "" }));
    (async () => {
      try {
        const data = await fn();
        if (alive) setState({ loading: false, data, error: "" });
      } catch (error) {
        if (alive) setState({ loading: false, data: null, error: String(error?.message || error) });
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { ...state, reload };
}

export function SinBase() {
  return <p className="muted">Sin conexión a la base: los cobros se ven con la app en línea.</p>;
}

export function Aviso({ aviso }) {
  if (!aviso?.texto) return null;
  return <p className={aviso.error ? "recibos-error" : "form-notice"} role={aviso.error ? "alert" : "status"}>{aviso.texto}</p>;
}

export function Copiar({ texto, label = "Copiar", className = "secondary" }) {
  const [ok, setOk] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(texto); setOk(true); setTimeout(() => setOk(false), 1800); } catch { setOk(false); }
  };
  return <button type="button" className={className} onClick={copy}>{ok ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />} {ok ? "Copiado" : label}</button>;
}

/** Baja un CSV (con BOM para que Excel lea las tildes). */
export function bajarCsv(nombre, filas) {
  const celda = (v) => { const t = v == null ? "" : String(v); return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const texto = `﻿${filas.map((f) => f.map(celda).join(";")).join("\n")}`;
  const url = URL.createObjectURL(new Blob([texto], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const LIBRERIA = "/mapa/vendor/xlsx.full.min.js"; // la misma que usa el mapa; se carga solo al usarla
let cargaLibreria = null;
function cargarPlanillas() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (!cargaLibreria) {
    cargaLibreria = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = LIBRERIA;
      script.onload = () => resolve(window.XLSX);
      script.onerror = () => { cargaLibreria = null; reject(new Error("No se pudo cargar el lector de planillas.")); };
      document.head.appendChild(script);
    });
  }
  return cargaLibreria;
}

/** Lee un Excel (.xlsx/.xls) o un CSV/texto: devuelve { filas } (Excel, celdas crudas con fechas) o { texto }. */
export async function leerArchivoPlanilla(file, { hoja: preferida = "" } = {}) {
  if (/\.(csv|txt|tsv)$/i.test(file.name || "")) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let texto = new TextDecoder("utf-8").decode(bytes);
    if (texto.includes("�")) texto = new TextDecoder("windows-1252").decode(bytes);
    return { texto };
  }
  const XLSX = await cargarPlanillas();
  const libro = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  const nombre = libro.SheetNames.find((n) => preferida && n.trim().toLowerCase() === preferida.toLowerCase()) || libro.SheetNames[0];
  const hoja = libro.Sheets[nombre];
  return { filas: XLSX.utils.sheet_to_json(hoja, { header: 1, raw: true, defval: "" }) };
}

/**
 * 11/12 (Felipe: «MASTIN y SERCOB deberían relacionarse con el diario»): busca los pagos en el diario (servidor, con info@)
 * y devuelve { hits, leido, error }. Se vuelve a buscar cuando cambia la lista.
 */
export function useDiarioDePagos(pagos = []) {
  const clave = (pagos || []).map((p) => p.id).join(",");
  const [estado, setEstado] = useState({ hits: {}, leido: false, error: "" });
  useEffect(() => {
    if (!clave) return undefined;
    let alive = true;
    (async () => {
      try {
        const body = await buscarEnDiario(pagosParaBuscar(pagos));
        if (alive) setEstado({ hits: body.hits || {}, leido: true, error: (body.fuentes || []).filter((f) => f.error).map((f) => `${f.nombre}: ${f.error}`).join(" ") });
      } catch (error) { if (alive) setEstado({ hits: {}, leido: false, error: String(error?.message || error) }); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);
  return estado;
}

/** Chip corto: «En el DIARIO: fila 5501 del 16/10, recibo 6069» / «No está en el diario». */
export function DiarioChip({ pago, diario }) {
  const rel = relacionDiario(pago, diario?.hits?.[pago?.id], { leido: diario?.leido });
  return <span className={`cobros-diario-chip is-${rel.estado}`}>{rel.texto}</span>;
}
