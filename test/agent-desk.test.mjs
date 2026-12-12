import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { checkComprobante, closeReview, closeVerdict, ivaOf, monthsToReview } from '../src/close-checks.mjs';
import { AGENTS, AGENT_BY_ID, DESK_AGENTS, agentSummary, canSeeAgent, dailyQuestions, deskBoard, groupTitle, ownerAgent } from '../src/agent-desk.mjs';
import { tesoreroRun } from '../lib/agents.mjs';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const row = (tipo, total, neto, extra = {}) => ({ company: 'POLIPLAST', id: `${tipo}-${total}`, tipo, numero: `0006-${String(Math.abs(total)).padStart(8, '0')}`, fecha: '2026-11-10', cliente: 'CLIENTE', total, neto, saldo: 0, ...extra });

test('el IVA sale de total ÷ neto', () => {
  assert.equal(ivaOf(121, 100), '21');
  assert.equal(ivaOf(110.5, 100), '10.5');
  assert.equal(ivaOf(100, 100), '0');
  assert.equal(ivaOf(-260000, -214876.03), '21');
  assert.equal(ivaOf(115, 100), 'otro');
  assert.equal(ivaOf(100, 0), 'sin-dato');
});

test('controles de cierre: COT con IVA, factura sin IVA, 10,5 %, ND sin IVA, NC sin aplicar', () => {
  assert.equal(checkComprobante(row('COT', 12.71, 10.5))[0].check, 'cot-iva');
  assert.equal(checkComprobante(row('COT', 100, 100)).length, 0, 'una COT sin IVA está bien');
  assert.equal(checkComprobante(row('FCA', 100, 100))[0].prioridad, 'alta');
  assert.equal(checkComprobante(row('FCA', 121, 100)).length, 0);
  const f105 = checkComprobante(row('FCB', 110.5, 100, { products: ['PM595-CA AIRLESS'] }))[0];
  assert.equal(f105.check, 'factura-105');
  assert.match(f105.detalle, /PM595-CA/);
  assert.equal(checkComprobante(row('NDA', 1000, 1000))[0].check, 'nd-sin-iva');
  assert.equal(checkComprobante(row('NCA', -100, -100))[0].check, 'nc-sin-iva');
  assert.equal(checkComprobante(row('NCT', -50, -50)).length, 0);
  assert.equal(checkComprobante(row('NCT', -121, -100))[0].check, 'nct-iva');
  const nc = checkComprobante(row('NCA', -121, -100, { saldo: 121 }));
  assert.deepEqual(nc.map((f) => f.check), ['nc-sin-aplicar']);
  assert.equal(checkComprobante(row('FCA', 130, 100))[0].check, 'mezcla');
  assert.match(checkComprobante(row('COT', 12.71, 10.5))[0].titulo, /POLIPLAST · COT 0006-/);
});

test('resumen y veredicto del día 1', () => {
  const review = closeReview([row('COT', 12.71, 10.5), row('FCA', 121, 100), row('NDA', 10, 10)]);
  assert.equal(review.reviewed, 3);
  assert.equal(review.errors, 1);
  assert.equal(review.confirm, 1);
  assert.match(closeVerdict(review), /corregir 1 comprobante/);
  assert.match(closeVerdict(closeReview([])), /sincronizar/);
});

test('los primeros 7 días también revisa el mes anterior', () => {
  assert.deepEqual(monthsToReview('2026-12-03'), ['2026-11', '2026-12']);
  assert.deepEqual(monthsToReview('2026-01-02'), ['2025-12', '2026-01']);
  assert.deepEqual(monthsToReview('2026-12-15'), ['2026-12']);
});

