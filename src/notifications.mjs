// Poliplast App (26/11, Felipe: «que no sean invasivas»): la campanita junta lo que hay que mirar, sin carteles que
// salten. «Para hacer» = lo que pide una acción; «Novedades» = para enterarse. Leído/no leído por id (en la cuenta).
const DAY = 86400000;
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY);

export function buildNotifications({ tasks = [], alerts = [], reports = [], noEmail = 0, noPhone = 0, today, allows = () => true, extra = [], entregasTrabados = false } = {}) {
  const items = [...extra];
  if (allows('tasks')) {
    for (const task of tasks) {
      if (task.done || !task.dueDate || task.dueDate > today) continue;
      const late = daysBetween(task.dueDate, today);
      items.push({
        id: `task:${task.id}:${task.dueDate}:${today}`, kind: 'action', group: 'Tareas', view: 'tasks', taskId: task.id,
        title: task.title || 'Tarea', detail: `${task.company ? `${task.company} · ` : ''}${late > 0 ? `vencida hace ${late} día${late === 1 ? '' : 's'}` : 'para hoy'}`,
        at: task.dueDate, weight: late > 0 ? 2 : 1,
      });
    }
  }
  for (const alert of alerts) {
    if (alert.resolved_at) continue;
    // 03/12 (Felipe): «Reponer Full» la ve quien ve Stock o Mercado Libre, y abre Stock (pestaña FULL) si la tiene.
    if (alert.type === 'full-reponer') {
      if (!allows('stock') && !allows('mercadolibre')) continue;
      items.push({
        id: `alert:${alert.type}:${alert.entity_id}:${today}`, kind: 'action', group: 'Reponer Full', view: allows('stock') ? 'stock' : 'mercadolibre',
        title: alert.title || 'Reponer Full', detail: alert.detail || '', at: String(alert.last_seen || alert.first_seen || '').slice(0, 10), weight: alert.severity === 'alta' ? 3 : 2,
      });
      continue;
    }
    // 05/12 (Felipe): pedidos trabados de Entregas → solo a quien atiende el depósito (Diego, expedición y administradores).
    // Abren el pedido en Entregas (#/p/<código>).
    if (String(alert.type || '').startsWith('entregas-')) {
      if (!entregasTrabados || !allows('entregas')) continue;
      const codigo = alert.link?.codigo;
      items.push({
        id: `alert:${alert.type}:${alert.entity_id}:${today}`, kind: 'action', group: 'Entregas', view: 'entregas',
        entregasHash: codigo ? `#/p/${encodeURIComponent(codigo)}` : '#/pedidos?vista=atencion',
        title: alert.title || 'Pedido trabado', detail: alert.detail || '', at: String(alert.last_seen || alert.first_seen || '').slice(0, 10), weight: alert.severity === 'alta' ? 3 : 2,
      });
      continue;
    }
    const module = String(alert.type || '').startsWith('shopify') ? 'shopify' : String(alert.type || '').startsWith('ml') ? 'mercadolibre' : 'productos';
    if (!allows(module) && !allows('productos')) continue;
    items.push({
      id: `alert:${alert.type}:${alert.entity_id}:${alert.severity === 'baja' ? String(alert.first_seen || '').slice(0, 10) : today}`,
      kind: alert.severity === 'baja' ? 'info' : 'action', group: 'Alertas', view: allows('productos') ? 'mejoras' : module,
      title: alert.title || 'Alerta', detail: alert.detail || '', at: String(alert.last_seen || alert.first_seen || '').slice(0, 10), weight: alert.severity === 'alta' ? 3 : 1,
    });
  }
  for (const report of reports) {
    if (report.status !== 'nuevo') continue;
    items.push({ id: `report:${report.id}`, kind: report.severity === 'idea' ? 'info' : 'action', group: 'Avisos del equipo', view: 'avisos', title: report.text, detail: `${report.name || report.by || ''} · ${report.viewLabel || report.view || ''}`, at: String(report.at || '').slice(0, 10), weight: report.severity === 'no-me-deja' ? 3 : 1 });
  }
  // Clientes de la cartera sin mail (27/11): un aviso por semana mientras queden.
  if (noEmail > 0 && allows('clients')) {
    const monday = new Date(`${today}T12:00:00Z`); monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    items.push({ id: `noemail:${monday.toISOString().slice(0, 10)}`, kind: 'action', group: 'Clientes', view: 'clients', clientsTab: 'sinmail', title: `${noEmail} cliente${noEmail === 1 ? '' : 's'} de tu cartera sin mail`, detail: 'Pedíselo en el próximo presupuesto o factura y cargalo', at: today, weight: 0 });
  }
  // 02/12 (Felipe): sin teléfono es un aviso más tranquilo (informativo, uno por mes).
  if (noPhone > 0 && allows('clients')) {
    items.push({ id: `nophone:${today.slice(0, 7)}`, kind: 'info', group: 'Clientes', view: 'clients', title: `${noPhone} cliente${noPhone === 1 ? '' : 's'} de tu cartera sin teléfono`, detail: 'Conviene tenerlo: cargalo cuando hables con ellos', at: today, weight: -1 });
  }
  return items.sort((a, b) => b.weight - a.weight || String(b.at).localeCompare(String(a.at)));
}

export function unreadCount(items = [], read = []) {
  const seen = new Set(read);
  return items.filter((item) => !seen.has(item.id)).length;
}
