// Feriados y días cortos del calendario: SOLO RESPALDO (4/12). La lista de verdad sale del servidor (/api/feriados/AAAA,
// lib/feriados.mjs + días de la empresa); esto se usa si no responde. Deben coincidir con PLAN_HOLIDAYS / PLAN_LIGHT_DAYS
// de src/trello-plan.mjs (lo controla test/feriados-sync.test.mjs).
export const PLAN_HOLIDAYS = ['2026-11-09', '2026-11-23', '2026-12-08', '2026-12-25'];
export const PLAN_LIGHT_DAYS = ['2026-12-07', '2026-12-24', '2026-12-31'];
