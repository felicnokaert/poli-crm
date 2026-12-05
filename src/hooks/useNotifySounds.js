import { useEffect, useRef } from "react";
import { listenForUnlock, pickAlert, ring } from "../notify-sound.mjs";

// 5/12: suena y/o vibra cuando llega un aviso nuevo de un tipo que la persona eligió (pregunta de ML, pedido de
// Mostrador, remito cargado). La primera carga NO suena (eso ya estaba); después, solo lo que aparece nuevo y sin leer.
// Los avisos llegan de a poco al abrir (cada fuente tarda unos segundos): lo que aparece en los primeros 15 s cuenta
// como «ya estaba». Como mucho un sonido cada 4 s.
const WARMUP_MS = 15000;
export function useNotifySounds(items = [], { read = [], sounds = {}, enabled = true } = {}) {
  const seen = useRef(null);
  const last = useRef(0);
  const startedAt = useRef(Date.now());
  useEffect(() => listenForUnlock(), []);
  useEffect(() => {
    if (!enabled) return;
    if (seen.current === null) seen.current = new Set();
    if (Date.now() - startedAt.current < WARMUP_MS) { for (const item of items) seen.current.add(item.id); return; }
    const alert = pickAlert(items, { seen: seen.current, read, sounds });
    for (const item of items) seen.current.add(item.id);
    if (!alert) return;
    const now = Date.now();
    if (now - last.current < 4000) return;
    last.current = now;
    ring(alert);
  }, [items, read, sounds, enabled]);
}