test('cada agente tiene entre 5 y 8 preguntas y RRHH solo lo ve Felipe o un lector marcado', () => {
  // 5/12: suma el Coach del equipo; 07/12: Producción y Sistemas y procesos. Administración sigue como agente (sus preguntas y su ficha) pero sin tarjeta propia.
  assert.equal(AGENTS.length, 13);
  assert.equal(DESK_AGENTS.length, 12);
  assert.equal(AGENT_BY_ID.administracion.mergedInto, 'tesorero');
  assert.equal(ownerAgent('administracion'), 'tesorero');
  assert.equal(AGENT_BY_ID.lider.name, 'CEO · Gerente general');
  for (const agent of AGENTS) assert.ok(agent.questions.length >= 5 && agent.questions.length <= 8, agent.id);
  assert.ok(canSeeAgent('rrhh', 'felipe@grupopoliplast.com.ar'));
  assert.ok(!canSeeAgent('rrhh', 'yuliani@grupopoliplast.com.ar'));
  assert.ok(canSeeAgent('rrhh', 'yuliani@grupopoliplast.com.ar', ['Yuliani@grupopoliplast.com.ar']));
  assert.ok(canSeeAgent('tesorero', 'yuliani@grupopoliplast.com.ar'));
});

test('las preguntas salen de a 3 por día, de agentes distintos, sin repetir las respondidas', () => {
  const day = dailyQuestions({ today: '2026-12-03' });
  assert.equal(day.length, 3);
  assert.equal(new Set(day.map((q) => q.agent)).size, 3);
  assert.notDeepEqual(dailyQuestions({ today: '2026-12-04' }).map((q) => q.id), day.map((q) => q.id), 'cambia el día siguiente');
  const answered = new Set([day[0].id]);
  assert.ok(!dailyQuestions({ today: '2026-12-03', answered, answeredToday: 1 }).some((q) => q.id === day[0].id));
  assert.equal(dailyQuestions({ today: '2026-12-03', answeredToday: 1 }).length, 2);
  assert.equal(dailyQuestions({ today: '2026-12-03', answeredToday: 3 }).length, 0);
  assert.ok(!dailyQuestions({ today: '2026-12-03', skipped: [day[0].id] }).some((q) => q.id === day[0].id));
  assert.ok(dailyQuestions({ today: '2026-12-03', visible: (id) => id !== 'rrhh' }).every((q) => q.agent !== 'rrhh'));
});

test('la mesa pone primero lo importante y agrupa lo chico', () => {
  const items = [
    ...Array.from({ length: 5 }, (_, i) => ({ id: `nd${i}`, agente: 'tesorero', tipo: 'propuesta', estado: 'pendiente', prioridad: 'media', grupo: 'nd-sin-iva', titulo: `ND sin IVA: X ${i}`, creado: '2026-12-03T10:00:00Z' })),
    { id: 'cot', agente: 'tesorero', tipo: 'propuesta', estado: 'pendiente', prioridad: 'alta', grupo: 'cot-iva', titulo: 'COT con IVA 21 %: X', creado: '2026-12-03T10:00:00Z' },
    { id: 'old', agente: 'tesorero', tipo: 'propuesta', estado: 'descartado', prioridad: 'alta', grupo: 'cot-iva', titulo: 'vieja', creado: '2026-12-01T10:00:00Z' },
    { id: 'h', agente: 'tesorero', tipo: 'hecho', estado: 'resuelto', titulo: 'Revisé 368 comprobantes', creado: '2026-12-03T10:00:00Z' },
  ];
  const board = deskBoard(items);
  assert.equal(board.total, 6);
  assert.equal(board.levels[0].key, 'alta');
  assert.equal(board.levels[0].rows.length, 1);
  assert.equal(board.levels[1].rows.length, 1, 'las 5 ND van en un solo grupo');
  assert.equal(groupTitle(board.levels[1].rows[0], { 'nd-sin-iva': 'ND sin IVA (¿intereses?)' }), '5 · ND sin IVA (¿intereses?)');
  const summary = agentSummary('tesorero', items, { today: '2026-12-03' });
  assert.equal(summary.pending, 6);
  assert.equal(summary.important, 1);
  assert.equal(summary.lastDone.id, 'h');
  assert.equal(deskBoard(items, { filterAgent: 'ventas' }).total, 0);
});

function fakeStore(comprobantes, existing = []) {
  const writes = { upserts: [], updates: [] };
  return {
    writes,
    async select(path) {
      if (path.startsWith('agent_profiles')) return [{ activo: true }];
      if (path.startsWith('contabilium_comprobantes')) {
        const from = path.match(/fecha=gte\.([\d-]+)/)[1];
        const to = path.match(/fecha=lt\.([\d-]+)/)[1];
        return comprobantes.filter((r) => r.fecha >= from && r.fecha < to);
      }
      if (path.startsWith('contabilium_items')) return [{ company: 'POLIPLAST', comprobante_id: 'F105', codigo: 'PM595-CA', nombre: 'AIRLESS' }];
      if (path.startsWith('agent_items')) return existing;
      return [];
    },
    async upsert(table, rows) { writes.upserts.push({ table, rows }); },
    async update(table, filter, values) { writes.updates.push({ table, filter, values }); },
  };
}

