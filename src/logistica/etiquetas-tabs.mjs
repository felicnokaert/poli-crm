// Pestañas de Etiquetas según el permiso de cada persona (lógica pura, la usa LogisticaNativo.jsx).
import { accessAllows } from '../team-access.mjs';

export const ETQ_TABS = { escanear: 'Escanear', pendientes: 'Pendientes', historial: 'Hecho', devoluciones: 'Devoluciones', cortes: 'Cortes', historico: 'Histórico' };

// 01/12 (Felipe): «Pendientes» no lo ve Expedición (solo administradores y depósito/jefe), aunque el permiso esté tildado.
export const etiquetasTabs = (access = null) => Object.keys(ETQ_TABS)
  .filter((id) => !access || accessAllows(access, 'etiquetas', ETQ_TABS[id]))
  .filter((id) => id !== 'pendientes' || access?.role !== 'expedicion');
