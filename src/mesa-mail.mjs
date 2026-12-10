// 10/12 (Felipe: «las ideas y reuniones del CEO, quiero que me lleguen todos los avisos a mi mail»): el acta de la
// reunión de las 8:50 en un mail corto y en texto plano. Puro, sin red (lo usa lib/mesa-chica.mjs runReunion).
import { areaName } from './mesa-chica.mjs';

export const MESA_MAIL_KEY = 'mesa-ceo-mail';
const USO = { usar: 'Usarla ya', probar: 'Probarla esta semana', dejar: 'Dejarla' };
const fecha = (dia) => { const [y, m, d] = String(dia || '').split('-'); return d ? `${d}/${m}/${y}` : String(dia || ''); };

/**
 * acta = lo que devuelve parseMinutes (o el acta simple sin IA). preguntas = las preguntas para Felipe que el CEO
 * pasó (títulos). ideas = propuestas de Imaginación e ideas en estudio (títulos). Devuelve { subject, body }.
 */
export function mesaMail(acta = {}, { dia = '', preguntas = [], ideas = [], link = 'https://app.grupopoliplast.com.ar' } = {}) {
  const top = (acta.top5 || []).map((row, i) => `${i + 1}. ${row.titulo} — ${areaName(row.area)} · responsable: ${row.quien || 'a definir'}`);
  const lines = [
    `Reunión del CEO · ${fecha(dia)}`,
    '',
    acta.resumen || 'Sin resumen hoy.',
    '',
    'LAS 5 PRIORIDADES DE HOY',
    ...(top.length ? top : ['(hoy no eligió ninguna)']),
  ];
  if (preguntas.length) lines.push('', 'PREGUNTAS PARA VOS (contestalas en la app: Tareas → Mesa de agentes)', ...preguntas.map((text) => `- ${text}`));
  if ((acta.decisiones || []).length) lines.push('', 'DECISIONES QUE TE TOCAN', ...acta.decisiones.map((row) => `- ${row.titulo}${row.porque ? `: ${row.porque}` : ''}`));
  if ((acta.conflictos || []).length) lines.push('', 'DONDE LAS ÁREAS NO COINCIDEN', ...acta.conflictos.map((row) => `- ${row.tema}${row.como ? ` → ${row.como}` : ''}`));
  if ((acta.automatizaciones || []).length) lines.push('', 'AUTOMATIZACIONES (qué conviene usar)', ...acta.automatizaciones.map((row) => `- ${USO[row.uso] || 'Probarla'}: ${row.nombre}${row.porque ? ` — ${row.porque}` : ''}${row.quien ? ` (la usaría ${row.quien})` : ''}`));
  if (ideas.length) lines.push('', 'IDEAS NUEVAS EN ESTUDIO', ...ideas.slice(0, 5).map((text) => `- ${text}`));
  lines.push('', `Todo el detalle: ${link} → Tareas → Mesa de agentes.`, 'Los agentes solo proponen: nada se manda ni se cambia solo.');
  const first = acta.top5?.[0]?.titulo;
  return { subject: `Mesa del CEO ${fecha(dia)}${first ? ` · 1) ${String(first).slice(0, 70)}` : ''}`, body: lines.join('\n') };
}
