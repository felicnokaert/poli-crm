// Pestañas de Etiquetas según el permiso de cada persona (lógica pura, la usa LogisticaNativo.jsx).
import { accessAllows } from '../team-access.mjs';

export const ETQ_TABS = { escanear: 'Escanear', pendientes: 'Pendientes', historial: 'Hecho', devoluciones: 'Devoluciones', cortes: 'Cortes', historico: 'Histórico' };

// 01/12 (Felipe, corrección 15:45): «Pendientes» SÍ lo ve Expedición. Lo que no ve es la pestaña «Qué falta preparar»
// (administradores y depósito/jefe), aunque tenga el permiso tildado.
// 01/12 16:15 (Felipe: «así no parecemos tan chusmas»): el Histórico de cortes tampoco lo ve Expedición.
// 02/12 (Felipe): «Qué falta preparar» ya no es pestaña: es un botón dentro de Pendientes (lo ve quien ve Pendientes).
export const SOLO_DEPOSITO = new Set(['historico']);
export const etiquetasTabs = (access = null) => Object.keys(ETQ_TABS)
  .filter((id) => !access || accessAllows(access, 'etiquetas', ETQ_TABS[id]))
  .filter((id) => !SOLO_DEPOSITO.has(id) || access?.role !== 'expedicion');
