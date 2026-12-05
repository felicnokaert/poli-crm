// PARCHE CONTEO (25/11, Felipe): filtro por depósito de salida en Pedidos y Expedición («Todos · V. Domínico · Mar del Plata»).
// Se combina con el buscador y los demás filtros. Cada equipo recuerda lo último que eligió.
import { useState } from 'react'
import type { Pedido } from '../lib/types'
import { tonoDeposito } from './ui'
import { depositoRecordado, recordarDeposito } from '../lib/recordarFiltros'

export type FiltroDep = '' | 'vd' | 'mdp'
const CLAVE = 'entregas-filtro-deposito'
const leer = (): FiltroDep => { try { const v = localStorage.getItem(CLAVE); return v === 'vd' || v === 'mdp' ? v : '' } catch { return '' } }

// 02/12 (Brenda): con `yoId` se recuerda por persona (Pedidos); sin él, por equipo como antes.
export function useFiltroDeposito(yoId = ''): [FiltroDep, (v: FiltroDep) => void, <T extends Pick<Pedido, 'deposito_salida'>>(l: T[]) => T[]] {
  const [valor, setValor] = useState<FiltroDep>(() => (yoId ? depositoRecordado(yoId) : leer()))
  const set = (v: FiltroDep) => { setValor(v); if (yoId) recordarDeposito(yoId, v); else { try { localStorage.setItem(CLAVE, v) } catch { /* sin storage */ } } }
  // 02/12 (caso Brenda/Luco): los remitos viejos SIN depósito de salida cuentan para Villa Domínico (como en el Tablero);
  // antes el filtro «V. Domínico» los escondía y parecía que el remito no existía.
  const aplicar = <T extends Pick<Pedido, 'deposito_salida'>>(l: T[]) => (valor ? l.filter((p) => tonoDeposito(p.deposito_salida) === valor || (valor === 'vd' && !String(p.deposito_salida ?? '').trim())) : l)
  return [valor, set, aplicar]
}

export function FiltroDeposito({ valor, onChange }: { valor: FiltroDep; onChange: (v: FiltroDep) => void }) {
  const ops: [FiltroDep, string][] = [['', 'Todos los depósitos'], ['vd', 'V. Domínico'], ['mdp', 'Mar del Plata']]
  return (
    <div className="filtro-dep" role="group" aria-label="Depósito de salida">
      {ops.map(([v, t]) => (
        <button key={v || 'todos'} type="button" className={`chip${v ? ' dep-' + v : ''}${valor === v ? ' on' : ''}`} aria-pressed={valor === v} onClick={() => onChange(v)}>{valor === v && <span className="dep-check" aria-hidden="true">✓</span>}{t}</button>
      ))}
    </div>
  )
}

/** 02/12 (Felipe): en Pedidos, un desplegable «Depósito» (más chico que los chips) que sigue mostrando el color. */
export function SelectorDeposito({ valor, onChange }: { valor: FiltroDep; onChange: (v: FiltroDep) => void }) {
  return (
    <label className={`sel-dep${valor ? ' dep-' + valor : ''}`}>
      <span className="lbl">Depósito</span>
      <select className="control" value={valor} onChange={(e) => onChange(e.target.value as FiltroDep)} aria-label="Depósito de salida">
        <option value="">Todos</option>
        <option value="vd">Villa Domínico</option>
        <option value="mdp">Mar del Plata</option>
      </select>
    </label>
  )
}