test('el Tesorero deja avisos nuevos, no repite y marca resuelto lo que ya no falla', async () => {
  const comprobantes = [row('COT', 12.71, 10.5), { ...row('FCA', 110.5, 100), id: 'F105' }, row('FCA', 121, 100, { fecha: '2026-12-01' })];
  const existing = [
    { id: 'a1', clave: checkComprobante(comprobantes[0])[0].clave, estado: 'descartado', datos: { fecha: '2026-11-10' } },
    { id: 'a2', clave: 'tesorero:cot-iva:POLIPLAST:COT 0006-1', estado: 'pendiente', datos: { fecha: '2026-11-02' } },
    { id: 'a3', clave: 'tesorero:cot-iva:POLIPLAST:COT 0006-2', estado: 'pendiente', datos: { fecha: '2026-09-02' } },
  ];
  const store = fakeStore(comprobantes, existing);
  const result = await tesoreroRun({}, null, { store, now: Date.parse('2026-12-03T13:00:00Z') });
  assert.equal(result.ok, true);
  assert.deepEqual(result.months, ['2026-11', '2026-12']);
  assert.equal(result.reviewed, 3);
  assert.equal(result.nuevos, 1, 'la COT ya estaba (descartada): solo entra la factura al 10,5 %');
  const fresh = store.writes.upserts[0].rows[0];
  assert.equal(fresh.grupo, 'factura-105');
  assert.match(fresh.detalle, /PM595-CA/);
  assert.equal(store.writes.updates.length, 1, 'solo la pendiente del mes revisado pasa a resuelto');
  assert.equal(store.writes.updates[0].filter, 'id=eq.a2');
  const hecho = store.writes.upserts.at(-1).rows[0];
  assert.equal(hecho.tipo, 'hecho');
  assert.equal(hecho.clave, 'tesorero:hecho:2026-12-03');
  assert.ok(store.writes.upserts.every((write) => write.table === 'agent_items?on_conflict=clave'));
});

test('sin la migración el Tesorero avisa qué falta y no rompe', async () => {
  const store = { async select() { throw new Error('relation "agent_profiles" does not exist'); } };
  const result = await tesoreroRun({}, null, { store });
  assert.equal(result.ok, false);
  assert.match(result.error, /migración/);
});

test('la mesa se ve sin conexión: «Para vos hoy» con 1 pregunta del banco, y los agentes plegados en «Todo lo demás»', async () => {
  const { AgentDesk } = await loadJsxModule('src/AgentDesk.jsx');
  const view = render(React.createElement(AgentDesk, { supabase: null }));
  try {
    assert.ok(view.container.textContent.includes('Mesa de agentes'));
    assert.ok(view.container.textContent.includes('Para vos hoy'));
    assert.ok(view.container.textContent.includes('no pasa nada'), 'explica qué pasa si no contesta');
    assert.equal(view.container.querySelectorAll('.mesa-hoy-item').length, 1, 'del banco, como mucho 1 por día');
    assert.equal(view.container.querySelectorAll('.agent-card').length, 0, 'lo demás arranca plegado');
    fireEvent.click(view.container.querySelector('.mesa-more-toggle'));
    fireEvent.click([...view.container.querySelectorAll('[role="tab"]')].find((button) => button.textContent === 'Los agentes'));
    assert.equal(view.container.querySelectorAll('.agent-fichas > .agent-card').length, 11, 'RRHH no se ve sin saber quién es');
    const ficha = view.container.querySelector('.agent-card .agent-link:last-of-type');
    fireEvent.click([...view.container.querySelectorAll('.agent-card button.agent-link')].find((b) => b.textContent === 'Ver ficha'));
    assert.ok(view.container.querySelector('.agent-ficha textarea'));
    assert.ok(ficha);
  } finally { cleanup(); }
});
